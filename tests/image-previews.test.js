const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, createHmac } = require('node:crypto');
const { once } = require('node:events');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-thumbnail-'));
Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: '', SITE_DB_ENGINE: 'sqlite', REDIS_URL: '',
    DATA_DIR: root, DB_PATH: path.join(root, 'preview.db'), JWT_SECRET: randomBytes(32).toString('hex'),
    ENABLE_FRONTEND_DIST: 'false', APP_RELEASES_OFFLINE: 'true', ROOM_WEATHER_OFFLINE: 'true'
});
const config = require('../backend/config');
const uploads = path.join(root, 'assets/uploads');
fs.mkdirSync(uploads, { recursive: true });
config.projectRoot = root;
const app = require('../backend/app').createApp();
const db = require('../backend/db');
const { aliyunV1SignatureUrl } = require('../backend/services/object-storage');
const { previewWidth, localPreview } = require('../backend/services/image-previews');
let sharp;
try { sharp = require('sharp'); } catch { /* Optional native extension. */ }
after(() => {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
});

test('the optional OSS operation is included in the signed resource and only accepts fixed widths', () => {
    const settings = { ossProvider: 'aliyun', ossBucket: 'example', ossEndpoint: 'https://oss-cn-hongkong.aliyuncs.com',
        ossAccessKeyId: 'fixture', ossAccessKeySecret: 'fixture-secret', ossPublicBaseUrl: 'https://static.example.test' };
    const urlFor = thumbnailWidth => new URL(aliyunV1SignatureUrl('sample.png', { settings, preferPublicBase: true, thumbnailWidth }));
    const query = urlFor(640).searchParams;
    const command = 'image/resize,m_lfit,w_640,limit_1';
    assert.equal(query.get('x-oss-process'), command);
    const message = ['GET', '', '', query.get('Expires'), '/example/sample.png?x-oss-process=' + command].join('\n');
    assert.equal(query.get('Signature'), createHmac('sha1', settings.ossAccessKeySecret).update(message).digest('base64'));
    for (const width of [0, 4, '960', '640&other=1', undefined]) assert.equal(urlFor(width).searchParams.has('x-oss-process'), false);
});

test('only explicit public raster requests without a byte range can be resized', () => {
    const width = (thumb, type = 'image/jpeg', visibility = 'public', range = '') =>
        previewWidth({ query: { thumb }, headers: { range } }, { mime_type: type, metadata: { visibility } });
    assert.equal(width('640'), 640);
    assert.equal(width('1200'), 1200);
    assert.equal(width('640', 'image/jpeg', 'private'), 0);
    assert.equal(width('640', 'image/jpeg', 'public', 'bytes=0-200'), 0);
    for (const type of ['text/html', 'video/mp4', 'image/svg+xml', 'image/gif']) assert.equal(width('640', type), 0);
    for (const query of ['641', '640.0', '640&', ['320', '640'], null]) assert.equal(width(query), 0);
    assert.equal(localPreview(-1, { size: 100_000_000 }, 320), null);
});

