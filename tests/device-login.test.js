const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'device-login-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: dir, DB_PATH: path.join(dir, 'test.sqlite'),
    JWT_SECRET: 'native-qq-fixture-secret-over-32-characters', REDIS_URL: '', ADMIN_PASSWORD: 'fixture-password',
    ENABLE_FRONTEND_DIST: 'false', ROOM_WEATHER_OFFLINE: 'true', ROOM_WEATHER_IP_LOOKUP: 'false',
    PUBLIC_SITE_URL: 'https://yachiyo.hk' });
const { createApp } = require('../backend/app');
const db = require('../backend/db');
const { generateToken, USER_SESSION_COOKIE } = require('../backend/middleware/auth');
const browser = require('../backend/services/oauth-browser');
const store = require('../backend/services/redis-store');
let base, server;
const sessions = {};
before(async () => {
    const app = createApp();
    for (const user of ['alice', 'bob', 'banned', 'racer']) {
        db.prepare('INSERT INTO users (id,username,email,password_hash,role) VALUES (?,?,?,?,?)')
            .run(user, user, `${user}@example.test`, bcrypt.hashSync('fixture-password', 4), user === 'banned' ? 'banned' : 'user');
        sessions[user] = `${USER_SESSION_COOKIE}=${generateToken({ id: user, role: user === 'banned' ? 'banned' : 'user' })}`;
    }
    db.prepare('INSERT INTO user_two_factor VALUES (?,?,?,?,?)').run('bob','v1','test','[]',0);
    sessions.bob = USER_SESSION_COOKIE + '=' + generateToken({ id: 'bob', role: 'user' }, '5m', {user:{ id:'bob', factorVersion:'v1' }});
    db.prepare("UPDATE users SET email = '' WHERE id = 'racer'").run();
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
function headers(user = '', cookie = '') { return { 'Content-Type': 'application/json', Origin: base, 'X-Requested-With': 'XMLHttpRequest', Cookie: [sessions[user], cookie].filter(Boolean).join('; ') }; }
async function post(route, body, user = '', cookie = '') { return fetch(`${base}/api/auth/${route}`, { method: 'POST', headers: headers(user, cookie), body: JSON.stringify(body) }); }
async function open(kind = 'qr') {
    const started = await post('device/start', {kind});
    assert.equal(started.status, 200);
    const cookie = started.headers.getSetCookie().find(c => c.startsWith(browser.COOKIE_NAME + '='))?.split(';')[0];
    return { ...(await started.json()).data, cookie };
}
const decide = ({id, code}, allow, who = 'alice') => post('device/approve', {id, code, allow}, who);
const take = ({id, cookie, secret}) => post('device/consume', {id, secret}, '', cookie);
test('QR approval requires a bound active user, original browser and exactly one consumption', async () => {
    const qr = await open();
    const { id } = qr;
    assert.equal(qr.secret, undefined);
    assert.equal((await post('device/inspect', {id})).status, 401);
    assert.equal((await post('device/inspect', {id}, 'racer')).status, 403);
    assert.equal((await decide(qr, true, 'banned')).status, 403);
    assert.equal((await take(qr)).status, 410);
    assert.equal((await decide({...qr, code:'wrong'}, true)).status, 410);
    const answers = await Promise.all([decide(qr, true), decide(qr, true)]);
    assert.deepEqual(answers.map(a => a.status).sort(), [200,410]);
    assert.equal((await take({id})).status, 410);
    const results = await Promise.all([take(qr),take(qr)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200,410]);
    const response = results.find(r => r.ok);
    assert.ok(response.headers.getSetCookie().some(c => c.startsWith(USER_SESSION_COOKIE + '=')));
    assert.equal((await response.json()).data.user.id, 'alice');
});
test('denial, cancellation and expiry are final', async () => {
    const denied = await open();
    assert.equal((await decide(denied, false)).status, 200);
    assert.equal((await decide(denied, true)).status, 410);
    assert.equal((await take(denied)).status, 410);
    const cancelled = await open();
    assert.equal((await post('device/cancel', { id:cancelled.id }, '', cancelled.cookie)).status, 200);
    assert.equal((await decide(cancelled, true)).status, 410);
    const old = await open();
    const key = 'auth:device:' + old.id;
    await store.setJson(key, { ...await store.getJson(key), until: Date.now()-1 }, 60);
    assert.equal((await decide(old, true)).status, 410);
});
test('approval preserves two-factor challenge and never issues an early session', async () => {
    const qr = await open();
    assert.equal((await decide(qr, true, 'bob')).status, 200);
    const response = await take(qr);
    assert.equal(response.status, 428);
    assert.equal((await response.json()).twoFactorRequired, true);
    assert.equal(response.headers.getSetCookie().some(c => c.startsWith(USER_SESSION_COOKIE + '=')), false);
});
test('app code is required, attempts are limited and a QR decision cannot approve an app', async () => {
    const app = await open('app');
    assert.equal((await decide(app, true)).status, 410);
    assert.equal((await post('device/status', { id:app.id })).status, 410);
    assert.equal((await post('device/status', { id:app.id, secret:app.secret })).status, 200);
    const options = code => post('passkeys/login/options', {deviceId:app.id, code});
    for (let i=0; i<5; i++) assert.equal((await options('bad')).status, 400);
    assert.equal((await options(app.code)).status, 429);
    assert.equal((await take(app)).status, 410);
});
test('passkey changes require current password, factor and a valid session-bound challenge', async () => {
    const route = 'passkeys/enroll/options';
    const password = 'fixture-password';
    assert.equal((await post(route, {}, 'alice')).status, 400);
    assert.equal((await post(route, {password}, 'bob')).status, 428);
    const {flow, options} = (await (await post(route, {password}, 'alice')).json()).data;
    assert.equal(options.authenticatorSelection.userVerification, 'required');
    assert.equal(options.authenticatorSelection.residentKey, 'required');
    assert.equal((await post('passkeys/enroll', {flow, response:{}}, 'alice')).status, 400);
    assert.equal(await store.getJson('auth:passkey:' + flow), null);
    assert.equal((await post('passkeys/login/options', {}, '', '')).status, 200);
});
