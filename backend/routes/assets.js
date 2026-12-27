const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('../config');
const {
    authenticateToken,
    authenticateAdminToken,
    optionalAuth,
    requireAdmin,
    requireSuperAdmin
} = require('../middleware/auth');
const assetRepository = require('../repositories/asset-repository');
const articleMedia = require('../services/article-media');
const { previewWidth, localPreview, publicPreview, authorizedWidth, proxiedPreview } = require('../services/image-previews');
const objectStorage = require('../services/object-storage');
const responseCache = require('../services/response-cache');
const userGrowth = require('../services/user-growth');
const { reviewMessageContent } = require('../services/message-moderation');
const { setGalleryLike } = require('../services/gallery-likes');
const uploads = require('../services/asset-uploads');
const { validateUploadSizeForOwner } = require('../services/attachment-policy');
const { createRateLimiter } = require('../middleware/security');
const { setPublicReadCache } = require('../services/public-cache');
const { attachmentDisposition, cleanMime, MAX_USER_UPLOAD_BYTES } = require('../services/file-security');
const { parsePositiveInt } = require('../validators');

const router = express.Router();
const MAX_LEGACY_UPLOAD_BYTES = 20 * 1024 * 1024;

const MIME_BY_EXT = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    m4v: 'video/mp4',
    mkv: 'video/x-matroska',
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    zip: 'application/zip',
    json: 'application/json'
};
const SKIP_SCAN_KEYS = /(^|\/)(?:\.|__MACOSX)|\/$/;
const ASSET_URL_TTL_SECONDS = 30 * 60;
const BROWSER_PREVIEW_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/flac',
    'audio/wav',
    'audio/ogg',
    'audio/mp4'
]);

function ok(res, data = null, message = '操作成功') {
    res.json({ success: true, message, data });
}

function fail(res, status, message) {
    res.status(status).json({ success: false, message });
}

function clearPublicGalleryCache() {
    responseCache.delPrefix('public:gallery');
    responseCache.delPrefix('seo:');
    responseCache.delPrefix('public:plaza-messages');
    responseCache.delPrefix('public:site-feed');
}

function recordGalleryGrowth(userId, assetId) {
    try {
        return userGrowth.recordDailyActivity(userId, 'gallery_upload', assetId);
    } catch (error) {
        console.error('Record gallery growth failed:', error);
        return null;
    }
}

function signAssetAccess(assetId, expiresAt) {
    return crypto
        .createHmac('sha256', config.jwtSecret)
        .update(`${assetId}.${expiresAt}`)
        .digest('base64url');
}

function signedAssetUrl(assetId) {
    const expiresAt = Math.floor(Date.now() / 1000) + ASSET_URL_TTL_SECONDS;
    const signature = signAssetAccess(assetId, expiresAt);
    return `/api/assets/proxy/${encodeURIComponent(assetId)}?expires=${expiresAt}&signature=${encodeURIComponent(signature)}`;
}

function durableAssetUrl(assetId) {
    return `/api/assets/proxy/${encodeURIComponent(assetId)}`;
}

function currentOssPublicUrl(asset, settings) {
    if (!asset?.storage_key) return asset?.url || '';
    return objectStorage.publicUrlForKey(asset.storage_key, settings) || asset.url || '';
}

function hasValidAssetSignature(assetId, query = {}) {
    const expiresAt = Number(query.expires);
    const signature = String(query.signature || '');
    if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000) || !signature) return false;
    const expected = signAssetAccess(assetId, Math.floor(expiresAt));
    const expectedBuffer = Buffer.from(expected);
    const signatureBuffer = Buffer.from(signature);
    return expectedBuffer.length === signatureBuffer.length && crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
}

function hasOriginImageFallback(asset) {
    return asset.asset_type === 'gallery-image' && asset.metadata?.storage === 'oss'
        && asset.metadata?.visibility === 'public' && isBrowserPreviewMedia(asset)
        && cleanMime(asset.mime_type).startsWith('image/');
}

function normalizeGallery(signUrl = false) {
    let settings;
    return asset => {
        if (asset.metadata?.storage === 'oss') settings ??= objectStorage.getSettings();
        return normalizeAsset(asset, { signUrl, settings });
    };
}

