const db = require('../db');

function buildOwnerFilter(ownerId, { includePublic = false, includeAll = false } = {}) {
    if (includeAll) return { where: '1 = 1', params: [] };
    return {
        where: includePublic ? '(owner_id = ? OR owner_id IS NULL)' : 'owner_id = ?',
        params: [ownerId]
    };
}

function parseMetadata(row) {
    if (!row) return row;
    try {
        return { ...row, metadata: row.metadata ? JSON.parse(row.metadata) : {} };
    } catch (_) {
        return { ...row, metadata: {} };
    }
}

function parseGalleryAsset(row) {
    const asset = parseMetadata(row);
    return asset ? { ...asset, owner_has_avatar: Boolean(asset.owner_has_avatar), viewer_bookmarked: Boolean(asset.viewer_bookmarked), viewer_liked: Boolean(asset.viewer_liked) } : asset;
}

function normalizeTypeWhere(type, params) {
    if (!type || type === 'all') return '';
    if (type === 'image') return " AND (mime_type LIKE 'image/%' OR asset_type LIKE '%image%')";
    if (type === 'video') return " AND (mime_type LIKE 'video/%' OR asset_type LIKE 'video%')";
    if (type === 'audio') return " AND (mime_type LIKE 'audio/%' OR asset_type LIKE 'audio%')";
    if (type === 'document') return " AND (asset_type LIKE 'document%' OR mime_type IN ('application/pdf', 'text/plain', 'text/markdown'))";
    params.push(`${type}%`);
    return ' AND asset_type LIKE ?';
}

function excludeGalleryWhere(excludeGallery) {
    if (!excludeGallery) return '';
    return ` AND NOT (
        metadata LIKE '%"collection":"gallery"%'
        OR metadata LIKE '%"collection": "gallery"%'
        OR metadata LIKE '%"gallery":true%'
        OR metadata LIKE '%"gallery": true%'
    )`;
}

