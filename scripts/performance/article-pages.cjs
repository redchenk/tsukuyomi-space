// Exercise repository reads on two independent SQLite fixtures. The comparison
// uses the same explicit snapshots in both builds and checks every returned
// field before keeping timings. No database or server supplied by the user.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const size = 6000;
const warmups = 2;
const repetitions = 11;
const now = Date.parse('2026-12-14T04:00:00Z');
const normal = 'a'.repeat(24);
const sparse = 'b'.repeat(24);

function fixture(project, dir, connections) {
    const load = createRequire(path.join(project, 'package.json'));
    const file = path.join(dir, 'pages.sqlite');
    fs.mkdirSync(dir);
    Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: randomBytes(32).toString('hex'),
        DATA_DIR: dir, DB_PATH: file, ROOM_WEATHER_OFFLINE: 'true', APP_RELEASES_OFFLINE: 'true' });
    const db = load('./backend/db');
    assert.equal(db.name, file, 'Expected an isolated SQLite database');
    connections.push(db);
    load('./backend/db/migrations/init').initDatabase();
    db.transaction(() => {
        db.prepare("UPDATE articles SET status = 'draft'").run();
        const snapshot = db.prepare('INSERT INTO article_discovery_snapshots(id,day,created_at,revision) VALUES(?,?,?,1)');
        for (const id of [normal, sparse]) snapshot.run(id, '2026-12-14', now);
        const add = db.prepare(`INSERT INTO articles(title, category, content, excerpt, created_at, published_at, updated_at)
            VALUES(?,?,?,?,?,?,?)`);
        const place = db.prepare(`INSERT INTO article_discovery_items
            (snapshot_id,article_id,position,score,recommended,slot,routine) VALUES(?,?,?,?,?,'rest',?)`);
        const body = '合成图文样本，以段落表示素材整理和创作笔记。\n\n'.repeat(20);
        for (let i = 0; i < size; i++) {
            const time = new Date(now - (size - i) * 60000).toISOString();
            const task = i % 10 === 0 ? 1 : 0;
            const id = add.run('创作笔记 ' + i, task ? '任务' : '二创', body + i, i % 4 ? '图文简介' : '', time, time, time).lastInsertRowid;
            place.run(normal, id, i, size - i, 1 - task, task);
            // In the second snapshot, tasks occupy every leading position.
            place.run(sparse, id, task ? i / 10 : size / 10 + i, size - i, 1 - task, task);
        }
    })();
    return load('./backend/repositories/article-repository');
}

const queries = {
    latest: repo => repo.listArticles({ sort: 'latest', limit: 6, offset: 0, now }),
    featured: repo => repo.listArticles({ sort: 'featured', limit: 6, offset: 0, now, snapshot: normal }),
    deep: repo => repo.listArticles({ sort: 'featured', limit: 6, offset: 5940, now, snapshot: normal }),
    sparse: repo => repo.listArticles({ sort: 'featured', limit: 6, offset: 0, now, snapshot: sparse }),
    recent: repo => repo.listRecentPublishedArticles(8)
};

function compare(repos) {
    const timings = {};
    for (const [name, read] of Object.entries(queries)) {
        const samples = { before: [], after: [] };
        for (let i = -warmups; i < repetitions; i++) {
            const pair = {};
            for (const variant of i % 2 ? ['after', 'before'] : ['before', 'after']) {
                const start = performance.now();
                pair[variant] = read(repos[variant]);
                const elapsed = performance.now() - start;
                if (i >= 0) samples[variant].push(+elapsed.toFixed(3));
            }
            assert.deepEqual(pair.after, pair.before);
            if (name === 'recent') assert.equal(pair.after.length, 8);
            else {
                assert.equal(pair.after.total, size);
                assert.equal(pair.after.articles.length, 6);
            }
        }
        timings[name] = samples;
        console.log(name, 'all rows identical');
    }
    return timings;
}

function main() {
    if (!process.argv[2] || !process.argv[3]) throw new Error('Usage: npm run perf:queries -- baseline-directory output.json');
    const base = fs.realpathSync(process.argv[2]);
    const output = path.resolve(process.argv[3]);
    const root = fs.realpathSync(path.resolve(__dirname, '../..'));
    assert.notEqual(base, root, 'Provide an independent local baseline');
    require('../../tests/fixtures/isolated-env.cjs')();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-pages-'));
    const connections = [];
    try {
        const before = fixture(base, path.join(tmp, 'before'), connections);
        const after = fixture(root, path.join(tmp, 'after'), connections);
        const versions = connections.map(db => db.prepare('SELECT sqlite_version() AS v').get().v);
        assert.equal(versions[0], versions[1]);
        const timings = compare({ before, after });
        const report = { node: process.version, sqlite: versions[0], size, repetitions, warmups, timings };
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    } finally {
        for (const db of connections) db.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

if (require.main === module) main();
module.exports = { names: Object.keys(queries), size, repetitions, warmups };