test('thumbnail URLs survive direct and legacy routes, still require access and retain originals', async t => {
    const source = fs.readFileSync(path.join(__dirname, '../src/frontend/assets/sakura/yachiyo-lake.webp'));
    db.exec("INSERT INTO users(id,username,email,password_hash) VALUES('owner','owner','o@example.test','unused')");
    const row = db.prepare(`INSERT INTO article_assets(id,owner_id,asset_type,mime_type,url,storage_key,metadata)
        VALUES(?, 'owner', 'image', 'image/webp', ?, ?, ?)`);
    for (const id of ['normal', 'private', 'invalid', 'link']) {
        const file = 'assets/uploads/' + id + '.webp';
        if (id === 'link') fs.symlinkSync(path.join(uploads, 'normal.webp'), path.join(root, file));
        else fs.writeFileSync(path.join(root, file), id === 'invalid' ? Buffer.alloc(6000) : source);
        row.run(id, '/' + file, file, JSON.stringify({ visibility: id === 'private' ? 'private' : 'public' }));
    }
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const request = (url, options) => fetch('http://127.0.0.1:' + server.address().port + url, options);
    const read = async (url, options) => Buffer.from(await (await request(url, options)).arrayBuffer());
    const original = '/api/assets/proxy/normal';
    const samples = await Promise.all([original, '/assets/uploads/normal.webp', '/api/assets/local/normal.webp']
        .map(url => read(url + '?thumb=320')));
    assert.deepEqual(samples[0], samples[1]);
    assert.deepEqual(samples[0], samples[2]);
    if (sharp) {
        assert.ok(samples[0].byteLength < source.byteLength / 2);
        assert.equal((await sharp(samples[0]).metadata()).width, 320);
        assert.equal((await sharp(await read(original + '?thumb=640')).metadata()).width, 640);
    } else assert.deepEqual(samples[0], source);
    for (const suffix of ['', '?thumb=15', '?thumb=320&thumb=960']) assert.deepEqual(await read(original + suffix), source);
    assert.deepEqual(await read(original + '?thumb=320', { headers: { Range: 'bytes=20-39' } }), source.subarray(20, 40));
    const tail = await request('/api/assets/local/normal.webp?thumb=320', { headers: { Range: 'bytes=-23' } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get('content-range'), `bytes ${source.length - 23}-${source.length - 1}/${source.length}`);
    assert.deepEqual(Buffer.from(await tail.arrayBuffer()), source.subarray(-23));
    assert.deepEqual(await read(original, { headers: { Range: 'bytes=-9999999' } }), source);
    assert.deepEqual(await read(original, { headers: { Range: 'bytes=' + (source.length - 10) + '-' } }), source.subarray(-10));
    assert.deepEqual(await read(original, { headers: { Range: 'bytes=4-8,10-13' } }), source);
    const head = await request(original, { method: 'HEAD', headers: { Range: 'bytes=123-125' } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get('content-length'), '3');
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    for (const range of ['bytes=-0', 'bytes=100-2', 'bytes=' + source.length + '-']) {
        const beyond = await request(original, { headers: { Range: range } });
        assert.equal(beyond.status, 416);
        assert.equal(beyond.headers.get('content-range'), 'bytes */' + source.length);
        assert.equal((await beyond.arrayBuffer()).byteLength, 0);
    }
    assert.deepEqual(await read('/api/assets/proxy/invalid?thumb=320'), Buffer.alloc(6000));
    assert.equal((await request('/api/assets/proxy/private?thumb=320')).status, 401);
    if (fs.constants.O_NOFOLLOW) assert.equal((await request('/api/assets/proxy/link?thumb=320')).status, 404);
});

test('closing a download early releases its descriptor and leaves the next request usable', async t => {
    const target = path.join(uploads, 'stream.mp4');
    fs.writeFileSync(target, Buffer.alloc(6 * 1024 * 1024, 32));
    db.prepare(`INSERT INTO article_assets(id,asset_type,mime_type,url,storage_key,metadata)
        VALUES('stream-test','video','video/mp4','/assets/uploads/stream.mp4','assets/uploads/stream.mp4',?)`)
        .run(JSON.stringify({ visibility: 'public' }));
    const server = app.listen(0, '127.0.0.1');
    t.after(() => { server.closeAllConnections(); server.close(); });
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/api/assets/proxy/stream-test';
    const open = fs.promises.open;
    const closed = [];
    t.mock.method(fs.promises, 'open', async (...args) => {
        const file = await open(...args);
        if (args[0] === target) closed.push(once(file, 'close', { signal: AbortSignal.timeout(5000) }));
        return file;
    });
    const response = await fetch(url);
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    assert.ok((await reader.read()).value.length > 0);
    await reader.cancel();
    assert.equal(closed.length, 1);
    await closed[0];
    const next = await fetch(url, { headers: { Range: 'bytes=-5' } });
    assert.equal(next.status, 206);
    assert.deepEqual(Buffer.from(await next.arrayBuffer()), Buffer.alloc(5, 32));
    assert.equal(closed.length, 2);
    await closed[1];
});

test('a gallery page signs bounded public WebP previews once per request, keeps CDN originals and never resizes a GIF', async t => {
    const storage = require('../backend/services/object-storage');
    const settings = { ossProvider: 'aliyun', ossBucket: 'example', ossEndpoint: 'https://oss-cn-hongkong.aliyuncs.com',
        ossAccessKeyId: 'fixture', ossAccessKeySecret: 'fixture-secret', ossPublicBaseUrl: 'https://static.example.test' };
    const read = t.mock.method(storage, 'getSettings', () => settings);
    const insert = db.prepare(`INSERT INTO article_assets(id,asset_type,mime_type,url,storage_key,metadata)
        VALUES(?, 'gallery-image', ?, ?, ?, ?)`);
    for (const type of ['jpeg','webp','gif']) {
        const name = 'test.' + type;
        insert.run(type, 'image/' + type, '/' + name, name, JSON.stringify({ collection:'gallery', visibility:'public', storage:'oss' }));
    }
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server,'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const response = await fetch(base + '/api/assets/gallery?search=test.');
    const { data } = await response.json();
    assert.equal(data.assets.length, 3);
    assert.equal(read.mock.callCount(), 1);
    for (const item of data.assets) {
        assert.equal(new URL(item.preview_url).hostname, 'static.example.test');
        assert.ok(!item.preview_url.includes('x-oss-process'));
        if (item.id === 'gif') {
            assert.equal(item.thumbnail_url, undefined);
            continue;
        }
        for (const [width, key] of [[320,'thumbnail_small_url'],[640,'thumbnail_url'],[960,'thumbnail_large_url']]) {
            const preview = new URL(item[key]);
            assert.equal(preview.hostname, 'example.oss-cn-hongkong.aliyuncs.com');
            assert.equal(preview.searchParams.get('x-oss-process'), 'image/resize,m_lfit,w_' + width + ',limit_1/quality,q_82/format,webp');
            assert.equal(Number(preview.searchParams.get('Expires')) % 3600, 0);
        }
    }
    const thumb = await fetch(base + '/api/assets/proxy/jpeg?thumb=320', { redirect: 'manual' });
    assert.equal(thumb.status, 302);
    assert.equal(thumb.headers.get('location'), data.assets.find(item => item.id === 'jpeg').thumbnail_small_url);
});

test('a published cover with revocable access gets private thumbnails, then stops resolving on withdrawal', async t => {
    const storage = require('../backend/services/object-storage');
    const webp = fs.readFileSync(path.join(__dirname, '../src/frontend/assets/sakura/yachiyo-lake.webp'));
    db.exec("INSERT INTO users(id,username,email,password_hash) VALUES('author','author','author@example.test','unused')");
    const server = app.listen(0, '127.0.0.1');
    t.after(() => { server.closeAllConnections(); server.close(); });
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    let broken = false;
    const get = t.mock.method(storage, 'getObject', async (key, opts) => {
        if (opts.stream) return { status: 200, contentType: 'image/jpeg', buffer: Buffer.from('original') };
        if (broken) throw new Error('transform unavailable');
        return { status: 200, contentType: 'image/webp', buffer: webp };
    });
    for (const visibility of [undefined, 'private']) {
        const id = visibility ? 'author-cover' : 'legacy-cover';
        const url = '/api/assets/proxy/' + id;
        const key = 'author/' + id + '.jpg';
        db.prepare(`INSERT INTO article_assets(id,owner_id,asset_type,mime_type,url,storage_key,metadata)
            VALUES(?,'author','image','image/jpeg',?,?,?)`)
            .run(id, url, key, JSON.stringify({ storage: 'oss', visibility }));
        const request = (width, options = {}) => fetch(base + url + '?thumb=' + width, { redirect: 'manual', ...options });
        const denied = async () => {
            const before = get.mock.callCount();
            const response = await request(320);
            assert.equal(response.status, 401);
            assert.equal(response.headers.get('cache-control'), 'private, no-store');
            assert.equal(get.mock.callCount(), before);
        };
        await denied();
        db.prepare(`INSERT INTO articles (title,slug,content,excerpt,publish_date,status,author_id,cover_image_asset_id)
            VALUES('published art',?,'test','','2026-01-01','published','author',?)`).run(id, id);
        for (const width of [320, 640, 960, 1200, 320]) {
            const before = get.mock.callCount();
            const response = await request(width);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get('location'), null);
            assert.equal(response.headers.get('cache-control'), 'private, no-store');
            assert.equal(response.headers.get('content-type'), 'image/webp');
            assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), webp);
            assert.equal(get.mock.callCount(), before + 1);
            assert.deepEqual(get.mock.calls.at(-1).arguments, [key, {
                thumbnailWidth: width, maxBytes: 2 * 1024 * 1024, timeoutMs: 5000
            }]);
        }
        for (const [width, headers] of [[37, {}], ['320&thumb=640', {}], [640, { Range: 'bytes=0-8' }]]) {
            const before = get.mock.callCount();
            assert.equal(await (await request(width, { headers })).text(), 'original');
            assert.equal(get.mock.callCount(), before + 1);
            assert.deepEqual(get.mock.calls.at(-1).arguments, [key, { range: headers.Range || '', stream: true }]);
        }
        broken = true;
        const fallback = await request(640);
        assert.equal(fallback.headers.get('cache-control'), 'private, no-store');
        assert.equal(fallback.headers.get('location'), null);
        assert.equal(await fallback.text(), 'original');
        broken = false;
        db.prepare("UPDATE articles SET status='draft' WHERE slug=?").run(id);
        await denied();
    }
});

