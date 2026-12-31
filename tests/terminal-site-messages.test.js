const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

require('./fixtures/isolated-env.cjs')(['NODE_TEST_CONTEXT']);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-inbox-'));
const password = 'fixture-password';
Object.assign(process.env, {
    NODE_ENV: 'test', DATA_DIR: root, DB_PATH: path.join(root, 'test.db'), REDIS_URL: '',
    JWT_SECRET: 'terminal-inbox-tests-only-long-secret', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: password,
    ENABLE_FRONTEND_DIST: 'false', ROOM_WEATHER_OFFLINE: 'true'
});
const { createApp } = require('../backend/app');
const db = require('../backend/db');
const terminal = '/auth/terminal-session';
const messages = '/admin/site-messages';
const inbox = '/user/notifications';
let server, base, admin, reader, moderator, staff;

async function call(route, cookie = '', data, headers = {}) {
    const res = await fetch(base + '/api' + route, {
        method: data ? 'POST' : 'GET',
        headers: { Origin: base, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json', Cookie: cookie, ...headers },
        body: data ? JSON.stringify(data) : undefined
    });
    const cookies = res.headers.getSetCookie().map(value => value.split(';')[0]);
    return { status: res.status, ...await res.json(), cookies, header: res.headers.get('set-cookie') };
}
async function login(username) {
    const response = await call('/auth/login', '', { username, password });
    assert.equal(response.status, 200);
    return response.cookies.find(c => c.startsWith('tsukuyomi_session='));
}
async function openTerminal(siteCookie) {
    const response = await call(terminal, siteCookie, {});
    assert.equal(response.status, 200);
    assert.equal(response.data.scope, 'admin');
    assert.match(response.header, /HttpOnly.*SameSite=Strict/i);
    return [siteCookie, ...response.cookies].join('; ');
}
before(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
    const hash = bcrypt.hashSync(password, 4);
    const add = db.prepare('INSERT INTO users (id,username,email,password_hash,role) VALUES (?,?,?,?,?)');
    for (const [name, role] of [['staff','admin'], ['mod','admin'], ['reader','user'], ['inactive','banned'], ['other','user']]) {
        add.run(name, name, name + '@oauth.yachiyo.local', hash, role);
    }
    const consoleUser = db.prepare('INSERT INTO admins (username,password_hash,role) VALUES (?,?,?)');
    consoleUser.run('staff', hash, 'admin');
    consoleUser.run('mod', bcrypt.hashSync('separate-password', 4), 'super_admin');
    const seeded = db.prepare('SELECT u.password_hash = a.password_hash AS linked FROM users u JOIN admins a ON a.username = u.username WHERE a.username = ?');
    assert.equal(seeded.get('admin').linked, 0);
    admin = await openTerminal(await login('admin'));
    assert.equal(seeded.get('admin').linked, 1);
    staff = await openTerminal(await login('staff'));
    moderator = await login('mod');
    assert.equal(seeded.get('mod').linked, 0);
    reader = await login('reader');
});
after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
});

