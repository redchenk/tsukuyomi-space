const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');

const directory = mkdtempSync(join(tmpdir(), 'public-reads-'));
Object.assign(process.env, {
    NODE_ENV: 'test', DB_PATH: join(directory, 'test.db'), DATA_DIR: directory,
    JWT_SECRET: randomBytes(32).toString('hex'), DATABASE_URL: '', SITE_DB_ENGINE: 'sqlite', REDIS_URL: ''
});
const db = require('../backend/db');
require('../backend/db/migrations/init').initDatabase();
const stats = require('../backend/repositories/stats-repository');
const articles = require('../backend/repositories/article-repository');
const { readArticlePage } = require('../backend/services/article-list');
const cache = require('../backend/services/response-cache');
const { compile } = require('../backend/db/postgres/statements');

after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
});

test('visitor counters preserve day boundaries and legacy identity collisions', () => {
    db.exec('DELETE FROM stats');
    function check(today, week, month, total) {
        assert.deepEqual(stats.analyticsViewCounters(), { today, week, month, total });
        assert.deepEqual(stats.publicViewCounters(), { today, week, total });
        assert.deepEqual(stats.adminViewCounters(), { today, total });
        const dashboard = stats.adminViewCounters({ trend: true });
        assert.equal(dashboard.today, today);
        assert.equal(dashboard.total, total);
        assert.equal(dashboard.daily.length, 28);
        assert.equal(dashboard.daily.at(-1).visits, today || null);
        assert.equal(dashboard.daily.at(-2).visits, null);
        assert.equal(dashboard.daily.slice(-7).reduce((n, row) => n + (row.visits || 0), 0), week);
        for (const row of dashboard.daily) assert.deepEqual(Object.keys(row), ['day', 'visits', 'accounts']);
    }
    check(0, 0, 0, 0);
    const insert = db.prepare(`INSERT INTO stats(event_type, visitor_key, visit_day, event_data)
        VALUES('view', ?, date('now', '+8 hours', ?), '{}')`);
    for (const day of [0, 6, 7, 29, 30]) insert.run('192.0.2.1', '-' + day + ' days');
    insert.run('second', '0 days');
    check(2, 3, 5, 6);
    const legacy = db.prepare("INSERT INTO stats(event_type, visitor_key, visit_day, event_data) VALUES('view', ?, ?, ?)");
    legacy.run(null, null, '{"ip":"192.0.2.1"}');
    legacy.run('', '', '{"ip":"second"}');
    legacy.run(null, null, 'not JSON');
    legacy.run(null, null, 'not JSON');
    legacy.run(null, null, '');
    db.exec("INSERT INTO stats(event_type, event_data) VALUES('other', 'do not count')");
    check(4, 5, 7, 8);
    const days = stats.historicalVisitDays('1970-01-01', '2500-01-01');
    assert.deepEqual(days.map(row => row.visits), [1, 1, 1, 1, 4]);
});

test('bounded recent results match full ranking with drafts, tied dates, and a long run of task posts', () => {
    const add = db.prepare(`INSERT INTO articles(title, category, content, status, updated_at)
        VALUES(?, ?, '记录不同的画稿', ?, '2100-02-03')`);
    function check() {
        for (const limit of [1, 2, 4, 10, 30]) {
            const reference = db.prepare(`SELECT id FROM articles WHERE COALESCE(status, 'published') = 'published'
                ORDER BY article_is_routine(title, category, content, content_format),
                    COALESCE(updated_at, created_at, publish_date) DESC, id DESC LIMIT ?`).all(limit);
            assert.deepEqual(articles.listRecentPublishedArticles(limit).map(row => row.id), reference.map(row => row.id));
        }
    }
    for (let i = 0; i < 15; i++) add.run('插画过程 ' + i, '二创', 'published');
    add.run('未发布', '二创', 'draft');
    check();
    for (let i = 0; i < 65; i++) add.run('今天打卡 ' + i, '任务', 'published');
    check();
    add.run('冬至', '二创', 'published');
    check();
});