function normalizeAsset(row, { signUrl = false, settings } = {}) {
    if (!row) return row;
    const asset = {
        ...row,
        metadata: typeof row.metadata === 'string' ? safeJson(row.metadata) : (row.metadata || {})
    };
    if (asset.metadata?.storage === 'oss') {
        settings ??= objectStorage.getSettings();
        asset.url = currentOssPublicUrl(asset, settings);
        asset.markdown_url = durableAssetUrl(asset.id);
        asset.access_url = signUrl ? signedAssetUrl(asset.id) : durableAssetUrl(asset.id);
        asset.display_url = asset.access_url;
        asset.preview_url = isBrowserPreviewMedia(asset)
            ? objectStorage.aliyunV1SignatureUrl(asset.storage_key, {
                expiresSeconds: 6 * 60 * 60,
                preferPublicBase: true, settings
            }) || asset.access_url
            : asset.access_url;
        const preview = publicPreview(asset, 640, settings);
        if (preview) {
            asset.thumbnail_url = preview;
            asset.thumbnail_small_url = publicPreview(asset, 320, settings);
            asset.thumbnail_large_url = publicPreview(asset, 960, settings);
        }
        if (hasOriginImageFallback(asset)) asset.fallback_url = `/api/assets/gallery-fallback/${encodeURIComponent(asset.id)}`;
    } else {
        asset.markdown_url = durableAssetUrl(asset.id);
        asset.access_url = signUrl ? signedAssetUrl(asset.id) : durableAssetUrl(asset.id);
        asset.display_url = asset.access_url;
        asset.preview_url = asset.access_url;
        // Public gallery thumbnails can be reused across sessions. The proxy
        // still checks current visibility, and private signed URLs stay intact.
        if (asset.metadata.visibility === 'public' && asset.metadata.collection === 'gallery' &&
            isBrowserPreviewMedia(asset) && cleanMime(asset.mime_type).startsWith('image/')) {
            asset.thumbnail_url = durableAssetUrl(asset.id) + '?thumb=640';
        }
    }
    return asset;
}

function isAdminUser(user) {
    return user?.role === 'admin' || user?.role === 'super_admin' || user?.scope === 'admin';
}

// An owned attachment may only be readable through a signed URL, the
// current account, or an active reference (e.g. a revocable room share).
// Old uploads did not set visibility. Never turn those checks into a cached
// public response or a long-lived URL that bypasses a subsequent revocation.
function hasPublicVisibility(asset) {
    const visibility = asset.metadata?.visibility;
    return visibility === 'public' || (!asset.owner_id && visibility !== 'private');
}

function assetCacheControl(asset, maxAge = 300) {
    return hasPublicVisibility(asset) ? `public, max-age=${maxAge}` : 'private, no-store';
}

function canAccessAsset(req, asset) {
    const isOwner = Boolean(asset.owner_id && asset.owner_id === req.user?.id);
    return hasValidAssetSignature(asset.id, req.query)
        || isAdminUser(req.user)
        || isOwner
        || hasPublicVisibility(asset)
        || assetRepository.isAssetPubliclyReferenced(asset.id);
}

function rejectAssetAccess(req, res) {
    res.set('Cache-Control', 'private, no-store');
    return fail(res, req.user ? 403 : 401, '无权访问附件');
}

function inferMimeType(objectKey, provided = '') {
    const clean = cleanMime(provided);
    if (clean) return clean.slice(0, 120);
    const ext = String(objectKey || '').split('?')[0].split('.').pop()?.toLowerCase() || '';
    return MIME_BY_EXT[ext] || 'application/octet-stream';
}

function inferAssetType(mimeType, objectKey, provided = '') {
    const clean = String(provided || '').trim().toLowerCase();
    if (clean && clean !== 'auto') return clean.slice(0, 60);
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('audio/')) return 'audio';
    if (/(\.moc3|\.model3\.json|\.motion3\.json|\.atlas)$/i.test(objectKey)) return 'live2d';
    if (/^(application\/pdf|text\/)/.test(mimeType)) return 'document';
    return 'file';
}

function parsePositiveSize(value) {
    const size = Number(value);
    return Number.isFinite(size) && size > 0 ? Math.round(size) : 0;
}