function listAssetsByOwner(ownerId, { limit = 60, offset = 0, type = '', search = '', includePublic = false, includeAll = false, excludeGallery = false } = {}) {
    const ownerFilter = buildOwnerFilter(ownerId, { includePublic, includeAll });
    const params = [...ownerFilter.params];
    let where = ownerFilter.where;
    where += normalizeTypeWhere(type, params);
    where += excludeGalleryWhere(excludeGallery);
    if (search) {
        where += ' AND (url LIKE ? OR storage_key LIKE ? OR metadata LIKE ?)';
        const keyword = `%${search}%`;
        params.push(keyword, keyword, keyword);
    }
    const rows = db.prepare(`
        SELECT id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at,
               (SELECT username FROM users WHERE id = article_assets.owner_id) AS owner_username,
               (SELECT COALESCE(NULLIF(nickname, ''), username) FROM users WHERE id = article_assets.owner_id) AS owner_nickname
        FROM article_assets
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    return rows.map(parseMetadata);
}

function countAssetsByOwner(ownerId, { type = '', search = '', includePublic = false, includeAll = false, excludeGallery = false } = {}) {
    const ownerFilter = buildOwnerFilter(ownerId, { includePublic, includeAll });
    const params = [...ownerFilter.params];
    let where = ownerFilter.where;
    where += normalizeTypeWhere(type, params);
    where += excludeGalleryWhere(excludeGallery);
    if (search) {
        where += ' AND (url LIKE ? OR storage_key LIKE ? OR metadata LIKE ?)';
        const keyword = `%${search}%`;
        params.push(keyword, keyword, keyword);
    }
    return db.prepare(`SELECT COUNT(*) AS count FROM article_assets WHERE ${where}`).get(...params).count;
}

const contentTopics = require('../services/content-topics');
const galleryCategoryKeywords = Object.freeze({
    illustration: ['illustration', '插画', '绘画', '同人绘', '立绘'],
    scene: ['scene', 'scenery', '风景', '场景', '背景', '夜景'],
    still: ['still', '剧照', '截图', '截屏', 'screenshot'],
    wallpaper: ['wallpaper', '壁纸'],
    screenshot: ['screenshot', '截图', '截屏'],
    character: ['character', '角色', '八千代', 'yachiyo']
});

function buildGalleryWhere({ search = '', ownerId = '', category = '', tag = '', savedBy = '', listing = 'listed' } = {}) {
    const params = [];
    let where = `
        (assets.mime_type LIKE 'image/%' OR (COALESCE(assets.mime_type, '') = '' AND assets.asset_type LIKE '%image%'))
        AND (
            assets.metadata LIKE '%"collection":"gallery"%'
            OR assets.metadata LIKE '%"collection": "gallery"%'
            OR assets.metadata LIKE '%"gallery":true%'
            OR assets.metadata LIKE '%"gallery": true%'
        )
    `;
    where += ` AND CASE WHEN json_valid(assets.metadata) THEN COALESCE(json_extract(assets.metadata, '$.visibility'), 'public') <> 'private' ELSE 0 END`;
    // Listing is distinct from permission to fetch a file linked in an
    // article. Only an authorized management query opts in to hidden rows.
    if (listing !== 'all') {
        const operator = listing === 'hidden' ? '=' : '<>';
        where += ` AND CASE WHEN json_valid(assets.metadata) THEN COALESCE(json_extract(assets.metadata, '$.galleryListing'), 'listed') ${operator} 'hidden' ELSE false END`;
    }
    if (savedBy) {
        where += ' AND EXISTS(SELECT 1 FROM gallery_bookmarks b WHERE b.asset_id = assets.id AND b.user_id = ?)';
        params.push(savedBy);
    }
    if (ownerId) {
        where += ' AND assets.owner_id = ?';
        params.push(ownerId);
    }
    if (search) {
        where += ' AND (assets.url LIKE ? OR assets.storage_key LIKE ? OR assets.metadata LIKE ?';
        const keyword = `%${search}%`;
        params.push(keyword, keyword, keyword);
        // Keep generated labels separate from creator-supplied metadata.
        // The outer visibility/owner/listing predicate always takes priority.
        if (db.dialect === 'postgres' && listing !== 'hidden' && require('../services/content-analysis').installed()) {
            where += ` OR EXISTS (SELECT 1 FROM content_ai.jobs j
                WHERE j.kind='gallery' AND j.source_id=assets.id AND j.state='ready'
                  AND jsonb_exists(j.tags,CAST(? AS text)))`;
            params.push(search);
        }
        where += ')';
    }
    where += contentTopics.filter('gallery', tag, params);
    const keywords = galleryCategoryKeywords[category];
    if (Array.isArray(keywords)) {
        // Use the author's explicit category when present. Older uploads
        // can still be found by their filenames, descriptive text and tags.
        const curated = ['illustration', 'scene', 'still'].includes(category);
        if (curated) {
            where += ` AND (CASE WHEN json_valid(assets.metadata) THEN
                COALESCE(json_extract(assets.metadata,'$.category'),'') ELSE '' END = ?
                OR (CASE WHEN json_valid(assets.metadata) THEN
                COALESCE(json_extract(assets.metadata,'$.category'),'') ELSE '' END NOT IN ('illustration', 'scene', 'still')`;
            params.push(category);
        }
        where += ` AND (${keywords.map(() => '(assets.storage_key LIKE ? OR assets.metadata LIKE ?)').join(' OR ')})`;
        for (const keyword of keywords) params.push(`%${keyword}%`, `%${keyword}%`);
        if (curated) where += '))';
    }
    return { where, params };
}

const GALLERY_COLUMNS = `
            assets.id, assets.article_id, assets.owner_id, assets.asset_type, assets.mime_type,
            assets.url, assets.storage_key, assets.metadata, assets.created_at, assets.updated_at,
            owner.username AS owner_username,
            COALESCE(NULLIF(owner.nickname, ''), owner.username) AS owner_nickname,
            CASE WHEN owner.avatar IS NOT NULL AND owner.avatar <> '' THEN 1 ELSE 0 END AS owner_has_avatar,
            CASE
                WHEN owner.avatar LIKE 'https://%' THEN owner.avatar
                WHEN owner.avatar LIKE 'http://thirdqq.qlogo.cn/%' THEN 'https://' || substr(owner.avatar, 8)
                WHEN owner.avatar LIKE 'http://q.qlogo.cn/%' THEN 'https://' || substr(owner.avatar, 8)
                ELSE ''
            END AS owner_avatar_url,
            COALESCE(owner.updated_at, owner.created_at) AS owner_avatar_updated_at,
            (SELECT COUNT(*) FROM gallery_comments c WHERE c.asset_id = assets.id AND c.status = 'approved') AS comment_count,
            EXISTS(SELECT 1 FROM gallery_bookmarks b WHERE b.asset_id = assets.id AND b.user_id = ?) AS viewer_bookmarked,
            (SELECT COUNT(*) FROM gallery_likes likes WHERE likes.asset_id = assets.id) AS like_count,
            EXISTS(SELECT 1 FROM gallery_likes likes WHERE likes.asset_id = assets.id AND likes.user_id = ?) AS viewer_liked
`;

function listGalleryAssets({ limit = 60, offset = 0, search = '', ownerId = '', category = '', tag = '', sort = 'latest', viewerId = '', savedBy = '', listing = 'listed' } = {}) {
    const galleryFilter = buildGalleryWhere({ search, ownerId, category, tag, savedBy, listing });
    const order = sort === 'oldest' ? 'ASC' : 'DESC';
    const rows = db.prepare(`
        SELECT ${GALLERY_COLUMNS}
        FROM article_assets AS assets
        LEFT JOIN users AS owner ON owner.id = assets.owner_id
        WHERE ${galleryFilter.where}
        ORDER BY assets.created_at ${order}, assets.id ${order}
        LIMIT ? OFFSET ?
    `).all(viewerId, viewerId, ...galleryFilter.params, limit, offset);
    if (listing === 'listed') contentTopics.labels('gallery', rows);
    return rows.map(parseGalleryAsset);
}

function galleryCardsById(ids) {
    if (!ids.length) return [];
    const filter = buildGalleryWhere();
    return db.prepare(`SELECT ${GALLERY_COLUMNS}
        FROM article_assets AS assets
        LEFT JOIN users AS owner ON owner.id = assets.owner_id
        WHERE assets.id IN (${ids.map(() => '?').join(',')}) AND ${filter.where}`)
        .all('', '', ...ids, ...filter.params).map(parseGalleryAsset);
}

function listRandomGalleryAssets({ limit = 1, search = '', ownerId = '', viewerId = '' } = {}) {
    const galleryFilter = buildGalleryWhere({ search, ownerId });
    const rows = db.prepare(`
        SELECT ${GALLERY_COLUMNS}
        FROM article_assets AS assets
        LEFT JOIN users AS owner ON owner.id = assets.owner_id
        WHERE ${galleryFilter.where}
        ORDER BY RANDOM()
        LIMIT ?
    `).all(viewerId, viewerId, ...galleryFilter.params, limit);
    return rows.map(parseGalleryAsset);
}

function updateGalleryFields(id, patch, { actorId, admin = false }) {
    if (!actorId) return null;
    const filter = buildGalleryWhere({ ownerId: admin ? '' : actorId, listing: 'all' });
    const row = db.prepare(`SELECT assets.metadata, assets.owner_id FROM article_assets AS assets
        WHERE assets.id = ? AND ${filter.where}`).get(id, ...filter.params);
    if (!row) return null;
    const metadata = JSON.parse(row.metadata);
    if (!metadata || Array.isArray(metadata) || typeof metadata !== 'object') return null;
    Object.assign(metadata, patch);
    if (Object.hasOwn(patch, 'category')) {
        if (patch.category) delete metadata.categorySource;
        else metadata.categorySource = 'auto';
    }
    // Compare the exact record read above so a simultaneous ownership or
    // moderation update is never overwritten. Dates used for paging are stable.
    const result = db.prepare(`UPDATE article_assets SET metadata = ?
        WHERE id = ? AND metadata = ? AND COALESCE(owner_id, '') = ?`)
        .run(JSON.stringify(metadata), id, row.metadata, row.owner_id || '');
    return result.changes ? { id, ...patch } : null;
}

function setGalleryListing(id, listing, access) {
    if (!['hidden', 'listed'].includes(listing)) return null;
    return updateGalleryFields(id, { galleryListing: listing }, access) ? { id, listing } : null;
}

function setGalleryDetails(id, { title, description, category }, access) {
    const patch = { title, description };
    if (category !== undefined) patch.category = category;
    return updateGalleryFields(id, patch, access);
}

function findGalleryAssetById(id, viewerId = '') {
    const filter = buildGalleryWhere();
    return parseGalleryAsset(db.prepare(`
        SELECT ${GALLERY_COLUMNS}
        FROM article_assets AS assets
        LEFT JOIN users AS owner ON owner.id = assets.owner_id
        WHERE assets.id = ? AND ${filter.where}
    `).get(viewerId, viewerId, id, ...filter.params));
}

// A post references the gallery object. Never echo its URL, owner data or an
// image that has subsequently been made private or removed from the gallery.
function publicGalleryIds(ids) {
    if (!ids.length) return new Set();
    const filter = buildGalleryWhere();
    const rows = db.prepare(`SELECT assets.id FROM article_assets AS assets
        WHERE assets.id IN (${ids.map(() => '?').join(',')}) AND ${filter.where}`).all(...ids, ...filter.params);
    return new Set(rows.map(row => row.id));
}

function galleryLikeStates(ids, viewerId = '', details = false) {
    if (!ids.length) return [];
    const filter = buildGalleryWhere();
    const extra = details ? `
            (SELECT COUNT(*) FROM gallery_comments c WHERE c.asset_id = assets.id AND c.status='approved') AS comment_count,
            EXISTS(SELECT 1 FROM gallery_bookmarks b WHERE b.asset_id = assets.id AND b.user_id = ?) AS viewer_bookmarked,` : '';
    return db.prepare(`
        SELECT assets.id,${extra}
            (SELECT COUNT(*) FROM gallery_likes likes WHERE likes.asset_id = assets.id) AS like_count,
            EXISTS(SELECT 1 FROM gallery_likes likes WHERE likes.asset_id = assets.id AND likes.user_id = ?) AS viewer_liked
        FROM article_assets AS assets
        WHERE assets.id IN (${ids.map(() => '?').join(',')}) AND ${filter.where}
    `).all(...(details ? [viewerId, viewerId] : [viewerId]), ...ids, ...filter.params).map(row => ({
        ...row, viewer_liked: Boolean(row.viewer_liked),
        ...(details ? { viewer_bookmarked: Boolean(row.viewer_bookmarked) } : {})
    }));
}

function countGalleryAssets({ search = '', ownerId = '', category = '', tag = '', savedBy = '', listing = 'listed' } = {}) {
    const galleryFilter = buildGalleryWhere({ search, ownerId, category, tag, savedBy, listing });
    return db.prepare(`SELECT COUNT(*) AS count FROM article_assets AS assets WHERE ${galleryFilter.where}`).get(...galleryFilter.params).count;
}

function findAssetForOwner(id, ownerId) {
    return parseMetadata(db.prepare(`
        SELECT id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at
        FROM article_assets
        WHERE id = ? AND owner_id = ?
    `).get(id, ownerId));
}

function findAssetForAdmin(id) {
    return parseMetadata(db.prepare(`
        SELECT id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at
        FROM article_assets
        WHERE id = ?
    `).get(id));
}

function findAssetByStorageKey(storageKey) {
    return parseMetadata(db.prepare(`
        SELECT id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at
        FROM article_assets
        WHERE storage_key = ?
        LIMIT 1
    `).get(storageKey));
}

function isAssetPubliclyReferenced(id) {
    const asset = findAssetForAdmin(id);
    if (!asset) return false;
    const proxyToken = `/api/assets/proxy/${id}`;
    const directUrl = String(asset.url || '');
    const roomShare = db.prepare(`
        SELECT 1
        FROM room_conversation_shares
        WHERE og_image_asset_id = ? AND revoked_at IS NULL AND user_id = ?
        LIMIT 1
    `).get(id, asset.owner_id);
    if (roomShare) return true;

    // Attached IDs have already passed the publishing route's ownership check.
    // A plain URL mention can only publish the article author's own attachment.
    const row = db.prepare(`
        SELECT 1
        FROM articles
        WHERE status = 'published'
          AND (
            id = ?
            OR cover_image_asset_id = ?
            OR (author_id = ? AND (
                instr(COALESCE(cover_image, ''), ?) > 0
                OR instr(COALESCE(content, ''), ?) > 0
                OR (
                    ? <> ''
                    AND (
                        instr(COALESCE(cover_image, ''), ?) > 0
                        OR instr(COALESCE(content, ''), ?) > 0
                    )
                )
            ))
          )
        LIMIT 1
    `).get(asset.article_id, id, asset.owner_id, proxyToken, proxyToken, directUrl, directUrl, directUrl);
    return Boolean(row);
}

function createAsset({ id, articleId = null, ownerId = null, assetType, mimeType = '', url, storageKey, metadata = {} }) {
    db.prepare(`
        INSERT INTO article_assets (
            id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            article_id = excluded.article_id,
            owner_id = excluded.owner_id,
            asset_type = excluded.asset_type,
            mime_type = excluded.mime_type,
            url = excluded.url,
            storage_key = excluded.storage_key,
            metadata = excluded.metadata,
            updated_at = CURRENT_TIMESTAMP
    `).run(id, articleId, ownerId, assetType, mimeType, url, storageKey, JSON.stringify(metadata || {}));
    return parseMetadata(db.prepare(`
        SELECT id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at
        FROM article_assets
        WHERE id = ?
    `).get(id));
}

function deleteAssetForOwner(id, ownerId) {
    return db.prepare('DELETE FROM article_assets WHERE id = ? AND owner_id = ?').run(id, ownerId).changes;
}

function deleteAssetById(id) {
    return db.prepare('DELETE FROM article_assets WHERE id = ?').run(id).changes;
}

module.exports = {
    countAssetsByOwner,
    buildGalleryWhere,
    countGalleryAssets,
    createAsset,
    deleteAssetById,
    deleteAssetForOwner,
    findAssetForAdmin,
    findGalleryAssetById,
    publicGalleryIds,
    galleryLikeStates,
    findAssetByStorageKey,
    findAssetForOwner,
    isAssetPubliclyReferenced,
    listAssetsByOwner,
    listGalleryAssets,
    buildGalleryWhere,
    galleryCardsById,
    setGalleryListing,
    setGalleryDetails,
    listRandomGalleryAssets
};
