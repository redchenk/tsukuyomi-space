'use strict';

const fs = require('node:fs');
const { setTimeout: wait } = require('node:timers/promises');
const { createClassifier, classifyImage } = require('../content-ai/classifier');
const { unique } = require('../content-ai/tags');
const { createJobs, IMAGE_KINDS } = require('../content-ai/jobs');
const { createEncoder, prepareImage, imageBytes } = require('../content-ai/vision');
const { renderPixelArtworkPng } = require('../services/pixel-art-image');

function lowResources() {
    if (process.platform !== 'linux') return false;
    const freeKiB = Number(fs.readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)/m)?.[1] || 0);
    const load = Number(fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]);
    return freeKiB < 832 * 1024 || load >= 1.7;
}

function createWorker({ jobs, encoder, classifier = createClassifier(), readImage }) {
    async function step() {
        const job = jobs.claim();
        if (!job) return null;
        try {
            const doc = jobs.source(job);
            if (!doc) { jobs.discard(job); return job; }
            let result;
            if (IMAGE_KINDS.has(job.kind)) {
                const buffer = doc.pixel ? renderPixelArtworkPng(doc.pixel) : await readImage(doc.asset);
                const image = await prepareImage(buffer);
                const scores = await encoder.encode(image.frame);
                if (doc.pixel) {
                    const text = await classifier.classifyText(doc, jobs.categories());
                    result = classifyImage(doc, image, scores);
                    result.tags = unique(['像素画', ...result.tags, ...text.tags]);
                } else result = classifyImage(doc, image, scores);
            } else {
                const categories = jobs.categories();
                result = await classifier.classifyText(doc, categories);
                if (doc.routine && categories.includes('任务')) result = { ...result, category: '任务', weak: false };
            }
            jobs.finish(job, result);
        } catch (error) {
            const reason = ['IMAGE_UNAVAILABLE', 'VISION_UNAVAILABLE', 'CATEGORY_CHANGED'].includes(error.code) ?
                error.code : error.sqlState ? 'DATABASE' : IMAGE_KINDS.has(job.kind) ? 'IMAGE_READ' : 'SEMANTIC_UNAVAILABLE';
            jobs.retry(job, reason);
            // Do not log the item identifier, prompt, account or storage URL.
            console.warn(JSON.stringify({ component: 'public-analysis', kind: job.kind, reason }));
        }
        return job;
    }
    return { step };
}

async function main() {
    if (process.env.SITE_CONTENT_AI === 'false') return;
    if (!process.env.DATABASE_URL || process.env.SITE_DB_ENGINE !== 'postgres') throw new Error('Requires PostgreSQL');
    const db = require('../db');
    const jobs = createJobs(db);
    const { projectRoot } = require('../config');
    const storage = require('../services/object-storage');
    const sharp = require('sharp');
    sharp.cache(false);
    sharp.concurrency(1);
    const encoder = createEncoder({
        python: process.env.CONTENT_AI_PYTHON || '/var/lib/tsukuyomi-space/local-memory/venv/bin/python',
        models: process.env.CONTENT_AI_MODELS || '/var/lib/tsukuyomi-content-analysis/models'
    });
    const { step } = createWorker({ jobs, encoder, readImage: asset => imageBytes(asset, projectRoot, storage) });
    const shutdown = new AbortController();
    const stop = () => shutdown.abort();
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    let lastHeartbeat = 0;
    try {
        jobs.syncReferences();
        while (!shutdown.signal.aborted) {
            const paused = lowResources();
            if (Date.now() - lastHeartbeat > 10000) {
                jobs.heartbeat(paused);
                lastHeartbeat = Date.now();
            }
            const job = paused ? null : await step();
            // Pause between historical items. Every new claim checks live edits first.
            const delay = paused ? 5000 : !job ? 850 : !job.priority ? 90 :
                IMAGE_KINDS.has(job.kind) ? 650 : 2400;
            await wait(delay, null, { signal: shutdown.signal }).catch(error => {
                if (error.name !== 'AbortError') throw error;
            });
        }
    } finally {
        encoder.stop();
        db.close();
    }
}

if (require.main === module) main().catch(error => {
    console.error(JSON.stringify({ component: 'public-analysis', reason: error?.sqlState || 'START_OR_TICK_FAILED' }));
    process.exitCode = 1;
});

module.exports = { createWorker, lowResources };