function parseDataUrl(value = '') {
    if (typeof value !== 'string' || value.length > Math.ceil(MAX_LEGACY_UPLOAD_BYTES * 4 / 3) + 1024) {
        const error = new Error('文件不能超过 20MB');
        error.status = 413;
        throw error;
    }
    const match = value.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    const encoded = match[2].replace(/\s/g, '');
    if (!encoded || encoded.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return null;
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    if (Math.floor(encoded.length * 3 / 4) - padding > MAX_LEGACY_UPLOAD_BYTES) {
        const error = new Error('文件不能超过 20MB');
        error.status = 413;
        throw error;
    }
    const buffer = Buffer.from(encoded, 'base64');
    if (buffer.length > MAX_LEGACY_UPLOAD_BYTES) {
        const error = new Error('文件不能超过 20MB');
        error.status = 413;
        throw error;
    }
    return {
        mimeType: cleanMime(match[1]),
        buffer
    };
}

function createOssAssetRecord({ objectKey, title = '', assetType = 'auto', mimeType = '', size = 0, visibility = 'public', description = '', etag = '', lastModified = '', ownerId }) {
    const storageKey = objectStorage.normalizeObjectKey(objectKey);
    if (!storageKey || storageKey.startsWith('ops-archive/')) return null;
    const url = objectStorage.publicUrlForKey(storageKey);
    if (!url) return null;
    const normalizedMimeType = inferMimeType(storageKey, mimeType);
    const normalizedAssetType = inferAssetType(normalizedMimeType, storageKey, assetType);
    const displayName = String(title || storageKey.split('/').pop() || storageKey).trim().slice(0, 180);
    const publicAsset = visibility !== 'private';
    return assetRepository.createAsset({
        id: crypto.randomUUID(),
        articleId: null,
        ownerId: publicAsset ? null : ownerId,
        assetType: normalizedAssetType,
        mimeType: normalizedMimeType,
        url,
        storageKey,
        metadata: {
            title: displayName,
            fileName: displayName,
            description: String(description || '').trim().slice(0, 500),
            size: parsePositiveSize(size),
            storage: 'oss',
            source: 'oss_import',
            visibility: publicAsset ? 'public' : 'private',
            mirror: 'oss_only',
            etag,
            lastModified
        }
    });
}

function privateAssetOwnerId(user, visibility) {
    if (visibility !== 'private') return null;
    return user?.scope === 'admin' ? user.siteUserId : user?.id;
}

function safeJson(value) {
    try {
        return value ? JSON.parse(value) : {};
    } catch (_) {
        return {};
    }
}

function canDeleteLocal(storageKey) {
    const key = String(storageKey || '').replace(/\\/g, '/');
    return key.startsWith('assets/uploads/');
}

function resolveLocalUpload(storageKey) {
    if (!canDeleteLocal(storageKey)) return '';
    const root = path.resolve(config.projectRoot, 'assets', 'uploads');
    const target = path.resolve(config.projectRoot, storageKey);
    const relative = path.relative(root, target);
    if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) return '';
    return target;
}

function deleteLocalFile(storageKey) {
    const target = resolveLocalUpload(storageKey);
    if (!target || !fs.existsSync(target)) return;
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) return;
    fs.unlinkSync(target);
}

function assetFileName(asset, metadata = {}) {
    return metadata.fileName || metadata.title || `${asset.id}.${String(asset.mime_type || '').split('/').pop() || 'bin'}`;
}

function setAttachmentHeaders(res, asset, metadata = {}, { inline = false } = {}) {
    res.setHeader('Content-Type', cleanMime(asset.mime_type) || 'application/octet-stream');
    const disposition = attachmentDisposition(assetFileName(asset, metadata));
    res.setHeader('Content-Disposition', inline ? disposition.replace(/^attachment/, 'inline') : disposition);
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

function isBrowserPreviewMedia(asset) {
    return BROWSER_PREVIEW_MIME_TYPES.has(cleanMime(asset?.mime_type));
}

// Only one byte range is supported. An unsupported unit or multipart header
// falls back to the complete file. A valid but unsatisfiable range gets 416.
function singleByteRange(header, size) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(header || '');
    if (!match || (!match[1] && !match[2])) return null;
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    return { start, end };
}

async function streamLocalAsset(req, res, asset, metadata = {}) {
    const target = resolveLocalUpload(asset.storage_key);
    if (!target) return fail(res, 404, 'Attachment not found');
    let file;
    try {
        file = await fs.promises.open(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    } catch {
        return fail(res, 404, 'Attachment not found');
    }
    try {
        const stat = await file.stat();
        if (!stat.isFile()) return fail(res, 404, 'Attachment not found');
        if (res.destroyed) return;
        const width = authorizedWidth(req, asset);
        const preview = width ? await localPreview(file.fd, stat, width, asset.metadata?.visibility === 'public') : null;
        if (res.destroyed) return;
        res.setHeader('Cache-Control', assetCacheControl(asset));
        if (preview) {
            return res.set({
                'Content-Type': 'image/webp',
                'X-Content-Type-Options': 'nosniff'
            }).send(preview);
        }

        res.setHeader('Accept-Ranges', 'bytes');
        const range = singleByteRange(req.headers.range, stat.size);
        if (range && range.start > range.end) {
            return res.status(416).set('Content-Range', 'bytes */' + stat.size).end();
        }
        setAttachmentHeaders(res, asset, metadata, { inline: isBrowserPreviewMedia(asset) });
        if (range) {
            res.status(206).set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + stat.size);
        }
        res.setHeader('Content-Length', range ? range.end - range.start + 1 : stat.size);
        if (req.method === 'HEAD' || !stat.size) return res.end();
        // pipeline tears down the source on disconnect. The same descriptor
        // opened above is used for the thumbnail, fallback and range read.
        await pipeline(file.createReadStream(range || {}), res);
    } catch (error) {
        if (res.headersSent || res.destroyed) return;
        console.error('Read local attachment failed:', error.code || error.name);
        for (const name of ['Content-Type', 'Content-Length', 'Content-Range', 'Content-Disposition']) {
            res.removeHeader(name);
        }
        res.set('Cache-Control', 'private, no-store');
        return fail(res, 500, '附件读取失败');
    } finally {
        await file.close();
    }
}

