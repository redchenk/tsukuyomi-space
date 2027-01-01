const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { rejectInsert } = require('./helpers/reject-insert.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-afdian-'));
const product = { title: '十元包', planId: 'service', skuId: 'ten', priceCents: 1000, creditCents: 940, url: 'https://afdian.com/item/fixture' };
const products = JSON.stringify([product]);
Object.assign(process.env, {
    NODE_ENV: 'test', DATA_DIR: dir, DB_PATH: path.join(dir, 'test.db'), REDIS_URL: '', ENABLE_FRONTEND_DIST: 'false',
    JWT_SECRET: 'afdian-fixture-jwt-at-least-32-characters', ADMIN_USERNAME: 'afdian-admin', ADMIN_PASSWORD: 'fixture',
    PAYMENT_PUBLIC_BASE_URL: 'https://payments.example.test', PAYMENT_MAX_ORDER_YUAN: '50',
    AFDIAN_ENABLED: 'true', AFDIAN_ADDITIONAL_ORIGINS: 'https://second.example.test', AFDIAN_CLIENT_ID: 'test-client', AFDIAN_CLIENT_SECRET: 'secret-fixture',
    AFDIAN_USER_ID: 'test-creator', AFDIAN_API_TOKEN: 'token-fixture', AFDIAN_PRODUCTS_JSON: products,
    AFDIAN_CLIENT_SECRET_PATH: '', AFDIAN_API_TOKEN_PATH: ''
});
const { createApp } = require('../backend/app');
const db = require('../backend/db');
const site = require('../backend/services/site-wallet');
const { generateToken } = require('../backend/middleware/auth');
const client = require('../backend/services/afdian-client');
const realFetch = global.fetch, session = {}, orders = new Map(), queries = [];
const callback = 'https://payments.example.test/api/auth/oauth/afdian/callback';
const hook = '/api/payments/afdian/webhook', api = '/api/payments/afdian', start = '/api/auth/oauth/afdian/start';
let server, base, upstream, exchanges = 0, recent = [];
const paid = (id, buyer = 'private-a', extra = {}) => ({
    out_trade_no: id, user_private_id: buyer, user_id: 'public', plan_id: 'service', status: 2, total_amount: '10.00',
    product_type: 1, sku_detail: [{ sku_id: 'ten', count: 1 }], redeem_id: '', ...extra
});
const row = id => db.prepare('SELECT * FROM afdian_orders WHERE order_id = ?').get(id);
const balance = user => site.wallet(user).balance_atoms;
const call = (url, user, body, cookie = '', origin = base) => realFetch(base + url, {
    redirect: 'manual', method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Requested-With': 'XMLHttpRequest',
        Cookie: [session[user], cookie].filter(Boolean).join('; ') },
    body: typeof body === 'string' ? body : JSON.stringify(body)
});
const notify = id => call(hook, null, { data: { type: 'order', order: paid(id, 'forged', { total_amount: '50.00' }) } }, '', 'https://untrusted.test');
const link = async user => {
    const response = await call(start, user);
    const url = new URL(response.headers.get('location'));
    assert.equal(url.origin + url.pathname, 'https://afdian.com/oauth2/authorize');
    assert.equal(url.searchParams.get('redirect_uri'), callback);
    assert.equal(url.searchParams.get('scope'), 'basic');
    assert.ok(!url.href.includes('secret-fixture'));
    const cookie = response.headers.get('set-cookie').split(';')[0];
    return (code, account = user, browser = cookie) => call('/api/auth/oauth/afdian/callback?state=' + url.searchParams.get('state')
        + '&code=' + code, account, undefined, browser).then(r => r.headers.get('location'));
};