test('featured pages match the full ranking when positions tie and live posts change under a snapshot', () => {
    const { routineReason } = require('../backend/services/article-content-policy');
    const snapshot = randomBytes(12).toString('hex');
    const now = Date.parse('2026-12-14T09:00:00Z');
    const options = { sort: 'featured', now, snapshot };
    const add = db.prepare("INSERT INTO articles(title,category,content) VALUES(?,'技术',?)");
    const rank = db.prepare(`INSERT INTO article_discovery_items
        (snapshot_id, article_id, position, score, recommended, slot, routine) VALUES(?,?,?,?,?,?,?)`);
    const classify = (title, category, content, format) =>
        routineReason({ title, category, content, content_format: format }) ? 1 : 0;
    let checks = 0;
    db.function('article_is_routine', { deterministic: true }, (title, category, content, format) => {
        checks++;
        return classify(title, category, content, format);
    });
    db.exec('SAVEPOINT featured_pages');
    try {
        db.prepare('INSERT INTO article_discovery_snapshots(id,day,created_at,revision) VALUES(?,?,?,1)')
            .run(snapshot, '2026-12-14', now);
        const ids = Array.from({ length: 65 }, (_, i) => {
            const id = add.run('绘画教程 ' + i, '分镜与光线的练习过程 ' + i).lastInsertRowid;
            // The page boundary can split a tie. Some items were originally tasks.
            rank.run(snapshot, id, Math.floor(i / 3), i + 1, i % 2, 'slot-' + i, i % 7 === 0 ? 1 : 0);
            return id;
        });
        const reference = db.prepare(`SELECT a.id, r.score, r.recommended, r.routine, r.slot,
            article_is_routine(a.title, a.category, a.content, a.content_format) AS task
            FROM article_discovery_items r JOIN articles a ON a.id = r.article_id
            WHERE r.snapshot_id = ? AND a.status = 'published' ORDER BY task, r.position, a.id DESC`);
        function compare() {
            const ranked = reference.all(snapshot);
            const all = articles.listArticles({ ...options, limit: 100, offset: 0 });
            assert.equal(all.total, ranked.length);
            assert.deepEqual(all.articles.map(a => [a.id, a.featured_score, a.daily_recommended, a.discovery_slot]),
                ranked.map(a => [a.id, a.task && !a.routine ? a.score * 0.05 : a.score, a.task ? 0 : a.recommended, a.slot]));
            const ranges = [[1, 0], [2, 1], [6, 0], [6, 6], [5, 13], [6, 60], [6, 100]];
            const boundary = ranked.findIndex(row => row.task);
            if (boundary > 0) ranges.push([3, boundary - 1]);
            for (const [limit, offset] of ranges) {
                const page = articles.listArticles({ ...options, limit, offset });
                assert.deepEqual(page, { ...all, articles: all.articles.slice(offset, offset + limit) });
            }
        }
        assert.deepEqual(articles.listArticles({ ...options, limit: 2, offset: 0 }).articles.map(a => a.id),
            [ids[2], ids[1]]);
        assert.ok(checks > 0 && checks <= 4, 'stop classifying after the first page, including any tie');
        compare();
        db.prepare("UPDATE articles SET status='draft' WHERE id=?").run(ids[2]);
        db.prepare("UPDATE articles SET category='任务' WHERE id=?").run(ids[4]);
        db.prepare("UPDATE articles SET content='签到' WHERE id=?").run(ids[1]);
        compare();
        // Exercise both directions across the boundary, then an all-task list.
        const makeTask = db.prepare("UPDATE articles SET title='每日打卡' WHERE id=?");
        for (const id of ids.slice(0, 57)) makeTask.run(id);
        compare();
        db.prepare("UPDATE articles SET category='任务' WHERE id>=?").run(ids[0]);
        compare();
    } finally {
        db.exec('ROLLBACK TO featured_pages; RELEASE featured_pages');
        db.function('article_is_routine', { deterministic: true }, classify);
    }
});

