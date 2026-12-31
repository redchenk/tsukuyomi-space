const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config');
const authState = require('../services/auth-state');
const factors = require('../services/two-factor');
const authRepository = require('../repositories/auth-repository');
const adminRepository = require('../repositories/admin-repository');

const USER_SESSION_COOKIE = 'tsukuyomi_session';
const ADMIN_SESSION_COOKIE = 'tsukuyomi_admin_session';
const JWT_ALGORITHM = 'HS256';
const MAX_TOKEN_LENGTH = 8192;

function parseCookies(req) {
    const header = String(req.headers.cookie || '');
    return header.split(';').reduce((cookies, part) => {
        const index = part.indexOf('=');
        if (index < 0) return cookies;
        const name = part.slice(0, index).trim();
        const value = part.slice(index + 1).trim();
        if (!name) return cookies;
        try {
            cookies[name] = decodeURIComponent(value);
        } catch (_) {
            cookies[name] = value;
        }
        return cookies;
    }, {});
}

function readBearerToken(req) {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');
    return /^Bearer$/i.test(scheme) ? token : null;
}

function readCookieToken(req, preferred = '') {
    const cookies = parseCookies(req);
    if (preferred && cookies[preferred]) return cookies[preferred];
    const url = String(req.originalUrl || req.baseUrl || req.path || '');
    if (url.startsWith('/api/admin')) return cookies[ADMIN_SESSION_COOKIE] || null;
    return cookies[USER_SESSION_COOKIE] || null;
}

function readAuthToken(req, preferredCookie = '') {
    return readBearerToken(req) || readCookieToken(req, preferredCookie);
}

function readAuthTokens(req) {
    const tokens = new Set();
    const bearer = readBearerToken(req);
    const cookies = parseCookies(req);
    if (bearer) tokens.add(bearer);
    if (cookies[USER_SESSION_COOKIE]) tokens.add(cookies[USER_SESSION_COOKIE]);
    if (cookies[ADMIN_SESSION_COOKIE]) tokens.add(cookies[ADMIN_SESSION_COOKIE]);
    return [...tokens].filter(Boolean);
}

function isSecureRequest(req) {
    const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (req?.secure || forwardedProto === 'https') return true;
    try {
        const publicUrl = new URL(config.publicSiteUrl);
        const host = String(req?.headers?.host || '').split(',')[0].trim().split(':')[0].toLowerCase();
        return publicUrl.protocol === 'https:' && host === publicUrl.hostname.toLowerCase();
    } catch (_) {
        return false;
    }
}

function cookieOptions({ req = null, maxAge, sameSite = 'lax' } = {}) {
    return {
        httpOnly: true,
        secure: config.isProduction ? isSecureRequest(req) : false,
        sameSite,
        path: '/',
        ...(config.authCookieDomain ? { domain: config.authCookieDomain } : {}),
        ...(maxAge ? { maxAge } : {})
    };
}

function setAuthCookie(req, res, name, token, options = {}) {
    res.cookie(name, token, cookieOptions({ ...options, req }));
}

function clearAuthCookie(req, res, name, sameSite = 'lax') {
    res.clearCookie(name, cookieOptions({ req, sameSite }));
}

function clearAllAuthCookies(req, res) {
    clearAuthCookie(req, res, USER_SESSION_COOKIE, 'lax');
    clearAuthCookie(req, res, ADMIN_SESSION_COOKIE, 'strict');
}

async function logout(req, res, next) {
    try {
        await factors.cancel(req, res);
        await Promise.all(readAuthTokens(req).map(token => authState.blacklistToken(token)));
        clearAllAuthCookies(req, res);
        res.json({ success: true, message: '已退出登录' });
    } catch (error) {
        next(error);
    }
}

function setAdminSession(req, res, admin, siteSessionId) {
    const token = generateToken({
        id: `admin-${admin.id}`, adminId: admin.id, username: admin.username,
        role: admin.role, scope: 'admin', siteSessionId
    }, config.adminJwtExpiresIn, req);
    setAuthCookie(req, res, ADMIN_SESSION_COOKIE, token, {
        maxAge: 24 * 60 * 60 * 1000, sameSite: 'strict'
    });
}

