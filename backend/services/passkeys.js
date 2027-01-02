const crypto = require('node:crypto');
const {
    generateRegistrationOptions, verifyRegistrationResponse,
    generateAuthenticationOptions, verifyAuthenticationResponse
} = require('@simplewebauthn/server');
const db = require('../db');
const store = require('./redis-store');
const factors = require('./two-factor');
const users = require('../repositories/auth-repository');
const browser = require('./oauth-browser');
const { isAllowedOrigin } = require('../middleware/security');
const { isProduction } = require('../config');

const fail = (status, message) => Object.assign(new Error(message), { status });
const invalid = () => fail(400, '通行密钥验证失败，请重新尝试');
const handle = (id, rp) => crypto.createHash('sha256').update(JSON.stringify([rp, id])).digest();
const supported = new Set(['https://yachiyo.hk', 'https://tsukuyomi-space.com', 'https://www.yachiyo.hk']);

function relyingParty(req) {
    const origin = req.get('Origin');
    if (!origin || !isAllowedOrigin(origin, req) ||
        !(supported.has(origin) || (!isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))) {
        throw fail(403, '请在月读空间官网使用通行密钥');
    }
    return { origin, rpID: new URL(origin).hostname };
}

function list(userId, rpID) {
    return db.prepare('SELECT credential_id AS id, created_ms AS created, used_ms AS used FROM user_passkeys WHERE user_id = ? AND rp_id = ? ORDER BY created_ms DESC')
        .all(userId, rpID);
}

async function authorizeChange(req) {
    const user = await factors.confirmPassword(req);
    await factors.verify(req, user.id);
    return user;
}

async function issue(req, res, options, context) {
    const flow = crypto.randomBytes(24).toString('hex');
    await store.setJson('auth:passkey:' + flow, {
        ...context, origin: req.get('Origin'), challenge: options.challenge,
        owner: context.enroll ? req.user.jti : browser.begin(res)
    }, 180);
    return { flow, options };
}

async function take(req, enroll) {
    const flow = req.body.flow;
    if (typeof flow !== 'string' || !/^[0-9a-f]{48}$/.test(flow)) throw invalid();
    const key = 'auth:passkey:' + flow;
    const pending = await store.getJson(key);
    const owner = enroll ? req.user.jti : browser.readBinding(req);
    if (!owner || !pending || pending.enroll !== enroll || pending.owner !== owner ||
        pending.origin !== req.get('Origin') || !await store.deleteIfEqual(key, JSON.stringify(pending))) throw invalid();
    return pending;
}

async function enrollOptions(req, res, rpID) {
    const user = await authorizeChange(req);
    const existing = list(user.id, rpID);
    if (existing.length >= 10) throw fail(409, '请先移除不再使用的通行密钥');
    const options = await generateRegistrationOptions({
        rpName: 'Tsukuyomi Space', rpID, userID: handle(user.id, rpID),
        userName: user.username, userDisplayName: user.nickname || user.username,
        attestationType: 'none', timeout: 120000,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        excludeCredentials: existing.map(({id}) => ({ id }))
    });
    return issue(req, res, options, { enroll: true, binding: factors.binding(user) });
}

async function enroll(req, rpID) {
    const pending = await take(req, true);
    const result = await verifyRegistrationResponse({
        response: req.body.response, expectedChallenge: pending.challenge,
        expectedOrigin: pending.origin, expectedRPID: rpID, requireUserVerification: true
    }).catch(() => { throw invalid(); });
    const user = users.findUserById(req.user.id);
    if (!result.verified || !user || pending.binding !== factors.binding(user)) throw invalid();
    const { id, publicKey, counter } = result.registrationInfo.credential;
    const inserted = db.prepare(`INSERT INTO user_passkeys (credential_id,user_id,rp_id,public_key,sign_count,created_ms)
        VALUES (?,?,?,?,?,?) ON CONFLICT(credential_id) DO NOTHING`)
        .run(id, user.id, rpID, Buffer.from(publicKey).toString('base64url'), counter, Date.now());
    if (!inserted.changes) throw fail(409, '这把通行密钥已添加');
    return list(user.id, rpID);
}

async function remove(req, rpID) {
    const user = await authorizeChange(req);
    const result = db.prepare('DELETE FROM user_passkeys WHERE credential_id = ? AND user_id = ? AND rp_id = ?')
        .run(String(req.body.id || ''), user.id, rpID);
    if (!result.changes) throw invalid();
    return list(user.id, rpID);
}

async function loginOptions(req, res, rpID, deviceId) {
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', timeout: 120000 });
    return issue(req, res, options, { enroll: false, deviceId });
}

function credential(id, rpID) {
    return db.prepare('SELECT * FROM user_passkeys WHERE credential_id = ? AND rp_id = ?').get(id, rpID);
}

async function login(req, rpID) {
    const pending = await take(req, false);
    const response = req.body.response;
    const key = typeof response?.id === 'string' && credential(response.id, rpID);
    if (!key || response.response?.userHandle !== handle(key.user_id, rpID).toString('base64url')) throw invalid();
    const result = await verifyAuthenticationResponse({
        response, expectedChallenge: pending.challenge, expectedRPID: rpID, expectedOrigin: pending.origin,
        requireUserVerification: true, credential: {
            id: key.credential_id, publicKey: new Uint8Array(Buffer.from(key.public_key, 'base64url')),
            counter: Number(key.sign_count)
        }
    }).catch(() => { throw invalid(); });
    if (!result.verified) throw invalid();
    const saved = db.prepare(`UPDATE user_passkeys SET sign_count = ?, used_ms = ?
        WHERE credential_id = ? AND user_id = ? AND rp_id = ? AND sign_count = ?`)
        .run(result.authenticationInfo.newCounter, Date.now(), key.credential_id, key.user_id, rpID, key.sign_count);
    if (!saved.changes) throw invalid();
    return { userId: key.user_id, credentialId: key.credential_id, deviceId: pending.deviceId };
}

module.exports = { relyingParty, list, enrollOptions, enroll, remove, loginOptions, login, credential };