async function streamOssAsset(req, res, asset, metadata, originFallback = false) {
    if (hasPublicVisibility(asset) && isBrowserPreviewMedia(asset) && !originFallback) {
        const width = previewWidth(req, asset);
        const settings = objectStorage.getSettings();
        const redirectUrl = (width && publicPreview(asset, width, settings)) || objectStorage.aliyunV1SignatureUrl(asset.storage_key, {
            settings,
            expiresSeconds: 6 * 60 * 60,
            preferPublicBase: true,
            thumbnailWidth: process.env.OSS_IMAGE_RESIZE === 'true' ? previewWidth(req, asset) : 0
        });
        if (redirectUrl) {
            res.setHeader('Cache-Control', assetCacheControl(asset, 60));
            return res.redirect(302, redirectUrl);
        }
    }
    // Older covers and author attachments may be visible only for the
    // lifetime of a published reference. Keep every read behind the same
    // authorization, including when the public gallery uses direct OSS links.
    if (!originFallback && asset.metadata?.visibility !== 'public') {
        const width = authorizedWidth(req, asset);
        if (width) {
            const preview = await proxiedPreview(asset, width, objectStorage);
            if (res.destroyed) return;
            if (preview) return res.set({
                'Cache-Control': 'private, no-store',
                'Content-Type': 'image/webp',
                'X-Content-Type-Options': 'nosniff'
            }).send(preview);
        }
    }
    const object = await objectStorage.getObject(asset.storage_key, { range: req.headers.range || '', stream: true });
    if (!object?.buffer && !object?.body) return fail(res, 404, '附件不存在');
    const streamedAsset = { ...asset, mime_type: asset.mime_type || object.contentType || 'application/octet-stream' };
    setAttachmentHeaders(res, streamedAsset, metadata, { inline: isBrowserPreviewMedia(streamedAsset) });
    if (object.contentLength) res.setHeader('Content-Length', object.contentLength);
    if (object.acceptRanges) res.setHeader('Accept-Ranges', object.acceptRanges);
    if (object.contentRange) res.setHeader('Content-Range', object.contentRange);
    if (object.etag) res.setHeader('ETag', object.etag);
    if (object.lastModified) res.setHeader('Last-Modified', object.lastModified);
    res.setHeader('Cache-Control', assetCacheControl(asset));
    res.status(object.status === 206 ? 206 : 200);
    if (!object.body) return res.send(object.buffer);
    const source = Readable.fromWeb(object.body);
    const stop = () => source.destroy();
    res.once('close', stop);
    let bytes = 0;
    // The recorded size comes from the saved file, not from the downloading user.
    // Large admin attachments must also download fully for their authorized readers.
    const maxBytes = Number.isSafeInteger(metadata.size) && metadata.size > 0
        ? Math.max(MAX_USER_UPLOAD_BYTES, metadata.size) : MAX_USER_UPLOAD_BYTES;
    const limit = new Transform({ transform(chunk, encoding, callback) {
        bytes += chunk.length;
        callback(bytes > maxBytes ? new Error('附件超过下载大小限制') : null, chunk);
    } });
    try { await pipeline(source, limit, res); }
    finally { res.off('close', stop); }
}

function uploadOperation(handler) {
    return async (req, res, next) => {
        req.uploadHandlerStarted = true;
        try { await handler(req, res); }
        catch (e) {
            if (res.headersSent || res.destroyed) return;
            if (!e.status) console.error('Resumable upload failed:', e.code || e.name);
            fail(res, e.status || 503, e.status ? e.message : '上传暂时失败，已接收的分块会保留，请重试');
        } finally { req.uploadFinished?.(); }
    };
}

router.get('/uploads', authenticateToken, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    ok(res, uploads.list(req.user.id));
});
router.post('/uploads', authenticateToken,
    createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20, keyPrefix: 'asset-upload-create', keyGenerator: req => req.user.id }),
    uploads.admit, uploadOperation(async (req, res) => {
        ok(res, uploads.publicState(uploads.create(req.user.id, req.body || {})), '上传已准备');
    }));
