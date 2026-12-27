'use strict';

const { staticDocuments } = require('../services/site-knowledge-corpus');
const { articleText } = require('./classifier');
const { routineReason } = require('../services/article-content-policy');

const VERSION = 'public-v2:bge-46fbe35:clip-6b7c523';
const IMAGE_KINDS = new Set(['gallery', 'inline', 'pixel']);
const IMAGE_SECTIONS = new Set(['illustration', 'scene', 'still']);
const tables = {
    article: 'articles', gallery: 'article_assets', inline: 'article_assets', pixel: 'pixel_artworks',
    message: 'messages', discussion: 'gallery_comments', chat: 'community_messages', link: 'friend_links'
};
const fields = {
    article: 'title,excerpt,content,content_format,tags,category',
    gallery: 'id,mime_type,metadata,storage_key', inline: 'id,mime_type,metadata,storage_key',
    pixel: 'title,description,size,width,height,background_color,palette,pixels',
    message: 'content AS text,article_id,parent_id', discussion: 'content AS text', chat: 'content AS text',
    link: 'name AS title,description AS text'
};

function createJobs(db, documents = staticDocuments()) {
    if (db?.dialect !== 'postgres') throw new Error('Content analysis requires PostgreSQL');
    const refs = new Map(documents.map(doc => [doc.id, doc]));
    const run = (query, ...params) => db.query(query, params);
    const one = (query, ...params) => run(query, ...params).rows[0];
    const categories = () => run("SELECT name FROM article_categories WHERE name<>'公告' ORDER BY id").rows.map(r => r.name);

    const syncReferences = db.transaction(() => {
        for (const doc of refs.values()) {
            run(`INSERT INTO content_ai.jobs AS j(kind,source_id,source_hash,priority)
                VALUES('reference',$1,$2,12) ON CONFLICT(kind,source_id) DO UPDATE SET
                generation=excluded.generation, source_hash=excluded.source_hash, queued_at=excluded.queued_at,
                available_at=excluded.available_at, state='pending', attempts=0, lease_until=NULL, suggested=NULL,
                tags='[]', finished_at=NULL, reason=NULL, method=NULL WHERE j.source_hash IS DISTINCT FROM excluded.source_hash`,
            doc.id, doc.revision);
        }
        for (const { source_id } of run("SELECT source_id FROM content_ai.jobs WHERE kind='reference'").rows) {
            if (!refs.has(source_id)) run("DELETE FROM content_ai.jobs WHERE kind='reference' AND source_id=$1", source_id);
        }
    });

    function heartbeat(paused) {
        run(`INSERT INTO content_ai.worker(id,heartbeat,model_version,paused) VALUES(1,clock_timestamp(),$1,$2)
            ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat, model_version=excluded.model_version, paused=excluded.paused`,
        VERSION, paused);
    }

    // One bounded lease. An expired attempt cannot complete a replacement lease,
    // even when the source generation has not changed.
    function claim() {
        return one(`WITH next AS (
            SELECT kind,source_id FROM content_ai.jobs
            WHERE (state IN ('pending','retry') AND available_at<=now()) OR (state='running' AND lease_until<now())
            ORDER BY priority,available_at,queued_at,kind,source_id FOR UPDATE SKIP LOCKED LIMIT 1
        ) UPDATE content_ai.jobs j SET state='running', attempts=j.attempts+1, lease_until=now()+interval '100 seconds'
            FROM next WHERE j.kind=next.kind AND j.source_id=next.source_id RETURNING j.*`);
    }

    function source(job, lock = false) {
        const { kind, source_id: id } = job;
        if (kind === 'reference') {
            const doc = refs.get(id);
            if (!doc || doc.revision !== job.source_hash) return null;
            return { title: doc.title, text: doc.sections.map(s => (s.title || '') + ' ' + (s.text || '')).join(' ') };
        }
        if (!Object.hasOwn(tables, kind)) return null;
        const row = one(`SELECT ${fields[kind]} FROM public.${tables[kind]} AS item WHERE id=$1
            AND EXISTS(SELECT 1 FROM content_ai.sources WHERE kind=$2 AND source_id=$3)
            ${lock ? 'FOR UPDATE OF item' : ''}`, id, kind, id);
        if (!row) return null;
        if (kind === 'article') return lock ? row : {
            ...articleText(row), routine: Boolean(routineReason({ ...row, category: '' }))
        };
        if (kind === 'gallery' || kind === 'inline') {
            row.metadata = JSON.parse(row.metadata);
            return { asset: row, title: row.metadata.title || row.metadata.alt || '', text: row.metadata.description || '' };
        }
        if (kind === 'pixel') {
            return { title: row.title, text: row.description, pixel: {
                ...row, palette: JSON.parse(row.palette), pixels: JSON.parse(row.pixels)
            } };
        }
        return row;
    }

    const matches = `kind=$1 AND source_id=$2 AND generation=$3 AND attempts=$4 AND state='running'`;
    const key = j => [j.kind, j.source_id, j.generation, j.attempts];
    function discard(job) {
        return run(`DELETE FROM content_ai.jobs WHERE ${matches}`, ...key(job)).changes;
    }
    function retry(job, reason) {
        const delay = Math.min(3600, 15 * 2 ** Math.min(8, job.attempts - 1));
        return run(`UPDATE content_ai.jobs SET state=CASE WHEN attempts>=7 THEN 'failed' ELSE 'retry' END,
            lease_until=NULL, available_at=now()+($5::integer * interval '1 second'),reason=$6 WHERE ${matches}`,
        ...key(job), delay, reason).changes;
    }

    const finish = db.transaction((job, result) => {
        // Use the same lock order as the publishing triggers: source, then job.
        // Comments/links are never mutated, so the generation check suffices.
        const write = job.automatic && ['article', 'gallery', 'message'].includes(job.kind);
        const original = source(job, write);
        if (!one(`SELECT 1 FROM content_ai.jobs WHERE ${matches} AND lease_until>now() FOR UPDATE`, ...key(job))) return false;
        if (!original) { discard(job); return false; }
        const category = result.category;
        if (IMAGE_KINDS.has(job.kind) ? !IMAGE_SECTIONS.has(category) : !categories().includes(category)) {
            throw Object.assign(new Error('Category no longer available'), { code: 'CATEGORY_CHANGED' });
        }
        if (write) {
            run("SELECT set_config('tsukuyomi.classifying','yes',true)");
            if (job.kind === 'article' && original.category !== category && original.category !== '公告') {
                // Use the adapter's write path so site_quality, site_noindex and
                // the searchable excerpt stay in sync with the new category.
                db.prepare("UPDATE articles SET category=? WHERE id=? AND status='published'").run(category, job.source_id);
                run('UPDATE public.article_discovery_state SET revision=revision+1 WHERE id=1');
            } else if (job.kind === 'gallery') {
                const meta = original.asset.metadata;
                if (!String(meta.category || '').trim() || meta.categorySource === 'auto') {
                    run('UPDATE public.article_assets SET metadata=$1 WHERE id=$2',
                        JSON.stringify({ ...meta, category, categorySource: 'auto' }), job.source_id);
                }
            } else if (job.kind === 'message' && original.article_id == null && original.parent_id == null) {
                // Never update creator-selected cards, including an explicit chat choice.
                const label = category === '二创' && !result.weak ? 'creative' : 'chat';
                const opted = one('SELECT 1 FROM content_ai.plaza_auto WHERE message_id=$1', job.source_id);
                if (opted) {
                    run(`UPDATE public.plaza_cards SET category=CASE WHEN asset_id IS NOT NULL THEN 'creative' ELSE $1 END
                        WHERE message_id=$2`, label, job.source_id);
                } else if (label === 'creative') {
                    const inserted = run(`INSERT INTO public.plaza_cards(message_id,category,has_title)
                        VALUES($1,'creative',0) ON CONFLICT(message_id) DO NOTHING`, job.source_id);
                    if (inserted.changes) run('INSERT INTO content_ai.plaza_auto(message_id) VALUES($1)', job.source_id);
                }
            }
        }
        run(`UPDATE content_ai.jobs SET state='ready', suggested=$5, tags=$6::jsonb, method=$7, weak=$8,
            lease_until=NULL, reason=NULL, finished_at=clock_timestamp() WHERE ${matches}`,
        ...key(job), category, JSON.stringify(result.tags), result.method, result.weak);
        return true;
    });
    return { heartbeat, syncReferences, categories, source, claim, finish, retry, discard };
}

module.exports = { createJobs, IMAGE_KINDS, VERSION };
