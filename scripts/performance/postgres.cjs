'use strict';

// Opt-in integration check. Needs pg-native and PostgreSQL binaries in PATH.
// Never use the caller's database, data directory or network listener.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function seed(db) {
    db.exec(`INSERT INTO users(id, username, nickname, email, password_hash)
        VALUES('author-test','moontest','画师','author@example.invalid','unused')`);
    const add = db.prepare(`INSERT INTO articles
        (author_id, title, content, category, status, published_at, updated_at, created_at, pinned_at)
        VALUES('author-test', ?, ?, ?, ?, ?, ?, ?, ?)`);
    const content = '## 夜空的颜色\n\n我把今晚的星光收集起来，试着画出月亮照进窗户时，一束光在地板上停留的样子。\n\n'.repeat(12);
    const visit = db.prepare(`INSERT INTO stats(event_type, visitor_key, visit_day, event_data)
        VALUES('view', ?, date('now', '+8 hours', ?), '{}')`);
    const draw = db.prepare(`INSERT INTO pixel_artworks(title, description, author_id, size, width, height, palette, pixels)
        VALUES(?, '夜晚', 'author-test', 8, 8, 8, '["#123456"]', ?)`);
    db.transaction(() => {
        for (let i = 0; i < 54; i++) {
            const date = new Date(Date.UTC(2026, 10, 1, 0, Math.floor(i / 2))).toISOString();
            add.run('Moon_% ' + i, content + i, i < 20 ? '二创' : '任务', i % 9 ? 'published' : 'draft',
                date, date, date, i === 4 ? date : null);
        }
        for (const days of [0, 1, 6, 7, 29, 30]) visit.run('192.0.2.1', '-' + days + ' days');
        for (let i = 0; i < 4; i++) draw.run('月亮 ' + i, JSON.stringify(Array(64).fill(0)));
        for (const status of ['pending', 'approved']) {
            db.prepare("INSERT INTO messages(author,content,status) VALUES('访客','晚上好',?)").run(status);
        }
    })();
}

function compareReads(db) {
    const stats = require('../../backend/repositories/stats-repository');
    const articles = require('../../backend/repositories/article-repository');
    const drawings = require('../../backend/repositories/pixel-art-repository');
    const results = {
        published: articles.countPublishedArticles(),
        latestFour: articles.listRecentPublishedArticles(4),
        recent: articles.listRecentPublishedArticles(30),
        cover: drawings.latestImageReference(),
        drawings: drawings.countArtworks(),
        feed: drawings.listFeedItems(3),
        messages: stats.messageCount(),
        pending: stats.pendingMessageCount(),
        keyed: stats.analyticsViewCounters()
    };
    const now = Date.UTC(2026, 10, 10, 16);
    for (const sort of ['pinned', 'latest', 'featured', 'daily']) {
        results[sort] = articles.listArticles({ sort, limit: 5, offset: 0, now });
        for (const query of ['MOON_%', '星光', 'missing']) {
            results[sort + '/' + query] = articles.listArticles({
                sort, limit: 4, offset: 1, category: '二创', query, now, snapshot: results[sort].snapshot
            });
        }
    }
    assert.ok(results['latest/MOON_%'].total > 4 && results.daily.total > 0);
    // Roll back writes so both engines start from the same keyed-only state.
    db.exec('BEGIN');
    try {
        const legacy = db.prepare("INSERT INTO stats(event_type, event_data) VALUES ('view', ?)");
        for (const event of ['{"ip":"192.0.2.1"}', 'malformed', 'malformed', '']) legacy.run(event);
        const guest = { visitorKey: 'visitor:one', browserKey: 'browser', eventData: '{}' };
        results.guest = stats.recordDailyView(guest);
        results.member = stats.recordDailyView({ ...guest, visitorKey: 'user:one', authenticated: true });
        results.duplicate = stats.recordDailyView(guest);
        results.visitor = stats.findDailyViewByVisitorKey('user:one');
        results.legacy = stats.analyticsViewCounters();
        results.days = stats.historicalVisitDays('1970-01-01', '2500-01-01');
    } finally {
        db.exec('ROLLBACK');
    }
    return results;
}

