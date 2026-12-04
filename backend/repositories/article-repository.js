const db = require('../db');
const articleCategories = require('./article-category-repository');
const { ensureDiscoverySnapshot, invalidateDiscovery } = require('../services/article-discovery');
const { routineReason, TASK_CATEGORY } = require('../services/article-content-policy');
const { createSlug } = require('../utils/slug');
const { publicAvatarUrl } = require('../utils/avatar');
const { contentQuality, MAX_CONTENT_LENGTH } = require('../services/article-ranking');
const { summarizeArticle, resolveArticleExcerpt } = require('../services/article-summary');

const isPostgres = db.dialect === 'postgres';
if (!isPostgres) {
    db.function('article_is_routine', { deterministic: true }, (title,category,content,content_format) => routineReason({title,category,content,content_format}) ? 1 : 0);
    db.function('article_content_quality', { deterministic: true }, (content, format) => contentQuality(content, format));
    db.function('article_auto_excerpt', { deterministic: true }, (content, format) => summarizeArticle(content, format));
}

const ARTICLE_EXCERPT = `CASE WHEN trim(COALESCE(a.excerpt, '')) = ''
    THEN ${isPostgres ? 'a.site_excerpt' : 'article_auto_excerpt(a.content, a.content_format)'} ELSE a.excerpt END AS excerpt`;

const ARTICLE_COUNTS = `
    (SELECT COUNT(*) FROM article_likes al WHERE al.article_id = a.id) AS like_count,
    (SELECT COUNT(*) FROM article_bookmarks ab WHERE ab.article_id = a.id) AS bookmark_count`;

const CONTENT_FORMATS = new Set(['markdown', 'html', 'block']);

function normalizeContentFormat(format) {
    const value = String(format || '').trim().toLowerCase();
    return CONTENT_FORMATS.has(value) ? value : 'markdown';
}

function uniqueArticleSlug(title, id = null) {
    const base = createSlug(title, id ? `article-${id}` : 'article');
    let slug = base;
    let suffix = 2;
    while (true) {
        const existing = db.prepare('SELECT id FROM articles WHERE slug = ? AND (? IS NULL OR id != ?)').get(slug, id, id);
        if (!existing) return slug;
        slug = `${base}-${suffix}`;
        suffix += 1;
    }
}

function compactArticleRow(row) {
    if (!row) return row;
    const {
        cover_asset_exists: coverAssetExists,
        cover_asset_url: coverAssetUrl,
        author_avatar_updated_at: authorAvatarUpdatedAt,
        ...article
    } = row;
    return {
        ...article,
        excerpt: resolveArticleExcerpt(article.excerpt, article.content, article.content_format),
        cover_image: coverAssetExists && article.cover_image_asset_id
            ? `/api/assets/proxy/${encodeURIComponent(String(article.cover_image_asset_id))}`
            : article.cover_image,
        cover_image_url: coverAssetExists && coverAssetUrl
            ? coverAssetUrl
            : article.cover_image,
        author_avatar: publicAvatarUrl({
            avatar: article.author_avatar,
            username: article.author_username,
            updatedAt: authorAvatarUpdatedAt
        })
    };
}

function compactArticleRows(rows) {
    return rows.map(compactArticleRow);
}

