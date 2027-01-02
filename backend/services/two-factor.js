const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { Secret, TOTP } = require('otpauth');
const db = require('../db');
const config = require('../config');
const store = require('./redis-store');
const { encryptCredential, decryptCredential } = require('./credential-crypto')(
    'two-factor', config.twoFactorSecret, 'TWO_FACTOR_CREDENTIAL_INVALID'
);

const proof = Symbol('second factor');
const period = 30;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const error = (status, message) => Object.assign(new Error(message), { status });
const expired = () => error(401, '验证已过期，请重新登录');
const invalid = () => error(428, '动态码或恢复码无效，请重新输入');
const enrollmentKey = req => 'auth:enroll:' + digest(req.user.jti);
const cookie = config.isProduction ? '__Host-tsukuyomi_step' : 'tsukuyomi_step';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.isProduction, path: '/' };

function read(id) {
    return db.prepare('SELECT version, secret, recovery, last_step FROM user_two_factor WHERE user_id = ?').get(id);
}

function version(id) {
    return id ? db.prepare('SELECT version FROM user_two_factor WHERE user_id = ?').get(id)?.version || '' : '';
}

function status(id) {
    const row = read(id);
    return { enabled: Boolean(row?.secret), remaining: row?.secret ? JSON.parse(row.recovery).length : 0 };
}

function authenticator(secret, label) {
    return new TOTP({ issuer: 'Tsukuyomi Space', label, algorithm: 'SHA1', digits: 6, period, secret });
}

function timeStep(secret, code) {
    if (!/^\d{6}$/.test(code)) return null;
    const timestamp = Date.now();
    const delta = authenticator(secret, 'login').validate({ token: code, timestamp, window: 1 });
    return delta == null ? null : Math.floor(timestamp / (period * 1000)) + delta;
}

async function limit(name, id) {
    const { count } = await store.incrementWithTtl('auth:factor:' + name + ':' + id, 300);
    if (count > 8) throw error(429, '验证次数过多，请在 5 分钟后重试');
}

async function confirmPassword(req) {
    await limit('password', req.user.id);
    const user = require('../repositories/auth-repository').findUserById(req.user.id);
    const password = String(req.body?.password || '');
    if (!user || !password || !bcrypt.compareSync(password, user.password_hash)) throw error(400, '当前密码不正确');
    return user;
}

async function start(req) {
    const user = await confirmPassword(req);
    const previous = read(user.id);
    if (previous?.secret) throw error(409, '二次验证已开启');
    const key = new Secret({ size: 20 });
    const revision = crypto.randomUUID();
    const setup = {
        previous: previous?.version || '',
        version: revision,
        secret: encryptCredential(key.base32, user.id, 'totp:' + revision)
    };
    await store.setJson(enrollmentKey(req), setup, 600);
    return { key: key.base32, uri: authenticator(key, user.username).toString() };
}

async function enable(req) {
    const id = req.user.id;
    await limit('setup', id);
    const setup = await store.getJson(enrollmentKey(req));
    if (!setup || setup.previous !== version(id)) throw error(400, '设置已过期，请重新开始');
    const step = timeStep(decryptCredential(setup.secret, id, 'totp:' + setup.version), String(req.body?.code || '').trim());
    if (step === null) throw error(400, '动态码无效，请检查设备时间后重试');
    if (!(await store.deleteIfEqual(enrollmentKey(req), JSON.stringify(setup)))) throw expired();
    const codes = Array.from({ length: 8 }, () => crypto.randomBytes(8).toString('hex').match(/.{4}/g).join('-'));
    const recovery = JSON.stringify(codes.map(code => digest(code.replaceAll('-', ''))));
    const result = setup.previous
        ? db.prepare('UPDATE user_two_factor SET version = ?, secret = ?, recovery = ?, last_step = ? WHERE user_id = ? AND version = ? AND secret IS NULL')
            .run(setup.version, setup.secret, recovery, step, id, setup.previous)
        : db.prepare('INSERT INTO user_two_factor (version, secret, recovery, last_step, user_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO NOTHING')
            .run(setup.version, setup.secret, recovery, step, id);
    if (!result.changes) throw expired();
    req[proof] = { id, version: setup.version };
    return { codes };
}

