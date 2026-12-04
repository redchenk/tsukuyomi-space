const assert = require('node:assert/strict');
const { after, before, describe, it } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-growth-api-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = dataDir;
process.env.DB_PATH = path.join(dataDir, 'growth-api.db');
process.env.JWT_SECRET = 'growth-api-jwt-secret-with-more-than-32-characters';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@growth-api.test';
process.env.ADMIN_PASSWORD = 'admin-growth-api-test-password';
process.env.ENABLE_FRONTEND_DIST = 'false';
process.env.REDIS_URL = '';

const { createApp } = require('../backend/app');
const db = require('../backend/db');
const { generateToken } = require('../backend/middleware/auth');

let server;
let baseUrl;
let token;
let actionToken;
let leaderboardToken;

function headers(auth = true, authToken = token) {
    return {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'Sec-Fetch-Site': 'same-origin',
        'X-Requested-With': 'XMLHttpRequest',
        ...(auth ? { Authorization: `Bearer ${authToken}` } : {})
    };
}

async function call(pathname, options = {}) {
    // The synchronous 10,000-player fixture pauses this test's in-process HTTP server.
    const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers: { ...options.headers, Connection: 'close' } });
    return { response, body: await response.json() };
}

before(async () => {
    server = await new Promise((resolve) => {
        const instance = createApp().listen(0, '127.0.0.1', () => resolve(instance));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role)
        VALUES ('growth-api-user', 'growth-api-user', 'growth-api@example.test', 'growth-api-password-hash', 'user')
    `).run();
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role)
        VALUES ('public-level-zero', 'public-level-zero', 'public-level-zero@example.test', 'growth-api-password-hash', 'user')
    `).run();
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role)
        VALUES ('growth-action-user', 'growth-action-user', 'growth-action@example.test', 'growth-api-password-hash', 'user')
    `).run();
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role)
        VALUES ('leaderboard-user', 'leaderboard-user', 'leaderboard@example.test', 'growth-api-password-hash', 'user')
    `).run();
    token = generateToken({ id: 'growth-api-user', username: 'growth-api-user', role: 'user' });
    actionToken = generateToken({ id: 'growth-action-user', username: 'growth-action-user', role: 'user' });
    leaderboardToken = generateToken({ id: 'leaderboard-user', username: 'leaderboard-user', role: 'user' });
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('growth API', () => {
    it('publishes only bounded level identity data without creating a private profile', async () => {
        const before = db.prepare('SELECT COUNT(*) AS count FROM user_growth_profiles WHERE user_id = ?').get('public-level-zero').count;
        const { response, body } = await call('/api/growth/public?ids=public-level-zero', { headers: headers(false) });
        const after = db.prepare('SELECT COUNT(*) AS count FROM user_growth_profiles WHERE user_id = ?').get('public-level-zero').count;

        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.deepEqual(Object.keys(body.data[0]).sort(), ['level', 'title', 'userId']);
        assert.equal(body.data[0].userId, 'public-level-zero');
        assert.equal(body.data[0].level, 1);
        assert.equal(before, 0);
        assert.equal(after, 0);

        const invalid = await call('/api/growth/public?ids=public-level-zero%2C..%2Fadmin', { headers: headers(false) });
        assert.equal(invalid.response.status, 400);
    });

    it('requires an authenticated account', async () => {
        const { response, body } = await call('/api/growth/me', { headers: headers(false) });
        assert.equal(response.status, 401);
        assert.equal(body.success, false);
    });

    it('ignores client-supplied XP and awards a share only once', async () => {
        const first = await call('/api/growth/actions/share', {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify({ platform: 'qq', xp: 999999, eventKey: 'referral_invite' })
        });
        const second = await call('/api/growth/actions/share', {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify({ platform: 'qq' })
        });

        assert.equal(first.response.status, 200);
        assert.equal(first.body.data.award.xp, 15);
        assert.equal(first.body.data.state.level.totalXp, 15);
        assert.deepEqual(first.body.data.state.today.tasks.slice(0, 2).map((task) => task.key), ['checkin', 'daily_share']);
        assert.equal(first.body.data.state.today.tasks[2].type, 'rotating');
        assert.equal(second.body.data.award.xp, 0);
        assert.equal(second.body.data.state.level.totalXp, 15);
    });

    it('stores unlimited game highscores per account and publishes the ranking', async () => {
        const unauthenticated = await call('/api/growth/game/score', {
            method: 'POST',
            headers: headers(false),
            body: JSON.stringify({ score: 100 })
        });
        assert.equal(unauthenticated.response.status, 401);

        const invalid = await call('/api/growth/game/score', {
            method: 'POST',
            headers: headers(true, leaderboardToken),
            body: JSON.stringify({ score: 'not-a-score' })
        });
        assert.equal(invalid.response.status, 400);

        const first = await call('/api/growth/game/score', {
            method: 'POST',
            headers: headers(true, leaderboardToken),
            body: JSON.stringify({ score: 10000 })
        });
        const higher = await call('/api/growth/game/score', {
            method: 'POST',
            headers: headers(true, leaderboardToken),
            body: JSON.stringify({ score: 125000 })
        });
        const lower = await call('/api/growth/game/score', {
            method: 'POST',
            headers: headers(true, leaderboardToken),
            body: JSON.stringify({ score: 12 })
        });
        const publicRanking = await call('/api/growth/game/leaderboard?limit=10', {
            headers: headers(false)
        });

        assert.equal(first.response.status, 200);
        assert.equal(first.body.data.current.score, 10000);
        assert.equal(higher.body.data.current.score, 125000);
        assert.equal(lower.body.data.current.score, 125000);
        assert.equal(publicRanking.response.status, 200);
        assert.equal(publicRanking.body.data.entries[0].username, 'leaderboard-user');
        assert.equal(publicRanking.body.data.entries[0].score, 125000);
        assert.equal(publicRanking.body.data.current, null);
        assert.equal(publicRanking.body.data.total, 1);
    });

    it('bounds a 10000-player leaderboard and keeps competition ranks across page ties', async () => {
        const insertUser = db.prepare('INSERT INTO users (id, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)');
        const insertScore = db.prepare('INSERT INTO kaguya_game_scores (user_id, best_score, updated_at) VALUES (?, ?, ?)');
        db.transaction(() => {
            for (let i = 0; i < 10000; i++) {
                const id = `scale-game-${String(i).padStart(5, '0')}`;
                insertUser.run(id, id, id + '@example.test', 'test-hash', 'user');
                insertScore.run(id, 100000 - Math.floor(i / 3), '2026-10-05 00:00:00');
            }
        })();
        const start = performance.now();
        const first = await call('/api/growth/game/leaderboard?limit=50000', { headers: headers(false) });
        const second = await call('/api/growth/game/leaderboard?limit=50&page=2', { headers: headers(false) });
        const last = await call('/api/growth/game/leaderboard?limit=50&page=9999999999999999', { headers: headers(false) });
        assert.equal(first.body.data.total, 10001);
        assert.equal(first.body.data.entries.length, 50);
        assert.equal(second.body.data.entries.length, 50);
        assert.equal(second.body.data.entries[0].rank, 50);
        assert.equal(last.response.status, 200);
        assert.ok(performance.now() - start < 2000, 'bounded index queries should not stall the API');
        const plan = db.prepare((db.dialect === 'postgres' ? 'EXPLAIN ' : 'EXPLAIN QUERY PLAN ') + 'SELECT user_id FROM kaguya_game_scores WHERE best_score > 0 ORDER BY best_score DESC, updated_at ASC, user_id ASC LIMIT 50 OFFSET 50').all();
        assert.ok(plan.some((row) => String(row.detail || row['QUERY PLAN']).includes('idx_kaguya_game_scores_ranking')));
        assert.ok(!Object.hasOwn(first.body.data.entries[0], 'email'));
    });

    it('awards the first complete room turn and returns the updated state', async () => {
        const result = await call('/api/room/chat/turn', {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify({
                turnId: 'growth-api-turn-001',
                userMessage: '今天也请多关照。',
                assistantMessage: '嗯，我会记住今天的相遇。'
            })
        });
        assert.equal(result.response.status, 201);
        assert.equal(result.body.growth.award.xp, 0);
        assert.equal(result.body.growth.award.roomFirstTurn, true);
        assert.equal(result.body.growth.state.today.roomChatCompleted, true);
        assert.equal(result.body.growth.state.today.completed, 1);
        assert.equal(result.body.growth.state.level.totalXp, 15);
    });

    it('completes the assigned rotating task from its real content endpoint', async () => {
        const current = await call('/api/growth/me', { headers: headers(true, actionToken) });
        const task = current.body.data.today.tasks.find((item) => item.type === 'rotating');
        let result;

        if (task.key === 'daily_article_engage') {
            const articleId = db.prepare("INSERT INTO articles(title, content, author_id, status) VALUES ('成长任务文章', '一篇公开文章', 'growth-api-user', 'published')").run().lastInsertRowid;
            result = await call(`/api/user/article-likes/${articleId}`, { method: 'POST', headers: headers(true, actionToken) });
        } else if (task.key === 'daily_plaza_engage') {
            result = await call('/api/messages', {
                method: 'POST',
                headers: headers(true, actionToken),
                body: JSON.stringify({ content: '今天的月读广场成长任务测试留言。' })
            });
        } else if (task.key === 'daily_pixel_engage') {
            const pixels = Array(32 * 18).fill(-1);
            pixels[33] = 1;
            result = await call('/api/pixel-art', {
                method: 'POST',
                headers: headers(true, actionToken),
                body: JSON.stringify({
                    title: 'Growth integration pixel',
                    description: 'Rotating task artwork',
                    size: 32,
                    width: 32,
                    height: 18,
                    background_color: '#172033',
                    palette: ['#0b1020', '#ffffff'],
                    pixels
                })
            });
        } else if (task.key === 'daily_gallery_upload') {
            result = await call('/api/assets', {
                method: 'POST',
                headers: headers(true, actionToken),
                body: JSON.stringify({
                    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
                    fileName: 'growth-gallery.png',
                    mimeType: 'image/png',
                    alt: 'Growth gallery task',
                    collection: 'gallery',
                    storage: 'local'
                })
            });
        } else if (task.key === 'daily_drift_prompt') {
            result = await call('/api/drift/daily', {
                method: 'POST',
                headers: headers(true, actionToken),
                body: JSON.stringify({ content: 'A quiet moment by the sea.', promptDate: task.prompt.date, promptId: task.prompt.id })
            });
        } else {
            result = await call('/api/growth/game/score', {
                method: 'POST',
                headers: headers(true, actionToken),
                body: JSON.stringify({ score: 100 })
            });
        }

        assert.ok([200, 201].includes(result.response.status));
        assert.equal(result.body.success, true);
        const growthResult = result.body.growth || result.body.data?.growth;
        assert.ok(growthResult, `Missing growth result for ${task.key}`);
        assert.equal(growthResult.award.eventKey, task.key);
        assert.equal(growthResult.award.xp, 20);
        assert.equal(growthResult.state.today.completed, 1);
    });
});