test('latest and pinned pages defer excerpt generation while preserving filters, ties and page order', () => {
    const { summarizeArticle } = require('../backend/services/article-summary');
    const add = db.prepare(`INSERT INTO articles(title, content, category, published_at, pinned_at, status)
        VALUES(?, ?, 'page-order', ?, ?, ?)`);
    let calls = 0;
    db.function('article_auto_excerpt', { deterministic: true }, (content, format) => {
        calls++;
        return summarizeArticle(content, format);
    });
    db.exec('SAVEPOINT ordered_pages');
    try {
        for (let i = 0; i < 45; i++) {
            add.run('画稿 ' + i, '光影细节 ' + i, i % 3 ? '2026-12-14' : '2026-12-11',
                i % 7 ? null : '2026-12-12', i % 11 ? 'published' : 'draft');
        }
        const filters = { category: 'page-order', limit: 5, offset: 3 };
        const recent = articles.listArticles({ ...filters, sort: 'latest' });
        assert.equal(calls, filters.limit);
        assert.equal(recent.total, 40);
        for (const sort of ['latest', 'pinned']) {
            const query = `SELECT id, content FROM articles WHERE status='published' AND category='page-order'
                ORDER BY ${sort === 'pinned' ? 'pinned_at IS NULL, pinned_at DESC,' : ''} published_at DESC, id DESC`;
            const expected = db.prepare(query).all();
            const pages = [0, 16, 32].map(offset => articles.listArticles({ ...filters, sort, limit: 16, offset }).articles);
            assert.deepEqual(pages.flat().map(({ id, excerpt }) => ({ id, content: excerpt })), expected);
            assert.equal(articles.listArticles({ ...filters, sort, offset: 0, query: '光影细节 22' }).total, 0);
            const filtered = articles.listArticles({ ...filters, sort, offset: 0, query: '光影细节 23' });
            assert.equal(filtered.total, 1);
            assert.equal(filtered.articles[0].title, '画稿 23');
        }
    } finally {
        db.exec('ROLLBACK TO ordered_pages; RELEASE ordered_pages');
        db.function('article_auto_excerpt', { deterministic: true }, (content, format) => summarizeArticle(content, format));
    }
});

test('article pages keep filters distinct and support uncached reads and prefix invalidation', () => {
    const add = db.prepare("INSERT INTO articles(title, category, content, status) VALUES(?, ?, '图文', 'published')");
    add.run('night', 'art:moon');
    add.run('moon:night', 'art');
    const first = { category: 'art:moon', q: 'night', sort: 'latest' };
    const second = { category: 'art', q: 'moon:night', sort: 'latest' };
    assert.equal(readArticlePage(first).data[0].title, 'night');
    assert.equal(readArticlePage(second).data[0].title, 'moon:night');
    add.run('night sky', 'art:moon');
    assert.equal(readArticlePage(first).pagination.total, 1);
    assert.equal(readArticlePage(first, { fresh: true }).pagination.total, 2);
    cache.delPrefix('public:articles:');
    assert.equal(readArticlePage(first).pagination.total, 2);
});

test('response cache retains falsy values, expires on read, and only evicts for new keys', t => {
    cache.clear();
    t.mock.timers.enable({ apis: ['Date'], now: 100 });
    for (const value of [null, false, 0, '']) {
        cache.set('key', value, 500);
        assert.equal(cache.remember('key', 500, () => 99), value);
    }
    t.mock.timers.tick(500);
    assert.equal(cache.remember('key', 500, () => 99), 99);
    for (let i = 1; i < cache.MAX_CACHE_ENTRIES; i++) cache.set('k' + i, i);
    cache.set('k2', 'updated');
    assert.equal(cache.get('key'), 99);
    cache.set('another', true);
    assert.equal(cache.get('key'), null);
    assert.equal(cache.get('k2'), 'updated');
    cache.clear();
});