router.get('/uploads/:uploadId', authenticateToken, (req, res, next) => {
    try {
        const state = uploads.status(req.params.uploadId, req.user.id);
        if (state.completed) {
            const asset = assetRepository.findAssetForOwner(state.id, req.user.id);
            if (!asset) return fail(res, 410, '已完成的附件已被删除');
            state.asset = normalizeAsset(asset, { signUrl: true });
        }
        res.set('Cache-Control', 'private, no-store');
        ok(res, state);
    } catch (e) { fail(res, e.status || 500, e.message); }
});
router.put('/uploads/:uploadId/:part', authenticateToken, uploads.admit,
    express.raw({ type: 'application/octet-stream', limit: uploads.CHUNK_BYTES, inflate: false }),
    uploadOperation(async (req, res) => {
        ok(res, await uploads.append(req.params.uploadId, req.user.id, Number(req.params.part), req.body, req.get('X-Upload-SHA256')));
    }));
router.post('/uploads/:uploadId/complete', authenticateToken, uploads.admit, uploadOperation(async (req, res) => {
    const state = uploads.status(req.params.uploadId, req.user.id);
    if (!state.completed) validateUploadSizeForOwner(req.user.id, state.size);
    if (state.received !== state.size) return fail(res, 409, '还有未上传的分块，请继续上传');
    // The browser polls status; slow OSS transfers outlive proxy request timeouts.
    // Keep the admission slot until this operation finishes, even after HTTP 202.
    const operation = uploads.complete(req.params.uploadId, req.user.id);
    res.status(202);
    ok(res, { processing: true }, '正在保存附件');
    try { await operation; } catch (e) { console.error('Attachment finalize failed:', e.code || e.name); }
}));
router.delete('/uploads/:uploadId', authenticateToken, uploads.admit, uploadOperation(async (req, res) => {
    uploads.cancel(req.params.uploadId, req.user.id);
    ok(res);
}));