test('private preview work coalesces only in flight, has bounded concurrency and fails closed on invalid output', async () => {
    const { proxiedPreview } = require('../backend/services/image-previews');
    const webp = fs.readFileSync(path.join(__dirname, '../src/frontend/assets/sakura/yachiyo-lake.webp'));
    const asset = { id: 'revocable', storage_key: 'key', mime_type: 'image/jpeg' };
    let calls = 0;
    let resolve;
    const deferred = new Promise(done => { resolve = done; });
    const storage = { getObject() { calls++; return deferred; } };
    assert.equal(proxiedPreview(asset, 88, storage), null);
    assert.equal(proxiedPreview({ ...asset, mime_type: 'image/gif' }, 320, storage), null);
    const work = Array.from({ length: 10 }, (_, i) => proxiedPreview({ ...asset, id: i }, 320, storage));
    assert.equal(proxiedPreview({ ...asset, id: 0 }, 320, storage), work[0]);
    assert.equal(proxiedPreview(asset, 320, storage), null);
    resolve({ status: 200, buffer: webp });
    for (const result of await Promise.all(work)) assert.equal(result, webp);
    assert.equal(calls, 10);
    assert.equal(await proxiedPreview({ ...asset, id: 0 }, 320, storage), webp);
    assert.equal(calls, 11);
    const oversized = Buffer.concat([webp, Buffer.alloc(2 * 1024 * 1024)]);
    oversized.writeUInt32LE(oversized.length - 8, 4);
    for (const buffer of [null, Buffer.from('<html>not an image</html>'), webp.subarray(0, 68), oversized]) {
        assert.equal(await proxiedPreview(asset, 320, { getObject: () => ({ status: 200, buffer }) }), null);
    }
    assert.equal(await proxiedPreview(asset, 320, { getObject: () => ({ status: 206, buffer: webp }) }), null);
});