function credentialVersion(passwordHash) {
    return crypto
        .createHmac('sha256', config.jwtSecret)
        .update(String(passwordHash || ''))
        .digest('base64url');
}

function hasCurrentCredentials(claims, passwordHash) {
    const expected = Buffer.from(credentialVersion(passwordHash));
    const actual = Buffer.from(String(claims?.credentialVersion || ''));
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function currentUserForClaims(claims) {
    if (claims?.scope === 'admin') {
        const adminId = Number(claims.adminId);
        if (!Number.isInteger(adminId) || adminId <= 0) return null;
        const admin = adminRepository.findAdminById(adminId);
        if (!admin || !['admin', 'super_admin'].includes(admin.role) || !hasCurrentCredentials(claims, admin.password_hash)) {
            return null;
        }
        const siteUser = adminRepository.findUserByUsername(admin.username);
        if ((claims.factorVersion || '') !== factors.version(siteUser?.id)) return null;
        return {
            ...claims,
            id: `admin-${admin.id}`,
            adminId: admin.id,
            siteUserId: siteUser?.id || null,
            username: admin.username,
            nickname: siteUser?.nickname || admin.username,
            role: admin.role,
            scope: 'admin'
        };
    }

    const user = authRepository.findUserById(claims?.id);
    if (!user || user.role === 'banned' || !hasCurrentCredentials(claims, user.password_hash)) return null;
    if ((claims.factorVersion || '') !== factors.version(user.id)) return null;
    return { ...claims, id: user.id, username: user.username, nickname: user.nickname || user.username, role: user.role };
}

function requestRequiresAdminSession(req) {
    const url = String(req.originalUrl || req.baseUrl || req.path || '');
    return url.startsWith('/api/admin');
}

function claimsMatchRequestScope(req, claims) {
    return requestRequiresAdminSession(req)
        ? claims?.scope === 'admin'
        : claims?.scope !== 'admin';
}

function validateSessionClaims(claims) {
    const validTimes = Number.isInteger(claims?.iat)
        && Number.isInteger(claims?.exp)
        && claims.exp > claims.iat;
    const validJti = typeof claims?.jti === 'string'
        && claims.jti.length >= 8
        && claims.jti.length <= 128;
    const validCredentialVersion = typeof claims?.credentialVersion === 'string'
        && /^[A-Za-z0-9_-]{43}$/.test(claims.credentialVersion);
    const validAccount = claims?.scope === 'admin'
        ? Number.isInteger(Number(claims.adminId)) && Number(claims.adminId) > 0
        : claims?.scope === undefined && typeof claims?.id === 'string' && claims.id.length > 0;

    if (!validTimes || !validJti || !validCredentialVersion || !validAccount) {
        throw new jwt.JsonWebTokenError('Invalid session claims');
    }
    return claims;
}

// A Terminal cookie obtained through the site must never outlive the login
// that authorized it, including after a tab switch, logout or role change.
async function matchesSiteSession(req, claims) {
    const token = parseCookies(req)[USER_SESSION_COOKIE];
    if (!token || await authState.isTokenBlacklisted(token)) return false;
    const site = verifyToken(token);
    if (site.scope || site.jti !== claims.siteSessionId || !currentUserForClaims(site)) return false;
    return adminRepository.findLinkedAdmin(site.id)?.id === claims.adminId;
}

async function authenticateRequest(req, res, next, {
    preferredCookie = '',
    requiredScope = ''
} = {}) {
    const token = readAuthToken(req, preferredCookie);

    if (!token) {
        return res.status(401).json({
            success: false,
            message: '未提供认证令牌',
            code: 'UNAUTHORIZED'
        });
    }

    try {
        if (await authState.isTokenBlacklisted(token)) {
            return res.status(401).json({
                success: false,
                message: '令牌已失效，请重新登录',
                code: 'TOKEN_REVOKED'
            });
        }

        const claims = verifyToken(token);
        const scopeMatches = requiredScope
            ? (requiredScope === 'admin' ? claims?.scope === 'admin' : claims?.scope !== 'admin')
            : claimsMatchRequestScope(req, claims);
        if (!scopeMatches) {
            return res.status(403).json({
                success: false,
                message: 'Token scope does not match this endpoint',
                code: 'TOKEN_SCOPE_INVALID'
            });
        }
        if (claims.scope === 'admin' && claims.siteSessionId && !await matchesSiteSession(req, claims)) {
            return res.status(401).json({ success: false, message: '登录状态已变化，请刷新页面', code: 'SESSION_CHANGED' });
        }
        req.user = currentUserForClaims(claims);
        if (!req.user) {
            if (claims.scope === 'admin') clearAuthCookie(req, res, ADMIN_SESSION_COOKIE, 'strict');
            else clearAllAuthCookies(req, res);
            return res.status(403).json({
                success: false,
                message: '账号已停用',
                code: 'ACCOUNT_DISABLED'
            });
        }
        next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: '令牌已过期，请重新登录',
                code: 'TOKEN_EXPIRED'
            });
        }
        return res.status(403).json({
            success: false,
            message: '令牌无效',
            code: 'TOKEN_INVALID'
        });
    }
}

