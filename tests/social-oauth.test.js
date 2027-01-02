const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { URI } = require('otpauth');

const fixtures = {
    microsoft: {
        auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        user: 'https://graph.microsoft.com/oidc/userinfo', scope: 'openid profile',
        profile: { sub: 'ms-stable-subject', name: 'Test user', email: 'unverified@example.test' },
        invalid: { sub: ['not-a-subject'] }, id: 'ms-stable-subject'
    },
    linuxdo: {
        auth: 'https://connect.linux.do/oauth2/authorize', token: 'https://connect.linux.do/oauth2/token',
        user: 'https://connect.linux.do/api/user', scope: null,
        profile: { id: 13952, active: true, username: 'test', avatar_template: '/avatar/{size}.png',
            api_key: 'private-field', email: 'relay@example.test' },
        invalid: { id: 13952, active: false }, id: '13952'
    },
    cloudflare: {
        auth: 'https://dash.cloudflare.com/oauth2/auth', token: 'https://dash.cloudflare.com/oauth2/token',
        user: 'https://api.cloudflare.com/client/v4/user', scope: 'user-details.read',
        profile: { success: true, result: { id: 'a'.repeat(32), first_name: 'Tester',
            organizations: ['private-field'], email: 'unverified@example.test' } },
        invalid: { success: false, result: { id: 'a'.repeat(32) } }, id: 'a'.repeat(32)
    },
    discord: {
        auth: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token',
        user: 'https://discord.com/api/v10/users/@me', scope: 'identify email',
        profile: { id: '1234567890123456789', username: 'test', verified: true, email: 'member@example.test' },
        invalid: { id: Number.MAX_SAFE_INTEGER + 1 }, id: '1234567890123456789'
    }
};
require('./fixtures/isolated-env.cjs')(['NODE_TEST_CONTEXT']);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-oauth-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: dir, DB_PATH: path.join(dir, 'auth.db'),
    JWT_SECRET: 'temporary-fixture-secret-over-32-characters', ADMIN_PASSWORD: 'fixture-admin-password',
    ENABLE_FRONTEND_DIST: 'false', ROOM_WEATHER_OFFLINE: 'true', PUBLIC_SITE_URL: 'https://yachiyo.hk' });
for (const id of Object.keys(fixtures)) {
    const prefix = id.toUpperCase();
    process.env[prefix + '_CLIENT_ID'] = id + '-client';
    process.env[prefix + '_CLIENT_SECRET'] = id + '-private';
    process.env[prefix + '_ADDITIONAL_REDIRECT_URIS'] = [
        `https://tsukuyomi-space.com/api/auth/oauth/${id}/callback`,
        `http://untrusted.test/api/auth/oauth/${id}/callback`, 'https://invalid.test/wrong-path', 'invalid'
    ].join(',');
}
const { createApp } = require('../backend/app');
const { generateToken } = require('../backend/middleware/auth');
const db = require('../backend/db');
const config = require('../backend/config');
const state = require('../backend/services/auth-state');
const factors = require('../backend/services/two-factor');
const users = require('../backend/repositories/auth-repository');
const { COOKIE_NAME } = require('../backend/services/oauth-browser');
let server, base;
const http = global.fetch;
const passwordHash = bcrypt.hashSync('fixture-password', 4);

before(async () => {
    const app = createApp();
    for (const id of ['member', 'other', 'legacy', 'factor']) {
        const email = id === 'legacy' ? 'legacy@oauth.yachiyo.local' : id + '@example.test';
        db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
            .run(id, id, email, passwordHash, 'user');
    }
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
});

