'use strict';
const { once } = require('node:events');
const db = require('../backend/db');
const { createIndexer } = require('../backend/workers/site-knowledge-indexer');

async function exportPublic(snapshot) {
    if (!/^[0-9a-f]+-[0-9a-f]+-[0-9]+$/i.test(snapshot)) throw new Error('Invalid PostgreSQL snapshot');
    db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        db.query(`SET TRANSACTION SNAPSHOT '${snapshot}'`);
        const indexer = createIndexer({ db, now: () => 0, request: async (route, body) => {
            if (route === '/knowledge/catalog') return { documents: [] };
            if (route === '/knowledge/index-next') return { pending: false };
            if (route !== '/knowledge/put') throw new Error('Unexpected index operation');
            if (!process.stdout.write(JSON.stringify(body) + '\n')) await once(process.stdout, 'drain');
            return { saved: body.chunks.length };
        } });
        do { await indexer.tick(); } while (indexer.busy());
    } finally {
        db.query('ROLLBACK');
    }
}
process.env.SITE_KNOWLEDGE_ENABLED = 'true';
exportPublic(process.argv[2]).catch(() => { process.stderr.write('Public index export failed\n'); process.exitCode = 1; }).finally(() => db.close());

