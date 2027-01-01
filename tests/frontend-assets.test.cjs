const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { once } = require('node:events');
const express = require('express');
const { frontendAssets, roomRuntimeAssets } = require('../backend/middleware/frontend-assets');

test('hashed bundles negotiate immutable gzip, Brotli and original bytes while APIs stay private', async t => {
    const { precompressAssets } = await import('../scripts/precompress.mjs');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-test-'));
    const file = 'assets/app-8bCd96_f.css';
    const source = '.ts-app { color: var(--text); }\n'.repeat(200);
    fs.mkdirSync(path.join(root, 'assets'));
    fs.writeFileSync(path.join(root, file), source);
    fs.mkdirSync(path.join(root, 'api'));
    fs.writeFileSync(path.join(root, 'api/test'), 'unreachable');
    const generated = [];
    await precompressAssets().generateBundle.handler.call({
        emitFile(asset) {
            generated.push(asset.fileName);
            fs.writeFileSync(path.join(root, asset.fileName), asset.source);
        }
    }, {}, [
        { type: 'asset', source, fileName: file },
        { type: 'asset', source, fileName: 'index.html' },
        { type: 'asset', source, fileName: 'assets/plain.css' },
        { type: 'chunk', code: 'export default 1', fileName: 'assets/small-12345678.js' }
    ]);
    assert.deepEqual(generated.sort(), [file + '.br', file + '.gz']);
    assert.equal(fs.readFileSync(path.join(root, file + '.gz'))[9], 3, 'gzip header matches Linux builds');
    const app = express();
    app.use(frontendAssets(root, res => res.set('Cache-Control', 'public, max-age=31536000, immutable')));
    app.get('/api/test', (req, res) => res.set('Cache-Control', 'no-store').send('API'));
    const server = app.listen(0, '127.0.0.1');
    t.after(() => {
        server.close();
        fs.rmSync(root, { recursive: true, force: true });
    });
    await once(server, 'listening');
    const get = requestAsset(server, file);
    for (const [offer, encoding, decode] of [
        ['br, gzip', 'br', zlib.brotliDecompressSync],
        ['br;q=0.3, gzip', 'gzip', zlib.gunzipSync],
        ['gzip;q=0, br;q=0', undefined, x => x],
        ['identity', undefined, x => x]
    ]) {
        const res = await get({ 'Accept-Encoding': offer });
        assert.equal(res.statusCode, 200);
        assert.match(res.headers.vary, /Accept-Encoding/);
        assert.match(res.headers['content-type'], /^text\/css/);
        assert.match(res.headers['cache-control'], /immutable/);
        assert.equal(res.headers['content-encoding'], encoding);
        assert.equal(decode(res.data).toString(), source);
        const cached = await get({ 'Accept-Encoding': offer, 'If-None-Match': res.headers.etag });
        assert.equal(cached.statusCode, 304);
    }
    assert.equal((await get({})).data.toString(), source);
    assert.equal((await get({ 'Accept-Encoding': '*;q=0,identity;q=0' })).statusCode, 406);
    const head = await get({ 'Accept-Encoding': 'gzip' }, 'HEAD');
    assert.equal(head.data.length, 0);
    assert.equal(head.headers['content-encoding'], 'gzip');
    const range = await get({ 'Accept-Encoding': 'gzip', Range: 'bytes=0-3' });
    assert.equal(range.statusCode, 206);
    assert.equal(range.data.toString(), source.slice(0, 4));
    fs.unlinkSync(path.join(root, file + '.br'));
    const fallback = await get({ 'Accept-Encoding': 'br' });
    assert.equal(fallback.data.toString(), source);
    assert.equal(fallback.headers['content-encoding'], undefined);
    const api = await get({ 'Accept-Encoding': 'br' }, 'GET', 'api/test');
    assert.equal(api.data.toString(), 'API');
    assert.equal(api.headers['cache-control'], 'no-store');
});

function requestAsset(server, defaultFile) {
    return (headers, method = 'GET', file = defaultFile) => new Promise((resolve, reject) => {
        http.request({ host: '127.0.0.1', port: server.address().port, method, path: '/' + file, headers }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({ statusCode: res.statusCode, data: Buffer.concat(chunks), headers: res.headers }));
        }).on('error', reject).end();
    });
}

test('only fixed Room runtime paths compress, track changes and preserve original range responses', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'room-runtime-'));
    const directory = 'tsukimi-yachiyo';
    const file = 'models/' + directory + '/tsukimi-yachiyo.physics3.json';
    const core = 'lib/live2dcubismcore-v5.min.js';
    const source = JSON.stringify({ data: 'spring '.repeat(400) });
    for (const name of [file, core, 'lib/other.js']) {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
        fs.writeFileSync(path.join(root, name), source);
    }
    const app = express();
    app.use(roomRuntimeAssets(root));
    app.use(express.static(root));
    const server = app.listen(0, '127.0.0.1');
    t.after(() => {
        server.close();
        fs.rmSync(root, { recursive: true, force: true });
    });
    await once(server, 'listening');
    const get = requestAsset(server, file);
    const br = { 'Accept-Encoding': 'br' };
    const compressed = await Promise.all([file, file.replace('models/', 'models-v3/'), file.replace('models/', 'models-v4/')]
        .map(url => get(br, 'GET', url + '?v=2')));
    for (const res of compressed) {
        assert.equal(res.headers['content-encoding'], 'br');
        assert.match(res.headers['content-type'], /json/);
        assert.match(res.headers.vary, /Accept-Encoding/);
        assert.equal(zlib.brotliDecompressSync(res.data).toString(), source);
    }
    const previous = { ...br, 'If-None-Match': compressed[0].headers.etag };
    assert.equal((await get(previous)).statusCode, 304);
    const next = JSON.stringify({ physics: 'winter '.repeat(800) });
    fs.writeFileSync(path.join(root, file), next);
    assert.equal(zlib.brotliDecompressSync((await get(previous)).data).toString(), next);
    const script = await get({ 'Accept-Encoding': 'gzip' }, 'GET', core);
    assert.equal(zlib.gunzipSync(script.data).toString(), source);
    assert.match(script.headers['content-type'], /javascript/);
    assert.equal((await get(br, 'HEAD')).data.length, 0);
    assert.equal((await get({ ...br, Range: 'bytes=0-3' })).data.toString(), next.slice(0, 4));
    assert.equal((await get(br, 'GET', 'lib/other.js')).data.toString(), source);
    fs.unlinkSync(path.join(root, file));
    assert.equal((await get(br)).statusCode, 404);
});
