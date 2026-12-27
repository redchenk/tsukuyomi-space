'use strict';

const db = require('../db');

// Optional PostgreSQL service. Local SQLite development, older nodes and a
// paused rollout must still be able to publish/read with the normal defaults.
function installed() {
    return process.env.SITE_CONTENT_AI !== 'false' && db.dialect === 'postgres' &&
        Boolean(db.query("SELECT to_regclass('content_ai.worker') IS NOT NULL AS ok").rows[0].ok);
}
function status() {
    if (!installed()) return { enabled: false, online: false, paused: false };
    const row = db.query(`SELECT heartbeat>now()-interval '90 seconds' AS online, paused
        FROM content_ai.worker WHERE id=1`).rows[0];
    return { enabled: true, online: Boolean(row?.online), paused: Boolean(row?.paused) };
}
const allowed = new Set(['article', 'gallery', 'pixel']);
function item(kind, id) {
    if (!allowed.has(kind) || !id || id.length > 200 || !installed()) return null;
    const row = db.query(`SELECT j.automatic, j.state, j.method, j.weak, j.suggested, j.tags,
        CASE WHEN j.kind='article' THEN (SELECT category FROM articles WHERE id::text=j.source_id)
             WHEN j.kind='gallery' THEN (SELECT meta->>'category' FROM content_ai.gallery WHERE id=j.source_id)
        END AS current_category
        FROM content_ai.jobs j JOIN content_ai.sources s USING(kind,source_id)
        WHERE j.kind=$1 AND j.source_id=$2`, [kind, id]).rows[0];
    if (!row) return null;
    const ready = row.state === 'ready';
    return {
        automatic: Boolean(row.automatic), state: row.state, current: row.current_category || '',
        suggestion: ready ? row.suggested : '', method: ready ? row.method : '',
        tentative: ready && Boolean(row.weak), tags: ready && Array.isArray(row.tags) ? row.tags.slice(0, require('../content-ai/tags').limit) : []
    };
}

function overview() {
    const health = status();
    if (!health.enabled) return { ...health, groups: [] };
    const stats = db.query(`SELECT kind, count(*) AS total,
        count(*) FILTER(WHERE state='ready') AS ready,
        count(*) FILTER(WHERE state='failed') AS failed,
        count(*) FILTER(WHERE state='retry') AS retry,
        count(*) FILTER(WHERE automatic AND state='ready') AS automatic,
        count(*) FILTER(WHERE state='ready' AND method='vision') AS visual,
        max(finished_at) AS latest
        FROM content_ai.jobs GROUP BY kind ORDER BY kind`).rows;
    const topics = db.query(`SELECT tag AS name, count(*) AS total FROM content_ai.jobs j
        CROSS JOIN LATERAL jsonb_array_elements_text(j.tags) AS topic(tag)
        WHERE j.state='ready' AND j.kind IN ('article','gallery','inline','pixel','reference','link')
        GROUP BY tag HAVING count(*)>=2 ORDER BY count(*) DESC,tag LIMIT 6`).rows;
    return { ...health, groups: stats, topics };
}

function retryFailed() {
    if (!installed()) return 0;
    // Keep the work bounded even if a storage outage affected the entire backlog.
    return db.query(`WITH batch AS (
        SELECT kind,source_id FROM content_ai.jobs WHERE state='failed' ORDER BY available_at
        FOR UPDATE SKIP LOCKED LIMIT 100
    ) UPDATE content_ai.jobs j SET state='pending', attempts=0, available_at=now(), reason=NULL,
        generation=nextval('content_ai.revision') FROM batch
        WHERE j.kind=batch.kind AND j.source_id=batch.source_id`).changes;
}

module.exports = { installed, status, item, overview, retryFailed };
