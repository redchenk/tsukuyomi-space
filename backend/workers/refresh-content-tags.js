'use strict';

// One-shot enrichment of already classified public sources. The live queue has
// priority. Never replay finish(), which can change an automatic section.
const { setTimeout: wait } = require('node:timers/promises');
const { topicTags, textSamples, classifyImage } = require('../content-ai/classifier');
const { createJobs, IMAGE_KINDS } = require('../content-ai/jobs');
const { unique } = require('../content-ai/tags');
const { createEncoder, prepareImage, imageBytes } = require('../content-ai/vision');
const { renderPixelArtworkPng } = require('../services/pixel-art-image');
const { lowResources } = require('./content-analysis');

async function labels(job, doc, encoder, readImage) {
    const text = () => topicTags(textSamples(doc.title, doc.text).join(' ').toLowerCase());
    if (!IMAGE_KINDS.has(job.kind)) return text();
    const buffer = doc.pixel ? renderPixelArtworkPng(doc.pixel) : await readImage(doc.asset);
    const image = await prepareImage(buffer);
    const scores = await encoder.encode(image.frame);
    const result = classifyImage(doc, image, scores);
    return doc.pixel ? unique(['像素画', ...result.tags, ...text()]) : result.tags;
}

function save(db, job, tags) {
    return db.query(`UPDATE content_ai.jobs SET tags=$4::jsonb
        WHERE kind=$1 AND source_id=$2 AND generation=$3 AND state='ready' AND tags=$5::jsonb`,
    [job.kind, job.source_id, job.generation, JSON.stringify(tags), JSON.stringify(job.tags)]).changes;
}

async function main() {
    if (process.argv[2] !== '--apply' || process.env.SITE_CONTENT_AI === 'false' ||
        process.env.SITE_DB_ENGINE !== 'postgres' || !process.env.DATABASE_URL) throw new Error('Requires --apply and PostgreSQL');
    const db = require('../db');
    const { projectRoot } = require('../config');
    const storage = require('../services/object-storage');
    const sharp = require('sharp');
    sharp.cache(false);
    sharp.concurrency(1);
    const encoder = createEncoder({
        python: process.env.CONTENT_AI_PYTHON || '/var/lib/tsukuyomi-space/local-memory/venv/bin/python',
        models: process.env.CONTENT_AI_MODELS || '/var/lib/tsukuyomi-content-analysis/models'
    });
    const jobs = createJobs(db);
    try {
        const rows = db.query(`SELECT kind,source_id,generation::text,source_hash,tags FROM content_ai.jobs
            WHERE state='ready' ORDER BY CASE kind WHEN 'message' THEN 0 WHEN 'gallery' THEN 1 ELSE 2 END,kind,source_id`).rows;
        const stats = { total: rows.length, seen: 0, updated: 0, skipped: 0, errors: 0 };
        for (const row of rows) {
            if (stats.seen % 25 === 0 || IMAGE_KINDS.has(row.kind)) {
                while (lowResources() || db.query(`SELECT 1 FROM content_ai.jobs WHERE priority=0
                    AND state IN ('pending','running') LIMIT 1`).rows.length) await wait(1500);
            }
            try {
                const doc = jobs.source(row);
                if (!doc) stats.skipped++;
                else {
                    const tags = await labels(row, doc, encoder, asset => imageBytes(asset, projectRoot, storage));
                    if (JSON.stringify(tags) !== JSON.stringify(row.tags)) {
                        if (save(db, row, tags)) stats.updated++;
                        else stats.skipped++;
                    }
                }
            } catch (error) {
                stats.errors++;
                if (stats.errors <= 5) console.warn(JSON.stringify({ kind: row.kind, code: error.sqlState || 'SOURCE_READ' }));
                if (stats.errors >= 10) throw error;
            }
            if (++stats.seen % 250 === 0) console.log(JSON.stringify(stats));
            await wait(IMAGE_KINDS.has(row.kind) ? 110 : 20);
        }
        console.log(JSON.stringify(stats));
        if (stats.errors) process.exitCode = 1;
    } finally {
        encoder.stop();
        db.close();
    }
}

if (require.main === module) main().catch(error => {
    console.error(JSON.stringify({ reason: error.sqlState || 'REFRESH_FAILED' }));
    process.exitCode = 1;
});
module.exports = { labels, save };