before(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
        db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES (?,?,?,?)').run(id, id, id + '@example.test', 'fixture');
        session[id] = 'tsukuyomi_session=' + generateToken({ id, username: id, role: 'user' });
    }
    global.fetch = async (url, options) => {
        assert.equal(options.method, 'POST');
        assert.equal(options.redirect, 'error');
        if (url === 'https://afdian.com/api/oauth2/access_token') {
            exchanges++;
            assert.equal(options.body.get('client_secret'), 'secret-fixture');
            assert.equal(options.body.get('redirect_uri'), callback);
            assert.equal(options.body.get('grant_type'), 'authorization_code');
            const code = options.body.get('code');
            return Response.json({ ec: 200, data: { user_id: 'public', user_private_id: code === 'bad' ? undefined : 'private-' + code } });
        }
        const { user_id, params, ts, sign } = JSON.parse(options.body);
        assert.equal(user_id, 'test-creator');
        assert.equal(sign, crypto.createHash('md5').update('token-fixtureparams' + params + 'ts' + ts + 'user_idtest-creator').digest('hex'));
        assert.ok(!options.body.includes('token-fixture'));
        if (url === 'https://afdian.com/api/open/ping') {
            assert.deepEqual(JSON.parse(params), { page: 1 });
            return Response.json(upstream || { ec: 200 });
        }
        assert.equal(url, 'https://afdian.com/api/open/query-order');
        const query = JSON.parse(params);
        queries.push(query);
        if (upstream) return Response.json(upstream);
        const list = query.page === 1 ? recent : query.out_trade_no.split(',').map(id => orders.get(id)).filter(Boolean);
        return Response.json({ ec: 200, data: { list } });
    };
});
after(async () => {
    global.fetch = realFetch;
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
});

test('channel fails closed, isolates notifications and retains the site write guard', async () => {
    assert.equal((await call(api)).status, 401);
    assert.equal((await call(start)).status, 401);
    assert.equal((await call(api + '/sync', 'a', {}, '', 'https://untrusted.test')).status, 403);
    assert.equal((await call(hook + '/', null, {}, '', 'https://untrusted.test')).status, 403);
    assert.equal((await call(hook, null, '{"data":{},"data":{}}')).status, 400);
    assert.equal((await notify('123,456')).status, 400);
    assert.equal((await call(api + '/sync', 'c', { userId: 'a', amount: 123 })).status, 400);
    assert.equal((await call(api + '/sync', 'c', {})).status, 409);
    process.env.AFDIAN_ENABLED = 'false';
    assert.equal((await (await call(api, 'a')).json()).data.enabled, false);
    assert.equal((await notify('20270101000000001')).status, 503);
    process.env.AFDIAN_ENABLED = 'true';
    for (const bad of [{ url: 'https://afdian.com@evil.example/item/123' }, { skuId: '' }, { priceCents: 5001 },
        { creditCents: 0 }, { creditCents: 1001 }, { priceCents: 1.5 }, { selling: 'false' }]) {
        process.env.AFDIAN_PRODUCTS_JSON = JSON.stringify([{ ...product, ...bad }]);
        assert.equal(client.configuration(), null);
    }
    process.env.AFDIAN_PRODUCTS_JSON = products;
    const response = await call(api, 'a');
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await response.json()).data.products, [{ title: product.title, price: '10.00', credit: '9.40', url: product.url }]);
    assert.equal(queries.length, 0);
});

test('OAuth checks browser, user, one-time state and unique bindings in both directions', async () => {
    const foreign = await call(start + '?site=https://evil.test', 'a');
    assert.match(foreign.headers.get('location'), /^\/payments\?afdian=failed/);
    const other = await call(start + '?site=https://second.example.test', 'a');
    assert.equal(new URL(other.headers.get('location')).searchParams.get('redirect_uri'), 'https://second.example.test/api/auth/oauth/afdian/callback');
    const finish = await link('a');
    assert.match(await finish('a', 'b'), /failed/);
    assert.match(await finish('a', 'a', ''), /failed/);
    assert.equal(exchanges, 0);
    assert.match(await finish('a'), /linked/);
    assert.match(await finish('a'), /failed/);
    assert.equal(exchanges, 1);
    assert.match(await (await link('a'))('b'), /conflict/);
    assert.match(await (await link('b'))('a'), /conflict/);
    assert.match(await (await link('b'))('bad'), /failed/);
    assert.equal((await (await call(api, 'b')).json()).data.linked, false);
});