router.get('/', authenticateToken, (req, res) => {
    try {
        const page = parsePositiveInt(req.query.page, 1);
        const limit = Math.min(parsePositiveInt(req.query.limit, 60), 120);
        const offset = (page - 1) * limit;
        const type = String(req.query.type || '').trim();
        const search = String(req.query.search || '').trim().slice(0, 80);
        const excludeGallery = String(req.query.collection || '').trim().toLowerCase() === 'attachments';
        const requestedAll = req.query.scope === 'all';
        const requestedPublic = req.query.includePublic === 'true';
        if ((requestedAll || requestedPublic) && !isAdminUser(req.user)) {
            return fail(res, 403, '无权限访问全部附件');
        }
        const includeAll = requestedAll && isAdminUser(req.user);
        const includePublic = !includeAll && requestedPublic && isAdminUser(req.user);
        const options = { limit, offset, type, search, includePublic, includeAll, excludeGallery };
        const assets = assetRepository.listAssetsByOwner(req.user.id, options).map((asset) => normalizeAsset(asset, { signUrl: true }));
        const total = assetRepository.countAssetsByOwner(req.user.id, { type, search, includePublic, includeAll, excludeGallery });
        ok(res, {
            assets,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error('List assets failed:', error);
        fail(res, 500, '无法读取附件');
    }
});

router.get('/gallery/public', optionalAuth, (req, res) => {
    try {
        const limit = Math.min(parsePositiveInt(req.query.limit, 4), 24);
        const random = ['1', 'true', 'yes'].includes(String(req.query.random || '').trim().toLowerCase());
        const key = `public:gallery:preview:${random ? 'random' : 'latest'}:${limit}`;
        setPublicReadCache(res, { maxAge: random ? 5 : 20, stale: 30 });
        const read = () => {
            const assets = (random
                ? assetRepository.listRandomGalleryAssets({ limit, viewerId: req.user?.id || '' })
                : assetRepository.listGalleryAssets({ limit, offset: 0, viewerId: req.user?.id || '' }))
                .map(normalizeGallery());
            return { success: true, message: 'OK', data: { assets } };
        };
        res.json(req.user ? read() : responseCache.remember(key, random ? 5000 : 20000, read));
    } catch (error) {
        console.error('List public gallery assets failed:', error);
        fail(res, 500, '无法读取图库');
    }
});

router.get('/gallery', optionalAuth, (req, res) => {
    try {
        const page = parsePositiveInt(req.query.page, 1);
        const limit = Math.min(parsePositiveInt(req.query.limit, 48), 120);
        const offset = (page - 1) * limit;
        const search = req.query.tag && req.query.tag === req.query.search ? '' : String(req.query.search || '').trim().slice(0, 80);
        const category = ['illustration', 'scene', 'still', 'wallpaper', 'screenshot', 'character'].includes(req.query.category) ? req.query.category : '';
        const sort = req.query.sort === 'oldest' ? 'oldest' : 'latest';
        const requestedScope = String(req.query.scope || '').trim().toLowerCase();
        if (requestedScope === 'all' && !isAdminUser(req.user)) {
            return fail(res, 403, 'Forbidden');
        }
        if (['mine', 'saved'].includes(requestedScope) && !req.user?.id) {
            return fail(res, 401, '请先登录');
        }
        const management = requestedScope === 'mine' || requestedScope === 'all';
        const listing = management && ['listed', 'hidden'].includes(req.query.listing) ? req.query.listing : management ? 'all' : 'listed';
        const ownerId = requestedScope === 'mine' ? req.user.id : '';
        const savedBy = requestedScope === 'saved' ? req.user.id : '';
        const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().slice(0, 50) : '';
        const cacheablePublicList = !req.user && !requestedScope && !search && !tag;
        if (cacheablePublicList) setPublicReadCache(res, { maxAge: 15, stale: 30 });
        const payload = cacheablePublicList
            ? responseCache.remember(`public:gallery:list:${page}:${limit}:${category}:${sort}`, 15000, () => {
                const assets = assetRepository.listGalleryAssets({ limit, offset, search, ownerId, category, sort }).map(normalizeGallery());
                const total = assetRepository.countGalleryAssets({ search, ownerId, category, tag, savedBy, listing });
                return {
                    assets,
                    pagination: {
                        page,
                        limit,
                        total,
                        totalPages: Math.ceil(total / limit)
                    }
                };
            })
            : (() => {
                const assets = assetRepository.listGalleryAssets({ limit, offset, search, ownerId, category, tag, sort, savedBy, listing, viewerId: req.user?.id || '' }).map(normalizeGallery(Boolean(req.user)));
                const total = assetRepository.countGalleryAssets({ search, ownerId, category, tag, savedBy, listing });
                return {
                    assets,
                    pagination: {
                        page,
                        limit,
                        total,
                        totalPages: Math.ceil(total / limit)
                    }
                };
            })();
        ok(res, {
            assets: payload.assets,
            pagination: payload.pagination
        });
    } catch (error) {
        console.error('List gallery assets failed:', error);
        fail(res, 500, '无法读取图库');
    }
});

router.get('/gallery-likes', optionalAuth, (req, res) => {
    const input = req.query.ids;
    if (typeof input !== 'string' || input.length > 5000) return fail(res, 400, '图片参数无效');
    const ids = [...new Set(input.split(','))];
    if (!ids.length || ids.length > 24 || ids.some(id => !id || id.length > 200)) return fail(res, 400, '图片参数无效');
    try {
        setPublicReadCache(res);
        ok(res, assetRepository.galleryLikeStates(ids, req.user?.id || '', req.query.details === '1'));
    } catch (error) {
        console.error('Read gallery likes failed:', error);
        fail(res, 500, '无法读取点赞状态');
    }
});

router.use('/gallery', require('./gallery-comments').galleryRouter);

router.get('/gallery/:id', optionalAuth, (req, res) => {
    try {
        const asset = assetRepository.findGalleryAssetById(req.params.id, req.user?.id || '');
        if (!asset) return fail(res, 404, '图库图片不存在或未公开');
        setPublicReadCache(res);
        ok(res, normalizeAsset(asset));
    } catch (error) {
        console.error('Read gallery image failed:', error);
        fail(res, 500, '无法读取图库图片');
    }
});

const galleryLikeLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 60, keyPrefix: 'gallery-like', keyGenerator: req => req.user.id });
function updateGalleryLike(req, res) {
    try {
        const liking = req.method === 'POST';
        const result = setGalleryLike(req.params.id, req.user, liking);
        if (!result) return fail(res, 404, '图库图片不存在或未公开');
        clearPublicGalleryCache();
        ok(res, result, liking ? '已点赞' : '已取消点赞');
    } catch (error) {
        console.error('Update gallery like failed:', error);
        fail(res, 500, '点赞操作失败，请稍后重试');
    }
}
const listingLimit = createRateLimiter({ windowMs: 60000, max: 40, keyPrefix: 'gallery-listing', keyGenerator: req => req.user.id });
function artworkDetails(input) {
    if (typeof input?.title !== 'string' || typeof input.description !== 'string') return null;
    const title = input.title.trim();
    const description = input.description.trim();
    if (!title || /[\r\n]/.test(title) || Array.from(title).length > 60 || Array.from(description).length > 300) return null;
    const category = input.category ?? '';
    if (!['', 'auto', 'illustration', 'scene', 'still'].includes(category)) return null;
    // Captions have no moderation queue. A review-required caption must
    // be revised, never published as an unreviewed comment.
    if (reviewMessageContent(title + '\n' + description).status !== 'approved') return null;
    if (input.category === undefined) return { title, description };
    return { title, description, category: category === 'auto' ? '' : category };
}
router.post('/gallery/:id/details', authenticateToken, listingLimit, (req, res) => {
    try {
        const details = artworkDetails(req.body);
        if (!details) return fail(res, 422, '请检查作品标题、分类与说明，移除外链或不适合公开的内容。');
        const updated = assetRepository.setGalleryDetails(req.params.id, details, {
            actorId: req.user.id, admin: isAdminUser(req.user)
        });
        if (!updated) return fail(res, 404, '图片不存在或状态已更改');
        clearPublicGalleryCache();
        return ok(res, updated);
    } catch (error) {
        console.error('Update gallery details failed:', error);
        return fail(res, 500, '作品资料更新失败');
    }
});
router.post('/gallery/:id/listing', authenticateToken, listingLimit, (req, res) => {
    const listing = req.body?.listing;
    if (!['hidden', 'listed'].includes(listing)) return fail(res, 400, '无效的展示状态');
    try {
        const updated = assetRepository.setGalleryListing(req.params.id, listing, {
            actorId: req.user.id, admin: isAdminUser(req.user)
        });
        if (!updated) return fail(res, 404, '图片不存在或状态已更改');
        clearPublicGalleryCache();
        return ok(res, updated);
    } catch (error) {
        console.error('Update gallery listing failed:', error);
        return fail(res, 500, '展示状态更新失败');
    }
});

