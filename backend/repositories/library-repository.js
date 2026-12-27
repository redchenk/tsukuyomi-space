const db = require('../db');
const { buildGalleryWhere, galleryCardsById } = require('./asset-repository');
const { galleryCards } = require('../services/gallery-cards');

const PAGE_SIZE = 12;
const TABS = ['saved', 'liked', 'works'];

// Order the two types together before paging. Neither the hidden shelf nor
// drafts should become a way to read a withdrawn work through an old reaction.
function selection(tab) {
    const work = tab === 'works';
    const articleSource = tab === 'saved' ? 'article_bookmarks' : 'article_likes';
    const imageSource = tab === 'saved' ? 'gallery_bookmarks' : 'gallery_likes';
    const gallery = buildGalleryWhere();
    return `
        SELECT '${tab}' AS shelf, 'article' AS kind, CAST(a.id AS TEXT) AS item_id,
            ${work ? 'a' : 'r'}.created_at AS added
        FROM articles a
        ${work ? '' : `JOIN ${articleSource} r ON r.article_id = a.id`}
        WHERE ${work ? 'a.author_id' : 'r.user_id'} = ? AND COALESCE(a.status, 'published') = 'published'
        UNION ALL
        SELECT '${tab}', 'image', assets.id, ${work ? 'assets' : 'r'}.created_at
        FROM article_assets AS assets
        ${work ? '' : `JOIN ${imageSource} r ON r.asset_id = assets.id`}
        WHERE ${work ? 'assets.owner_id' : 'r.user_id'} = ? AND ${gallery.where}`;
}

function articleCards(ids) {
    if (!ids.length) return [];
    return db.prepare(`SELECT a.id, a.slug, a.title, a.category, a.cover_image,
            COALESCE(NULLIF(u.nickname, ''), u.username) AS author
        FROM articles a LEFT JOIN users u ON u.id = a.author_id
        WHERE COALESCE(a.status,'published') = 'published'
            AND a.id IN (${ids.map(() => '?').join(',')})`).all(...ids.map(Number));
}

function library(userId, tab, requestedPage) {
    if (!userId || !TABS.includes(tab)) throw new TypeError('Unknown library');
    const totals = { saved: 0, liked: 0, works: 0 };
    const counters = db.prepare(`SELECT shelf, COUNT(*) AS amount
        FROM (${TABS.map(selection).join(' UNION ALL ')}) AS library
        GROUP BY shelf`).all(...TABS.flatMap(() => [userId, userId]));
    for (const { shelf, amount } of counters) totals[shelf] = Number(amount);
    const pages = Math.max(1, Math.ceil(totals[tab] / PAGE_SIZE));
    const page = Math.max(1, Math.min(pages, requestedPage));
    const keys = totals[tab] ? db.prepare(`SELECT kind, item_id, added
        FROM (${selection(tab)}) AS library
        ORDER BY added DESC, kind, item_id DESC LIMIT ? OFFSET ?`)
        .all(userId, userId, PAGE_SIZE, (page - 1) * PAGE_SIZE) : [];
    const ids = kind => keys.filter(item => item.kind === kind).map(item => item.item_id);
    const articles = new Map(articleCards(ids('article')).map(item => [String(item.id), item]));
    const images = new Map(galleryCards(galleryCardsById(ids('image'))).map(item => [String(item.id), item]));
    const items = keys.flatMap(({ kind, item_id }) => {
        const item = (kind === 'article' ? articles : images).get(String(item_id));
        return item ? [{ ...item, kind }] : [];
    });
    return { items, totals, page, pages, tab };
}

module.exports = { library, TABS };