test('forged payload cannot choose buyer or credit; concurrent replays credit exactly once', async () => {
    const id = '20270101000000002';
    orders.set(id, paid(id));
    const responses = await Promise.all([notify(id), notify(id), notify(id)]);
    for (const res of responses) assert.deepEqual(await res.json(), { ec: 200, em: '' });
    assert.equal(row(id).user_id, 'a');
    assert.equal(row(id).credit_cents, 940);
    assert.equal(balance('a'), '9400000000');
    assert.equal(balance('b'), '0');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM billing_wallet_entries WHERE user_id='a' AND operation='credit'").get().n, 1);
    assert.equal(site.statement('a', new Date().toISOString().slice(0, 7)).credited_atoms, balance('a'));
    assert.equal((await (await call(api, 'b')).json()).data.orders.length, 0);
    assert.doesNotMatch(await (await call(api, 'a')).text(), /private-a|secret-fixture|token-fixture|buyer_hash|user_private_id|test-creator/);
});

test('invalid, unpaid, free, sponsored, mispriced or mismatched orders do not credit', async () => {
    const id = '20270101000000003';
    for (const change of [{ product_type: 0 }, { status: 1 }, { total_amount: '0.00' }, { total_amount: '1e1' },
        { total_amount: '10.001' }, { total_amount: '9.99' }, { redeem_id: 'code' }, { plan_id: 'other' },
        { sku_detail: [{ sku_id: 'other', count: 1 }] }, { sku_detail: [{ sku_id: 'ten', count: 2 }] },
        { sku_detail: [] }, { sku_detail: [...paid(id).sku_detail, ...paid(id).sku_detail] }, { user_private_id: '' }]) {
        orders.set(id, paid(id, 'private-a', change));
        await notify(id);
        assert.equal(row(id), undefined);
    }
    orders.delete(id);
    for (const response of [{ ec: 400005, em: 'secret-fixture' }, { ec: 200, data: { list: [paid(id), paid(id)] } },
        { ec: 200, data: { list: [paid('20270101000000004')] } }, { ec: 200, data: { list: [] } }]) {
        upstream = response;
        const result = await notify(id);
        assert.equal(result.status, 503);
        assert.doesNotMatch(await result.text(), /secret-fixture/);
    }
    upstream = null;
    assert.equal(balance('a'), '9400000000');
});

test('pay before linking persists a pending snapshot, then rechecks and credits even outside the recent page', async () => {
    const id = '20270101000000005';
    orders.set(id, paid(id, 'private-b'));
    assert.equal((await notify(id)).status, 200);
    assert.equal(row(id).credited_at, null);
    assert.equal(row(id).user_id, null);
    process.env.AFDIAN_PRODUCTS_JSON = JSON.stringify([{ ...product, creditCents: 800, selling: false }]);
    assert.match(await (await link('b'))('b'), /linked/);
    assert.deepEqual(queries.at(-1), { out_trade_no: id });
    assert.equal(row(id).user_id, 'b');
    assert.equal(balance('b'), '9400000000');
    assert.deepEqual((await (await call(api, 'b')).json()).data.products, []);
    process.env.AFDIAN_PRODUCTS_JSON = products;
    orders.set(id, paid(id, 'private-a'));
    assert.equal((await notify(id)).status, 503);
    assert.equal(balance('a'), '9400000000');
});