function listArticles({ category, query: searchQuery, limit, offset, sort = 'pinned', now = Date.now(), snapshot = '' }) {
    const ranked = sort === 'featured' || sort === 'daily';
    const version = ranked ? ensureDiscoverySnapshot({ now, snapshot }) : '';
    const routine = (prefix='a.') => isPostgres ? `${prefix}site_routine` : `article_is_routine(${prefix}title,${prefix}category,${prefix}content,${prefix}content_format)`;
    let query = `
        SELECT a.id, a.title, a.slug, ${ARTICLE_EXCERPT}, a.category, a.tags, a.author_id,
            a.publish_date, a.published_at, a.read_time, a.view_count, a.cover_image, a.cover_image_asset_id,
            a.content_format, a.status, a.pinned_at, a.created_at, a.updated_at,
            ${ARTICLE_COUNTS},
            ${ranked ? isPostgres ? 'a.site_quality' : `article_content_quality(CASE WHEN a.content_format = 'block' THEN a.content ELSE substr(a.content, 1, ${MAX_CONTENT_LENGTH}) END, a.content_format)` : '0'} AS content_quality,
            ${ranked ? `CASE WHEN ${routine()}=1 AND r.routine=0 THEN r.score*0.05 ELSE r.score END AS featured_score, CASE WHEN ${routine()}=1 THEN 0 ELSE r.recommended END AS daily_recommended, r.slot AS discovery_slot,` : ''}
            u.username AS author_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS author_nickname,
            u.avatar AS author_avatar,
            COALESCE(u.updated_at, u.created_at) AS author_avatar_updated_at,
            cover_asset.url AS cover_asset_url,
            CASE WHEN cover_asset.id IS NULL THEN 0 ELSE 1 END AS cover_asset_exists
        FROM articles a
        ${ranked ? `JOIN article_discovery_items r ON r.article_id = a.id AND r.snapshot_id = '${version}'` : ''}
        LEFT JOIN users u ON a.author_id = u.id
        LEFT JOIN article_assets cover_asset ON cover_asset.id = a.cover_image_asset_id
        WHERE COALESCE(a.status, 'published') = 'published'
    `;
    let countQuery = "SELECT COUNT(*) AS total FROM articles WHERE COALESCE(status, 'published') = 'published'";
    if (ranked && sort !== 'daily') countQuery += ` AND id IN (SELECT article_id FROM article_discovery_items WHERE snapshot_id = '${version}')`;
    const params = [];
    if (sort === 'daily') {
        query += ` AND r.recommended = 1 AND ${routine()} = 0`;
        countQuery += ` AND id IN (SELECT article_id FROM article_discovery_items WHERE snapshot_id = '${version}' AND recommended = 1) AND ${routine('')} = 0`;
    }

    if (category) {
        query += ' AND a.category = ?';
        countQuery += ' AND category = ?';
        params.push(category);
    }

    const normalizedSearch = String(searchQuery || '').trim().slice(0, 120);
    if (normalizedSearch) {
        const searchCondition = (prefix = '') => `(instr(lower(COALESCE(${prefix}title, '')), lower(?)) > 0
            OR instr(lower(CASE WHEN trim(COALESCE(${prefix}excerpt, '')) = ''
                THEN ${isPostgres ? `${prefix}site_excerpt` : `article_auto_excerpt(${prefix}content, ${prefix}content_format)`} ELSE ${prefix}excerpt END), lower(?)) > 0)`;
        query += ` AND ${searchCondition('a.')}`;
        countQuery += ` AND ${searchCondition()}`;
        params.push(normalizedSearch, normalizedSearch);
    }

    if (ranked) {
        query += ` ORDER BY ${routine()} ASC, r.position ASC, a.id DESC LIMIT ? OFFSET ?`;
    } else {
        query += ` ORDER BY ${sort === 'pinned' ? 'a.pinned_at IS NULL, a.pinned_at DESC,' : ''}
            COALESCE(a.published_at, a.created_at, a.publish_date) DESC, a.id DESC LIMIT ? OFFSET ?`;
    }

    return {
        snapshot: version || undefined,
        total: db.prepare(countQuery).get(...params).total,
        articles: compactArticleRows(db.prepare(query).all(...params, limit, offset))
    };
}

function listRecentPublishedArticles(limit = 8) {
    const safeLimit = Math.max(1, Math.min(Number.parseInt(limit, 10) || 8, 30));
    return compactArticleRows(db.prepare(`
        SELECT a.id, a.title, a.slug, ${ARTICLE_EXCERPT}, a.category, a.tags, a.author_id,
            a.publish_date, a.published_at, a.read_time, a.view_count, a.cover_image, a.cover_image_asset_id,
            a.content_format, a.status, a.pinned_at, a.created_at, a.updated_at,
            u.username AS author_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS author_nickname,
            u.avatar AS author_avatar,
            COALESCE(u.updated_at, u.created_at) AS author_avatar_updated_at,
            cover_asset.url AS cover_asset_url,
            CASE WHEN cover_asset.id IS NULL THEN 0 ELSE 1 END AS cover_asset_exists
        FROM articles a
        LEFT JOIN users u ON a.author_id = u.id
        LEFT JOIN article_assets cover_asset ON cover_asset.id = a.cover_image_asset_id
        WHERE COALESCE(a.status, 'published') = 'published'
        ORDER BY ${isPostgres ? 'a.site_routine' : 'article_is_routine(a.title,a.category,a.content,a.content_format)'} ASC, COALESCE(a.updated_at, a.created_at, a.publish_date) DESC, a.id DESC
        LIMIT ?
    `).all(safeLimit));
}