function compareArticleWrites(db) {
    const writes = require('../../backend/services/article-write');
    const media = require('../../backend/services/article-media');
    const articles = require('../../backend/repositories/article-repository');
    const payload = () => ({
        title: '双引擎回归', content: '月光', category: '其他',
        publishDate: '2026-11-02', authorId: 'author-test', mediaAssetIds: ['fixture-asset']
    });
    const revision = () => db.prepare('SELECT revision FROM article_discovery_state WHERE id = 1').get().revision;
    const owner = () => db.prepare("SELECT article_id FROM article_assets WHERE id = 'fixture-asset'").get().article_id;
    const attach = media.attachAssetsToArticle;
    const results = {};
    const start = revision();
    // Keep the source database unchanged for the cross-engine import.
    db.exec('BEGIN');
    try {
        db.prepare(`INSERT INTO article_assets(id, owner_id, asset_type, mime_type, url, storage_key, metadata)
            VALUES('fixture-asset','author-test','image','image/png','/asset.png','local.png','{}')`).run();
        const { id } = writes.createArticle(payload());
        assert.equal(owner(), id);
        results.attached = revision() - start;
        media.attachAssetsToArticle = (...args) => {
            attach(...args);
            throw new Error('Aborted fixture');
        };
        assert.throws(() => writes.updateUserArticle(id, { ...payload(), title: '未保存' }), /Aborted fixture/);
        media.attachAssetsToArticle = attach;
        assert.equal(articles.findArticleById(id).title, payload().title);
        results.rolledBack = revision() - start;
        results.authorEdit = writes.updateUserArticle(id, { ...payload(), title: '新标题' }).title;
        results.adminEdit = writes.updateArticle(id, payload()).title;
        results.drafted = writes.updateManagedArticle(id, { ...payload(), status: 'draft' });
        results.published = writes.toggleArticleStatus(id);
        results.pinned = Boolean(writes.toggleArticlePin(id)?.pinnedAt);
        results.deleted = writes.deleteArticle(id);
        assert.equal(owner(), null);
        assert.equal(writes.deleteArticle(id), 0);
        results.revisions = revision() - start;
        assert.deepEqual(results, {
            attached: 1, rolledBack: 1, authorEdit: '新标题', adminEdit: '双引擎回归',
            drafted: 1, published: 'published', pinned: true, deleted: 1, revisions: 7
        });
        return results;
    } finally {
        media.attachAssetsToArticle = attach;
        db.exec('ROLLBACK');
    }
}

function snapshot() {
    const db = require('../../backend/db');
    try {
        require('../../backend/db/migrations/init').initDatabase();
        if (db.dialect !== 'postgres') seed(db);
        const results = compareReads(db);
        for (const [key, value] of Object.entries(compareArticleWrites(db))) results['write/' + key] = value;
        return results;
    } finally {
        db.close();
    }
}

function main() {
    require('../../tests/fixtures/isolated-env.cjs')(['NODE_PATH']);
    require.resolve('pg-native');
    // A short path keeps the private Unix socket below macOS's path limit.
    const temp = fs.mkdtempSync('/tmp/tsu-pg-');
    const data = path.join(temp, 'data');
    const file = path.join(temp, 'source.db');
    const output = path.join(temp, 'sqlite.json');
    const url = 'host=' + temp + ' port=54973 user=ts_fixture dbname=postgres';
    let started = false;
    try {
        Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: temp, DB_PATH: file, JWT_SECRET: randomBytes(32).toString('hex') });
        // The DB singleton and all repositories must start in a fresh process.
        const child = "require('node:fs').writeFileSync(process.argv[2], JSON.stringify(require(process.argv[1]).snapshot()))";
        execFileSync(process.execPath, ['-e', child, __filename, output], { stdio: 'inherit' });
        const expected = JSON.parse(fs.readFileSync(output, 'utf8'));
        execFileSync('initdb', ['-D', data, '--no-locale', '-E', 'UTF8', '--auth-local=trust', '--auth-host=reject', '-U', 'ts_fixture']);
        execFileSync('pg_ctl', ['-D', data, '-l', path.join(temp, 'postgres.log'), '-o', `-k ${temp} -p 54973 -h ''`, 'start']);
        started = true;
        process.env.DATABASE_URL = url;
        require('../import-postgres.cjs').importDatabase(file, url);
        execFileSync(process.execPath, [path.resolve(__dirname, '../../deploy/postgres-pilot/dialect-roundtrip.cjs')], { stdio: 'inherit' });
        const actual = JSON.parse(JSON.stringify(snapshot()));
        for (const key of Object.keys(expected)) assert.deepStrictEqual(actual[key], expected[key], key);
        console.log('PASS ' + Object.keys(expected).length + ' SQLite / PostgreSQL comparisons on ' +
            execFileSync('postgres', ['--version'], { encoding: 'utf8' }).trim());
    } finally {
        if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'fast', 'stop']);
        fs.rmSync(temp, { force: true, recursive: true });
    }
}

module.exports = { snapshot };
if (require.main === module) main();