function setup(t, provider) {
    const fixture = fixtures[provider];
    const calls = [];
    const mock = { profile: fixture.profile, calls };
    t.mock.method(global, 'fetch', async (url, options) => {
        calls.push({ url, ...options });
        if (url === fixture.token) return Response.json({ token_type: 'Bearer', access_token: 'private-access',
            refresh_token: 'private-refresh', id_token: 'ignored' });
        if (url === fixture.user) return Response.json(mock.profile);
        throw new Error('Unexpected external request');
    });
    const ip = '192.0.2.' + (1 + Object.keys(fixtures).indexOf(provider));
    mock.send = async (endpoint, { user, cookie, body, id = provider, origin = base } = {}) => {
        const response = await http(`${base}/api/auth/oauth/${id}/${endpoint}`, {
            method: body ? 'POST' : 'GET', redirect: 'manual',
            headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin',
                'X-Requested-With': 'XMLHttpRequest', 'X-Real-IP': ip, Origin: origin,
                ...(cookie && { Cookie: cookie }), ...(user && { Authorization: 'Bearer ' + generateToken({ id: user }) }) },
            body: body && JSON.stringify(body)
        });
        const location = response.headers.get('location');
        const cookies = response.headers.getSetCookie();
        const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
        assert.doesNotMatch(JSON.stringify({ location, data }), /private-(field|access|refresh)|-private/);
        return { status: response.status, data: data?.data, url: location && new URL(location),
            session: cookies.some(c => c.startsWith('tsukuyomi_session=')),
            cookie: cookies.find(c => c.startsWith(COOKIE_NAME + '='))?.split(';')[0] };
    };
    mock.start = async (user, query = 'site=https://tsukuyomi-space.com&redirect=%2Fwiki') => {
        const flow = await mock.send('start?' + query, { user });
        flow.callback = (overrides, code = 'code=fixture') => mock.send(
            'callback?state=' + flow.url.searchParams.get('state') + '&' + code, { cookie: flow.cookie, user, ...overrides });
        return flow;
    };
    return mock;
}

function issue(email, purpose = 'oauth_bind') {
    return state.createVerificationCode({ email, purpose, code: '123456', ttlMs: 60000, cooldownMs: 1000 });
}

