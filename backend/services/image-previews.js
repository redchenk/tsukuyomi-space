const fs = require('node:fs');
const { promisify } = require('node:util');
const read = promisify(fs.read);

const WIDTHS = new Set(['320', '640', '960', '1200']);
const INPUT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;
const CACHE_BYTES = 12 * 1024 * 1024;
const MAX_JOBS = 16;
const MAX_RUNNING = 2;
const cache = new Map();
const inFlight = new Map();
const queue = [];
let bytes = 0;
let running = 0;
let sharp;

function previewWidth(req, asset) {
    return asset.metadata?.visibility === 'public' ? authorizedWidth(req, asset) : 0;
}

// Only for use after canAccessAsset has checked this request. This helper
// never grants public access or creates a transferable storage URL.
function authorizedWidth(req, asset) {
    const width = req.query.thumb;
    if (!WIDTHS.has(width) || req.headers.range) return 0;
    if (!INPUT_TYPES.has(String(asset.mime_type || '').toLowerCase())) return 0;
    return Number(width);
}

function schedule() {
    while (running < MAX_RUNNING && queue.length) {
        const { task, resolve } = queue.shift();
        running++;
        task().catch(() => null).then(result => {
            running--;
            resolve(result);
            schedule();
        });
    }
}

// Only consume a previously authorized, O_NOFOLLOW descriptor. Never reopen
// a user-supplied path, follow an external URL, or decode vector documents.
async function resize(fd, size, width) {
    if (sharp === undefined) {
        try { sharp = require('sharp'); } catch { sharp = null; }
    }
    if (!sharp) return null;
    const input = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
        const { bytesRead } = await read(fd, input, offset, size - offset, offset);
        if (!bytesRead) return null;
        offset += bytesRead;
    }
    const jpeg = input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
    const png = input.readUInt32BE(0) === 0x89504e47 && input.readUInt32BE(4) === 0x0d0a1a0a;
    const webp = input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
    if (!jpeg && !png && !webp) return null;
    const pipeline = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
    const info = await pipeline.metadata();
    if (info.pages > 1 || !info.width || info.width <= width) return null;
    const output = await pipeline.rotate().resize({
        width, height: width * 2, fit: 'inside', withoutEnlargement: true
    }).webp({ quality: 82, effort: 3 }).timeout({ seconds: 4 }).toBuffer();
    return output.length < size ? output : null;
}

function remember(key, result) {
    for (const [oldKey, old] of cache) {
        if (cache.size < 128 && bytes + (result?.length || 0) <= CACHE_BYTES) break;
        bytes -= old?.length || 0;
        cache.delete(oldKey);
    }
    bytes += result?.length || 0;
    cache.set(key, result);
    return result;
}

// The caller owns fd until this resolves. Explicit byte positions leave the
// descriptor at offset zero for the original-file fallback, even after errors.
function localPreview(fd, stat, width, cacheable = true) {
    if (!WIDTHS.has(String(width)) || stat.size < 4096 || stat.size > MAX_BYTES) return null;
    const key = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, width, cacheable].join(':');
    if (cache.has(key)) return cache.get(key);
    if (inFlight.has(key)) return inFlight.get(key);
    if (inFlight.size >= MAX_JOBS) return null;
    const request = new Promise(resolve => {
        queue.push({ task: () => resize(fd, stat.size, width), resolve });
        schedule();
    }).then(result => cacheable ? remember(key, result) : result).finally(() => inFlight.delete(key));
    inFlight.set(key, request);
    return request;
}

function publicPreview(asset, width, settings) {
    if (asset.metadata?.visibility !== 'public' || asset.metadata?.storage !== 'oss'
        || !WIDTHS.has(String(width)) || !INPUT_TYPES.has(String(asset.mime_type || '').split(';')[0].trim().toLowerCase())) return '';
    if (process.env.OSS_IMAGE_RESIZE === 'false') return '';
    // Custom CDNs may discard x-oss-process. Use the storage origin for
    // transformed images only. Original and download addresses stay intact.
    const url = require('./object-storage').aliyunV1SignatureUrl(asset.storage_key, {
        settings, thumbnailWidth: width, webpPreview: true
    });
    return url && /^https:\/\/[^/]+\.aliyuncs\.com\//i.test(url) ? url : '';
}

// Share work only while a request is running. In particular, recheck
// permission even for the second caller and retain no private thumbnail.
const transfers = new Map();
function proxiedPreview(asset, width, storage) {
    if (process.env.OSS_IMAGE_RESIZE === 'false' || !WIDTHS.has(String(width)) ||
        !INPUT_TYPES.has(String(asset.mime_type || '').toLowerCase()) || !asset.storage_key) return null;
    const key = JSON.stringify([asset.id, asset.storage_key, asset.updated_at, width]);
    if (transfers.has(key)) return transfers.get(key);
    if (transfers.size >= 10) return null;
    const maxBytes = 2 * 1024 * 1024;
    const work = Promise.resolve().then(() => storage.getObject(asset.storage_key, {
        thumbnailWidth: width, maxBytes, timeoutMs: 5000
    })).then(object => {
        const body = object?.buffer;
        if (object?.status !== 200 || !Buffer.isBuffer(body) || body.length < 20 || body.length > maxBytes
            || body.toString('latin1', 0, 4) !== 'RIFF' || body.readUInt32LE(4) + 8 !== body.length
            || body.toString('latin1', 8, 12) !== 'WEBP'
            || !['VP8 ', 'VP8L', 'VP8X'].includes(body.toString('latin1', 12, 16))) return null;
        return body;
    }).catch(() => null).finally(() => transfers.delete(key));
    transfers.set(key, work);
    return work;
}

module.exports = { previewWidth, localPreview, publicPreview, authorizedWidth, proxiedPreview };