function authenticateToken(req, res, next) {
    return authenticateRequest(req, res, next);
}

function authenticateAdminToken(req, res, next) {
    return authenticateRequest(req, res, next, {
        preferredCookie: ADMIN_SESSION_COOKIE,
        requiredScope: 'admin'
    });
}

function requireAdmin(req, res, next) {
    if (!req.user) {
        return res.status(401).json({
            success: false,
            message: '请先登录',
            code: 'UNAUTHORIZED'
        });
    }

    if (req.user.role !== 'admin' && req.user.role !== 'super_admin') {
        return res.status(403).json({
            success: false,
            message: '需要管理员权限',
            code: 'FORBIDDEN'
        });
    }

    next();
}

function requireSuperAdmin(req, res, next) {
    if (!req.user) {
        return res.status(401).json({ success: false, message: '请先登录', code: 'UNAUTHORIZED' });
    }
    if (req.user.role !== 'super_admin') {
        return res.status(403).json({ success: false, message: '需要超级管理员权限', code: 'FORBIDDEN' });
    }
    next();
}

async function optionalAuth(req, res, next) {
    const token = readAuthToken(req);

    if (!token) return next();

    try {
        if (!(await authState.isTokenBlacklisted(token))) {
            const claims = verifyToken(token);
            if (claimsMatchRequestScope(req, claims)) {
                req.user = currentUserForClaims(claims) || undefined;
            }
        }
    } catch (_) {
        // Optional auth deliberately ignores invalid tokens.
    }
    next();
}

function generateToken(payload, expiresIn = config.jwtExpiresIn, req) {
    const account = payload?.scope === 'admin'
        ? adminRepository.findAdminById(Number(payload.adminId))
        : authRepository.findUserById(payload?.id);
    if (!account?.password_hash) throw new Error('Cannot issue a token for a missing account');
    const siteId = payload.scope === 'admin' ? adminRepository.findUserByUsername(account.username)?.id : account.id;
    // Sign only the exact enrollment version verified on this request.
    const factorVersion = factors.assertVerified(req, siteId);
    return jwt.sign({
        ...payload,
        factorVersion: factorVersion || undefined,
        credentialVersion: credentialVersion(account.password_hash),
        jti: payload.jti || crypto.randomUUID()
    }, config.jwtSecret, { algorithm: JWT_ALGORITHM, expiresIn });
}

function verifyToken(token) {
    if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) {
        throw new jwt.JsonWebTokenError('Invalid token');
    }
    return validateSessionClaims(jwt.verify(token, config.jwtSecret, {
        algorithms: [JWT_ALGORITHM]
    }));
}

module.exports = {
    credentialVersion,
    authenticateToken,
    authenticateAdminToken,
    requireAdmin,
    requireSuperAdmin,
    optionalAuth,
    generateToken,
    verifyToken,
    readBearerToken,
    readAuthToken,
    readAuthTokens,
    setAuthCookie,
    setAdminSession,
    logout,
    clearAuthCookie,
    clearAllAuthCookies,
    isSecureRequest,
    USER_SESSION_COOKIE,
    ADMIN_SESSION_COOKIE
};
