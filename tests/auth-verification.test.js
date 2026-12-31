const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const { URI } = require('otpauth');

require('./fixtures/isolated-env.cjs')(['NODE_TEST_CONTEXT']);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsu-two-factor-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: dir, DB_PATH: path.join(dir, 'auth.sqlite'),
    JWT_SECRET: 'test-secret-for-two-factor-integration-only', REDIS_URL: '', ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'fixture-password', ENABLE_FRONTEND_DIST: 'false', PUBLIC_SITE_URL: 'https://yachiyo.hk',
    GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret', ROOM_WEATHER_OFFLINE: 'true' });
const mail = require('../backend/services/mailer');
let delivery;
mail.sendVerificationEmail = async (email, code, purpose, registrationToken, siteUrl) => {
    delivery = { email, code, purpose, registrationToken, ...mail.renderVerificationEmail({code, purpose, registrationToken, siteUrl}) };
};
const { createApp } = require('../backend/app');
const db = require('../backend/db');
const authState = require('../backend/services/auth-state');
const users = require('../backend/repositories/auth-repository');
const github = require('../backend/services/github-oauth');
const oauthBrowser = require('../backend/services/oauth-browser');
let server, base;
const password = 'fixture-password';
const session = 'tsukuyomi_session';
const step = 'tsukuyomi_step';
before(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
});
async function request(route, body, cookie = '') {
    const headers = { Origin: base, 'Sec-Fetch-Site': 'same-origin', 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json', Cookie: cookie };
    const res = await fetch(base + '/api/' + (route.startsWith('admin/') ? route : 'auth/' + route),
        { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const json = res.status === 302 ? {} : await res.json();
    return { status: res.status, location: res.headers.get('location'), ...json, cookie(name = session) {
        return res.headers.getSetCookie().find(c => c.startsWith(name + '='))?.split(';')[0] || '';
    }};
}
async function issue(email, purpose = 'register', ttlMs = 120000) {
    return authState.createVerificationCode({ email, purpose, code: '123456', ttlMs, cooldownMs: 50 });
}

test('registration email keeps the notification code, link preflight cannot consume it, both routes share one redemption', async () => {
    const email = 'link@example.test';
    assert.equal((await request('email-code', { email, purpose: 'register' })).status, 200);
    const { code, registrationToken: token, subject, text, html } = delivery;
    assert.ok(subject.startsWith(code) && text.startsWith(code));
    assert.match(token, /^[\w-]{43}$/);
    const url = 'https://yachiyo.hk/register#verify=' + token;
    assert.ok(html.includes(url) && text.includes(url));
    assert.equal((html.match(/<img src="cid:still-yachiyo/g) || []).length, 1);
    for (const purpose of ['login', 'password_reset', 'oauth_bind']) {
        assert.ok(!mail.renderVerificationEmail({ purpose, registrationToken: token, code }).html.includes(token));
    }
    for (let i = 0; i < 2; i++) {
        const check = await request('register-link', { token });
        assert.equal(check.data.email, email);
        assert.equal(check.cookie(), '');
        assert.equal(users.findUserByEmail(email), undefined);
    }
    const details = { email, username: 'linkAccount', password, registrationToken: token };
    assert.equal((await request('register', { ...details, email: 'other@example.test' })).status, 400);
    const success = await request('register', details);
    assert.equal(success.status, 201);
    assert.ok(success.cookie());
    assert.equal((await request('register-link', { token })).status, 400);
    assert.equal(await authState.consumeVerificationCode(email, 'register', code), false);
});

test('default code still signs up and invalidates a link, resend and expiry revoke old links', async () => {
    const email = 'code@example.test';
    const old = await issue(email);
    const link = await issue(email);
    assert.equal(await authState.registrationEmail(old), null);
    assert.equal((await request('register', { email, username: 'byCode', password, emailCode: '123456' })).status, 201);
    assert.equal(await authState.registrationEmail(link), null);
    const expired = await issue('expired@example.test', 'register', -500);
    assert.equal(await authState.registrationEmail(expired), null);
    const concurrent = await issue('race@example.test');
    const results = await Promise.all(['123456', ''].map(code => authState.consumeVerificationCode('race@example.test',
        'register', code, {link: code ? '' : concurrent})));
    assert.equal(results.filter(Boolean).length, 1);
});

async function enroll(username) {
    if (username !== 'admin') users.createUser({ id: username, username, email: username + '@example.test', passwordHash: bcrypt.hashSync(password, 4) });
    const logged = await request('login', { username, password });
    const old = logged.cookie();
    assert.ok(old);
    if (username === 'protected') {
        assert.equal((await request('two-factor/setup', { password: 'wrong' }, old)).status, 400);
    }
    const setup = await request('two-factor/setup', { password }, old);
    assert.equal(setup.status, 200);
    const otp = URI.parse(setup.data.uri);
    assert.equal(otp.secret.base32, setup.data.key);
    assert.equal((await request('two-factor/enable', { code: 'invalid' }, old)).status, 400);
    assert.equal((await request('two-factor', null, old)).data.enabled, false);
    const activation = otp.generate({ timestamp: Date.now() - 30000 });
    const enabled = await request('two-factor/enable', { code: activation }, old);
    assert.equal(enabled.status, 200);
    assert.equal(enabled.data.codes.length, 8);
    assert.equal((await request('me', null, old)).status, 403);
    const current = enabled.cookie();
    assert.deepEqual((await request('two-factor', null, current)).data, { enabled: true, remaining: 8 });
    const row = db.prepare('SELECT * FROM user_two_factor WHERE user_id = ?').get(enabled.data.user.id);
    assert.ok(!row.secret.includes(setup.data.key) && !row.recovery.includes(enabled.data.codes[0]));
    return { current, codes: enabled.data.codes, otp, activation };
}

test('authenticator and one-use recovery codes gate password, email login, reset and disabling', async () => {
    const username = 'protected';
    const email = username + '@example.test';
    const { current, codes, otp } = await enroll(username);
    const { generateToken } = require('../backend/middleware/auth');
    assert.throws(() => generateToken({ id: username }), { status: 428 });
    const login = await request('login', { username, password, redirect: '/wiki' });
    assert.equal(login.status, 428);
    assert.equal(login.cookie(), '');
    const bound = login.cookie(step);
    const attempt = (twoFactorCode, cookie) => request('two-factor/complete', { twoFactorCode }, cookie);
    assert.equal((await attempt(codes[0], '')).status, 401);
    assert.equal((await attempt('no', bound)).status, 428);
    const now = otp.generate();
    const completed = await attempt(now, bound);
    assert.equal(completed.data.redirect, '/wiki');
    assert.ok(completed.cookie());
    assert.equal((await attempt(codes[0], bound)).status, 401);
    await issue(email, 'login');
    const second = await request('login', { username: email, loginMethod: 'code', emailCode: '123456' });
    assert.equal(second.status, 428);
    assert.equal(second.cookie(), '');
    assert.equal((await attempt(now, second.cookie(step))).status, 428);
    const race = await Promise.all([0, 1].map(() => attempt(codes[0], second.cookie(step))));
    assert.equal(race.filter(r => r.cookie()).length, 1);
    const stale = await request('login', { username, password });
    const before = users.findUserById(username).password_hash;
    await issue(email, 'password_reset');
    const reset = { email, newPassword: 'changed-fixture-password', emailCode: '123456' };
    assert.equal((await request('password/reset', reset)).status, 428);
    assert.equal(users.findUserById(username).password_hash, before);
    const changed = await request('password/reset', { ...reset, twoFactorCode: codes[1] });
    assert.equal(changed.status, 200);
    assert.equal((await attempt(codes[2], stale.cookie(step))).status, 401);
    assert.equal((await request('me', null, current)).status, 403);
    const disable = twoFactorCode => request('two-factor/disable', {password: reset.newPassword, twoFactorCode}, changed.cookie());
    assert.equal((await disable(codes[0])).status, 428);
    const off = await disable(codes[2]);
    assert.equal(off.data.enabled, false);
    assert.equal((await request('me', null, changed.cookie())).status, 403);
    assert.equal((await request('login', { username, password: reset.newPassword })).status, 200);
});

test('admin sign-in requires the site account factor before either cookie is issued', async () => {
    const { codes } = await enroll('admin');
    const input = { username: 'admin', password };
    const admin = require('../backend/repositories/admin-repository');
    const user = users.findUserByUsernameOrEmail(input.username);
    // Simulate legacy seed credentials with different salts, even after enrollment.
    db.prepare('UPDATE admins SET password_hash = ? WHERE username = ?').run(bcrypt.hashSync(password, 10), input.username);
    const challenge = await request('login', input);
    assert.equal(challenge.status, 428);
    assert.ok(!admin.findLinkedAdmin(user.id));
    assert.equal((await request('terminal-session', {}, challenge.cookie(step))).status, 401);
    const logged = await request('two-factor/complete', { twoFactorCode: codes[1] }, challenge.cookie(step));
    assert.equal(admin.findLinkedAdmin(user.id).role, 'super_admin');
    const restored = await request('terminal-session', {}, logged.cookie());
    assert.equal(restored.data.role, 'super_admin');
    assert.ok(restored.cookie('tsukuyomi_admin_session'));
    assert.equal((await request('admin/me', null, logged.cookie() + '; ' + restored.cookie('tsukuyomi_admin_session'))).status, 200);
    const pending = await request('admin/login', input);
    assert.equal(pending.status, 428);
    assert.ok(!pending.cookie() && !pending.cookie('tsukuyomi_admin_session'));
    const verified = await request('admin/login', { ...input, twoFactorCode: codes[0] });
    assert.ok(verified.cookie() && verified.cookie('tsukuyomi_admin_session'));
});

test('linked GitHub callback cannot bypass second factor and cancelled challenges fail closed', async () => {
    const { codes } = await enroll('linked');
    const profile = { provider: 'github', providerUserId: '700199', email: 'linked@example.test', nickname: 'Linked', raw: {} };
    users.linkOAuthAccount({ ...profile, userId: 'linked' });
    github.getProfileFromCode = async () => profile;
    const start = await request('oauth/github/start?redirect=%2Fwiki');
    const state = new URL(start.location).searchParams.get('state');
    const cb = await request('oauth/github/callback?code=fixture&state=' + state, null, start.cookie(oauthBrowser.COOKIE_NAME));
    assert.equal(cb.cookie(), '');
    assert.equal(new URL(cb.location).searchParams.get('two_factor'), '1');
    const pending = cb.cookie(step);
    assert.ok(pending);
    await request('two-factor/cancel', {}, pending);
    assert.equal((await request('two-factor/complete', { twoFactorCode: codes[0] }, pending)).status, 401);
});

test('invalid codes are rate limited per account and an expired step cannot spend recovery codes', async t => {
    const factors = require('../backend/services/two-factor');
    const { codes } = await enroll('expiring');
    const user = users.findUserById('expiring');
    const cookie = {};
    await factors.challenge({ cookie: (key, value) => { cookie.cookie = key + '=' + value; } }, user, '/wiki');
    const timestamp = Date.now();
    const clock = t.mock.method(Date, 'now', () => timestamp + 301000);
    await assert.rejects(factors.finish({ headers: cookie, body: { twoFactorCode: codes[0] } }, {}), { status: 401 });
    clock.mock.restore();
    const attempts = await Promise.allSettled(Array.from({ length: 9 }, () =>
        factors.verify({ body: { twoFactorCode: 'invalid' } }, user.id)));
    assert.equal(attempts.filter(item => item.reason?.status === 428).length, 8);
    assert.equal(attempts.filter(item => item.reason?.status === 429).length, 1);
    assert.equal(factors.status(user.id).remaining, 8);
});
