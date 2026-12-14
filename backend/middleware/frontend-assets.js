const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { brotliCompress, gzip, constants } = require('node:zlib');

const VARIANTS = { br: '.br', gzip: '.gz' };
const STATIC_TTL = 'public, max-age=31536000, immutable';

function negotiate(req, res, supported) {
    res.vary('Accept-Encoding');
    if (!req.get('Accept-Encoding') || req.get('Range')) return 'identity';
    return req.acceptsEncodings(...supported, 'identity');
}

function frontendAssets(root, setHeaders) {
    const serveOriginal = express.static(root, { setHeaders });
    const assets = path.join(root, 'assets');
    const files = new Set(fs.existsSync(assets) ? fs.readdirSync(assets) : []);
    return function serveBundle(req, res, next) {
        // Never ask the filesystem to resolve API URLs, including live nonces.
        if (req.path === '/api' || req.path.startsWith('/api/')) return next();
        const match = /^\/assets\/([\w.-]+-[\w-]{8,}\.(js|css))$/.exec(req.path);
        if (!match || (req.method !== 'GET' && req.method !== 'HEAD') || !files.has(match[1])) {
            return serveOriginal(req, res, next);
        }

        const [, file, type] = match;
        const supported = Object.keys(VARIANTS).filter(encoding => files.has(file + VARIANTS[encoding]));
        const encoding = negotiate(req, res, supported);
        if (!encoding) return res.sendStatus(406);
        if (encoding === 'identity') return serveOriginal(req, res, next);
        return res.sendFile(file + VARIANTS[encoding], {
            root: assets, acceptRanges: false, cacheControl: false,
            headers: {
                'Content-Type': type === 'css' ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8',
                'Content-Encoding': encoding,
                'Cache-Control': STATIC_TTL
            }
        }, error => {
            if (!error) return;
            // Allow rolling upgrades where a compressed sibling was just pruned.
            if (error.status === 404 && !res.headersSent) return serveOriginal(req, res, next);
            next(error);
        });
    };
}

const brotli = promisify(brotliCompress);
const encoders = {
    br: data => brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }),
    gzip: promisify(gzip)
};

// These two public files live outside the Vite build. Keep the originals,
// model binaries and textures byte-for-byte intact. Only four entries can
// be retained, independent of the query string, cookies or caller.
function roomRuntimeAssets(root) {
    const physics = 'tsukimi-yachiyo/tsukimi-yachiyo.physics3.json';
    const files = new Map([
        ['/lib/live2dcubismcore-v5.min.js', path.join(root, 'lib/live2dcubismcore-v5.min.js')],
        ...['models', 'models-v3', 'models-v4'].map(alias => ['/' + alias + '/' + physics, path.join(root, 'models', physics)])
    ]);
    const cache = new Map();
    return async function serveRoomRuntime(req, res, next) {
        const file = files.get(req.path);
        if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const encoding = negotiate(req, res, Object.keys(encoders));
        if (!encoding) return res.sendStatus(406);
        if (encoding === 'identity') return next();
        const key = file + ':' + encoding;
        let entry;
        try {
            const stat = await fs.promises.stat(file);
            if (!stat.isFile() || stat.size > 1024 * 1024) return next();
            const version = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
            entry = cache.get(key);
            if (entry?.version !== version) {
                entry = { version, data: fs.promises.readFile(file).then(encoders[encoding]) };
                cache.set(key, entry);
            }
            const data = await entry.data;
            if (data.length >= stat.size) return next();
            res.set({
                'Cache-Control': 'public, max-age=0, must-revalidate',
                'Last-Modified': stat.mtime.toUTCString(),
                'Content-Encoding': encoding
            });
            return res.type(path.extname(file)).send(data);
        } catch (error) {
            if (entry && cache.get(key) === entry) cache.delete(key);
            if (res.headersSent) return next(error);
            res.removeHeader('Content-Encoding');
            return next();
        }
    };
}

module.exports = { frontendAssets, roomRuntimeAssets };