test('the browser session resolves live console identity without upgrading site-only moderators', async () => {
    const site = await login('admin');
    assert.equal((await call('/admin/me', site)).status, 401);
    assert.equal((await call(terminal, '', {})).status, 401);
    assert.equal((await call(terminal, reader, {})).status, 403);
    assert.equal((await call(terminal, site, {}, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await call(terminal, '', {}, { Authorization: 'Bearer ' + site.split('=')[1] })).status, 403);
    const limited = await call(terminal, moderator, { role: 'super_admin' });
    assert.equal(limited.data.scope, 'moderation');
    assert.equal((await call('/moderation/me', moderator)).status, 200);
    assert.equal((await call('/admin/me', moderator)).status, 401);
    const full = await openTerminal(site);
    assert.equal((await call('/admin/me', full)).data.role, 'super_admin');
    const child = full.split('; ')[1];
    assert.equal((await call('/admin/me', child)).status, 401);
    assert.equal((await call('/admin/me', reader + '; ' + child)).status, 401);
    const next = await openTerminal(site);
    assert.equal((await call('/admin/logout', next, {})).status, 200);
    assert.equal((await call(terminal, site, {})).status, 401);
    assert.equal((await call('/admin/me', full)).status, 401);
});

test('a live role downgrade removes console access from the paired session', async () => {
    const site = await login('staff');
    const full = await openTerminal(site);
    assert.equal((await call('/admin/me', full)).data.role, 'admin');
    db.prepare("UPDATE users SET role='user' WHERE id='staff'").run();
    try {
        assert.equal((await call('/admin/me', full)).status, 401);
        assert.equal((await call(terminal, site, {})).status, 403);
        assert.equal((await call('/auth/me', site)).status, 200);
    } finally {
        db.prepare("UPDATE users SET role='admin' WHERE id='staff'").run();
    }
});

const draft = {
    subject: ' 本周更新 ', body: '第一行\r\n<请保留原文>', actionUrl: '/gallery?view=latest',
    audience: { mode: 'selected', userIds: ['reader', 'reader'] }
};
test('only the console super-admin can preview or deliver a valid, explicitly addressed message', async () => {
    for (const cookie of ['', reader, moderator, staff]) {
        for (const [route, body] of [['/recipients'], ['/preview', draft], ['/invalid/send', {}]]) {
            assert.equal((await call(messages + route, cookie, body)).status, cookie === staff ? 403 : 401);
        }
    }
    const list = (await call(messages + '/recipients?role=user&search=oauth', admin)).data;
    assert.deepEqual(list.items.map(u => u.username).sort(), ['other', 'reader']);
    assert.ok(list.items.every(u => !u.email && !u.password_hash));
    for (const change of [{ subject: ' ' }, { body: 'a'.repeat(5001) }, { actionUrl: '//elsewhere.test' },
        { actionUrl: 'https://elsewhere.test' }, { actionUrl: '/a/..//elsewhere.test' }, { audience: { mode: 'filtered' } },
        { audience: { mode: 'selected', userIds: [] } }]) {
        assert.equal((await call(messages + '/preview', admin, { ...draft, ...change })).status, 400);
    }
    const banned = { mode: 'selected', userIds: ['inactive'] };
    assert.equal((await call(messages + '/preview', admin, { ...draft, audience: banned })).status, 409);
    assert.equal((await call(inbox, reader)).unread, 0);
});

test('confirmation delivers once to System, preserves text and supports private read state', async () => {
    const { campaign } = (await call(messages + '/preview', admin, draft)).data;
    assert.equal(campaign.total, 1);
    assert.equal((await call(inbox, reader)).unread, 0);
    const send = () => call(messages + '/' + campaign.id + '/send', admin, { body: 'unreviewed' });
    const results = await Promise.all([send(), send()]);
    assert.ok(results.some(r => r.data?.total === 1));
    assert.equal((await send()).data.total, 1);
    const received = await call(inbox + '?scope=system', reader);
    assert.equal(received.unread, 1);
    const [note] = received.data;
    assert.equal(note.type, 'site_message');
    assert.equal(note.title, draft.subject.trim());
    assert.equal(note.content, '第一行\n<请保留原文>');
    assert.equal(note.link, draft.actionUrl);
    assert.equal(note.actor_id, null);
    assert.equal((await call(inbox + '?scope=works', reader)).data.length, 0);
    assert.equal((await call(inbox + '/' + note.id + '/read', moderator, {})).status, 404);
    assert.equal((await call(inbox + '/' + note.id + '/read', reader, {})).unread, 0);
});

test('filtered send locks the preview list and rolls back if any recipient becomes ineligible', async () => {
    const audience = { mode: 'filtered', search: 'oauth', role: 'user' };
    const prepare = async () => (await call(messages + '/preview', admin, { ...draft, audience })).data.campaign;
    const failed = await prepare();
    assert.equal(failed.total, 2);
    db.prepare("UPDATE users SET role='banned' WHERE id='other'").run();
    assert.equal((await call(messages + '/' + failed.id + '/send', admin, {})).status, 409);
    assert.equal((await call(inbox, reader)).unread, 0);
    const single = await prepare();
    db.prepare("UPDATE users SET role='user' WHERE id='other'").run();
    assert.equal((await call(messages + '/' + single.id + '/send', admin, {})).data.total, 1);
    assert.equal((await call(inbox, await login('other'))).unread, 0);
});