// The database condition spends a time window or a recovery code exactly once,
// including concurrent requests handled by separate processes.
async function verify(req, id) {
    const row = read(id);
    if (!row?.secret) return;
    const code = String(req.body?.twoFactorCode || '').trim().toLowerCase().replace(/[-\s]/g, '');
    if (!code) throw error(428, '请输入身份验证器动态码或恢复码');
    await limit('verify', id);
    let result;
    if (/^[a-f0-9]{16}$/.test(code)) {
        const hashes = JSON.parse(row.recovery);
        const remaining = hashes.filter(h => h !== digest(code));
        if (remaining.length === hashes.length) throw invalid();
        result = db.prepare('UPDATE user_two_factor SET recovery = ? WHERE user_id = ? AND version = ? AND recovery = ?')
            .run(JSON.stringify(remaining), id, row.version, row.recovery);
    } else {
        const step = timeStep(decryptCredential(row.secret, id, 'totp:' + row.version), code);
        if (step === null) throw invalid();
        if (step <= row.last_step) throw error(428, '动态码已使用，请等待下一个动态码。');
        result = db.prepare('UPDATE user_two_factor SET last_step = ? WHERE user_id = ? AND version = ? AND last_step < ?')
            .run(step, id, row.version, step);
    }
    if (!result.changes) throw invalid();
    req[proof] = { id, version: row.version };
    await store.del('auth:factor:verify:' + id);
}

function assertVerified(req, id) {
    const row = id && read(id);
    if (!row?.secret) return row?.version || '';
    if (req?.[proof]?.id === id && req[proof].version === row.version) return row.version;
    if (req?.user?.id === id && req.user.factorVersion === row.version) return row.version;
    throw error(428, '请输入身份验证器动态码或恢复码');
}

async function disable(req) {
    const user = await confirmPassword(req);
    await verify(req, user.id);
    const result = db.prepare('UPDATE user_two_factor SET version = ?, secret = NULL, recovery = ?, last_step = 0 WHERE user_id = ? AND version = ? AND secret IS NOT NULL')
        .run(crypto.randomUUID(), '[]', user.id, req[proof]?.version || '');
    if (!result.changes) throw expired();
    return { enabled: false };
}

// Login challenges are short-lived, host-bound and carry no authority as JWTs.
function binding(user) {
    return digest(JSON.stringify([user.id, user.password_hash, version(user.id)]));
}

async function challenge(res, user, redirect, adminLink) {
    if (!user || user.role === 'banned') throw error(403, '账号已停用');
    if (!read(user.id)?.secret) return false;
    const token = crypto.randomBytes(32).toString('hex');
    await store.setJson('auth:step:' + digest(token), { id: user.id, binding: binding(user), redirect, adminLink }, 300);
    res.cookie(cookie, token, { ...cookieOptions, maxAge: 300000 });
    return true;
}

function challengeKey(req) {
    const matches = (req.headers.cookie || '').split(';').map(c => c.trim()).filter(c => c.startsWith(cookie + '='));
    const token = matches.length === 1 ? matches[0].slice(cookie.length + 1) : '';
    return /^[a-f0-9]{64}$/.test(token) ? 'auth:step:' + digest(token) : '';
}

async function finish(req, res) {
    const key = challengeKey(req);
    const pending = key && await store.getJson(key);
    if (!pending) throw expired();
    const repository = require('../repositories/auth-repository');
    const user = repository.findUserById(pending.id);
    if (!user || user.role === 'banned' || pending.binding !== binding(user)) throw expired();
    await verify(req, user.id);
    if (!(await store.deleteIfEqual(key, JSON.stringify(pending)))) throw expired();
    res.clearCookie(cookie, cookieOptions);
    const fresh = repository.findUserById(user.id);
    if (!fresh || pending.binding !== binding(fresh)) throw expired();
    return { user: fresh, redirect: pending.redirect, adminLink: pending.adminLink };
}

async function cancel(req, res) {
    const key = challengeKey(req);
    if (key) await store.del(key);
    res.clearCookie(cookie, cookieOptions);
}

module.exports = { confirmPassword, binding, status, version, start, enable, verify, assertVerified, disable, challenge, finish, cancel };