function taskCategory(article) {
    if (!routineReason({ ...article, content_format: article.contentFormat })) return article.category;
    const added = db.prepare("INSERT OR IGNORE INTO article_categories(name) VALUES (?)").run(TASK_CATEGORY);
    if (added.changes) db.prepare('UPDATE article_category_revision SET version=version+1 WHERE id=1').run();
    return TASK_CATEGORY;
}

function createArticle(article) {
    article.category = taskCategory(article);
    article.category = articleCategories.resolveCategory(article.category);
    const slug = uniqueArticleSlug(article.title);
    const result = db.prepare(`
        INSERT INTO articles (
            title, slug, excerpt, content, content_format, category, tags, author_id,
            publish_date, published_at, read_time, cover_image, cover_image_asset_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        article.title,
        slug,
        article.excerpt || '',
        article.content || '',
        normalizeContentFormat(article.contentFormat),
        article.category,
        JSON.stringify(article.tags || []),
        article.authorId,
        article.publishDate,
        article.publishedAt || new Date().toISOString(),
        article.readTime || '5 min',
        article.coverImage || null,
        article.coverImageAssetId || null
    );
    invalidateDiscovery();
    return findArticleById(result.lastInsertRowid);
}

function findArticleById(id) {
    return compactArticleRow(db.prepare(`
        SELECT a.*, ${ARTICLE_COUNTS}, u.username AS author_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS author_nickname, u.avatar AS author_avatar,
            COALESCE(u.updated_at, u.created_at) AS author_avatar_updated_at,
            cover_asset.url AS cover_asset_url,
            CASE WHEN cover_asset.id IS NULL THEN 0 ELSE 1 END AS cover_asset_exists
        FROM articles a
        LEFT JOIN users u ON a.author_id = u.id
        LEFT JOIN article_assets cover_asset ON cover_asset.id = a.cover_image_asset_id
        WHERE a.id = ?
    `).get(id));
}

function findPublishedArticleById(id) {
    return compactArticleRow(db.prepare(`
        SELECT a.*, ${ARTICLE_COUNTS}, u.username AS author_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS author_nickname, u.avatar AS author_avatar,
            COALESCE(u.updated_at, u.created_at) AS author_avatar_updated_at,
            cover_asset.url AS cover_asset_url,
            CASE WHEN cover_asset.id IS NULL THEN 0 ELSE 1 END AS cover_asset_exists
        FROM articles a
        LEFT JOIN users u ON a.author_id = u.id
        LEFT JOIN article_assets cover_asset ON cover_asset.id = a.cover_image_asset_id
        WHERE a.id = ?
          AND COALESCE(a.status, 'published') = 'published'
    `).get(id));
}

function updateArticle(id, article) {
    article.category = taskCategory(article);
    article.category = articleCategories.resolveCategory(article.category, db.prepare('SELECT category FROM articles WHERE id = ?').get(id)?.category || '其他');
    const slug = uniqueArticleSlug(article.title, id);
    db.prepare(`
        UPDATE articles
        SET title = ?,
            slug = ?,
            excerpt = ?,
            content = ?,
            content_format = ?,
            category = ?,
            tags = ?,
            read_time = ?,
            cover_image = ?,
            cover_image_asset_id = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(
        article.title,
        slug,
        article.excerpt || '',
        article.content || '',
        normalizeContentFormat(article.contentFormat),
        article.category || '公告',
        JSON.stringify(article.tags || []),
        article.readTime || '5 min',
        article.coverImage !== undefined ? article.coverImage : null,
        article.coverImageAssetId || null,
        id
    );
    invalidateDiscovery();
    return findArticleById(id);
}

function deleteArticle(id) {
    const remove = db.transaction((articleId) => {
        if (!db.prepare('SELECT 1 FROM articles WHERE id = ?').get(articleId)) return 0;

        const messageTree = `
            WITH RECURSIVE article_messages(id) AS (
                SELECT id FROM messages WHERE article_id = ?
                UNION
                SELECT child.id
                FROM messages AS child
                JOIN article_messages AS parent ON child.parent_id = parent.id
            )
        `;
        db.prepare(`${messageTree}
            DELETE FROM notifications
            WHERE related_article_id = ?
               OR related_message_id IN (SELECT id FROM article_messages)
        `).run(articleId, articleId);
        db.prepare(`${messageTree}
            DELETE FROM message_likes
            WHERE message_id IN (SELECT id FROM article_messages)
        `).run(articleId);
        db.prepare(`${messageTree}
            DELETE FROM message_mentions
            WHERE message_id IN (SELECT id FROM article_messages)
        `).run(articleId);
        db.prepare(`${messageTree}
            DELETE FROM messages
            WHERE id IN (SELECT id FROM article_messages)
        `).run(articleId);

        db.prepare('DELETE FROM article_content_blocks WHERE article_id = ?').run(articleId);
        db.prepare('DELETE FROM article_bookmarks WHERE article_id = ?').run(articleId);
        db.prepare(`
            UPDATE article_assets
            SET article_id = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE article_id = ?
        `).run(articleId);
        return db.prepare('DELETE FROM articles WHERE id = ?').run(articleId).changes;
    });
    return remove(id);
}

function listUserArticles(userId) {
    // Personal publishing history follows publication time; Stage pins are global.
    return db.prepare(`
        SELECT id, title, slug, category, view_count, status, pinned_at, content_format, cover_image_asset_id, created_at, updated_at
        FROM articles WHERE author_id = ?
        ORDER BY COALESCE(datetime(published_at), datetime(created_at), datetime(publish_date)) DESC, id DESC
    `).all(userId);
}

function listSeoArticles(limit = 500) {
    return compactArticleRows(db.prepare(`
        SELECT a.id, a.title, a.slug, a.excerpt, a.content, a.content_format, a.publish_date, a.published_at, a.created_at, a.updated_at,
            a.cover_image, a.cover_image_asset_id, a.category, a.tags, a.read_time,
            u.username AS author_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS author_nickname,
            u.avatar AS author_avatar,
            COALESCE(u.updated_at, u.created_at) AS author_avatar_updated_at,
            cover_asset.url AS cover_asset_url,
            CASE WHEN cover_asset.id IS NULL THEN 0 ELSE 1 END AS cover_asset_exists
        FROM articles a
        LEFT JOIN users u ON a.author_id = u.id
        LEFT JOIN article_assets cover_asset ON cover_asset.id = a.cover_image_asset_id
        WHERE COALESCE(a.status, 'published') = 'published'
        ORDER BY a.pinned_at IS NULL, a.pinned_at DESC, COALESCE(a.published_at, a.created_at, a.publish_date) DESC
        LIMIT ?
    `).all(limit));
}

function updateUserArticle(id, article) {
    article.category = taskCategory(article);
    article.category = articleCategories.resolveCategory(article.category, db.prepare('SELECT category FROM articles WHERE id = ?').get(id)?.category || '其他');
    const slug = uniqueArticleSlug(article.title, id);
    db.prepare(`
        UPDATE articles SET
            title = ?,
            slug = ?,
            excerpt = ?,
            content = ?,
            content_format = ?,
            category = ?,
            read_time = ?,
            cover_image = ?,
            cover_image_asset_id = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(
        article.title,
        slug,
        article.excerpt || '',
        article.content || '',
        normalizeContentFormat(article.contentFormat),
        article.category,
        article.readTime || '5 min',
        article.coverImage || null,
        article.coverImageAssetId || null,
        id
    );
    invalidateDiscovery();
    return findArticleById(id);
}

module.exports = {
    uniqueArticleSlug,
    normalizeContentFormat,
    listArticles,
    listRecentPublishedArticles,
    createArticle,
    findArticleById,
    findPublishedArticleById,
    updateArticle,
    deleteArticle,
    listUserArticles,
    listSeoArticles,
    updateUserArticle
};