test('PostgreSQL plan cache separates read and write translations without sharing mutable bindings', () => {
    const sql = 'INSERT INTO articles(title, content) VALUES (@title, ?)';
    const read = compile(sql);
    assert.equal(read, compile(sql));
    assert.equal(read.key, null);
    assert.deepEqual(read.bindings, ['title', null]);
    assert.throws(() => read.bindings.push('value'));
    assert.match(compile(sql, true).sql, /RETURNING "id"$/);
    const long = 'SELECT ' + '1,'.repeat(5000) + '1';
    assert.notEqual(compile(long), compile(long));
});

test('article and asset links commit together and only invalidate on success', t => {
    const writes = require('../backend/services/article-write');
    const media = require('../backend/services/article-media');
    const revision = () => db.prepare('SELECT revision FROM article_discovery_state WHERE id = 1').get().revision;
    const original = { title: '初稿', content: '正文', category: '其他', publishDate: '2026-11-01' };
    const current = revision();
    const { id } = writes.createArticle({ ...original });
    assert.equal(revision(), current + 1);
    const key = 'public:articles:rollback';
    cache.set(key, 'cached');

    // Abort after the SQL writes so we can distinguish rollback from validation.
    const attachment = t.mock.method(media, 'attachAssetsToArticle', () => {
        assert.equal(db.inTransaction, true);
        throw new Error('Attachment could not be linked');
    });
    const changed = () => ({ ...original, title: '新标题', mediaAssetIds: ['test-cover'] });
    for (const apply of [
        () => writes.createArticle(changed()),
        () => writes.updateUserArticle(id, changed()),
        () => writes.updateArticle(id, changed()),
        () => writes.updateManagedArticle(id, changed())
    ]) {
        assert.throws(apply, /Attachment could not be linked/);
        assert.equal(articles.findArticleById(id).title, original.title);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM articles WHERE title = ?').get('新标题').n, 0);
        assert.equal(revision(), current + 1);
        assert.equal(cache.get(key), 'cached');
    }
    assert.equal(writes.updateManagedArticle(-1, changed()), 0);
    assert.equal(attachment.mock.callCount(), 4);
    attachment.mock.restore();

    assert.equal(writes.updateUserArticle(id, changed()).title, '新标题');
    assert.equal(cache.get(key), null);
    assert.equal(revision(), current + 2);
    assert.equal(writes.updateArticle(id, { ...original }).title, original.title);
    assert.equal(revision(), current + 3);
    assert.equal(writes.updateManagedArticle(id, { ...original, status: 'draft' }), 1);
    assert.equal(revision(), current + 4);
    assert.equal(writes.toggleArticleStatus(id), 'published');
    assert.equal(revision(), current + 5);
    assert.ok(writes.toggleArticlePin(id).pinnedAt);
    assert.equal(revision(), current + 6);
    cache.set('public:article-messages:' + id, 'stale');
    assert.equal(writes.deleteArticle(id), 1);
    assert.equal(cache.get('public:article-messages:' + id), null);
    assert.equal(writes.deleteArticle(id), 0);
    assert.equal(revision(), current + 7);
});

test('message cache refresh is scoped for submissions and broad for moderation', () => {
    const { clearMessageCaches } = require('../backend/services/content-cache');
    const keys = ['plaza-messages', 'article-messages:7', 'message-topics', 'stats', 'site-feed', 'gallery'];
    const fill = () => keys.forEach(key => cache.set('public:' + key, true));
    const remaining = () => keys.filter(key => cache.get('public:' + key));
    fill();
    clearMessageCaches(7);
    assert.deepEqual(remaining(), ['plaza-messages', 'gallery']);
    fill();
    clearMessageCaches(null);
    assert.deepEqual(remaining(), ['article-messages:7', 'gallery']);
    fill();
    clearMessageCaches();
    assert.deepEqual(remaining(), ['gallery']);
    cache.clear();
});
