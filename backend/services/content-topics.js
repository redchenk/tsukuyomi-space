'use strict';

// The same projection powers the filter menu, cards and exact-match query.
// Photo labels disappear from a post as soon as its attachment is unlisted.
const db = require('../db');
const { installed } = require('./content-analysis');

const media = `SELECT g.id AS source_id, j.tags
    FROM content_ai.gallery g JOIN content_ai.jobs j ON j.kind='gallery' AND j.source_id=g.id
    WHERE j.state='ready'`;
const posts = `SELECT CAST(m.id AS text) AS source_id, j.tags
    FROM messages m JOIN content_ai.jobs j ON j.kind='message' AND j.source_id=CAST(m.id AS text)
    WHERE m.status='approved' AND m.article_id IS NULL AND m.parent_id IS NULL AND j.state='ready'
    UNION ALL
    SELECT CAST(m.id AS text), image.tags FROM messages m
    JOIN plaza_cards pc ON m.id=pc.message_id JOIN (${media}) image ON image.source_id=pc.asset_id
    WHERE m.status='approved' AND m.article_id IS NULL AND m.parent_id IS NULL`;

function projection(kind) {
    if (kind === 'gallery') return media;
    if (kind === 'plaza') return posts;
    throw new TypeError('Unknown topic collection');
}

function filter(kind, tag, params) {
    if (!tag) return '';
    if (!installed()) return ' AND 1=0';
    const id = kind === 'gallery' ? 'assets.id' : 'CAST(m.id AS text)';
    params.push(tag);
    return ` AND ${id} IN (SELECT labels.source_id FROM (${projection(kind)}) labels
        WHERE jsonb_exists(labels.tags,CAST(? AS text)))`;
}

function labels(kind, rows) {
    if (!rows.length || !installed()) return;
    const result = db.query(`SELECT source_id, tags FROM (${projection(kind)}) labels
        WHERE source_id IN (SELECT jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(rows.map(row => String(row.id)))]);
    const byId = new Map(rows.map(row => [String(row.id), row]));
    for (const row of result.rows) {
        const item = byId.get(row.source_id);
        if (item && Array.isArray(row.tags)) item.ai_tags = [...new Set([...(item.ai_tags || []), ...row.tags])];
    }
}

function facets(kind) {
    if (!installed()) return [];
    return db.query(`SELECT topic AS name, count(DISTINCT source_id)::integer AS count
        FROM (${projection(kind)}) labels CROSS JOIN LATERAL jsonb_array_elements_text(labels.tags) AS t(topic)
        GROUP BY topic ORDER BY count DESC,topic`).rows;
}
// A creator can receive results without replacing the thread during a reply.
function post(id) {
    if (!installed() || !/^[1-9]\d{0,17}$/.test(id)) return null;
    const row = db.query(`SELECT m.id, COALESCE(pc.category,'chat') AS category,
            CASE WHEN j.state='ready' AND COALESCE(photo.state,'ready')='ready'
              THEN 'ready' ELSE 'pending' END AS state
        FROM messages m JOIN content_ai.jobs j ON j.kind='message' AND j.source_id=CAST(m.id AS text)
        LEFT JOIN plaza_cards pc ON pc.message_id=m.id
        LEFT JOIN content_ai.gallery g ON g.id=pc.asset_id
        LEFT JOIN content_ai.jobs photo ON photo.kind='gallery' AND photo.source_id=g.id
        WHERE m.id=$1 AND m.status='approved' AND m.article_id IS NULL AND m.parent_id IS NULL`, [id]).rows[0];
    if (!row) return null;
    labels('plaza', [row]);
    return { state: row.state, current: row.category, tags: row.ai_tags || [] };
}
module.exports = { filter, labels, facets, post };
