// Additional control: serve both versions' built JS and CSS with the same
// Brotli settings. The browser must still download each response over HTTP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { inspect } = require('./assets.cjs');

const host = '127.0.0.1';
const ports = { before: 4187, after: 4193 };

async function prepare(root) {
    const { precompressAssets } = await import('../precompress.mjs');
    const { entries } = inspect(root, { baseline: true });
    const bundle = entries.map(({ file }) => ({
        fileName: 'assets/' + file, type: 'asset', source: fs.readFileSync(path.join(root, 'assets', file))
    }));
    const variants = new Map();
    const emitFile = ({ fileName, source }) => variants.set(fileName, source);
    await precompressAssets().generateBundle.handler.call({ emitFile }, {}, bundle);
    const files = new Map();
    const totals = { br: 0, gz: 0, initialBr: 0, initialGz: 0 };
    for (const [i, { fileName, source }] of bundle.entries()) {
        const br = variants.get(fileName + '.br'), gz = variants.get(fileName + '.gz');
        if (br) assert.ok(zlib.brotliDecompressSync(br).equals(source));
        if (gz) assert.ok(zlib.gunzipSync(gz).equals(source));
        totals.br += (br || source).length;
        totals.gz += (gz || source).length;
        if (entries[i].initial) {
            totals.initialBr += (br || source).length;
            totals.initialGz += (gz || source).length;
        }
        files.set('/' + fileName, { data: br || source, compressed: Boolean(br), size: source.length });
    }
    return { files, totals };
}

// Only the two disposable loopback fixtures are upstreams. All other content,
// including HTML, pictures and the API, keeps its original response body.
function listener(files, version) {
    const port = ports[version];
    assert.ok(Number.isInteger(port));
    return http.createServer((req, res) => {
        if (req.headers.host !== host + ':' + req.socket.localPort || !/^\/(?!\/)/.test(req.url)) {
            res.writeHead(400).end();
            return;
        }
        const resource = req.url.split('?')[0];
        const file = files.get(resource);
        if (file && req.method === 'GET' && !req.headers.range && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
            if (file.compressed) res.setHeader('Content-Encoding', 'br');
            res.writeHead(200, {
                'Content-Type': resource.endsWith('.css') ? 'text/css' : 'application/javascript',
                'Content-Length': file.data.length,
                'Cache-Control': 'no-store', Vary: 'Accept-Encoding'
            });
            res.end(file.data);
            return;
        }
        const upstream = http.request({ host, port, path: req.url, method: req.method, headers: req.headers }, response => {
            res.writeHead(response.statusCode, response.headers);
            response.on('error', () => res.destroy());
            response.pipe(res);
        });
        upstream.on('error', () => {
            if (!res.headersSent) res.writeHead(502);
            res.end();
        });
        res.on('close', () => upstream.destroy());
        req.pipe(upstream);
    });
}

function checkTransfers(samples, files) {
    let verified = 0;
    for (const { resources } of samples) {
        let compressed = 0;
        for (const { name, bytes, decoded } of resources) {
            const file = files.get(name);
            if (!file) continue;
            assert.equal(bytes, file.data.length, 'Unexpected encoded size for ' + name);
            assert.equal(decoded, file.size, 'Unexpected decoded size for ' + name);
            if (file.compressed) compressed++;
        }
        assert.ok(compressed > 0, 'Missing compressed resources');
        verified += compressed;
    }
    return verified;
}

async function run() {
    const [oldProject, dir] = process.argv.slice(2);
    if (!oldProject || !dir) throw new Error('Usage: node scripts/performance/encoded-mobile.cjs baseline-directory output-directory');
    fs.mkdirSync(dir, { recursive: true });
    for (const version of Object.keys(ports)) {
        const root = path.resolve(version === 'before' ? oldProject : '.', 'dist/frontend');
        const { files, totals } = await prepare(root);
        const html = await fetch('http://' + host + ':' + ports[version] + '/', { redirect: 'error' });
        const document = await html.text();
        const scripts = [...document.matchAll(/src="(\/assets\/[^"]+\.js)"/g)];
        assert.ok(html.ok && scripts.length && scripts.every(match => files.has(match[1])), 'Check preview build for ' + version);
        const server = listener(files, version).listen(0, host);
        try {
            await once(server, 'listening');
            const output = path.resolve(dir, version + '-encoded.json');
            const url = 'http://' + host + ':' + server.address().port;
            const child = spawn(process.execPath, [path.join(__dirname, 'browser.cjs'), output], {
                env: { ...process.env, PERF_URL: url, PERF_PROFILE: 'mobile4g', PERF_RUNS: '3' }, stdio: 'inherit'
            });
            const [code] = await once(child, 'exit');
            assert.equal(code, 0, 'Browser control failed for ' + version);
            const data = JSON.parse(fs.readFileSync(output, 'utf8'));
            const transfers = checkTransfers(data.samples, files);
            data.encoding = { ...totals, transfers };
            fs.writeFileSync(output, JSON.stringify(data, null, 2));
            console.log(version, data.encoding);
        } finally {
            server.close();
            server.closeAllConnections();
        }
    }
}

if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { prepare, checkTransfers };