router.post('/gallery/:id/like', authenticateToken, galleryLikeLimiter, updateGalleryLike);
router.delete('/gallery/:id/like', authenticateToken, galleryLikeLimiter, updateGalleryLike);

router.post('/oss-register', authenticateAdminToken, requireAdmin, requireSuperAdmin, (req, res) => {
    try {
        const {
            objectKey,
            title,
            assetType,
            mimeType,
            size,
            visibility = 'public',
            description = ''
        } = req.body || {};
        const ownerId = privateAssetOwnerId(req.user, visibility);
        if (visibility === 'private' && !ownerId) {
            return fail(res, 409, '管理员账号未绑定站点账号，请重新登录后重试');
        }
        const asset = createOssAssetRecord({
            objectKey,
            title,
            assetType,
            mimeType,
            size,
            visibility,
            description,
            ownerId
        });
        if (!asset) return fail(res, 400, 'Invalid OSS Object Key or public URL settings');
        if ((visibility || 'public') !== 'private') clearPublicGalleryCache();
        ok(res, normalizeAsset(asset, { signUrl: true }), 'OSS asset registered');
    } catch (error) {
        console.error('Register OSS asset failed:', error);
        fail(res, 500, 'OSS asset registration failed');
    }
});

router.post('/oss-scan', authenticateAdminToken, requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const {
            prefix = '',
            maxKeys = 100,
            visibility = 'public',
            assetType = 'auto'
        } = req.body || {};
        const ownerId = privateAssetOwnerId(req.user, visibility);
        if (visibility === 'private' && !ownerId) {
            return fail(res, 409, '管理员账号未绑定站点账号，请重新登录后重试');
        }
        const listed = await objectStorage.listObjects({ prefix, maxKeys });
        const imported = [];
        const skipped = [];
        for (const item of listed.objects || []) {
            if (!item.key || SKIP_SCAN_KEYS.test(item.key)) {
                skipped.push({ key: item.key, reason: 'ignored' });
                continue;
            }
            if (assetRepository.findAssetByStorageKey(item.key)) {
                skipped.push({ key: item.key, reason: 'exists' });
                continue;
            }
            const asset = createOssAssetRecord({
                objectKey: item.key,
                assetType,
                size: item.size,
                visibility,
                etag: item.etag,
                lastModified: item.lastModified,
                ownerId
            });
            if (asset) imported.push(normalizeAsset(asset, { signUrl: true }));
            else skipped.push({ key: item.key, reason: 'invalid' });
        }
        if (imported.some((asset) => !asset.owner_id || asset.metadata?.visibility === 'public')) clearPublicGalleryCache();
        ok(res, {
            imported,
            importedCount: imported.length,
            skippedCount: skipped.length,
            skipped,
            scannedCount: (listed.objects || []).length,
            prefix: listed.prefix || ''
        }, 'OSS scan completed');
    } catch (error) {
        console.error('Scan OSS assets failed:', error);
        fail(res, 500, error.message || 'OSS scan failed');
    }
});