test('recovery after a lookup outage filters other buyers and handles an older missed notification', async () => {
    upstream = { ec: 400001 };
    assert.match(await (await link('c'))('c'), /retry/);
    upstream = null;
    const mine = '20270101000000006', other = '20270101000000007', older = '20270101000000008';
    recent = [paid(mine, 'private-c'), paid(other)];
    orders.set(older, paid(older, 'private-c'));
    orders.set(other, paid(other));
    const recover = async body => (await (await call(api + '/sync', 'c', body)).json()).data;
    assert.deepEqual(await recover({}), { credited: 1 });
    assert.deepEqual(await recover({ orderId: other }), { credited: 0 });
    assert.deepEqual(await recover({ orderId: older }), { credited: 1 });
    assert.equal(row(other), undefined);
    assert.equal(balance('c'), '18800000000');
    assert.equal((await call(api + '/sync', 'c', {})).status, 429);
    recent = [];
});

test('ledger failure rolls the order back; deletion and rebinding cannot reclaim a credit', async () => {
    const id = '20270101000000009';
    orders.set(id, paid(id, 'private-d'));
    assert.match(await (await link('d'))('d'), /linked/);
    const restore = rejectInsert(db, 'afdian_reject', 'billing_payment_events', '', 'fixture failure');
    try { assert.equal((await notify(id)).status, 503); } finally { restore(); }
    assert.equal(row(id), undefined);
    assert.equal(balance('d'), '0');
    assert.equal((await notify(id)).status, 200);
    assert.equal(balance('d'), '9400000000');
    db.prepare("DELETE FROM users WHERE id='d'").run();
    assert.equal(row(id).user_id, null);
    assert.ok(row(id).credited_at);
    recent = [orders.get(id)];
    assert.match(await (await link('e'))('d'), /linked/);
    assert.equal((await notify(id)).status, 200);
    assert.equal(balance('e'), '0');
    assert.equal(row(id).user_id, null);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM billing_payment_orders WHERE order_id=?').get(id).n, 1);
});

test('read-only dashboard checks require signed queries and cannot credit real or sample orders', async () => {
    const sample = { out_trade_no: '202106232138371083454010626', user_id: 'adf397fe8374811eaacee52540025c377',
        plan_id: 'a45353328af911eb973052540025c377', status: 2, product_type: 0, total_amount: '5.00' };
    const probe = order => call(hook, null, { data: { type: 'order', order } });
    const id = '20270101000000111';
    const before = balance('a');
    orders.set(id, paid(id));
    Object.assign(process.env, { AFDIAN_ENABLED: 'false', AFDIAN_WEBHOOK_ENABLED: 'true', AFDIAN_API_TOKEN: '' });
    try {
        assert.equal((await probe(sample)).status, 503);
        process.env.AFDIAN_API_TOKEN = 'token-fixture';
        assert.equal(client.configuration(), null);
        assert.equal((await (await probe(sample)).json()).ec, 200);
        assert.equal(queries.at(-1).out_trade_no, sample.out_trade_no);
        await client.ping(client.webhookConfiguration());
        const synthetic = '20270101000000333';
        assert.equal((await probe({ out_trade_no: synthetic })).status, 200);
        assert.equal(queries.at(-1).out_trade_no, synthetic);
        assert.equal((await probe({ out_trade_no: 'bad' })).status, 400);
        assert.equal((await notify(id)).status, 200);
        assert.equal(queries.at(-1).out_trade_no, id);
        assert.equal(row(id), undefined);
        assert.equal(row(sample.out_trade_no), undefined);
        assert.equal(balance('a'), before);
        upstream = { ec: 400 };
        assert.equal((await probe(sample)).status, 503);
        await assert.rejects(client.ping(client.webhookConfiguration()));
        upstream = undefined;
        process.env.AFDIAN_ENABLED = 'true';
        assert.equal((await probe(sample)).status, 503);
        assert.equal((await probe({ out_trade_no: synthetic })).status, 503);
        process.env.AFDIAN_PRODUCTS_JSON = '[]';
        assert.equal(client.webhookConfiguration(), null);
    } finally {
        upstream = undefined;
        Object.assign(process.env, { AFDIAN_ENABLED: 'true', AFDIAN_API_TOKEN: 'token-fixture',
            AFDIAN_WEBHOOK_ENABLED: 'false', AFDIAN_PRODUCTS_JSON: products });
    }
});