for (const [id, fixture] of Object.entries(fixtures)) {
    test(id + ' exchanges a browser-bound code and requires a site code even for a matching provider email', async t => {
        const { send, start, calls } = setup(t, id);
        const other = id === 'discord' ? 'linuxdo' : 'discord';
        const flow = await start();
        const params = flow.url.searchParams;
        assert.equal(flow.url.origin + flow.url.pathname, fixture.auth);
        assert.equal(params.get('client_id'), id + '-client');
        assert.equal(params.get('scope'), fixture.scope);
        assert.equal(params.get('redirect_uri'), `https://tsukuyomi-space.com/api/auth/oauth/${id}/callback`);
        assert.equal(params.get('code_challenge_method'), 'S256');
        assert.match(params.get('state'), /^[a-f0-9]{48}$/);
        for (const options of [{ cookie: '' }, { id: other }]) {
            assert.match((await flow.callback(options)).url.search, /invalid_state/);
        }
        assert.equal(calls.length, 0);
        const result = await flow.callback();
        assert.equal(result.session, false);
        assert.equal(result.url.origin, 'https://tsukuyomi-space.com');
        assert.equal(result.url.searchParams.get('oauth'), id);
        assert.equal(result.url.searchParams.get('mode'), 'email');
        assert.match((await flow.callback()).url.search, /invalid_state/);
        assert.deepEqual(calls.map(c => c.url), [fixture.token, fixture.user]);
        assert.ok(calls.every(c => c.redirect === 'error' && c.signal));
        const form = new URLSearchParams(calls[0].body);
        assert.equal(form.get('code'), 'fixture');
        assert.equal(form.get('redirect_uri'), params.get('redirect_uri'));
        assert.equal(crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url'), params.get('code_challenge'));
        if (id === 'microsoft') assert.equal(form.get('client_secret'), id + '-private');
        else assert.equal(calls[0].headers.Authorization, 'Basic ' + Buffer.from(id + '-client:' + id + '-private').toString('base64'));
        assert.equal(calls[1].headers.Authorization, 'Bearer private-access');

        const ticket = result.url.searchParams.get('ticket');
        const pending = 'pending?ticket=' + ticket;
        const cookie = flow.cookie;
        assert.equal((await send(pending)).status, 404);
        assert.equal((await send(pending, { id: other, cookie })).status, 404);
        const { data } = await send(pending, { cookie });
        assert.equal(data.requiresEmailBinding, true);
        assert.equal(data.email, id === 'discord' ? 'member@example.test' : '');
        assert.equal(data.hasEmailMatch, id === 'discord');
        if (id === 'linuxdo') assert.equal(data.avatar, 'https://linux.do/avatar/120.png');
        const body = { ticket, email: 'member@example.test', emailCode: '123456' };
        for (const path of ['bind', 'create']) assert.equal((await send(path, { body, cookie })).status, 404);
        for (const email of ['a@oauth.yachiyo.local', 'a@admin.yachiyo.local']) {
            assert.equal((await send('email', { cookie, body: { ...body, email } })).status, 400);
        }
        await issue(body.email, 'login');
        assert.equal((await send('email', { body, cookie })).status, 400);
        assert.equal(users.findUserByOAuthAccount(id, fixture.id), undefined);
        await issue(body.email);
        assert.equal((await send('email', { body, cookie, id: other })).status, 404);
        const linked = await send('email', { body, cookie, origin: 'https://tsukuyomi-space.com' });
        assert.equal(linked.status, 200);
        assert.equal(linked.data.user.id, 'member');
        assert.equal(linked.data.redirect, '/wiki');
        assert.ok(linked.session);
        assert.equal(users.findUserById('member').password_hash, passwordHash);
        assert.equal(users.findUserByOAuthAccount(id, fixture.id).id, 'member');
        assert.doesNotMatch(users.findOAuthAccount(id, fixture.id).profile_json, /private-|relay@|unverified@/);
        assert.equal((await send('email', { body, cookie })).status, 404);

        const repeat = await (await start()).callback();
        assert.equal(repeat.url.href, 'https://tsukuyomi-space.com/wiki');
        assert.ok(repeat.session);
        const conflict = await (await start('other', 'action=bind')).callback();
        assert.match(conflict.url.search, /already_bound/);
        assert.ok(!conflict.session);
        assert.equal((await send('unlink', { user: 'member', body: { currentPassword: 'wrong' } })).status, 400);
        assert.equal((await send('unlink', { user: 'member', body: { currentPassword: 'fixture-password' } })).status, 200);
        assert.equal(users.findUserByOAuthAccount(id, fixture.id), undefined);
    });

    test(id + ' validates the identity, creates only verified accounts and preserves manual link ownership', async t => {
        const mock = setup(t, id);
        const { start, send } = mock;
        mock.profile = fixture.invalid;
        assert.match((await (await start()).callback()).url.search, /callback_failed/);
        mock.profile = fixture.profile;
        const bind = await start('other', 'action=bind');
        assert.match((await bind.callback({ user: 'member' })).url.search, /invalid_state/);
        assert.equal((await bind.callback()).url.searchParams.get('oauth_linked'), id);
        assert.equal(users.findUserByOAuthAccount(id, fixture.id).id, 'other');
        assert.equal((await send('unlink', { user: 'other', body: { currentPassword: 'fixture-password' } })).status, 200);
        const missing = await (await start('legacy', 'action=bind')).callback();
        assert.match(missing.url.search, /email_required/);
        const flow = await start('', 'site=https://untrusted.test&redirect=%2F%2Fevil.test');
        const result = await flow.callback();
        assert.equal(result.url.origin, 'https://yachiyo.hk');
        const body = { email: id + '@example.test', ticket: result.url.searchParams.get('ticket'), emailCode: '123456' };
        const cookie = flow.cookie;
        await issue(body.email);
        assert.equal((await send('email', { cookie, body })).status, 400);
        body.newPassword = 'initial-password';
        const created = await send('email', { cookie, body });
        assert.equal(created.status, 201);
        assert.equal(created.data.redirect, '/hub');
        assert.equal(created.data.user.email, body.email);
        assert.ok(bcrypt.compareSync(body.newPassword, users.findUserByEmail(body.email).password_hash));
        assert.equal(users.findUserByOAuthAccount(id, fixture.id).id, created.data.user.id);
    });
}

test('disabled and malformed clients do not expose credentials, open redirects or start flows', async t => {
    const { send } = setup(t, 'microsoft');
    const read = async () => (await (await http(base + '/api/settings')).json()).data;
    const settings = await read();
    assert.doesNotMatch(JSON.stringify(settings), /-private|untrusted\.test|invalid\.test|-client/);
    for (const id of Object.keys(fixtures)) {
        assert.equal(settings[id + 'OAuthEnabled'], true);
        assert.equal(settings[id + 'OAuthStartUrls'].length, 2);
        const original = config.oauth[id];
        try {
            for (const invalid of [{ clientSecret: '' }, { redirectUri: 'https://invalid.test/wrong' }]) {
                config.oauth[id] = { ...original, ...invalid };
                assert.equal((await read())[id + 'OAuthEnabled'], false);
                const result = await send('start', { id });
                assert.equal(result.url.searchParams.get('oauth_error'), id + '_not_configured');
                assert.equal(result.cookie, undefined);
            }
        } finally { config.oauth[id] = original; }
    }
});

test('email linking and the next login both enforce two-factor verification', async t => {
    const mock = setup(t, 'discord');
    mock.profile = { id: '1234567890123456788', email: 'factor@example.test', verified: false };
    const req = { user: { id: 'factor', jti: 'fixture' }, body: { password: 'fixture-password' } };
    const setupInfo = await factors.start(req);
    req.body.code = URI.parse(setupInfo.uri).generate();
    const { codes } = await factors.enable(req);
    const flow = await mock.start();
    const ticket = (await flow.callback()).url.searchParams.get('ticket');
    assert.equal((await mock.send('pending?ticket=' + ticket, { cookie: flow.cookie })).data.email, '');
    const body = { ticket, email: 'factor@example.test', emailCode: '123456' };
    await issue(body.email);
    assert.equal((await mock.send('email', { cookie: flow.cookie, body })).status, 428);
    assert.equal(users.findUserByOAuthAccount('discord', mock.profile.id), undefined);
    body.twoFactorCode = codes[0];
    assert.equal((await mock.send('email', { cookie: flow.cookie, body })).status, 200);
    const repeat = await (await mock.start()).callback();
    assert.equal(repeat.url.searchParams.get('two_factor'), '1');
    assert.equal(repeat.session, false);
});

test('social OAuth transport rejects other targets and fails closed independently of Google', async () => {
    const { fetchSocialOAuthUrl, fetchGoogleOAuthUrl } = require('../backend/services/oauth-transport');
    const original = process.env.SOCIAL_OAUTH_EGRESS_MODE;
    try {
        for (const url of ['http://discord.com/api/oauth2/token', 'https://discord.com/api/v10/users/@me?next=1',
            'https://connect.linux.do/api/user/extra', 'https://oauth2.googleapis.com/token', 'https://localhost/']) {
            await assert.rejects(fetchSocialOAuthUrl(url), /Invalid identity endpoint/);
        }
        await assert.rejects(fetchGoogleOAuthUrl(fixtures.discord.token), /Invalid identity endpoint/);
        process.env.SOCIAL_OAUTH_EGRESS_MODE = 'invalid';
        for (const provider of ['discord', 'linuxdo']) {
            for (const url of [fixtures[provider].token, fixtures[provider].user]) {
                await assert.rejects(fetchSocialOAuthUrl(url), /Invalid Fushi egress configuration/);
            }
        }
    } finally {
        if (original === undefined) delete process.env.SOCIAL_OAUTH_EGRESS_MODE;
        else process.env.SOCIAL_OAUTH_EGRESS_MODE = original;
    }
});
