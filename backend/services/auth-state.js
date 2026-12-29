const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const store = require('./redis-store');

function sha256(value) {
    return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function verificationKey(email, purpose) {
    return `auth:verification:${purpose}:${String(email).toLowerCase()}`;
}

function verificationCooldownKey(email, purpose) {
    return `auth:verification-cooldown:${purpose}:${String(email).toLowerCase()}`;
}

function loginFailureKey(identity) {
    return `auth:login-fail:${String(identity || '').toLowerCase()}`;
}

function tokenBlacklistKey(token) {
    return `auth:token-blacklist:${sha256(token)}`;
}

function oauthStateKey(state) {
    return `auth:oauth-state:${sha256(state)}`;
}

function oauthPendingKey(ticket) {
    return `auth:oauth-pending:${sha256(ticket)}`;
}

async function latestVerificationCode(email, purpose) {
    return store.getJson(verificationKey(email, purpose));
}

async function createVerificationCode({ email, code, purpose, ttlMs, cooldownMs }) {
    const now = Date.now();
    const link = purpose === 'register' ? crypto.randomBytes(32).toString('base64url') : '';
    const expiresIn = Math.ceil(ttlMs / 1000);
    if (link) await store.set('auth:register-link:' + sha256(link), email, expiresIn);
    await store.setJson(verificationKey(email, purpose), {
        link_hash: link ? sha256(link) : '',
        code_hash: bcrypt.hashSync(String(code), 10),
        used_at: null,
        expires_at: now + ttlMs,
        created_at: now
    }, Math.ceil(ttlMs / 1000));
    await store.set(verificationCooldownKey(email, purpose), '1', Math.ceil(cooldownMs / 1000));
    return link;
}

async function verificationCooldownTtl(email, purpose) {
    const exists = await store.get(verificationCooldownKey(email, purpose));
    if (!exists) return 0;
    const row = await latestVerificationCode(email, purpose);
    if (!row) return 0;
    return Math.max(0, Math.ceil((config.emailCodeCooldownMs - (Date.now() - row.created_at)) / 1000));
}

// Looking up the link never spends it. Prefetchers cannot create accounts or invalidate the code.
async function registrationEmail(link) {
    if (!/^[\w-]{43}$/.test(link)) return null;
    const digest = sha256(link);
    const email = await store.get('auth:register-link:' + digest);
    const row = email && await latestVerificationCode(email, 'register');
    return row && row.link_hash === digest && !row.used_at && row.expires_at > Date.now() ? email : null;
}

async function consumeVerificationCode(email, purpose, code, { link, beforeConsume } = {}) {
    const key = verificationKey(email, purpose);
    const row = await store.getJson(key);
    const now = Date.now();
    if (!row || row.used_at || row.expires_at < now) return false;
    if (link) {
        if (purpose !== 'register' || !/^[\w-]{43}$/.test(link) || row.link_hash !== sha256(link)) return false;
    } else {
        const value = String(code || '').trim();
        if (!/^\d{6}$/.test(value)) return false;
        const attempts = await store.incrementWithTtl('auth:code-attempt:' + sha256(row.code_hash),
            Math.max(1, Math.ceil((row.expires_at - now) / 1000)));
        if (attempts.count > 8 || !bcrypt.compareSync(value, row.code_hash)) return false;
    }
    if (beforeConsume) await beforeConsume();
    // The same proof can be redeemed by code OR link, once, even across workers.
    return Boolean(await store.deleteIfEqual(key, JSON.stringify(row)));
}

async function recordLoginFailure(identity) {
    return store.incrementWithTtl(loginFailureKey(identity), config.loginFailureWindowSeconds);
}

async function clearLoginFailures(identity) {
    return store.del(loginFailureKey(identity));
}

async function loginFailureState(identity) {
    const value = await store.get(loginFailureKey(identity));
    return Number(value || 0);
}

function tokenTtlSeconds(token) {
    try {
        const decoded = jwt.verify(token, config.jwtSecret);
        if (!decoded?.exp) return 0;
        return Math.max(0, decoded.exp - Math.floor(Date.now() / 1000));
    } catch (_) {
        return 0;
    }
}

async function blacklistToken(token) {
    const ttl = tokenTtlSeconds(token);
    if (ttl <= 0) return false;
    await store.set(tokenBlacklistKey(token), '1', ttl);
    return true;
}

async function isTokenBlacklisted(token) {
    return Boolean(await store.get(tokenBlacklistKey(token)));
}

async function createOAuthState({ state, provider, browserBinding, userId = '', redirectPath = '/hub', action = 'login', codeVerifier = '', redirectUri = '', ttlMs = config.oauth.stateTtlMs }) {
    await store.setJson(oauthStateKey(state), {
        provider,
        browserBinding,
        userId,
        redirectPath,
        action,
        codeVerifier,
        redirectUri,
        created_at: Date.now()
    }, Math.ceil(ttlMs / 1000));
}

async function consumeOAuthState(state, provider, browserBinding, userId = '') {
    const key = oauthStateKey(state);
    const row = await store.getJson(key);
    if (!browserBinding || !row || row.provider !== provider || row.browserBinding !== browserBinding || row.userId !== userId) return null;
    if (!(await store.del(key))) return null;
    return row;
}

async function createOAuthPending({
    ticket,
    provider,
    profile,
    redirectPath = '/hub',
    mode = '',
    linkedUserId = '',
    browserBinding,
    ttlMs = config.oauth.pendingTtlMs
}) {
    await store.setJson(oauthPendingKey(ticket), {
        provider,
        profile,
        redirectPath,
        mode,
        linkedUserId,
        browserBinding,
        created_at: Date.now()
    }, Math.ceil(ttlMs / 1000));
}

async function getOAuthPending(ticket, provider, browserBinding) {
    const row = await store.getJson(oauthPendingKey(ticket));
    if (!browserBinding || !row || row.provider !== provider || row.browserBinding !== browserBinding) return null;
    return row;
}

async function consumeOAuthPending(ticket, provider, browserBinding) {
    const key = oauthPendingKey(ticket);
    const row = await getOAuthPending(ticket, provider, browserBinding);
    if (!row) return null;
    if (!(await store.del(key))) return null;
    return row;
}

module.exports = {
    latestVerificationCode,
    registrationEmail,
    createVerificationCode,
    verificationCooldownTtl,
    consumeVerificationCode,
    recordLoginFailure,
    clearLoginFailures,
    loginFailureState,
    blacklistToken,
    isTokenBlacklisted,
    createOAuthState,
    consumeOAuthState,
    createOAuthPending,
    getOAuthPending,
    consumeOAuthPending
};
