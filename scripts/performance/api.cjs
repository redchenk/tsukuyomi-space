// Local HTTP measurements on a repeatable, throw-away SQLite database.
// No endpoints, data paths or credentials are read from a developer environment.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const { randomBytes } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const output = path.resolve(process.argv[2] || '.codex_tmp/api.json');
const project = path.resolve(process.argv[3] || '.');
if (process.argv.length > 5 || (process.argv[4] && process.argv[4] !== '--clear-response-cache')) {
    throw new Error('Usage: node scripts/performance/api.cjs output.json project [--clear-response-cache]');
}
const clearBetween = process.argv[4] === '--clear-response-cache';
const load = createRequire(path.join(project, 'package.json'));
const counts = { articles: 600, views: 30000, messages: 500 };
const repetitions = 30;
const endpoints = [
    '/api/health', '/api/stats', '/api/hub-preview', '/api/hub-preview?view=home',
    '/api/articles?sort=latest&limit=6', '/api/messages?view=plaza&limit=8', '/', '/hub', '/stage'
];

function seed(db) {
    const article = db.prepare(`INSERT INTO articles(title,excerpt,content,category,status,published_at,updated_at,created_at)
        VALUES(?,?,?,?, 'published', ?, ?, ?)`);
    const visit = db.prepare("INSERT INTO stats(event_type,visitor_key,visit_day,event_data) VALUES('view',?,date('now','+8 hours',?),?)");
    const message = db.prepare("INSERT INTO messages(author, content, status) VALUES ('旅人',?,'approved')");
    db.transaction(() => {
        const body = '这里是月读空间的本地性能测量样本，包含标题、段落与图片链接。\n\n'.repeat(20);
        for (let i = 0; i < counts.articles; i++) {
            const date = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
            article.run('创作手记 ' + i, i % 4 ? '一篇公开文章的简介' : '', body + i, i % 10 ? '二创' : '任务', date, date, date);
        }
        for (let i = 0; i < counts.views; i++) visit.run('sample-' + i % 500, '-' + Math.floor(i / 500) + ' days', '{"path":"/hub"}');
        for (let i = 0; i < counts.messages; i++) message.run('一条公开留言 ' + i);
    })();
}

function summarize(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const p = ratio => +sorted[Math.ceil(values.length * ratio) - 1].toFixed(3);
    return { p50: p(0.5), p95: p(0.95), values };
}

async function measure(origin, url, cache) {
    const times = [];
    let bytes;
    for (let i = -3; i < repetitions; i++) {
        // Only evict the response cache in this disposable server, outside
        // the measured interval. Keep SQLite, connections and JIT state warm.
        if (clearBetween) cache.clear();
        const start = performance.now();
        const res = await fetch(origin + url, { redirect: 'error', headers: { 'Accept-Encoding': 'identity' } });
        const data = await res.text();
        const elapsed = performance.now() - start;
        if (!res.ok || (url.startsWith('/api/') && JSON.parse(data).success === false)) throw new Error(url + ' HTTP ' + res.status);
        bytes = Buffer.byteLength(data);
        if (i >= 0) times.push(+elapsed.toFixed(3));
    }
    return { bytes, ...summarize(times) };
}

async function main() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-perf-'));
    require('../../tests/fixtures/isolated-env.cjs')();
    Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: path.join(tmp, 'perf.sqlite'), DATA_DIR: tmp,
        JWT_SECRET: randomBytes(32).toString('hex'), ROOM_WEATHER_OFFLINE: 'true', APP_RELEASES_OFFLINE: 'true' });
    let db, server;
    try {
        const app = load('./backend/app').createApp();
        db = load('./backend/db');
        seed(db);
        server = app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const origin = 'http://127.0.0.1:' + server.address().port;
        const cache = load('./backend/services/response-cache');
        const report = {
            node: process.version, sqlite: db.prepare('SELECT sqlite_version() AS v').get().v,
            responseCache: clearBetween ? 'cleared' : 'preserved', counts, repetitions, routes: {}
        };
        for (const url of endpoints) {
            const result = await measure(origin, url, cache);
            report.routes[url] = result;
            console.log(url, result.p50, result.p95, result.bytes);
        }
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.writeFileSync(output, JSON.stringify(report, null, 2));
    } finally {
        server?.close();
        db?.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