router.get('/local/*', optionalAuth, async (req, res) => {
    try {
        const relativeKey = String(req.params[0] || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!relativeKey || relativeKey.includes('\0')) return fail(res, 404, '附件不存在');
        const asset = assetRepository.findAssetByStorageKey(`assets/uploads/${relativeKey}`);
        if (!asset || asset.metadata?.storage === 'oss') return fail(res, 404, '附件不存在');
        if (!canAccessAsset(req, asset)) return rejectAssetAccess(req, res);
        return await streamLocalAsset(req, res, asset, asset.metadata || {});
    } catch (error) {
        if (res.headersSent || res.destroyed) return;
        console.error('Read local asset failed:', error);
        return fail(res, 500, '附件读取失败');
    }
});

router.get(['/proxy/:id', '/gallery-fallback/:id'], optionalAuth, async (req, res) => {
    try {
        const asset = assetRepository.findAssetForAdmin(req.params.id);
        if (!asset) return fail(res, 404, '附件不存在');
        const metadata = asset.metadata || {};
        if (!canAccessAsset(req, asset)) return rejectAssetAccess(req, res);
        const originFallback = req.path.startsWith('/gallery-fallback/');
        if (originFallback && !hasOriginImageFallback(asset)) return fail(res, 404, 'Attachment not found');
        if (metadata.storage !== 'oss') return await streamLocalAsset(req, res, asset, metadata);
        return await streamOssAsset(req, res, asset, metadata, originFallback);
    } catch (error) {
        if (res.headersSent || res.destroyed) return;
        console.error('Proxy OSS asset failed:', error);
        fail(res, 502, '对象存储资源读取失败');
    }
});

router.post('/', authenticateToken, async (req, res) => {
    try {
        const { dataUrl, alt, fileName, mimeType, storage, collection } = req.body || {};
        if (!dataUrl) return fail(res, 400, '请选择要上传的文件');
        const parsed = parseDataUrl(dataUrl);
        if (!parsed?.buffer?.length) return fail(res, 400, '文件格式无效');
        const targetCollection = String(collection || '').trim().toLowerCase();
        if (targetCollection === 'gallery' && !String(mimeType || parsed.mimeType || '').startsWith('image/')) {
            return fail(res, 400, '图库只支持图片文件');
        }
        const galleryDetails = targetCollection === 'gallery' && req.body.artwork !== undefined
            ? artworkDetails(req.body.artwork) : undefined;
        if (galleryDetails === null) return fail(res, 422, '请检查作品标题、分类与说明，移除外链或不适合公开的内容。');
        const asset = await articleMedia.saveUserFileAsset({
            galleryDetails,
            buffer: parsed.buffer,
            ownerId: req.user.id,
            mimeType: String(mimeType || parsed.mimeType || 'application/octet-stream').trim().slice(0, 120),
            alt: String(alt || '').trim(),
            fileName: String(fileName || '').trim(),
            storage: objectStorage.normalizeStorageMode(storage),
            collection: targetCollection,
        });
        if (!asset) return fail(res, 400, '文件格式无效');
        if (targetCollection === 'gallery') clearPublicGalleryCache();
        if (targetCollection === 'gallery') require('../services/growth-measurement').observe(req,'gallery_publish',asset.id);
        const growth = targetCollection === 'gallery' ? recordGalleryGrowth(req.user.id, asset.id) : null;
        res.json({ success: true, message: '附件已上传', data: normalizeAsset(asset, { signUrl: true }), growth });
    } catch (error) {
        if (!error.status || error.status >= 500) console.error('Upload asset failed:', error);
        fail(res, error.status || 500, error.status ? error.message : '附件上传失败');
    }
});

async function deleteAsset(req, res) {
    try {
        const admin = isAdminUser(req.user);
        const asset = admin
            ? assetRepository.findAssetForAdmin(req.params.id)
            : assetRepository.findAssetForOwner(req.params.id, req.user.id);
        if (!asset) return fail(res, 404, '附件不存在');
        const metadata = asset.metadata || {};
        if (metadata.storage === 'oss' && metadata.source !== 'oss_import') {
            await objectStorage.deleteObject(asset.storage_key).catch((error) => {
                console.warn('Delete OSS asset failed:', error.message);
            });
        } else {
            deleteLocalFile(asset.storage_key);
        }
        if (admin) {
            assetRepository.deleteAssetById(req.params.id);
        } else {
            assetRepository.deleteAssetForOwner(req.params.id, req.user.id);
        }
        clearPublicGalleryCache();
        ok(res, null, '附件已删除');
    } catch (error) {
        console.error('Delete asset failed:', error);
        fail(res, 500, '附件删除失败');
    }
}

router.post('/:id/delete', authenticateToken, requireAdmin, deleteAsset);
router.delete('/:id', authenticateToken, deleteAsset);

module.exports = router;
