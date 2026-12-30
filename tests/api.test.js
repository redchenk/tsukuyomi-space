const assert = require('node:assert/strict');
const { after, before, describe, it } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-test-'));

process.env.NODE_ENV = 'test';
process.env.HOST = '127.0.0.1';
process.env.PORT = '0';
process.env.DATA_DIR = dataDir;
process.env.DB_PATH = path.join(dataDir, 'tsukuyomi.db');
process.env.JWT_SECRET = 'test-jwt-secret-with-more-than-32-characters';
process.env.REDIS_URL = '';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@example.test';
process.env.ADMIN_PASSWORD = 'admin-test-password';
process.env.ENABLE_FRONTEND_DIST = 'false';
process.env.ROOM_WEATHER_OFFLINE = 'true';

const { createApp } = require('../backend/app');
const config = require('../backend/config');
const db = require('../backend/db');
const authState = require('../backend/services/auth-state');
const { ROOM_SYSTEM_PROMPT, buildChatPayload, createChatCompletion, createChatCompletionStream, isOllamaChatUrl, normalizeChatUrl } = require('../backend/services/llm');
const { createEmbedding } = require('../backend/services/room-embedding');
const roomMemoryService = require('../backend/services/room-memory');
const { requireUserId, similarity } = roomMemoryService;
const milvusStore = require('../backend/services/room-milvus-store');
const { scopeFilter, truncateUtf8 } = milvusStore;
const objectStorage = require('../backend/services/object-storage');
const friendLinkAvatarService = require('../backend/services/friend-link-avatar');
const friendLinkMonitorService = require('../backend/services/friend-link-monitor');
const { renderFriendLinksSpaHtml, renderSeoCollectionPage } = require('../backend/seo/render-pages');
const friendLinkRepository = require('../backend/repositories/friend-link-repository');

let server;
let baseUrl;
let userToken;
let managedUserToken;
let adminToken;
let staffAdminToken;
const testAvatar = `data:image/png;base64,${'a'.repeat(5000)}`;
const publicTestAvatarPattern = /^\/api\/user\/public\/normal-user\/avatar\?v=/;
let articleId;
let messageId;
let replyId;
let pixelArtworkId;

function jsonHeaders(token) {
    return {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(baseUrl ? { Origin: baseUrl, 'Sec-Fetch-Site': 'same-origin' } : {}),
        ...(token ? authHeader(token) : {})
    };
}

function authHeader(token) {
    if (String(token || '').includes('=')) return { Cookie: token };
    return { Authorization: `Bearer ${token}` };
}

function authCookieFrom(response) {
    const header = response.headers.get('set-cookie') || '';
    return header
        .split(/,(?=\s*[^;,]+=)/)
        .map(part => part.split(';')[0].trim())
        .filter(pair => pair && !pair.endsWith('='))
        .join('; ');
}

function namedAuthCookieFrom(response, name) {
    const header = response.headers.get('set-cookie') || '';
    const setCookie = header
        .split(/,(?=\s*[^;,]+=)/)
        .map(part => part.trim())
        .find(part => part.startsWith(`${name}=`)) || '';
    return setCookie.split(';')[0];
}

function tokenFromCookie(cookie) {
    return cookie.slice(cookie.indexOf('=') + 1);
}

function tamperToken(token) {
    const parts = token.split('.');
    const first = parts[2][0];
    parts[2] = `${first === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;
    return parts.join('.');
}

async function request(pathname, options = {}) {
    // Bulk synchronous fixture writes can exceed the loopback server's keep-alive interval.
    const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers: { ...options.headers, Connection: 'close' } });
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json') ? await response.json() : await response.text();
    return { response, body };
}

async function openEventStream(pathname, token) {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}${pathname}`, {
        headers: {
            Accept: 'text/event-stream',
            ...authHeader(token)
        },
        signal: controller.signal
    });
    return {
        controller,
        response,
        reader: response.body?.getReader(),
        decoder: new TextDecoder(),
        buffer: ''
    };
}

async function readEvent(stream, expectedEvent, timeoutMs = 2500) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        let timeout;
        const remaining = Math.max(1, deadline - Date.now());
        const chunk = await Promise.race([
            stream.reader.read(),
            new Promise((_, reject) => {
                timeout = setTimeout(() => reject(new Error(`Timed out waiting for SSE event ${expectedEvent}`)), remaining);
            })
        ]).finally(() => clearTimeout(timeout));

        if (chunk.done) throw new Error(`SSE stream ended before ${expectedEvent}`);
        stream.buffer += stream.decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');

        let boundary = stream.buffer.indexOf('\n\n');
        while (boundary >= 0) {
            const block = stream.buffer.slice(0, boundary);
            stream.buffer = stream.buffer.slice(boundary + 2);
            const event = block.match(/^event:\s*(.+)$/m)?.[1]?.trim() || 'message';
            const data = block
                .split('\n')
                .filter(line => line.startsWith('data:'))
                .map(line => line.slice(5).trimStart())
                .join('\n');
            if (event === expectedEvent) return data ? JSON.parse(data) : null;
            boundary = stream.buffer.indexOf('\n\n');
        }
    }
    throw new Error(`Timed out waiting for SSE event ${expectedEvent}`);
}

async function postJson(pathname, body, token) {
    return request(pathname, {
        method: 'POST',
        headers: jsonHeaders(token),
        body: JSON.stringify(body)
    });
}

async function postEventStream(pathname, body) {
    return new Promise((resolve, reject) => {
        const request = http.request(new URL(pathname, baseUrl), {
            method: 'POST',
            headers: jsonHeaders()
        }, response => {
            let text = '';
            response.setEncoding('utf8');
            response.on('data', chunk => { text += chunk; });
            response.on('end', () => resolve({ response, text }));
            response.on('error', reject);
        });
        request.on('error', reject);
        request.end(JSON.stringify(body));
    });
}

async function putJson(pathname, body, token) {
    return request(pathname, {
        method: 'PUT',
        headers: jsonHeaders(token),
        body: JSON.stringify(body)
    });
}

async function patchJson(pathname, body, token) {
    return request(pathname, {
        method: 'PATCH',
        headers: jsonHeaders(token),
        body: JSON.stringify(body)
    });
}

async function login(pathname, username, password) {
    const { response, body } = await postJson(pathname, { username, password });
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    return body.data?.token || authCookieFrom(response);
}

function seedArticleDeletionGraph(ownerId, suffix) {
    return db.transaction(() => {
        const article = db.prepare(`
            INSERT INTO articles (title, slug, excerpt, content, category, tags, publish_date, status, author_id)
            VALUES (?, ?, '', 'delete graph body', '测试', '[]', '2026-07-18', 'published', ?)
        `).run(`Delete graph ${suffix}`, `delete-graph-${suffix}`, ownerId);
        const id = article.lastInsertRowid;
        const assetId = `delete-asset-${suffix}`;
        db.prepare(`
            INSERT INTO article_assets (id, article_id, owner_id, asset_type, mime_type, url, metadata)
            VALUES (?, ?, ?, 'image', 'image/png', ?, '{}')
        `).run(assetId, id, ownerId, `/api/assets/${assetId}`);
        db.prepare(`
            INSERT INTO article_content_blocks (id, article_id, block_type, sort_order, content_json, asset_id)
            VALUES (?, ?, 'image', 0, '{}', ?)
        `).run(`delete-block-${suffix}`, id, assetId);
        const parentId = db.prepare(`
            INSERT INTO messages (author, content, user_id, article_id, status)
            VALUES ('normal-user', 'parent deletion message', 'user-001', ?, 'approved')
        `).run(id).lastInsertRowid;
        const replyId = db.prepare(`
            INSERT INTO messages (author, content, user_id, parent_id, article_id, status)
            VALUES ('managed-user', 'reply deletion message', 'user-002', ?, ?, 'approved')
        `).run(parentId, id).lastInsertRowid;
        db.prepare('INSERT INTO message_likes (message_id, user_id) VALUES (?, ?)').run(parentId, 'user-002');
        db.prepare(`
            INSERT INTO message_mentions (message_id, mentioned_user_id, actor_id)
            VALUES (?, 'user-001', 'user-002')
        `).run(replyId);
        db.prepare(`
            INSERT INTO notifications (user_id, actor_id, type, title, related_message_id, related_article_id)
            VALUES ('user-001', 'user-002', 'reply', 'article deletion notification', ?, ?)
        `).run(replyId, id);
        db.prepare('INSERT INTO article_bookmarks (user_id, article_id) VALUES (?, ?)').run('user-002', id);
        return { id, assetId, parentId, replyId };
    })();
}

function cleanupArticleDeletionGraph(graph) {
    db.transaction(() => {
        db.prepare('DELETE FROM notifications WHERE related_article_id = ? OR related_message_id IN (?, ?)')
            .run(graph.id, graph.parentId, graph.replyId);
        db.prepare('DELETE FROM message_likes WHERE message_id IN (?, ?)').run(graph.parentId, graph.replyId);
        db.prepare('DELETE FROM message_mentions WHERE message_id IN (?, ?)').run(graph.parentId, graph.replyId);
        db.prepare('DELETE FROM messages WHERE id = ?').run(graph.replyId);
        db.prepare('DELETE FROM messages WHERE id = ?').run(graph.parentId);
        db.prepare('DELETE FROM article_bookmarks WHERE article_id = ?').run(graph.id);
        db.prepare('DELETE FROM article_content_blocks WHERE article_id = ?').run(graph.id);
        db.prepare('UPDATE article_assets SET article_id = NULL WHERE id = ?').run(graph.assetId);
        db.prepare('DELETE FROM articles WHERE id = ?').run(graph.id);
        db.prepare('DELETE FROM article_assets WHERE id = ?').run(graph.assetId);
    })();
}

function assertArticleDeletionGraphRemoved(graph) {
    assert.equal(db.prepare('SELECT id FROM articles WHERE id = ?').get(graph.id), undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM messages WHERE id IN (?, ?)').get(graph.parentId, graph.replyId).count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM message_likes WHERE message_id IN (?, ?)').get(graph.parentId, graph.replyId).count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM message_mentions WHERE message_id IN (?, ?)').get(graph.parentId, graph.replyId).count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE related_article_id = ? OR related_message_id IN (?, ?)').get(graph.id, graph.parentId, graph.replyId).count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM article_bookmarks WHERE article_id = ?').get(graph.id).count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM article_content_blocks WHERE article_id = ?').get(graph.id).count, 0);
    assert.equal(db.prepare('SELECT article_id FROM article_assets WHERE id = ?').get(graph.assetId).article_id, null);
}

async function stopTestServer() {
    if (!server) return;
    await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    });
    server = null;
}

async function startTestServer() {
    await stopTestServer();
    const app = createApp();
    server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
}

before(async () => {
    await startTestServer();
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role, avatar)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run('user-001', 'normal-user', 'normal@example.test', bcrypt.hashSync('user-test-password', 10), 'user', testAvatar);
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role, bio)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run('user-002', 'managed-user', 'managed@example.test', bcrypt.hashSync('managed-old-password', 10), 'user', 'managed test user');
    db.prepare('INSERT INTO admins (username, password_hash, role) VALUES (?, ?, ?)')
        .run('staff-admin', bcrypt.hashSync('staff-test-password', 10), 'admin');

    userToken = await login('/api/auth/login', 'normal-user', 'user-test-password');
    managedUserToken = await login('/api/auth/login', 'managed-user', 'managed-old-password');
    adminToken = await login('/api/admin/login', 'admin', 'admin-test-password');
    staffAdminToken = await login('/api/admin/login', 'staff-admin', 'staff-test-password');
    await postJson('/api/admin/article-categories', { name: '\u968f\u7b14' }, adminToken);
});

after(async () => {
    await stopTestServer();
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('article category management', () => {
    it('preserves legacy categories during migration and supplies a safe fallback', () => {
        const Database = require('better-sqlite3');
        const legacy = new Database(':memory:');
        try {
            legacy.exec("CREATE TABLE articles (id INTEGER PRIMARY KEY, category TEXT); INSERT INTO articles (category) VALUES ('Legacy topic'), (NULL), (''), (' Legacy topic '), ('LEGACY TOPIC');");
            require('../backend/db/migrations/032_create_article_categories').up(legacy);
            assert.ok(legacy.prepare('SELECT id FROM article_categories WHERE name = ?').get('Legacy topic'));
            assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM articles WHERE category = '其他'").get().n, 2);
            assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM articles WHERE category = 'Legacy topic'").get().n, 3);
            assert.equal(legacy.prepare("SELECT protected FROM article_categories WHERE name = '其他'").get().protected, 1);
        } finally { legacy.close(); }
    });

    it('limits writes to authenticated admins and rejects forged write origins', async () => {
        const guest = await postJson('/api/admin/article-categories', { name: 'Guest topic' });
        assert.equal(guest.response.status, 401);
        const user = await postJson('/api/moderation/article-categories', { name: 'User topic' }, userToken);
        assert.equal(user.response.status, 403);
        const badOrigin = await request('/api/admin/article-categories', {
            method: 'POST', headers: { ...jsonHeaders(adminToken), Origin: 'https://untrusted.example', 'Sec-Fetch-Site': 'cross-site' },
            body: JSON.stringify({ name: 'Forbidden topic' })
        });
        assert.equal(badOrigin.response.status, 403);
        const ordinaryAdmin = await login('/api/auth/login', 'staff-admin', 'staff-test-password');
        const created = await postJson('/api/moderation/article-categories', { name: 'Site admin topic' }, ordinaryAdmin);
        assert.equal(created.response.status, 201);
        const id = created.body.data.find(item => item.name === 'Site admin topic').id;
        const deleted = await request(`/api/moderation/article-categories/${id}`, { method: 'DELETE', headers: jsonHeaders(ordinaryAdmin) });
        assert.equal(deleted.response.status, 200);
    });

    it('validates names, deduplicates concurrent writes and protects the fallback', async () => {
        for (const name of ['', ' ', '<script>alert(1)</script>', 'x\nY', 'all', 'a'.repeat(33), {}, ['bad']]) {
            const result = await postJson('/api/admin/article-categories', { name }, staffAdminToken);
            assert.equal(result.response.status, 400);
        }
        const results = await Promise.all([
            postJson('/api/admin/article-categories', { name: 'Unique topic' }, staffAdminToken),
            postJson('/api/admin/article-categories', { name: 'Unique topic' }, staffAdminToken)
        ]);
        assert.deepEqual(results.map(result => result.response.status).sort(), [201, 409]);
        const duplicate = await postJson('/api/admin/article-categories', { name: ' UNIQUE TOPIC ' }, staffAdminToken);
        assert.equal(duplicate.response.status, 409);
        const list = await request('/api/article-categories');
        assert.match(list.response.headers.get('cache-control'), /no-store/);
        const fallback = list.body.data.find(item => item.name === '其他');
        assert.equal((await request(`/api/admin/article-categories/${fallback.id}`, { method: 'DELETE', headers: jsonHeaders(adminToken) })).response.status, 409);
        assert.equal((await request('/api/admin/article-categories/1oops', { method: 'DELETE', headers: jsonHeaders(adminToken) })).response.status, 400);
        const id = list.body.data.find(item => item.name === 'Unique topic').id;
        await request(`/api/admin/article-categories/${id}`, { method: 'DELETE', headers: jsonHeaders(staffAdminToken) });
    });

    it('publishes changes immediately and moves published and draft articles atomically without data loss', async () => {
        const initial = await request('/api/article-categories');
        const controller = new AbortController();
        const updates = request(`/api/article-categories/changes?revision=${initial.body.revision}`, { signal: controller.signal });
        let articleIds = [];
        let categoryId;
        try {
            const created = await postJson('/api/admin/article-categories', { name: 'Live topic' }, staffAdminToken);
            assert.equal(created.response.status, 201);
            categoryId = created.body.data.find(item => item.name === 'Live topic').id;
            const notified = await updates;
            assert.equal(notified.body.revision, created.body.revision);
            const article = await postJson('/api/articles', { title: 'Category article', category: 'Live topic', content: 'Kept content' }, userToken);
            assert.equal(article.response.status, 201);
            const publicArticle = await request(`/api/articles/${article.body.data.id}`);
            assert.equal(publicArticle.body.data.category_id, categoryId);
            articleIds.push(article.body.data.id);
            articleIds.push(Number(db.prepare("INSERT INTO articles (title, category, content, status) VALUES ('Category draft', 'Live topic', 'Kept draft', 'draft')").run().lastInsertRowid));
            await request('/api/articles?category=Live%20topic');
            const before = db.prepare('SELECT id, content, published_at FROM articles WHERE category = ? ORDER BY id').all('Live topic');
            const removed = await request(`/api/admin/article-categories/${categoryId}`, { method: 'DELETE', headers: jsonHeaders(staffAdminToken) });
            assert.equal(removed.response.status, 200);
            assert.equal(removed.body.moved, 2);
            assert.equal(removed.body.data.some(item => item.id === categoryId), false);
            for (const record of before) {
                const saved = db.prepare('SELECT * FROM articles WHERE id = ?').get(record.id);
                assert.equal(saved.content, record.content);
                assert.equal(saved.published_at, record.published_at);
                assert.equal(saved.category, '其他');
            }
            const filtered = await request('/api/articles?category=Live%20topic');
            assert.equal(filtered.body.pagination.total, 0);
            const staleWrite = await postJson('/api/articles', { title: 'Stale topic', category: 'Live topic' }, userToken);
            assert.equal(staleWrite.response.status, 409);
            const edit = await putJson(`/api/user/articles/${articleIds[0]}`, { title: 'No escalation', category: ' 公告 ' }, userToken);
            assert.equal(edit.response.status, 403);
            const invalidEdit = await putJson(`/api/admin/articles/${articleIds[0]}`, { title: 'No stale category', category: 'Live topic' }, staffAdminToken);
            assert.equal(invalidEdit.response.status, 409);
        } finally {
            controller.abort();
            await updates.catch(() => {});
            for (const id of articleIds) require('../backend/repositories/article-repository').deleteArticle(id);
            if (categoryId) await request(`/api/admin/article-categories/${categoryId}`, { method: 'DELETE', headers: jsonHeaders(adminToken) });
        }
    });
});

describe('database initialization', () => {
    it('adds and backfills nickname on a legacy database without altering account identities', () => {
        const Database = require('better-sqlite3');
        const legacy = new Database(':memory:');
        try {
            legacy.exec("CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL)");
            legacy.prepare('INSERT INTO users VALUES (?, ?, ?)').run('stable-id', '原用户名', 'keep-password');
            const migration = require('../backend/db/migrations/039_add_user_nickname');
            migration.up(legacy);
            assert.deepEqual(legacy.prepare('SELECT * FROM users').get(), {
                id: 'stable-id', username: '原用户名', password_hash: 'keep-password', nickname: '原用户名'
            });
            legacy.prepare('UPDATE users SET nickname = ?').run('新昵称');
            migration.up(legacy);
            assert.equal(legacy.prepare('SELECT nickname FROM users').get().nickname, '新昵称');
        } finally {
            legacy.close();
        }
    });

    it('creates core tables and seeds defaults', () => {
        const tables = db.prepare(db.dialect === 'postgres' ? "SELECT tablename AS name FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename" : `
            SELECT name FROM sqlite_master
            WHERE type = 'table'
            ORDER BY name
        `).all().map(row => row.name);

        for (const table of ['schema_migrations', 'users', 'articles', 'messages', 'message_likes', 'room_chat_messages', 'room_conversation_shares', 'admins', 'site_settings']) {
            assert.ok(tables.includes(table), `${table} table should exist`);
        }

        const expectedVersions = require('../backend/db/migrations/init')
            .loadMigrations()
            .map(migration => migration.version);
        const migrations = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
        assert.deepEqual(migrations.map(row => row.version), expectedVersions);
        assert.ok(db.prepare('SELECT COUNT(*) AS count FROM articles').get().count >= 3);
        assert.equal(db.prepare('SELECT COUNT(*) AS count FROM articles WHERE published_at IS NULL').get().count, 0);
        assert.equal(db.prepare('SELECT role FROM users WHERE username = ?').get('admin').role, 'admin');
        assert.equal(db.prepare('SELECT role FROM users WHERE username = ?').get('staff-admin').role, 'admin');
        const friendLinkColumns = db.prepare(db.dialect === 'postgres' ? "SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='friend_links'" : 'PRAGMA table_info(friend_links)').all().map(column => column.name);
        for (const column of ['monitor_status', 'response_time_ms', 'has_backlink', 'screenshot_url', 'screenshot_storage_key', 'last_checked_at']) {
            assert.ok(friendLinkColumns.includes(column), `${column} friend link column should exist`);
        }
    });

    it('backfills recoverable legacy memory conversations once', () => {
        const migration = require('../backend/db/migrations/021_backfill_room_chat_messages');
        const userId = 'legacy-chat-migration-user';
        const memoryId = 'legacy-chat-memory';

        try {
            db.prepare(`
                INSERT INTO users (id, username, email, password_hash, role)
                VALUES (?, ?, ?, ?, 'user')
            `).run(userId, userId, `${userId}@example.test`, 'unused');
            db.prepare(`
                INSERT INTO room_memories (id, user_id, summary, content, embedding)
                VALUES (?, ?, ?, ?, '[]')
            `).run(
                memoryId,
                userId,
                'legacy conversation',
                '用户：first question\n八千代：first answer\n\n用户：second question\n八千代：second answer'
            );

            migration.up(db);
            migration.up(db);

            const messages = db.prepare(`
                SELECT role, content
                FROM room_chat_messages
                WHERE user_id = ?
                ORDER BY rowid ASC
            `).all(userId);
            assert.deepEqual(messages, [
                { role: 'user', content: 'first question' },
                { role: 'assistant', content: 'first answer' },
                { role: 'user', content: 'second question' },
                { role: 'assistant', content: 'second answer' }
            ]);
        } finally {
            db.prepare('DELETE FROM room_chat_messages WHERE user_id = ?').run(userId);
            db.prepare('DELETE FROM room_memories WHERE user_id = ?').run(userId);
            db.prepare('DELETE FROM users WHERE id = ?').run(userId);
        }
    });

    it('backfills published articles from their original creation time without publishing drafts', () => {
        const migration = require('../backend/db/migrations/022_add_article_published_at');
        const published = db.prepare(`
            INSERT INTO articles (title, slug, publish_date, published_at, status, created_at)
            VALUES (?, ?, ?, NULL, 'published', ?)
        `).run('Legacy published timestamp', `legacy-published-${Date.now()}`, '2026-04-02', '2026-04-02 03:14:15');
        const draft = db.prepare(`
            INSERT INTO articles (title, slug, publish_date, published_at, status, created_at)
            VALUES (?, ?, ?, NULL, 'draft', ?)
        `).run('Legacy draft timestamp', `legacy-draft-${Date.now()}`, '2026-04-03', '2026-04-03 04:15:16');

        try {
            migration.up(db);
            migration.up(db);
            assert.equal(
                db.prepare('SELECT published_at FROM articles WHERE id = ?').get(published.lastInsertRowid).published_at,
                '2026-04-02 03:14:15'
            );
            assert.equal(
                db.prepare('SELECT published_at FROM articles WHERE id = ?').get(draft.lastInsertRowid).published_at,
                null
            );
        } finally {
            db.prepare('DELETE FROM articles WHERE id IN (?, ?)').run(published.lastInsertRowid, draft.lastInsertRowid);
        }
    });

    it('canonicalizes legacy article cover URLs only when the asset still exists', () => {
        const migration = require('../backend/db/migrations/023_canonicalize_article_cover_urls');
        const validAssetId = `legacy-cover-${Date.now()}`;
        const missingAssetId = `missing-cover-${Date.now()}`;
        const valid = db.prepare(`
            INSERT INTO articles (title, slug, cover_image, cover_image_asset_id)
            VALUES (?, ?, ?, ?)
        `).run('Legacy OSS cover', `legacy-oss-cover-${Date.now()}`, 'https://oss.example.test/legacy.png', validAssetId);
        const missing = db.prepare(`
            INSERT INTO articles (title, slug, cover_image, cover_image_asset_id)
            VALUES (?, ?, ?, ?)
        `).run('Missing legacy cover asset', `missing-cover-${Date.now()}`, '/assets/uploads/legacy.png', missingAssetId);
        db.prepare(`
            INSERT INTO article_assets (id, article_id, owner_id, asset_type, mime_type, url, storage_key, metadata)
            VALUES (?, ?, 'user-001', 'cover-image', 'image/png', ?, ?, ?)
        `).run(
            validAssetId,
            valid.lastInsertRowid,
            'https://oss.example.test/legacy.png',
            `legacy/${validAssetId}.png`,
            JSON.stringify({ storage: 'oss' })
        );

        try {
            migration.up(db);
            migration.up(db);
            assert.equal(
                db.prepare('SELECT cover_image FROM articles WHERE id = ?').get(valid.lastInsertRowid).cover_image,
                `/api/assets/proxy/${validAssetId}`
            );
            assert.equal(
                db.prepare('SELECT cover_image FROM articles WHERE id = ?').get(missing.lastInsertRowid).cover_image,
                '/assets/uploads/legacy.png'
            );
        } finally {
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(validAssetId);
            db.prepare('DELETE FROM articles WHERE id IN (?, ?)').run(valid.lastInsertRowid, missing.lastInsertRowid);
        }
    });
});

describe('auth API', () => {
    it('gives an administrator separate terminal and real site-account sessions', async () => {
        const loginResult = await postJson('/api/admin/login', {
            username: 'admin',
            password: 'admin-test-password'
        });
        assert.equal(loginResult.response.status, 200);
        assert.equal(loginResult.body.data.user.username, 'admin');
        assert.equal(loginResult.body.data.user.role, 'admin');
        assert.equal(loginResult.body.data.user.has_real_email, true);

        const cookies = loginResult.response.headers.get('set-cookie') || '';
        assert.match(cookies, /tsukuyomi_session=/);
        assert.match(cookies, /tsukuyomi_admin_session=/);
        assert.match(cookies, /HttpOnly/i);
        assert.match(cookies, /Path=\//i);
        assert.match(cookies, /SameSite=Lax/i);
        assert.match(cookies, /SameSite=Strict/i);

        const sessionCookies = authCookieFrom(loginResult.response);
        const siteMe = await request('/api/auth/me', { headers: jsonHeaders(sessionCookies) });
        const adminMe = await request('/api/admin/me', { headers: jsonHeaders(sessionCookies) });
        assert.equal(siteMe.response.status, 200);
        assert.equal(siteMe.body.data.id, 'admin-001');
        assert.equal(adminMe.response.status, 200);
        assert.equal(adminMe.body.data.role, 'super_admin');
    });

    it('rejects JSON requests containing duplicate object keys', async () => {
        const result = await request('/api/auth/login', {
            method: 'POST',
            headers: jsonHeaders(),
            body: '{"username":"normal-user","username":"admin","password":"user-test-password"}'
        });
        assert.equal(result.response.status, 400);
        assert.equal(result.body.code, 'DUPLICATE_JSON_KEY');
    });

    it('logs in a normal user and rejects invalid credentials', async () => {
        const ok = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'user-test-password'
        });
        assert.equal(ok.response.status, 200);
        assert.equal(ok.body.data.user.role, 'user');
        assert.ok(ok.body.data.token || authCookieFrom(ok.response));

        const bad = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'wrong-password'
        });
        assert.equal(bad.response.status, 401);
        assert.equal(bad.body.success, false);
    });

    it('authenticates a valid cookie and rejects a tampered cookie token', async () => {
        const loggedIn = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'user-test-password'
        });
        const cookie = namedAuthCookieFrom(loggedIn.response, 'tsukuyomi_session');
        const valid = await request('/api/auth/me', { headers: { Cookie: cookie } });
        assert.equal(valid.response.status, 200);

        const tampered = `tsukuyomi_session=${tamperToken(tokenFromCookie(cookie))}`;
        const rejected = await request('/api/auth/me', { headers: { Cookie: tampered } });
        assert.equal(rejected.response.status, 403);
        assert.equal(rejected.body.code, 'TOKEN_INVALID');
    });

    it('rejects unsigned cookies and signed cookies using an unapproved JWT algorithm', async () => {
        const loggedIn = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'user-test-password'
        });
        const cookie = namedAuthCookieFrom(loggedIn.response, 'tsukuyomi_session');
        const claims = jwt.decode(tokenFromCookie(cookie));
        const wrongAlgorithmToken = jwt.sign(claims, config.jwtSecret, {
            algorithm: 'HS512',
            noTimestamp: true
        });
        const unsignedToken = jwt.sign(claims, null, {
            algorithm: 'none',
            noTimestamp: true
        });

        const rejectedAlgorithm = await request('/api/auth/me', {
            headers: { Cookie: `tsukuyomi_session=${wrongAlgorithmToken}` }
        });
        const rejectedUnsigned = await request('/api/auth/me', {
            headers: { Cookie: `tsukuyomi_session=${unsignedToken}` }
        });
        assert.equal(rejectedAlgorithm.response.status, 403);
        assert.equal(rejectedAlgorithm.body.code, 'TOKEN_INVALID');
        assert.equal(rejectedUnsigned.response.status, 403);
        assert.equal(rejectedUnsigned.body.code, 'TOKEN_INVALID');
    });

    it('keeps site and terminal cookie sessions in separate scopes', async () => {
        const loggedIn = await postJson('/api/admin/login', {
            username: 'admin',
            password: 'admin-test-password'
        });
        const userCookie = namedAuthCookieFrom(loggedIn.response, 'tsukuyomi_session');
        const adminCookie = namedAuthCookieFrom(loggedIn.response, 'tsukuyomi_admin_session');

        const userOnAdmin = await request('/api/admin/me', { headers: { Cookie: userCookie } });
        const adminOnUser = await request('/api/auth/me', { headers: { Cookie: adminCookie } });
        assert.equal(userOnAdmin.response.status, 401);
        assert.equal(adminOnUser.response.status, 401);

        const swappedAdmin = await request('/api/auth/me', {
            headers: { Cookie: `tsukuyomi_session=${tokenFromCookie(adminCookie)}` }
        });
        const swappedUser = await request('/api/admin/me', {
            headers: { Cookie: `tsukuyomi_admin_session=${tokenFromCookie(userCookie)}` }
        });
        assert.equal(swappedAdmin.response.status, 403);
        assert.equal(swappedAdmin.body.code, 'TOKEN_SCOPE_INVALID');
        assert.equal(swappedUser.response.status, 403);
        assert.equal(swappedUser.body.code, 'TOKEN_SCOPE_INVALID');
    });

    it('returns the current user for a bearer token', async () => {
        const { response, body } = await request('/api/auth/me', {
            headers: jsonHeaders(userToken)
        });

        assert.equal(response.status, 200);
        assert.equal(body.data.username, 'normal-user');
    });

    it('returns a readable error when the current password is incorrect', async () => {
        const result = await putJson('/api/user/password', {
            currentPassword: 'incorrect-current-password',
            newPassword: 'new-password-2026'
        }, userToken);

        assert.equal(result.response.status, 400);
        assert.equal(result.body.message, '当前密码错误');
    });

    it('requires password confirmation and only unlinks the current users QQ account', async () => {
        db.prepare(`
            INSERT INTO user_oauth_accounts (id, user_id, provider, provider_user_id, nickname)
            VALUES (?, ?, 'qq', ?, ?)
        `).run('normal-user-qq-link', 'user-001', 'normal-user-qq-openid', 'Normal QQ');
        db.prepare(`
            INSERT INTO user_oauth_accounts (id, user_id, provider, provider_user_id, nickname)
            VALUES (?, ?, 'qq', ?, ?)
        `).run('managed-user-qq-link', 'user-002', 'managed-user-qq-openid', 'Managed QQ');

        const rejected = await postJson('/api/auth/oauth/qq/unlink', {
            currentPassword: 'incorrect-current-password',
            userId: 'user-002'
        }, userToken);
        assert.equal(rejected.response.status, 400);
        assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM user_oauth_accounts WHERE user_id = ?`).get('user-001').count, 1);

        const unlinked = await postJson('/api/auth/oauth/qq/unlink', {
            currentPassword: 'user-test-password',
            userId: 'user-002'
        }, userToken);
        assert.equal(unlinked.response.status, 200);
        assert.equal(unlinked.body.data.user.oauth_accounts.length, 0);
        assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM user_oauth_accounts WHERE user_id = ?`).get('user-001').count, 0);
        assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM user_oauth_accounts WHERE user_id = ?`).get('user-002').count, 1);
    });

    it('blacklists a token after logout', async () => {
        const token = await login('/api/auth/login', 'normal-user', 'user-test-password');
        const loggedOut = await postJson('/api/auth/logout', {}, token);
        assert.equal(loggedOut.response.status, 200);

        const revoked = await request('/api/auth/me', {
            headers: jsonHeaders(token)
        });
        assert.equal(revoked.response.status, 401);
        assert.equal(revoked.body.code, 'TOKEN_REVOKED');
    });

    it('sets a usable password when a new QQ user binds an email', async () => {
        const ticket = 'qq-first-password-ticket';
        const oauthBrowser = require('../backend/services/oauth-browser');
        const browserToken = 'a'.repeat(64);
        const email = 'qq-first-password@example.test';
        await authState.createOAuthPending({
            ticket,
            provider: 'qq',
            browserBinding: oauthBrowser.bindingForToken(browserToken),
            mode: 'bind_email',
            profile: {
                provider: 'qq',
                providerUserId: 'qq-first-password-openid',
                nickname: 'QQ First Password',
                avatar: '',
                raw: {}
            }
        });
        await authState.createVerificationCode({
            email,
            code: '321654',
            purpose: 'oauth_bind',
            ttlMs: 10 * 60 * 1000,
            cooldownMs: 60 * 1000
        });

        const bound = await postJson('/api/auth/oauth/qq/email', {
            ticket,
            email,
            emailCode: '321654',
            username: 'qq-first-password',
            newPassword: 'qq-first-password-2026'
        }, `${oauthBrowser.COOKIE_NAME}=${browserToken}`);
        assert.equal(bound.response.status, 201);

        const passwordLogin = await postJson('/api/auth/login', {
            username: email,
            password: 'qq-first-password-2026'
        });
        assert.equal(passwordLogin.response.status, 200);
    });

    it('resets an OAuth users password with a one-time email code', async () => {
        const userId = 'oauth-reset-user';
        const email = 'oauth-reset@example.test';
        db.prepare(`
            INSERT INTO users (id, username, email, password_hash, role)
            VALUES (?, ?, ?, ?, ?)
        `).run(userId, 'oauth-reset-user', email, bcrypt.hashSync('unknown-oauth-password', 10), 'user');
        db.prepare(`
            INSERT INTO user_oauth_accounts (id, user_id, provider, provider_user_id, nickname)
            VALUES (?, ?, ?, ?, ?)
        `).run('oauth-reset-link', userId, 'qq', 'oauth-reset-openid', 'OAuth Reset');

        const oldSession = await login('/api/auth/login', email, 'unknown-oauth-password');
        await authState.createVerificationCode({
            email,
            code: '654321',
            purpose: 'password_reset',
            ttlMs: 10 * 60 * 1000,
            cooldownMs: 60 * 1000
        });

        const reset = await postJson('/api/auth/password/reset', {
            email,
            emailCode: '654321',
            newPassword: 'oauth-reset-password-2026'
        });
        assert.equal(reset.response.status, 200);
        assert.match(reset.response.headers.get('set-cookie') || '', /tsukuyomi_session=/);

        const stale = await request('/api/auth/me', { headers: jsonHeaders(oldSession) });
        assert.equal(stale.response.status, 403);

        const resetSession = authCookieFrom(reset.response);
        const current = await request('/api/auth/me', { headers: jsonHeaders(resetSession) });
        assert.equal(current.response.status, 200);
        assert.equal(current.body.data.id, userId);

        const reused = await postJson('/api/auth/password/reset', {
            email,
            emailCode: '654321',
            newPassword: 'must-not-be-accepted'
        });
        assert.equal(reused.response.status, 400);

        const passwordLogin = await postJson('/api/auth/login', {
            username: email,
            password: 'oauth-reset-password-2026'
        });
        assert.equal(passwordLogin.response.status, 200);
    });

    it('keeps session hydration available beyond the sensitive auth rate limit', async () => {
        const isolatedApp = createApp();
        const isolatedServer = await new Promise((resolve) => {
            const instance = isolatedApp.listen(0, '127.0.0.1', () => resolve(instance));
        });
        const isolatedBaseUrl = `http://127.0.0.1:${isolatedServer.address().port}`;

        try {
            for (let index = 0; index < 65; index += 1) {
                const response = await fetch(`${isolatedBaseUrl}/api/auth/me`, {
                    headers: jsonHeaders(userToken)
                });
                assert.notEqual(response.status, 429, `session hydration was rate limited on request ${index + 1}`);
            }
        } finally {
            await new Promise((resolve, reject) => {
                isolatedServer.close((error) => error ? reject(error) : resolve());
            });
        }
    });
});

describe('articles API', () => {
    it('lists seeded articles', async () => {
        const { response, body } = await request('/api/articles?limit=2');

        assert.equal(response.status, 200);
        assert.match(response.headers.get('cache-control') || '', /no-store/);
        assert.equal(response.headers.get('surrogate-control'), 'no-store');
        assert.equal(body.success, true);
        assert.ok(Array.isArray(body.data));
        assert.ok(body.data.length > 0);
        assert.equal(body.pagination.limit, 2);
    });

    it('prevents shared CDN caching for every mutable public content feed', async () => {
        const paths = [
            '/api/articles?limit=1',
            '/api/live/cache-regression/articles?limit=1',
            '/api/messages',
            '/api/live/cache-regression/messages',
            '/api/assets/gallery/public?limit=1',
            '/api/live/cache-regression/assets/gallery/public?limit=1',
            '/api/assets/gallery?limit=1',
            '/api/pixel-art/gallery?limit=1',
            '/api/live/cache-regression/pixel-art/gallery?limit=1',
            '/api/friend-links',
            '/api/live/cache-regression/friend-links'
        ];

        for (const pathname of paths) {
            const { response } = await request(pathname);
            assert.equal(response.status, 200, pathname);
            assert.match(response.headers.get('cache-control') || '', /no-store/, pathname);
            assert.equal(response.headers.get('surrogate-control'), 'no-store', pathname);
        }

        const blockedWrite = await request('/api/live/cache-regression/messages', {
            method: 'POST',
            headers: jsonHeaders(userToken),
            body: JSON.stringify({ content: 'must not be accepted' })
        });
        assert.equal(blockedWrite.response.status, 405);

        const blockedAssetProxyAlias = await request('/api/live/cache-regression/assets/proxy/not-allowed');
        assert.equal(blockedAssetProxyAlias.response.status, 404);
    });

    it('hides draft articles from public API, SSR, and sitemap', async () => {
        const draft = db.prepare(`
            INSERT INTO articles (title, slug, excerpt, content, category, tags, publish_date, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            'Hidden Draft Article',
            'hidden-draft-article',
            'Draft summary',
            'Draft body should not be public.',
            '\u968f\u7b14',
            '[]',
            '2026-05-24',
            'draft'
        );
        const draftId = draft.lastInsertRowid;

        const list = await request('/api/articles?limit=200');
        assert.equal(list.response.status, 200);
        assert.equal(list.body.data.some(article => article.id === draftId), false);

        const detail = await request(`/api/articles/${draftId}`);
        assert.equal(detail.response.status, 404);

        const liveDetail = await request(`/api/articles/${draftId}/live/test`);
        assert.equal(liveDetail.response.status, 404);

        const comments = await request(`/api/messages?article_id=${draftId}`);
        assert.equal(comments.response.status, 404);

        const ssr = await request(`/articles/${draftId}/hidden-draft-article`);
        assert.equal(ssr.response.status, 404);
        assert.equal(String(ssr.body).includes('Hidden Draft Article'), false);

        const sitemap = await request('/sitemap.xml');
        assert.equal(sitemap.response.status, 200);
        assert.equal(String(sitemap.body).includes(`/articles/${draftId}/hidden-draft-article`), false);

        const firstPublish = await postJson(`/api/admin/articles/${draftId}/toggle-status`, {}, adminToken);
        assert.equal(firstPublish.response.status, 200);
        const firstPublishedAt = db.prepare('SELECT published_at FROM articles WHERE id = ?').get(draftId).published_at;
        assert.match(firstPublishedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
        await postJson(`/api/admin/articles/${draftId}/toggle-status`, {}, adminToken);
        await postJson(`/api/admin/articles/${draftId}/toggle-status`, {}, adminToken);
        assert.equal(db.prepare('SELECT published_at FROM articles WHERE id = ?').get(draftId).published_at, firstPublishedAt);
        await postJson(`/api/admin/articles/${draftId}/toggle-status`, {}, adminToken);
    });

    it('allows an authenticated user to create and read a non-admin article', async () => {
        const created = await postJson('/api/articles', {
            title: 'Test Article',
            excerpt: 'Short summary',
            content: 'Hello from the API test.',
            category: '\u968f\u7b14',
            tags: ['test'],
            read_time: '1 min'
        }, userToken);

        assert.equal(created.response.status, 201);
        assert.equal(created.body.success, true);
        articleId = created.body.data.id;
        assert.match(created.body.data.author_avatar, publicTestAvatarPattern);
        assert.match(created.body.data.published_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        const originalPublishedAt = created.body.data.published_at;

        const fetched = await request(`/api/articles/${articleId}`);
        assert.equal(fetched.response.status, 200);
        assert.equal(fetched.body.data.title, 'Test Article');
        assert.deepEqual(fetched.body.data.tags, ['test']);
        assert.match(fetched.body.data.author_avatar, publicTestAvatarPattern);
        assert.equal(fetched.body.data.published_at, originalPublishedAt);

        const updated = await putJson(`/api/articles/${articleId}`, {
            title: 'Test Article',
            excerpt: 'Updated summary',
            content: 'Updated without changing publication time.',
            content_format: 'markdown',
            category: '\u968f\u7b14',
            tags: ['test'],
            read_time: '1 min'
        }, adminToken);
        assert.equal(updated.response.status, 200);
        assert.equal(updated.body.data.published_at, originalPublishedAt);

        const list = await request('/api/articles?limit=200');
        assert.equal(list.response.status, 200);
        const listedArticle = list.body.data.find(article => article.id === articleId);
        assert.ok(listedArticle);
        assert.match(listedArticle.author_avatar, publicTestAvatarPattern);
        assert.equal(listedArticle.published_at, originalPublishedAt);
        assert.ok(JSON.stringify(list.body).length < 128 * 1024);
    });

    it('shows newly published articles in both owner lists without accepting a forged author', async () => {
        const created = await postJson('/api/articles', {
            title: 'Newly published owner article', content: 'Owner list regression.',
            category: '随笔', read_time: '1 min', author_id: 'user-002', authorId: 'user-002'
        }, userToken);
        assert.equal(created.response.status, 201);
        const id = created.body.data.id;
        try {
            assert.equal(db.prepare('SELECT author_id FROM articles WHERE id = ?').get(id).author_id, 'user-001');
            for (const url of ['/api/user/articles', '/api/user/articles/live/owner-list-regression']) {
                const own = await request(url, { headers: authHeader(userToken) });
                assert.equal(own.response.status, 200);
                assert.ok(own.body.data.some(article => article.id === id));
                assert.match(own.response.headers.get('cache-control'), /private.*no-store/);
                const other = await request(url, { headers: authHeader(managedUserToken) });
                assert.equal(other.response.status, 200);
                assert.ok(!other.body.data.some(article => article.id === id));
                const anonymous = await request(url);
                assert.equal(anonymous.response.status, 401);
            }
        } finally {
            require('../backend/repositories/article-repository').deleteArticle(id);
        }
    });

    it('orders personal articles by normalized publication time rather than Stage pins', async () => {
        const insert = db.prepare(`
            INSERT INTO articles (title, content, author_id, status, published_at, created_at, pinned_at)
            VALUES (?, 'Ordering regression.', 'user-001', 'published', ?, ?, ?)
        `);
        const ids = [
            insert.run('Old globally pinned article', '2099-01-01T00:00:00.000Z', '2099-01-01 00:00:00', '2099-03-01').lastInsertRowid,
            insert.run('Morning publication', '2099-02-01T08:00:00.000Z', '2099-01-01 00:00:00', null).lastInsertRowid,
            insert.run('Evening publication', '2099-02-01 12:00:00', '2099-01-01 00:00:00', null).lastInsertRowid,
            insert.run('Same-time newer ID', '2099-02-01T12:00:00.000Z', '2099-01-01 00:00:00', null).lastInsertRowid,
            insert.run('Legacy publication without published_at', null, '2099-02-02 00:00:00', null).lastInsertRowid
        ];
        try {
            const own = await request('/api/user/articles/live/latest-personal-articles', { headers: authHeader(userToken) });
            assert.equal(own.response.status, 200);
            assert.deepEqual(own.body.data.slice(0, 5).map(article => article.id), ids.slice().reverse());
            assert.equal(db.prepare('SELECT pinned_at FROM articles WHERE id = ?').get(ids[0]).pinned_at, '2099-03-01');
        } finally {
            for (const id of ids) db.prepare('DELETE FROM articles WHERE id = ?').run(id);
        }
    });

    it('persists OSS article covers through a durable same-origin asset URL', async () => {
        const originalGetSettings = objectStorage.getSettings;
        const originalPutObject = objectStorage.putObject;
        const foreignAssetId = `foreign-cover-${Date.now()}`;
        let createdArticleId = null;
        let coverAssetId = '';
        objectStorage.getSettings = () => ({
            ossEnabled: true,
            ossProvider: 'aliyun',
            ossEndpoint: 'https://oss-cn-hangzhou.aliyuncs.com',
            ossRegion: 'cn-hangzhou',
            ossBucket: 'article-cover-test',
            ossAccessKeyId: 'test-access-key',
            ossAccessKeySecret: 'test-access-secret',
            ossPublicBaseUrl: 'https://oss.example.test',
            ossDefaultStorage: 'oss',
            ossUploadPath: 'articles/${role}'
        });
        objectStorage.putObject = async ({ id, mimeType, role }) => {
            assert.equal(mimeType, 'image/png');
            assert.equal(role, 'cover');
            return {
                storage: 'oss',
                key: `articles/cover/${id}.png`,
                url: `https://oss.example.test/articles/cover/${id}.png`
            };
        };

        try {
            const coverDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
            const created = await postJson('/api/articles', {
                title: 'Durable OSS Cover',
                excerpt: 'Durable cover regression',
                content: 'The cover must not depend on a browser Referer header.',
                category: '\u5176\u4ed6',
                read_time: '1 min',
                cover_image: coverDataUrl
            }, userToken);
            assert.equal(created.response.status, 201);
            createdArticleId = created.body.data.id;
            coverAssetId = created.body.data.cover_image_asset_id;
            const durableUrl = `/api/assets/proxy/${encodeURIComponent(coverAssetId)}`;
            assert.equal(created.body.data.cover_image, durableUrl);
            assert.equal(db.prepare('SELECT cover_image FROM articles WHERE id = ?').get(createdArticleId).cover_image, durableUrl);

            const asset = db.prepare('SELECT url, storage_key, metadata FROM article_assets WHERE id = ?').get(coverAssetId);
            assert.match(asset.url, /^https:\/\/oss\.example\.test\//);
            assert.match(asset.storage_key, /^articles\/cover\//);
            assert.equal(JSON.parse(asset.metadata).storage, 'oss');

            db.prepare('UPDATE articles SET cover_image = ? WHERE id = ?')
                .run('https://oss.example.test/articles/cover/legacy-direct.png', createdArticleId);
            const legacyDirect = await request(`/api/articles/${createdArticleId}/live/legacy-direct-cover`);
            assert.equal(legacyDirect.response.status, 200);
            assert.equal(legacyDirect.body.data.cover_image, durableUrl);

            db.prepare('UPDATE articles SET cover_image = ?, cover_image_asset_id = ? WHERE id = ?')
                .run('/assets/uploads/legacy-cover.png', `missing-${coverAssetId}`, createdArticleId);
            const missingAsset = await request(`/api/articles/${createdArticleId}/live/missing-cover-asset`);
            assert.equal(missingAsset.response.status, 200);
            assert.equal(missingAsset.body.data.cover_image, '/assets/uploads/legacy-cover.png');
            db.prepare('UPDATE articles SET cover_image = ?, cover_image_asset_id = ? WHERE id = ?')
                .run(durableUrl, coverAssetId, createdArticleId);

            const updated = await putJson(`/api/user/articles/${createdArticleId}`, {
                title: 'Durable OSS Cover',
                excerpt: 'Durable cover regression',
                content: 'Updated article content.',
                content_format: 'markdown',
                category: '\u5176\u4ed6',
                read_time: '1 min',
                cover_image: `${durableUrl}?expires=1&signature=expired`,
                cover_image_asset_id: coverAssetId
            }, userToken);
            assert.equal(updated.response.status, 200);
            assert.equal(updated.body.success, true);
            assert.equal(updated.body.message, '文章更新成功');
            assert.equal(updated.body.data.cover_image, durableUrl);
            for (const [method, message] of [
                ['GET', '无权查看此文章'], ['PUT', '无权编辑此文章'], ['DELETE', '无权删除此文章']
            ]) {
                const denied = await request(`/api/user/articles/${createdArticleId}`, {
                    method,
                    headers: jsonHeaders(managedUserToken),
                    ...(method === 'PUT' ? { body: JSON.stringify({ title: 'Foreign edit' }) } : {})
                });
                assert.equal(denied.response.status, 403, method);
                assert.deepEqual(denied.body, { success: false, message });
            }
            assert.equal(db.prepare('SELECT cover_image FROM articles WHERE id = ?').get(createdArticleId).cover_image, durableUrl);

            db.prepare(`
                INSERT INTO article_assets (id, owner_id, asset_type, mime_type, url, storage_key, metadata)
                VALUES (?, 'user-002', 'cover-image', 'image/png', ?, ?, ?)
            `).run(
                foreignAssetId,
                `https://oss.example.test/private/${foreignAssetId}.png`,
                `private/${foreignAssetId}.png`,
                JSON.stringify({ storage: 'oss' })
            );
            const foreignCover = await putJson(`/api/user/articles/${createdArticleId}`, {
                title: 'Durable OSS Cover',
                excerpt: 'Durable cover regression',
                content: 'Must not expose another users private cover.',
                content_format: 'markdown',
                category: '\u5176\u4ed6',
                read_time: '1 min',
                cover_image: `https://oss.example.test/private/${foreignAssetId}.png`,
                cover_image_asset_id: foreignAssetId
            }, userToken);
            assert.equal(foreignCover.response.status, 403);
            assert.equal(db.prepare('SELECT cover_image_asset_id FROM articles WHERE id = ?').get(createdArticleId).cover_image_asset_id, coverAssetId);
        } finally {
            objectStorage.getSettings = originalGetSettings;
            objectStorage.putObject = originalPutObject;
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(foreignAssetId);
            if (createdArticleId) {
                await request(`/api/user/articles/${createdArticleId}`, {
                    method: 'DELETE',
                    headers: jsonHeaders(userToken)
                });
            }
            if (coverAssetId) db.prepare('DELETE FROM article_assets WHERE id = ?').run(coverAssetId);
        }
    });

    it('lets an author delete an article with dependent content', async () => {
        const graph = seedArticleDeletionGraph('user-001', `user-${Date.now()}`);
        try {
            const removed = await request(`/api/user/articles/${graph.id}`, {
                method: 'DELETE',
                headers: jsonHeaders(userToken)
            });
            assert.equal(removed.response.status, 200);
            assert.equal(removed.body.success, true);
            assertArticleDeletionGraphRemoved(graph);
        } finally {
            cleanupArticleDeletionGraph(graph);
        }
    });

    it('prevents a normal user from publishing an announcement article', async () => {
        const result = await postJson('/api/articles', {
            title: 'Forbidden Announcement',
            category: '\u516c\u544a'
        }, userToken);

        assert.equal(result.response.status, 403);
        assert.equal(result.body.success, false);
    });

    it('allows an admin token to publish an announcement article', async () => {
        const result = await postJson('/api/articles', {
            title: 'Admin Announcement',
            excerpt: 'Announcement summary',
            content: 'Announcement content from tests.',
            category: '\u516c\u544a',
            read_time: '1 min'
        }, adminToken);

        assert.equal(result.response.status, 201);
        assert.equal(result.body.success, true);
        assert.equal(result.body.data.category, '\u516c\u544a');
    });
});

describe('gallery API', () => {
    function seedLikeAsset(id, metadata = { collection: 'gallery', title: '点赞测试图片' }, mime = 'image/png') {
        db.prepare(`INSERT INTO article_assets (id, owner_id, asset_type, mime_type, url, storage_key, metadata)
            VALUES (?, 'user-002', 'gallery-image', ?, ?, ?, ?)`).run(id, mime, `/assets/${id}.png`, `${id}.png`, JSON.stringify(metadata));
    }
    function cleanLikeAsset(id) {
        db.prepare('DELETE FROM notifications WHERE json_extract(metadata, \'$.assetId\') = ?').run(id);
        db.prepare('DELETE FROM article_assets WHERE id = ?').run(id);
    }

    it('lets only the owner or a manager unlist an image without modifying downloads, reactions or the source file', async () => {
        const id = 'gallery-archive-api';
        const endpoint = '/api/assets/gallery/' + id;
        const listing = endpoint + '/listing';
        seedLikeAsset(id, { collection: 'gallery', visibility: 'public', title: id, tags: ['stars'] });
        const list = async (suffix = '', token) => {
            const result = await request('/api/assets/gallery?search=' + id + suffix, token ? { headers: authHeader(token) } : {});
            assert.equal(result.response.status, 200);
            assert.equal(result.body.data.pagination.total, result.body.data.assets.length);
            return result.body.data.assets;
        };
        try {
            assert.equal((await list()).length, 1);
            assert.equal((await postJson(endpoint + '/like', {}, userToken)).response.status, 200);
            assert.equal((await postJson(listing, { listing: 'hidden', owner_id: 'user-001' }, userToken)).response.status, 404);
            assert.equal((await postJson(listing, { listing: 'unknown' }, managedUserToken)).response.status, 400);
            assert.equal((await postJson(listing, { listing: 'hidden' }, managedUserToken)).response.status, 200);
            assert.equal((await list('&listing=hidden')).length, 0);
            assert.equal((await list('&scope=mine&listing=hidden', userToken)).length, 0);
            assert.equal((await list('&scope=mine&listing=listed', managedUserToken)).length, 0);
            const [hidden] = await list('&scope=mine&listing=hidden', managedUserToken);
            assert.equal(hidden.metadata.galleryListing, 'hidden');
            assert.equal(hidden.metadata.visibility, 'public');
            assert.deepEqual(hidden.metadata.tags, ['stars']);
            assert.equal((await request(endpoint)).response.status, 404);
            assert.equal((await request(endpoint + '/comments')).response.status, 404);
            assert.equal((await postJson(listing, { listing: 'listed' }, managedUserToken)).response.status, 200);
            assert.equal((await list())[0].like_count, 1);
            assert.equal((await list('&scope=mine&listing=hidden', managedUserToken)).length, 0);
        } finally { cleanLikeAsset(id); }
    });

    it('persists one like per account and exactly one owner notification, with personalized reads', async () => {
        const id = 'gallery-like-api';
        seedLikeAsset(id);
        try {
            await request('/api/assets/gallery?limit=120'); // Prime anonymous caches.
            await request('/api/assets/gallery/public?limit=24');
            const endpoint = `/api/assets/gallery/${id}/like`;
            const responses = await Promise.all(Array.from({ length: 3 }, () => postJson(endpoint, { user_id: 'user-002', owner_id: 'user-001' }, userToken)));
            assert.ok(responses.every(result => result.response.status === 200 && result.body.data.like_count === 1 && result.body.data.viewer_liked));
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gallery_likes WHERE asset_id=?').get(id).n, 1);
            const notifications = db.prepare("SELECT * FROM notifications WHERE json_extract(metadata, '$.assetId') = ?").all(id);
            assert.equal(notifications.length, 1);
            assert.equal(notifications[0].user_id, 'user-002');
            assert.equal(notifications[0].actor_id, 'user-001');
            assert.equal(notifications[0].type, 'like');
            assert.equal(notifications[0].link, `/gallery?image=${id}`);
            const inbox = await request('/api/user/notifications', { headers: authHeader(managedUserToken) });
            assert.ok(inbox.body.data.some(item => item.id === notifications[0].id && item.unread));
            const anonymous = await request(`/api/assets/gallery/${id}`);
            const actor = await request(`/api/assets/gallery/${id}`, { headers: authHeader(userToken) });
            const owner = await request(`/api/assets/gallery/${id}`, { headers: authHeader(managedUserToken) });
            assert.equal(anonymous.body.data.like_count, 1);
            assert.equal(anonymous.body.data.viewer_liked, false);
            assert.equal(actor.body.data.viewer_liked, true);
            assert.equal(owner.body.data.viewer_liked, false);
            const list = await request('/api/assets/gallery?limit=120');
            assert.equal(list.body.data.assets.find(asset => asset.id === id).like_count, 1);
            assert.equal(list.body.data.assets.find(asset => asset.id === id).viewer_liked, false);
            const preview = await request('/api/assets/gallery/public?limit=24', { headers: authHeader(userToken) });
            assert.equal(preview.body.data.assets.find(asset => asset.id === id).viewer_liked, true);
            const publicPreview = await request('/api/assets/gallery/public?limit=24');
            assert.equal(publicPreview.body.data.assets.find(asset => asset.id === id).viewer_liked, false);
            const states = await request(`/api/assets/gallery-likes?ids=${id}`, { headers: authHeader(userToken) });
            assert.deepEqual(states.body.data, [{ id, like_count: 1, viewer_liked: true }]);
            assert.match(states.response.headers.get('cache-control'), /no-store/);
            const ownLike = await postJson(endpoint, {}, managedUserToken);
            assert.equal(ownLike.body.data.like_count, 2);
            assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE json_extract(metadata, '$.assetId') = ?").get(id).n, 1);
        } finally { cleanLikeAsset(id); }
    });

    it('rejects private or non-gallery likes, unauthenticated writes, CSRF and unbounded batch reads', async () => {
        const ids = ['gallery-private-like', 'attachment-like', 'gallery-non-image-like'];
        seedLikeAsset(ids[0], { collection: 'gallery', visibility: 'private' });
        seedLikeAsset(ids[1], { visibility: 'public' });
        seedLikeAsset(ids[2], { collection: 'gallery' }, 'application/pdf');
        try {
            for (const id of [...ids, 'gallery-missing-like', "' OR 1=1 --"]) {
                assert.equal((await request(`/api/assets/gallery/${encodeURIComponent(id)}`)).response.status, 404);
                assert.equal((await postJson(`/api/assets/gallery/${encodeURIComponent(id)}/like`, {}, userToken)).response.status, 404);
            }
            const states = await request(`/api/assets/gallery-likes?ids=${ids.join(',')}`, { headers: authHeader(userToken) });
            assert.deepEqual(states.body.data, []);
            const anonymous = await postJson('/api/assets/gallery/missing/like', {});
            assert.equal(anonymous.response.status, 401);
            const csrf = await request('/api/assets/gallery/missing/like', { method: 'POST', headers: { ...jsonHeaders(userToken), Origin: 'https://attacker.example' }, body: '{}' });
            assert.equal(csrf.response.status, 403);
            for (const query of ['ids=', 'ids=a&ids=b', `ids=${Array.from({ length: 25 }, (_, i) => `asset-${i}`).join(',')}`, `ids=${'a'.repeat(201)}`]) {
                assert.equal((await request(`/api/assets/gallery-likes?${query}`)).response.status, 400);
            }
            const publicList = await request(`/api/assets/gallery?search=${ids[0]}`);
            assert.equal(publicList.body.data.pagination.total, 0);
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gallery_likes WHERE asset_id IN (?,?,?)').get(...ids).n, 0);
        } finally { ids.forEach(cleanLikeAsset); }
    });

    it('rolls back a like if notification persistence fails and safely acknowledges a lost-response retry', async () => {
        const id = 'gallery-atomic-like';
        seedLikeAsset(id);
        const repository = require('../backend/repositories/notification-repository');
        const create = repository.createNotification;
        try {
            repository.createNotification = () => { throw new Error('Simulated notification persistence failure'); };
            assert.equal((await postJson(`/api/assets/gallery/${id}/like`, {}, userToken)).response.status, 500);
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gallery_likes WHERE asset_id=?').get(id).n, 0);
            repository.createNotification = create;
            await postJson(`/api/assets/gallery/${id}/like`, {}, userToken); // Treat the first response as lost.
            const recovered = await postJson(`/api/assets/gallery/${id}/like`, {}, userToken);
            assert.equal(recovered.body.data.like_count, 1);
            assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE json_extract(metadata, '$.assetId')=?").get(id).n, 1);
            db.prepare('DELETE FROM article_assets WHERE id=?').run(id);
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM gallery_likes WHERE asset_id=?').get(id).n, 0);
            assert.equal((await request(`/api/assets/gallery/${id}`)).response.status, 404);
        } finally { repository.createNotification = create; cleanLikeAsset(id); }
    });

    it('filters multilingual names and paginates chronological results without crossing owner scope', async () => {
        const prefix = `gallery-browse-${Date.now()}`;
        const rows = [
            ['a', 'user-001', '桌面壁纸', '2026-01-01 10:00:00'],
            ['b', 'user-001', 'wallpaper blue', '2026-01-02 10:00:00'],
            ['c', 'user-001', 'wallpaper violet', '2026-01-02 10:00:00'],
            ['d', 'user-001', '房间截屏', '2026-01-03 10:00:00'],
            ['e', 'user-001', '八千代', '2026-01-04 10:00:00'],
            ['f', null, 'wallpaper public', '2026-01-05 10:00:00']
        ];
        const insert = db.prepare(`INSERT INTO article_assets (id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at)
            VALUES (?, ?, 'gallery-image', 'image/png', ?, ?, ?, ?)`);
        for (const [id, owner, title, date] of rows) insert.run(`${prefix}-${id}`, owner, `/assets/${prefix}-${id}.png`, `${prefix}-${id}.png`, JSON.stringify({ collection: 'gallery', title: `${prefix} ${title}` }), date);
        const query = `/api/assets/gallery?search=${prefix}&category=wallpaper&limit=1`;
        try {
            const latest = await request(query);
            const oldest = await request(`${query}&sort=oldest`);
            assert.equal(latest.body.data.assets[0].id, `${prefix}-f`);
            assert.equal(oldest.body.data.assets[0].id, `${prefix}-a`);
            assert.equal(oldest.body.data.pagination.total, 4);
            const second = await request(`${query}&sort=oldest&page=2`);
            assert.equal(second.body.data.assets[0].id, `${prefix}-b`);
            const third = await request(`${query}&sort=oldest&page=3`);
            assert.equal(third.body.data.assets[0].id, `${prefix}-c`);
            const mine = await request(`${query}&scope=mine`, { headers: authHeader(userToken) });
            assert.equal(mine.body.data.assets[0].id, `${prefix}-c`);
            assert.equal(mine.body.data.pagination.total, 3);
            const screenshots = await request(`/api/assets/gallery?search=${prefix}&category=screenshot`);
            assert.deepEqual(screenshots.body.data.assets.map(row => row.id), [`${prefix}-d`]);
            const characters = await request(`/api/assets/gallery?search=${prefix}&category=character`);
            assert.deepEqual(characters.body.data.assets.map(row => row.id), [`${prefix}-e`]);
            const invalid = await request(`/api/assets/gallery?search=${prefix}&category=constructor&sort=DROP%20TABLE`);
            assert.equal(invalid.body.data.pagination.total, 6);
            assert.equal((await request(`${query}&scope=mine`)).response.status, 401);
            assert.equal((await request(`${query}&scope=all`, { headers: authHeader(userToken) })).response.status, 403);
        } finally {
            for (const [id] of rows) db.prepare('DELETE FROM article_assets WHERE id = ?').run(`${prefix}-${id}`);
        }
    });

    it('keeps public cached filters and sort orders separate', async () => {
        const first = await request('/api/assets/gallery?limit=2');
        const reverse = await request('/api/assets/gallery?limit=2&sort=oldest');
        for (const result of [first, reverse]) assert.equal(result.response.status, 200);
        const wallpaper = await request('/api/assets/gallery?limit=2&category=wallpaper');
        assert.equal(wallpaper.response.status, 200);
        for (const asset of wallpaper.body.data.assets) assert.match(JSON.stringify(asset.metadata) + asset.storage_key, /wallpaper|壁纸/i);
        if (first.body.data.pagination.total > 2) assert.notDeepEqual(first.body.data.assets.map(asset => asset.id), reverse.body.data.assets.map(asset => asset.id));
    });

    it('includes the public uploader name without exposing account details', async () => {
        const assetId = `gallery-owner-${Date.now()}`;
        const originalAvatar = db.prepare('SELECT avatar FROM users WHERE id = ?').get('user-001').avatar;
        const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        db.prepare('UPDATE users SET avatar = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(avatar, 'user-001');
        db.prepare(`
            INSERT INTO article_assets (
                id, owner_id, asset_type, mime_type, url, storage_key, metadata, created_at, updated_at
            ) VALUES (?, ?, 'image', 'image/png', ?, ?, ?, datetime('now', '+1 hour'), datetime('now', '+1 hour'))
        `).run(
            assetId,
            'user-001',
            `/assets/uploads/${assetId}.png`,
            `assets/uploads/${assetId}.png`,
            JSON.stringify({ collection: 'gallery', gallery: true, title: 'Uploader credit test' })
        );

        try {
            const list = await request('/api/assets/gallery?limit=48&search=Uploader%20credit%20test');
            assert.equal(list.response.status, 200);
            const listedAsset = list.body.data.assets.find(asset => asset.id === assetId);
            assert.ok(listedAsset);
            assert.equal(listedAsset.owner_username, 'normal-user');
            assert.equal(listedAsset.owner_has_avatar, true);
            assert.equal(listedAsset.owner_avatar_url, '');
            assert.ok(listedAsset.owner_avatar_updated_at);
            assert.equal(listedAsset.preview_url, listedAsset.access_url);
            assert.equal(Object.hasOwn(listedAsset, 'email'), false);
            assert.equal(Object.hasOwn(listedAsset, 'avatar'), false);

            const avatarResponse = await fetch(`${baseUrl}/api/user/public/normal-user/avatar?v=${encodeURIComponent(listedAsset.owner_avatar_updated_at)}`);
            assert.equal(avatarResponse.status, 200);
            assert.equal(avatarResponse.headers.get('content-type'), 'image/png');
            assert.match(avatarResponse.headers.get('cache-control') || '', /immutable/);
            assert.ok((await avatarResponse.arrayBuffer()).byteLength > 0);

            const legacyQqAvatar = 'http://thirdqq.qlogo.cn/ek_qqapp/example-avatar/100';
            db.prepare('UPDATE users SET avatar = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(legacyQqAvatar, 'user-001');
            const legacyList = await request('/api/assets/gallery?limit=48&search=Uploader%20credit%20test');
            const legacyAsset = legacyList.body.data.assets.find(asset => asset.id === assetId);
            assert.equal(legacyAsset.owner_avatar_url, 'https://thirdqq.qlogo.cn/ek_qqapp/example-avatar/100');

            const preview = await request('/api/assets/gallery/public?limit=23');
            assert.equal(preview.response.status, 200);
            const previewAsset = preview.body.data.assets.find(asset => asset.id === assetId);
            assert.ok(previewAsset);
            assert.equal(previewAsset.owner_username, 'normal-user');
        } finally {
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(assetId);
            db.prepare('UPDATE users SET avatar = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(originalAvatar, 'user-001');
        }
    });

    it('redirects OSS image previews without unsupported response overrides', async () => {
        const assetId = `gallery-oss-preview-${Date.now()}`;
        const storageKey = `users/user-001/gallery/${assetId}.png`;
        const originalSignatureUrl = objectStorage.aliyunV1SignatureUrl;
        let signatureOptions = null;
        objectStorage.aliyunV1SignatureUrl = (key, options) => {
            assert.equal(key, storageKey);
            signatureOptions = options;
            return 'https://storage.example.test/signed-image.png';
        };
        db.prepare(`
            INSERT INTO article_assets (
                id, owner_id, asset_type, mime_type, url, storage_key, metadata
            ) VALUES (?, ?, 'gallery-image', 'image/png', ?, ?, ?)
        `).run(
            assetId,
            'user-001',
            `https://storage.example.test/${storageKey}`,
            storageKey,
            JSON.stringify({
                storage: 'oss',
                collection: 'gallery',
                gallery: true,
                visibility: 'public',
                fileName: 'preview.png'
            })
        );

        try {
            const gallery = await request(`/api/assets/gallery?limit=12&search=${encodeURIComponent(assetId)}`);
            const listedAsset = gallery.body.data.assets.find(asset => asset.id === assetId);
            assert.equal(listedAsset.preview_url, 'https://storage.example.test/signed-image.png');

            const response = await fetch(`${baseUrl}/api/assets/proxy/${encodeURIComponent(assetId)}`, {
                redirect: 'manual'
            });
            assert.equal(response.status, 302);
            assert.equal(response.headers.get('location'), 'https://storage.example.test/signed-image.png');
            assert.equal(signatureOptions.preferPublicBase, true);
            assert.equal(Object.hasOwn(signatureOptions, 'contentType'), false);
            assert.equal(Object.hasOwn(signatureOptions, 'contentDisposition'), false);
        } finally {
            objectStorage.aliyunV1SignatureUrl = originalSignatureUrl;
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(assetId);
        }
    });

    it('keeps OSS media redirects free of unsupported response type overrides', async () => {
        const assetId = `gallery-oss-video-${Date.now()}`;
        const storageKey = `users/user-001/video/${assetId}.mp4`;
        const originalSignatureUrl = objectStorage.aliyunV1SignatureUrl;
        let signatureOptions = null;
        objectStorage.aliyunV1SignatureUrl = (key, options) => {
            assert.equal(key, storageKey);
            signatureOptions = options;
            return 'https://storage.example.test/signed-video.mp4';
        };
        db.prepare(`
            INSERT INTO article_assets (
                id, owner_id, asset_type, mime_type, url, storage_key, metadata
            ) VALUES (?, ?, 'video', 'video/mp4', ?, ?, ?)
        `).run(
            assetId,
            'user-001',
            `https://storage.example.test/${storageKey}`,
            storageKey,
            JSON.stringify({ storage: 'oss', visibility: 'public', fileName: 'preview.mp4' })
        );

        try {
            const response = await fetch(`${baseUrl}/api/assets/proxy/${encodeURIComponent(assetId)}`, {
                redirect: 'manual'
            });
            assert.equal(response.status, 302);
            assert.equal(response.headers.get('location'), 'https://storage.example.test/signed-video.mp4');
            assert.equal(signatureOptions.preferPublicBase, true);
            assert.equal(Object.hasOwn(signatureOptions, 'contentType'), false);
            assert.equal(Object.hasOwn(signatureOptions, 'contentDisposition'), false);
        } finally {
            objectStorage.aliyunV1SignatureUrl = originalSignatureUrl;
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(assetId);
        }
    });

    it('stores safe OSS preview media with inline content disposition', async () => {
        const originalFetch = globalThis.fetch;
        const requests = [];
        globalThis.fetch = async (url, options) => {
            requests.push({ url: String(url), options });
            return new Response('', { status: 200 });
        };
        const settings = {
            ossEnabled: true,
            ossProvider: 'aliyun',
            ossEndpoint: 'https://oss-cn-hangzhou.aliyuncs.com',
            ossRegion: 'cn-hangzhou',
            ossBucket: 'preview-test',
            ossAccessKeyId: 'test-access-key',
            ossAccessKeySecret: 'test-access-secret',
            ossUploadPath: 'tests/${role}'
        };

        try {
            await objectStorage.putObject({
                buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
                mimeType: 'image/png',
                ext: 'png',
                role: 'gallery',
                id: 'inline-preview',
                settings
            });
            await objectStorage.putObject({
                buffer: Buffer.from('%PDF-1.7'),
                mimeType: 'application/pdf',
                ext: 'pdf',
                role: 'attachment',
                id: 'download-document',
                settings
            });

            assert.match(requests[0].options.headers['content-disposition'], /^inline;/);
            assert.match(requests[1].options.headers['content-disposition'], /^attachment;/);
            assert.equal(requests[0].options.headers['x-oss-object-acl'], undefined);
            assert.equal(requests[0].options.headers['content-encoding'], undefined);
            await objectStorage.putObject({
                buffer: Buffer.from('compressed operator-owned resource'),
                mimeType: 'application/octet-stream', ext: 'bin', role: 'resource',
                id: 'operator-resource', settings, inline: true,
                contentEncoding: 'gzip', cacheControl: 'public, max-age=31536000, immutable',
                publicRead: true
            });
            const headers = requests[2].options.headers;
            assert.match(headers['content-disposition'], /^inline;/);
            assert.equal(headers['content-encoding'], 'gzip');
            assert.equal(headers['cache-control'], 'public, max-age=31536000, immutable');
            assert.equal(headers['x-oss-object-acl'], 'public-read');
            assert.match(headers.Authorization, /^OSS4-HMAC-SHA256 /);
            assert.equal(headers['x-oss-storage-class'], undefined);
            await objectStorage.putObject({ buffer: Buffer.from('encrypted fixture'), ext: 'cms', id: 'backup', settings, privateRead: true, infrequentAccess: true });
            assert.equal(requests[3].options.headers['x-oss-storage-class'], 'IA');
            assert.equal(requests[3].options.headers['x-oss-object-acl'], 'private');
        } finally {
            globalThis.fetch = originalFetch;
        }
    });
});

describe('site activity feed', () => {
    it('publishes cache-safe JSON and RSS feeds and refreshes after content changes', async () => {
        const first = await request('/api/site-feed?limit=20');

        assert.equal(first.response.status, 200);
        assert.match(first.response.headers.get('cache-control') || '', /no-store/);
        assert.equal(first.response.headers.get('surrogate-control'), 'no-store');
        assert.equal(first.body.success, true);
        assert.equal(first.body.data.site.status, 'online');
        assert.ok(Array.isArray(first.body.data.items));
        assert.ok(Number.isFinite(first.body.data.stats.articles));
        assert.match(first.body.data.feeds.json, /\/api\/site-feed$/);
        assert.match(first.body.data.feeds.rss, /\/api\/site-feed\/rss$/);
        assert.match(first.body.data.feeds.rssCanonical, /\/rss\.xml$/);
        assert.match(first.body.data.feeds.rssAlias, /\/feed\.xml$/);

        const keys = new Set();
        const collectKeys = (value) => {
            if (!value || typeof value !== 'object') return;
            for (const [key, child] of Object.entries(value)) {
                keys.add(key);
                collectKeys(child);
            }
        };
        collectKeys(first.body.data);
        for (const privateKey of ['content', 'pixels', 'palette', 'storage_key', 'owner_id', 'author_id', 'user_id', 'avatar', 'email']) {
            assert.equal(keys.has(privateKey), false, `site feed exposed ${privateKey}`);
        }

        const etag = first.response.headers.get('etag');
        assert.ok(etag);
        const notModified = await request('/api/site-feed?limit=20', {
            headers: { 'If-None-Match': etag }
        });
        assert.equal(notModified.response.status, 304);

        const title = `Fresh Site Feed ${Date.now()}`;
        const created = await postJson('/api/articles', {
            title,
            excerpt: 'A new public update for feed cache invalidation.',
            content: 'Feed regression test.',
            category: '\u968f\u7b14'
        }, userToken);
        assert.equal(created.response.status, 201);

        const refreshed = await request('/api/site-feed?limit=30');
        assert.equal(refreshed.response.status, 200);
        assert.ok(refreshed.body.data.items.some(item => item.title === title));

        const rss = await request('/feed.xml?limit=30');
        assert.equal(rss.response.status, 200);
        assert.match(rss.response.headers.get('content-type') || '', /application\/rss\+xml/);
        assert.match(rss.response.headers.get('cache-control') || '', /no-store/);
        assert.match(rss.body, /<rss version="2\.0"/);
        assert.match(rss.body, /<item>/);
        assert.match(rss.body, new RegExp(title));

        const apiRss = await request('/api/site-feed/rss?limit=2');
        assert.equal(apiRss.response.status, 200);
        assert.match(apiRss.response.headers.get('content-type') || '', /application\/rss\+xml/);
        assert.match(apiRss.body, /<rss version="2\.0"/);

        const canonicalRss = await request('/rss.xml?limit=2');
        assert.equal(canonicalRss.response.status, 200);
        assert.match(canonicalRss.response.headers.get('content-type') || '', /application\/rss\+xml/);
        assert.equal(canonicalRss.body, apiRss.body, 'RSS aliases must share the same items and stable IDs');
        assert.match(canonicalRss.body, /<atom:link href="https?:\/\/[^"\s]+\/rss\.xml" rel="self"/);
        assert.doesNotMatch(canonicalRss.body, /<div id="app">/);
        const unchangedRss = await request('/rss.xml?limit=2', {
            headers: { 'If-None-Match': canonicalRss.response.headers.get('etag') }
        });
        assert.equal(unchangedRss.response.status, 304);
    });
});

describe('messages API', () => {
    it('creates, lists, likes, and replies to messages', async () => {
        const created = await postJson('/api/messages', {
            content: 'A message from tests',
            article_id: articleId
        }, userToken);
        assert.equal(created.response.status, 201);
        messageId = created.body.data.id;
        assert.match(created.body.data.avatar, publicTestAvatarPattern);

        const list = await request(`/api/messages?article_id=${articleId}`);
        assert.equal(list.response.status, 200);
        const listedMessage = list.body.data.find(item => item.id === messageId);
        assert.ok(listedMessage);
        assert.match(listedMessage.avatar, publicTestAvatarPattern);

        const liked = await postJson(`/api/messages/${messageId}/like`, {}, userToken);
        assert.equal(liked.response.status, 200);
        assert.equal(liked.body.data.like_count, 1);
        assert.equal(liked.body.data.viewer_liked, true);

        const likedIds = await request('/api/messages/liked', { headers: jsonHeaders(userToken) });
        assert.equal(likedIds.response.status, 200);
        assert.ok(likedIds.body.data.includes(messageId));

        const otherLikedIds = await request('/api/messages/liked', { headers: jsonHeaders(managedUserToken) });
        assert.equal(otherLikedIds.response.status, 200);
        assert.ok(!otherLikedIds.body.data.includes(messageId));

        const duplicateLike = await postJson(`/api/messages/${messageId}/like`, {}, userToken);
        assert.equal(duplicateLike.response.status, 400);

        const reply = await postJson(`/api/messages/${messageId}/reply`, {
            content: 'A reply from tests'
        }, managedUserToken);
        assert.equal(reply.response.status, 201);
        replyId = reply.body.data.id;
        assert.equal(reply.body.data.parent_id, messageId);
        assert.equal(reply.body.data.article_id, articleId);

        const listWithReply = await request(`/api/messages?article_id=${articleId}`);
        assert.ok(listWithReply.body.data.some(item => item.id === reply.body.data.id));
        assert.doesNotMatch(JSON.stringify(listWithReply.body), /data:image\//);

        const plazaLatest = await request('/api/messages/plaza/latest?limit=4');
        assert.equal(plazaLatest.response.status, 200);
        assert.ok(plazaLatest.body.data.length <= 4);
        assert.ok(plazaLatest.body.data.every(item => Object.hasOwn(item, 'avatar') && !Object.hasOwn(item, 'user_id')));
        assert.doesNotMatch(JSON.stringify(plazaLatest.body), /data:image\//);
        assert.ok(JSON.stringify(plazaLatest.body).length < 16 * 1024);
    });

    it('lets users manage only their own messages without deleting other users replies', async () => {
        const created = await postJson('/api/messages', {
            content: 'An editable owner message'
        }, userToken);
        assert.equal(created.response.status, 201);
        const ownedId = created.body.data.id;

        const reply = await postJson(`/api/messages/${ownedId}/reply`, {
            content: 'A reply that must survive parent deletion'
        }, managedUserToken);
        assert.equal(reply.response.status, 201);

        const mine = await request('/api/messages/mine', { headers: jsonHeaders(userToken) });
        assert.equal(mine.response.status, 200);
        assert.ok(mine.body.data.some(item => item.id === ownedId));
        assert.ok(mine.body.data.every(item => item.user_id === 'user-001'));

        const deniedEdit = await patchJson(`/api/messages/${ownedId}`, {
            content: 'Unauthorized edit'
        }, managedUserToken);
        assert.equal(deniedEdit.response.status, 404);

        const edited = await patchJson(`/api/messages/${ownedId}`, {
            content: 'The owner updated this message'
        }, userToken);
        assert.equal(edited.response.status, 200);
        assert.equal(edited.body.data.content, 'The owner updated this message');

        const deniedDelete = await request(`/api/messages/${ownedId}`, {
            method: 'DELETE',
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(deniedDelete.response.status, 404);

        const deleted = await request(`/api/messages/${ownedId}`, {
            method: 'DELETE',
            headers: jsonHeaders(userToken)
        });
        assert.equal(deleted.response.status, 200);
        assert.equal(db.prepare('SELECT id FROM messages WHERE id = ?').get(ownedId), undefined);
        assert.equal(db.prepare('SELECT parent_id FROM messages WHERE id = ?').get(reply.body.data.id).parent_id, null);
    });
});

describe('pixel art API', () => {
    function makePixelArtworkPayload(title, width = 32, height = 18) {
        const pixels = Array(width * height).fill(-1);
        pixels[width * 3 + 3] = 2;
        pixels[width * 3 + 4] = 3;
        pixels[width * 4 + 3] = 4;
        pixels[width * 4 + 4] = 5;
        return {
            title,
            description: `${title} description`,
            size: width,
            width,
            height,
            background_color: '#172033',
            palette: ['#0b1020', '#ffffff', '#aef2ff', '#7b8cf6', '#a481ff', '#ff9aba'],
            pixels
        };
    }

    it('creates, lists, and likes shared pixel artworks', async () => {
        const artworkWidth = 128;
        const artworkHeight = 72;
        const pixels = Array(artworkWidth * artworkHeight).fill(-1);
        pixels[artworkWidth * 4 + 4] = 2;
        pixels[artworkWidth * 4 + 5] = 3;
        pixels[artworkWidth * 5 + 4] = 4;
        pixels[artworkWidth * 5 + 5] = 5;

        const created = await postJson('/api/pixel-art', {
            title: 'Test Pixel Moon',
            description: 'A small test painting',
            size: artworkWidth,
            width: artworkWidth,
            height: artworkHeight,
            background_color: '#172033',
            palette: ['#0b1020', '#ffffff', '#aef2ff', '#7b8cf6', '#a481ff', '#ff9aba'],
            pixels
        }, userToken);
        assert.equal(created.response.status, 201);
        assert.equal(created.body.success, true);
        assert.equal(created.body.data.author, 'normal-user');
        assert.match(created.body.data.avatar, publicTestAvatarPattern);
        assert.equal(created.body.data.size, artworkWidth);
        assert.equal(created.body.data.width, artworkWidth);
        assert.equal(created.body.data.height, artworkHeight);
        assert.equal(created.body.data.background_color, '#172033');
        pixelArtworkId = created.body.data.id;

        const list = await request('/api/pixel-art?limit=10');
        assert.equal(list.response.status, 200);
        assert.ok(list.body.data.some(item => item.id === pixelArtworkId));

        const galleryList = await request('/api/pixel-art/gallery');
        assert.equal(galleryList.response.status, 200);
        const galleryArtwork = galleryList.body.data.find(item => item.id === pixelArtworkId);
        assert.ok(galleryArtwork);
        assert.equal(galleryList.body.pagination.limit, 12);
        assert.equal(Object.hasOwn(galleryArtwork, 'pixels'), false);
        assert.equal(typeof galleryArtwork.pixels_base64, 'string');
        assert.ok(galleryArtwork.preview_width <= 192);
        assert.ok(galleryArtwork.preview_height <= 108);
        assert.doesNotMatch(JSON.stringify(galleryList.body), /data:image\//);
        assert.match(galleryList.response.headers.get('cache-control') || '', /no-store/);

        const previewList = await request('/api/pixel-art/preview');
        assert.equal(previewList.response.status, 200);
        assert.equal(previewList.body.data.length, 1);
        assert.equal(Object.hasOwn(previewList.body.data[0], 'pixels'), false);
        assert.equal(typeof previewList.body.data[0].pixels_base64, 'string');
        assert.match(previewList.response.headers.get('cache-control') || '', /no-store/);

        const liked = await postJson(`/api/pixel-art/${pixelArtworkId}/like`, {}, managedUserToken);
        assert.equal(liked.response.status, 200);
        assert.equal(liked.body.data.like_count, 1);
        assert.equal(liked.body.data.viewer_liked, true);

        const duplicateLike = await postJson(`/api/pixel-art/${pixelArtworkId}/like`, {}, managedUserToken);
        assert.equal(duplicateLike.response.status, 400);

        const detail = await request(`/api/pixel-art/${pixelArtworkId}`, {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(detail.response.status, 200);
        assert.equal(detail.body.data.viewer_liked, true);
        assert.equal(detail.body.data.width, artworkWidth);
        assert.equal(detail.body.data.height, artworkHeight);
        assert.equal(detail.body.data.pixels.length, artworkWidth * artworkHeight);

        const likedGallery = await request('/api/pixel-art/gallery', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(likedGallery.response.status, 200);
        assert.equal(likedGallery.body.data.find(item => item.id === pixelArtworkId)?.viewer_liked, true);

        const hubPreview = await request('/api/hub-preview');
        assert.equal(hubPreview.response.status, 200);
        assert.equal(hubPreview.body.success, true);
        assert.ok(hubPreview.body.data.article);
        assert.equal(typeof hubPreview.body.data.article.author, 'string');
        assert.equal(typeof hubPreview.body.data.article.avatar, 'string');
        for (const preview of [hubPreview.body.data.article, hubPreview.body.data.gallery, hubPreview.body.data.pixel].filter(Boolean)) {
            assert.doesNotMatch(JSON.stringify(preview), /data:image\//);
            for (const field of ['owner_id', 'author_id', 'storage_key', 'metadata', 'email', 'password_hash']) {
                assert.equal(Object.hasOwn(preview, field), false, `Hub preview must not expose ${field}`);
            }
        }
        assert.equal(hubPreview.body.data.highlights, undefined);
        const home = await request('/api/hub-preview?view=home');
        assert.equal(home.response.status, 200);
        assert.equal(home.body.data.stats, undefined);
        const { highlights } = home.body.data;
        assert.ok(Array.isArray(highlights) && highlights.length <= 3);
        assert.equal(highlights[0]?.id, home.body.data.gallery?.id);
        for (const card of highlights) {
            assert.match(card.url, /^\/api\/assets\/proxy\//);
            assert.ok(Number.isInteger(card.comment_count) && card.comment_count >= 0);
            for (const field of ['owner_id', 'user_id', 'storage_key', 'metadata', 'viewer_liked', 'viewer_bookmarked']) {
                assert.equal(Object.hasOwn(card, field), false);
            }
        }
        assert.ok(Array.isArray(hubPreview.body.data.messages));
        assert.ok(hubPreview.body.data.messages.every(item => Object.hasOwn(item, 'avatar') && !Object.hasOwn(item, 'user_id')));
        assert.doesNotMatch(JSON.stringify(hubPreview.body.data.messages), /data:image\//);
        assert.ok(hubPreview.body.data.pixel);
        assert.equal(Object.hasOwn(hubPreview.body.data.pixel, 'pixels'), false);
        assert.equal(typeof hubPreview.body.data.pixel.pixels_base64, 'string');
        assert.equal(hubPreview.body.data.pixel.width, artworkWidth);
        assert.equal(hubPreview.body.data.pixel.height, artworkHeight);
        assert.ok(JSON.stringify(hubPreview.body).length < 64 * 1024);

        const shareImage = await fetch(`${baseUrl}/api/pixel-art/${pixelArtworkId}/image.png`);
        assert.equal(shareImage.status, 200);
        assert.equal(shareImage.headers.get('content-type'), 'image/png');
        assert.equal(Buffer.from(await shareImage.arrayBuffer()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

        const crawlerPage = await request(`/pixel?art=${pixelArtworkId}`, {
            headers: { 'User-Agent': 'Twitterbot/1.0' }
        });
        assert.equal(crawlerPage.response.status, 200);
        assert.match(crawlerPage.body, /Test Pixel Moon/);
        assert.match(crawlerPage.body, new RegExp(`/api/pixel-art/${pixelArtworkId}/image\\.png`));
        assert.match(crawlerPage.body, new RegExp(`/pixel\\?art=${pixelArtworkId}`));
    });

    it('accepts a 64-color palette without truncating selected colors', async () => {
        const width = 32;
        const height = 18;
        const palette = Array.from(
            { length: 64 },
            (_, index) => `#${index.toString(16).padStart(6, '0')}`
        );
        const pixels = Array(width * height).fill(-1);
        pixels[0] = palette.length - 1;

        const created = await postJson('/api/pixel-art', {
            title: 'Expanded Palette',
            description: 'Verifies the full drawing palette',
            size: width,
            width,
            height,
            background_color: '#ffffff',
            palette,
            pixels
        }, managedUserToken);

        assert.equal(created.response.status, 201);
        assert.equal(created.body.data.palette.length, 64);
        assert.equal(created.body.data.pixels[0], 63);
    });

    it('isolates pixel artwork management by owner while allowing admins', async () => {
        const managedCreated = await postJson('/api/pixel-art', makePixelArtworkPayload('Managed User Pixel'), managedUserToken);
        assert.equal(managedCreated.response.status, 201);
        const managedArtworkId = managedCreated.body.data.id;

        const userManageList = await request('/api/pixel-art/manage?limit=20', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(userManageList.response.status, 200);
        assert.ok(userManageList.body.data.some(item => item.id === pixelArtworkId));
        assert.ok(!userManageList.body.data.some(item => item.id === managedArtworkId));

        const forbiddenRead = await request(`/api/pixel-art/manage/${managedArtworkId}`, {
            headers: jsonHeaders(userToken)
        });
        assert.equal(forbiddenRead.response.status, 403);

        const forbiddenUpdate = await putJson(
            `/api/pixel-art/${managedArtworkId}`,
            makePixelArtworkPayload('Hijacked Pixel'),
            userToken
        );
        assert.equal(forbiddenUpdate.response.status, 403);

        const forbiddenDelete = await request(`/api/pixel-art/${managedArtworkId}`, {
            method: 'DELETE',
            headers: jsonHeaders(userToken)
        });
        assert.equal(forbiddenDelete.response.status, 403);

        const ownDetail = await request(`/api/pixel-art/${pixelArtworkId}`, {
            headers: jsonHeaders(userToken)
        });
        assert.equal(ownDetail.response.status, 200);
        const ownPixels = [...ownDetail.body.data.pixels];
        ownPixels[0] = 1;
        const ownerUpdate = await putJson(`/api/pixel-art/${pixelArtworkId}`, {
            title: 'Updated Test Pixel Moon',
            description: 'Updated by owner',
            size: ownDetail.body.data.width,
            width: ownDetail.body.data.width,
            height: ownDetail.body.data.height,
            background_color: ownDetail.body.data.background_color,
            palette: ownDetail.body.data.palette,
            pixels: ownPixels
        }, userToken);
        assert.equal(ownerUpdate.response.status, 200);
        assert.equal(ownerUpdate.body.data.title, 'Updated Test Pixel Moon');
        assert.equal(ownerUpdate.body.data.author, 'normal-user');

        const adminManageList = await request('/api/pixel-art/manage?limit=20', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(adminManageList.response.status, 200);
        assert.ok(adminManageList.body.data.some(item => item.id === pixelArtworkId));
        assert.ok(adminManageList.body.data.some(item => item.id === managedArtworkId));

        const adminUpdate = await putJson(
            `/api/pixel-art/${managedArtworkId}`,
            makePixelArtworkPayload('Admin Curated Pixel'),
            adminToken
        );
        assert.equal(adminUpdate.response.status, 200);
        assert.equal(adminUpdate.body.data.title, 'Admin Curated Pixel');
        assert.equal(adminUpdate.body.data.author, 'managed-user');

        const adminDelete = await request(`/api/pixel-art/${managedArtworkId}`, {
            method: 'DELETE',
            headers: jsonHeaders(adminToken)
        });
        assert.equal(adminDelete.response.status, 200);

        const deletedDetail = await request(`/api/pixel-art/${managedArtworkId}`);
        assert.equal(deletedDetail.response.status, 404);
    });
});

describe('notifications API', () => {
    it('records replies and likes as inbox notifications', async () => {
        const liked = await postJson(`/api/messages/${messageId}/like`, {}, managedUserToken);
        assert.equal(liked.response.status, 200);

        const inbox = await request('/api/user/notifications', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(inbox.response.status, 200);
        assert.ok(inbox.body.unread >= 2);
        assert.ok(inbox.body.data.some(item => item.type === 'reply' && Number(item.related_message_id) === Number(replyId)));
        assert.ok(inbox.body.data.some(item => item.type === 'like' && Number(item.related_message_id) === Number(messageId)));
        assert.ok(inbox.body.data.some(item => item.type === 'pixel_art_like' && item.metadata?.artworkId === pixelArtworkId));

        const countBefore = inbox.body.unread;
        const firstUnread = inbox.body.data.find(item => item.unread);
        if (firstUnread) {
            const marked = await postJson(`/api/user/notifications/${firstUnread.id}/read`, {}, userToken);
            assert.equal(marked.response.status, 200);
            assert.ok(marked.body.unread <= countBefore - 1);
        }

        const cleared = await postJson('/api/user/notifications/read-all', {}, userToken);
        assert.equal(cleared.response.status, 200);
    });

    it('filters server-side inbox pages without changing the global badge or exposing another user', async () => {
        const insert = db.prepare('INSERT INTO notifications (user_id, actor_id, type, title, link) VALUES (?, ?, ?, ?, ?)');
        const rows = [
            ['user-001', 'user-002', 'reply', 'Gallery discussion', '/gallery?photo=7'],
            ['user-001', 'user-002', 'follow', 'Following', '/users/test'],
            ['user-001', null, 'system', 'Service update', ''],
            ['user-002', 'user-001', 'follow', 'Another inbox', '/users/other']
        ].map(row => insert.run(...row).lastInsertRowid);
        try {
            const get = async scope => {
                const { body, response } = await request('/api/user/notifications?limit=50&scope=' + scope, { headers: jsonHeaders(userToken) });
                assert.equal(response.status, 200);
                assert.ok(body.data.every(item => item.user_id === 'user-001'));
                return body;
            };
            const full = await get('all');
            const scopes = ['works', 'social', 'system'];
            let sum = 0;
            for (const [index, key] of scopes.entries()) {
                const part = await get(key);
                assert.equal(part.unread, full.unread);
                assert.ok(part.data.some(item => String(item.id) === String(rows[index])));
                assert.ok(!part.data.some(item => rows.includes(item.id) && item.id !== rows[index]));
                sum += part.pagination.total;
            }
            assert.equal(sum, full.pagination.total);
            assert.equal((await get('unknown')).pagination.total, full.pagination.total);
            const unread = await get('unread');
            assert.equal(unread.pagination.total, full.unread);
            assert.ok(unread.data.every(item => item.unread));
        } finally {
            const remove = db.prepare('DELETE FROM notifications WHERE id = ?');
            for (const id of rows) remove.run(id);
        }
    });

    it('paginates the inbox without loading every notification', async () => {
        const countBefore = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ?')
            .get('user-001').count;
        const insert = db.prepare(`
            INSERT INTO notifications (user_id, type, title, content)
            VALUES ('user-001', 'test', ?, ?)
        `);
        db.transaction(() => {
            for (let index = 1; index <= 25; index += 1) {
                insert.run(`Pagination notification ${index}`, `Page fixture ${index}`);
            }
        })();

        const firstPage = await request('/api/user/notifications?page=1&limit=10', {
            headers: jsonHeaders(userToken)
        });
        const secondPage = await request('/api/user/notifications?page=2&limit=10', {
            headers: jsonHeaders(userToken)
        });
        const expectedTotal = countBefore + 25;

        assert.equal(firstPage.response.status, 200);
        assert.equal(firstPage.body.data.length, 10);
        assert.deepEqual(firstPage.body.pagination, {
            page: 1,
            limit: 10,
            total: expectedTotal,
            totalPages: Math.ceil(expectedTotal / 10),
            hasPrevious: false,
            hasNext: true
        });
        assert.equal(secondPage.response.status, 200);
        assert.equal(secondPage.body.pagination.page, 2);
        assert.equal(secondPage.body.data.length, 10);
        assert.equal(secondPage.body.pagination.hasPrevious, true);
        const firstIds = new Set(firstPage.body.data.map(item => item.id));
        assert.ok(secondPage.body.data.every(item => !firstIds.has(item.id)));

        const lastPage = await request('/api/user/notifications?page=999999&limit=10', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(lastPage.response.status, 200);
        assert.equal(lastPage.body.pagination.page, lastPage.body.pagination.totalPages);
        assert.ok(lastPage.body.data.length > 0 && lastPage.body.data.length <= 10);

        const bounded = await request('/api/user/notifications?page=1&limit=1000', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(bounded.response.status, 200);
        assert.equal(bounded.body.pagination.limit, 50);
        assert.ok(bounded.body.data.length <= 50);
    });
});

describe('social API', () => {
    it('keeps case-distinct public profiles and avatars attached to the exact account', async () => {
        const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        const insert = db.prepare('INSERT INTO users (id, username, nickname, email, password_hash, avatar, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
        // Insert the empty lower-case account first, reproducing the reported lookup.
        insert.run('case-avatar-lower', '回归p', '小写账号', 'case-lower@example.test', 'unused', '', '2026-10-10 14:45:55');
        insert.run('case-avatar-upper', '回归P', '有头像的大写账号', 'case-upper@example.test', 'unused', avatar, '2026-10-10 14:45:55');
        try {
            for (const [name, id, nickname] of [['回归P', 'case-avatar-upper', '有头像的大写账号'], ['回归p', 'case-avatar-lower', '小写账号']]) {
                const profile = await request(`/api/user/public/${encodeURIComponent(name)}`);
                assert.equal(profile.response.status, 200);
                assert.equal(profile.body.data.user.id, id);
                assert.equal(profile.body.data.user.username, name);
                assert.equal(profile.body.data.user.nickname, nickname);
                const html = await request(`/users/${encodeURIComponent(name)}`);
                assert.equal(html.response.status, 200);
                assert.ok(html.body.includes(nickname));
            }
            const image = await fetch(`${baseUrl}/api/user/public/${encodeURIComponent('回归P')}/avatar?v=2026-10-10%2014%3A45%3A55`);
            assert.equal(image.status, 200);
            assert.equal(image.headers.get('content-type'), 'image/png');
            assert.match(image.headers.get('cache-control'), /immutable/);
            assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(avatar.split(',')[1], 'base64'));
            const empty = await fetch(`${baseUrl}/api/user/public/${encodeURIComponent('回归p')}/avatar`);
            assert.equal(empty.status, 404);
        } finally {
            db.prepare('DELETE FROM users WHERE id IN (?, ?)').run('case-avatar-lower', 'case-avatar-upper');
        }
    });

    it('retains unique case-insensitive public lookups and rejects ambiguous spellings', async () => {
        const insert = db.prepare('INSERT INTO users (id, username, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?)');
        const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        insert.run('case-unique', 'UniqueCase', 'case-unique@example.test', 'unused', avatar);
        insert.run('case-ambiguous-1', 'MixedCase', 'case-a1@example.test', 'unused', avatar);
        insert.run('case-ambiguous-2', 'MIXEDCASE', 'case-a2@example.test', 'unused', avatar);
        try {
            const unique = await request('/api/user/public/uniquecase');
            assert.equal(unique.response.status, 200);
            assert.equal(unique.body.data.user.id, 'case-unique');
            assert.equal((await fetch(`${baseUrl}/api/user/public/uniquecase/avatar`)).status, 200);
            for (const [name, id] of [['MixedCase', 'case-ambiguous-1'], ['MIXEDCASE', 'case-ambiguous-2']]) {
                const exact = await request('/api/user/public/' + name);
                assert.equal(exact.response.status, 200);
                assert.equal(exact.body.data.user.id, id);
            }
            assert.equal((await request('/api/user/public/mixedcase')).response.status, 404);
            assert.equal((await fetch(`${baseUrl}/api/user/public/mixedcase/avatar`)).status, 404);
        } finally {
            db.prepare('DELETE FROM users WHERE id IN (?, ?, ?)').run('case-unique', 'case-ambiguous-1', 'case-ambiguous-2');
        }
    });

    it('creates mention notifications and returns trending topics', async () => {
        const created = await postJson('/api/messages', {
            content: '@managed-user 请来看看 #月读茶会# 的新话题。'
        }, userToken);
        assert.equal(created.response.status, 201);

        const inbox = await request('/api/user/notifications', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(inbox.response.status, 200);
        assert.ok(inbox.body.data.some(item => item.type === 'mention' && /提到了你/.test(item.title)));

        const topics = await request('/api/messages/topics?limit=5');
        assert.equal(topics.response.status, 200);
        assert.ok(topics.body.data.some(item => item.topic === '月读茶会'));
    });

    it('supports public profiles, following authors, and article bookmarks', async () => {
        const profile = await request('/api/user/public/normal-user', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(profile.response.status, 200);
        assert.equal(profile.body.data.user.username, 'normal-user');
        assert.equal(profile.body.data.viewer.isFollowing, false);
        assert.ok(profile.body.data.stats.articles >= 1);

        const followed = await postJson('/api/user/follow/user-001', {}, managedUserToken);
        assert.equal(followed.response.status, 200);
        assert.equal(followed.body.data.isFollowing, true);
        assert.ok(followed.body.data.followers >= 1);

        const followedProfile = await request('/api/user/public/normal-user', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(followedProfile.body.data.viewer.isFollowing, true);

        const bookmarked = await postJson(`/api/user/bookmarks/${articleId}`, {}, managedUserToken);
        assert.equal(bookmarked.response.status, 200);
        assert.equal(bookmarked.body.data.bookmarked, true);
        assert.ok(bookmarked.body.data.count >= 1);

        const status = await request(`/api/user/bookmarks/${articleId}/status`, {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(status.response.status, 200);
        assert.equal(status.body.data.bookmarked, true);

        const reactions = await request('/api/user/article-reactions?ids=' + articleId + ',' + articleId, {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(reactions.response.status, 200);
        assert.match(reactions.response.headers.get('cache-control'), /private.*no-store/);
        assert.equal(reactions.body.data.length, 1);
        assert.equal(reactions.body.data[0].bookmarked, true);
        assert.equal(typeof reactions.body.data[0].liked, 'boolean');
        assert.equal((await request('/api/user/article-reactions?ids=' + articleId)).response.status, 401);
        assert.equal((await request('/api/user/article-reactions?ids=bad', { headers: jsonHeaders(managedUserToken) })).response.status, 400);

        const bookmarks = await request('/api/user/bookmarks', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(bookmarks.response.status, 200);
        assert.ok(bookmarks.body.data.some(item => Number(item.id) === Number(articleId)));

        const unfollowed = await request('/api/user/follow/user-001', {
            method: 'DELETE',
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(unfollowed.response.status, 200);
        assert.equal(unfollowed.body.data.isFollowing, false);

        const unbookmarked = await request(`/api/user/bookmarks/${articleId}`, {
            method: 'DELETE',
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(unbookmarked.response.status, 200);
        assert.equal(unbookmarked.body.data.bookmarked, false);
    });
});

describe('stats API', () => {
    it('strips authorization queries, fragments and URL credentials from persistent visit analytics', async () => {
        for (const [source,body,referer] of [
            ['body',{path:'/fushi/astrbot/callback?code=fixture-secret&state=one-time#private'},''],
            ['referer',{},'https://user:password@site.example.test/fushi/astrbot/callback?code=fixture-secret&state=one-time#private']
        ]) {
            const agent = `oauth-analytics-fixture-${source}`;
            const response = await request('/api/stats/view', {
                method:'POST',headers:{...jsonHeaders(),'user-agent':agent,
                    cookie:`tsukuyomi_visitor=analytics-fixture-visitor-${source}`,referer},
                body:JSON.stringify(body)
            });
            assert.equal(response.response.status,200);
            const row = db.prepare('SELECT event_data,page_path FROM stats WHERE user_agent=?').get(agent);
            assert.ok(row);
            assert.equal(row.page_path,'/fushi/astrbot/callback');
            assert.equal(JSON.parse(row.event_data).path,'/fushi/astrbot/callback');
            assert.doesNotMatch(JSON.stringify(row),/fixture-secret|one-time|private|password/);
        }
    });
    it('counts plaza top-level messages without counting replies', async () => {
        const before = await request('/api/stats');
        assert.equal(before.response.status, 200);
        const beforeMessages = before.body.data.messages;

        const plazaMessage = await postJson('/api/messages', {
            content: 'A plaza message for stats'
        }, userToken);
        assert.equal(plazaMessage.response.status, 201);

        const afterMessage = await request('/api/stats/live/message-count');
        assert.equal(afterMessage.response.status, 200);
        assert.equal(afterMessage.body.data.messages, beforeMessages + 1);

        const reply = await postJson(`/api/messages/${plazaMessage.body.data.id}/reply`, {
            content: 'A plaza reply that should not change stats'
        }, managedUserToken);
        assert.equal(reply.response.status, 201);

        const afterReply = await request('/api/stats/live/reply-count');
        assert.equal(afterReply.response.status, 200);
        assert.equal(afterReply.body.data.messages, beforeMessages + 1);
    });

    it('records page views and returns public site counters', async () => {
        const recorded = await postJson('/api/stats/view', { path: '/hub' });
        assert.equal(recorded.response.status, 200);
        assert.equal(recorded.body.success, true);
        assert.ok(recorded.body.data.todayViews >= 1);

        const { response, body } = await request('/api/stats');
        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.ok(body.data.articles >= 1);
        assert.ok(body.data.users >= 1);
        assert.ok(body.data.messages >= 1);
        assert.ok(body.data.todayViews >= 1);
        assert.ok(body.data.totalViews >= 1);
        assert.ok('weekViews' in body.data);
        assert.ok('articleViews' in body.data);
    });

    it('deduplicates repeated anonymous visits from the same browser for the current Hong Kong day', async () => {
        const before = await request('/api/stats');
        const beforeToday = before.body.data.todayViews;
        const first = await request('/api/stats/view', {
            method: 'POST',
            headers: {
                ...jsonHeaders(),
                'x-forwarded-for': '203.0.113.10',
                'user-agent': 'tsukuyomi-dedupe-test'
            },
            body: JSON.stringify({ path: '/room' })
        });
        const second = await request('/api/stats/view', {
            method: 'POST',
            headers: {
                ...jsonHeaders(),
                'x-forwarded-for': '203.0.113.10',
                'user-agent': 'tsukuyomi-dedupe-test'
            },
            body: JSON.stringify({ path: '/plaza' })
        });
        assert.equal(first.response.status, 200);
        assert.equal(second.response.status, 200);
        assert.equal(second.body.deduped, true);

        const after = await request('/api/stats');
        assert.equal(after.body.data.todayViews, beforeToday + 1);
    });

    it('merges an anonymous browser visit into the signed-in account for the same day', async () => {
        const before = await request('/api/stats');
        const visitor = await request('/api/stats/view', {
            method: 'POST',
            headers: {
                ...jsonHeaders(),
                'user-agent': 'tsukuyomi-alias-test'
            },
            body: JSON.stringify({ path: '/access' })
        });
        const visitorCookie = authCookieFrom(visitor.response);
        const userHeaders = jsonHeaders(userToken);
        const combinedCookie = [userHeaders.Cookie, visitorCookie].filter(Boolean).join('; ');
        const signedIn = await request('/api/stats/view', {
            method: 'POST',
            headers: {
                ...userHeaders,
                ...(combinedCookie ? { Cookie: combinedCookie } : {}),
                'user-agent': 'tsukuyomi-alias-test'
            },
            body: JSON.stringify({ path: '/hub' })
        });

        assert.equal(visitor.body.recorded, true);
        assert.equal(signedIn.body.deduped, true);
        assert.equal(db.prepare(`
            SELECT COUNT(*) AS count
            FROM stats
            WHERE event_type = 'view'
              AND visit_day = date('now', '+8 hours')
              AND visitor_key = 'account:user:user-001'
        `).get().count, 1);
        const after = await request('/api/stats');
        assert.equal(after.body.data.todayViews, before.body.data.todayViews + 1);
    });

    it('counts each signed-in account only once per day across repeated visits', async () => {
        const before = await request('/api/stats');
        const managedFirst = await postJson('/api/stats/view', { path: '/room' }, managedUserToken);
        const managedAgain = await postJson('/api/stats/view', { path: '/plaza' }, managedUserToken);
        const adminFirst = await postJson('/api/stats/view', { path: '/terminal' }, adminToken);
        const adminAgain = await postJson('/api/stats/view', { path: '/terminal?panel=analytics' }, adminToken);

        assert.equal(managedFirst.body.recorded, true);
        assert.equal(managedAgain.body.deduped, true);
        assert.equal(adminFirst.body.recorded, true);
        assert.equal(adminAgain.body.deduped, true);
        const after = await request('/api/stats');
        assert.equal(after.body.data.todayViews, before.body.data.todayViews + 2);
    });

    it('records the same account again on a later Hong Kong day', async () => {
        const managedView = db.prepare(`
            SELECT id
            FROM stats
            WHERE event_type = 'view'
              AND visitor_key = 'account:user:user-002'
              AND visit_day = date('now', '+8 hours')
        `).get();
        assert.ok(managedView?.id);
        db.prepare(`
            UPDATE stats
            SET visit_day = date('now', '+8 hours', '-1 day'),
                created_at = datetime('now', '-1 day')
            WHERE id = ?
        `).run(managedView.id);

        const nextDay = await postJson('/api/stats/view', { path: '/hub' }, managedUserToken);
        assert.equal(nextDay.body.recorded, true);
        assert.equal(db.prepare(`
            SELECT COUNT(DISTINCT visit_day) AS count
            FROM stats
            WHERE event_type = 'view'
              AND visitor_key = 'account:user:user-002'
        `).get().count, 2);
    });

    it('rejects untrusted page-view writes without the same-origin request header', async () => {
        const rejected = await request('/api/stats/view', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: '/forged' })
        });
        assert.equal(rejected.response.status, 403);
        assert.deepEqual(rejected.body, { success: false, message: '请求被拒绝' });
    });
});

describe('room world API', () => {
    it('returns a deterministic world state when weather is offline', async () => {
        const { response, body } = await request('/api/room/world');

        assert.equal(response.status, 200);
        assert.equal(body.success, true);
        assert.equal(body.data.source, 'local-fallback');
        assert.ok(['clear', 'cloudy', 'rain', 'storm', 'snow', 'fog'].includes(body.data.weather));
        assert.ok(['dawn', 'day', 'dusk', 'night'].includes(body.data.timePhase));
        assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(body.data.season));
        assert.equal(body.data.location.timezone, 'Asia/Hong_Kong');
    });

    it('does not proxy room LLM or TTS requests through the server', async () => {
        const { response, body } = await postJson('/api/room/chat', {
            message: '我这边今天的天气怎么样？',
            conversation: [],
            settings: {},
            weatherLocation: {
                lat: 39.9042,
                lon: 116.4074,
                timezone: 'Asia/Shanghai'
            }
        });

        assert.equal(response.status, 410);
        assert.equal(body.success, false);
        assert.match(body.message, /browser/i);

        const tts = await postJson('/api/room/tts', {
            text: 'hello',
            settings: { apiKey: 'secret' }
        });
        assert.equal(tts.response.status, 410);
        assert.equal(tts.body.success, false);
    });
});

describe('room diary account sync', () => {
    it('isolates entries by account, pages legacy imports, and keeps deletions from reappearing', async () => {
        const entries = Array.from({ length: 101 }, (_, index) => ({
            diaryId: `sync-test-${String(index).padStart(3, '0')}`,
            date: '2026/9/23', time: '12:00:00',
            content: index === 100 ? `开头${'月'.repeat(6000)}结尾` : `日记 ${index}`
        }));
        try {
            assert.equal((await request('/api/room/diary')).response.status, 401);
            for (let offset = 0; offset < entries.length; offset += 25) {
                const uploaded = await postJson('/api/room/diary/sync', {
                    expectedUserId: 'user-001', entries: entries.slice(offset, offset + 25), deletedIds: []
                }, userToken);
                assert.equal(uploaded.response.status, 200);
            }
            const first = await request('/api/room/diary', { headers: jsonHeaders(userToken) });
            assert.equal(first.body.data.userId, 'user-001');
            assert.equal(first.body.data.entries.length, 100);
            assert.ok(first.body.data.nextCursor);
            const second = await request(`/api/room/diary?cursor=${encodeURIComponent(first.body.data.nextCursor)}`, { headers: jsonHeaders(userToken) });
            assert.equal(second.body.data.entries.length, 1);
            assert.equal(second.body.data.entries[0].entry.content, entries[100].content);
            assert.equal((await request('/api/room/diary', { headers: jsonHeaders(managedUserToken) })).body.data.entries.length, 0);
            assert.equal((await postJson('/api/room/diary/sync', {
                expectedUserId: 'user-002', entries: [entries[0]], deletedIds: []
            }, userToken)).response.status, 409);

            assert.equal((await postJson('/api/room/diary/sync', {
                expectedUserId: 'user-001', entries: [], deletedIds: [entries[0].diaryId]
            }, userToken)).response.status, 200);
            assert.equal((await postJson('/api/room/diary/sync', {
                expectedUserId: 'user-001', entries: [entries[0]], deletedIds: []
            }, userToken)).response.status, 200);
            const afterDelete = await request('/api/room/diary', { headers: jsonHeaders(userToken) });
            assert.equal(afterDelete.body.data.entries[0].deleted, true);
            assert.equal(afterDelete.body.data.entries[0].entry, null);
        } finally {
            db.prepare('DELETE FROM room_diary_entries WHERE user_id = ? AND diary_id LIKE ?').run('user-001', 'sync-test-%');
        }
    });

    it('versions diary-only persona metadata without altering chat settings', async () => {
        try {
            const before = await request('/api/room/diary/metadata', { headers: jsonHeaders(userToken) });
            assert.equal(before.body.data.metadata, null);
            const metadata = { slotId: 3, prompts: { aoi: { id: 'aoi', data: { name: 'Aoi' } } }, activePersonaId: 'aoi', affection: 42, trust: 10 };
            const saved = await putJson('/api/room/diary/metadata', {
                expectedUserId: 'user-001', expectedRevision: 0, metadata
            }, userToken);
            assert.equal(saved.response.status, 200);
            assert.equal(saved.body.data.revision, 1);
            assert.equal((await putJson('/api/room/diary/metadata', {
                expectedUserId: 'user-001', expectedRevision: 0, metadata: { ...metadata, slotId: 4 }
            }, userToken)).response.status, 409);
            const other = await request('/api/room/diary/metadata', { headers: jsonHeaders(managedUserToken) });
            assert.equal(other.body.data.metadata, null);
            const current = await request('/api/room/diary/metadata', { headers: jsonHeaders(userToken) });
            assert.equal(current.body.data.metadata.prompts.aoi.data.name, 'Aoi');
            assert.equal(current.body.data.metadata.slotId, 3);
        } finally {
            db.prepare('DELETE FROM room_diary_metadata WHERE user_id = ?').run('user-001');
        }
    });
});

describe('room memory API', () => {
    it('keeps a hand-edited auto memory when an older vector sync finishes late', async () => {
        const turnId = `memory-sync-race-${Date.now()}`;
        const userMessage = '请记住我正在布置新的画室。';
        const assistantMessage = '我会记住新的画室安排。';
        const remoteUrl = 'https://room-memory-embedding-race.test/v1/embeddings';
        const originalFetch = global.fetch;
        const originalStatus = milvusStore.status;
        const originalUpsert = milvusStore.upsertUserMemory;
        const originalApiUrl = process.env.ROOM_MEMORY_EMBEDDING_API_URL;
        const originalApiKey = process.env.ROOM_MEMORY_EMBEDDING_API_KEY;
        let releaseSyncEmbedding;
        let releaseEditEmbedding;
        let embeddingStarted;
        const started = new Promise(resolve => { embeddingStarted = resolve; });
        let remoteRequests = 0;
        let syncPromise;
        try {
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId, userMessage, assistantMessage
            }, userToken)).response.status, 201);
            const captured = await postJson('/api/room/memory', {
                turnId, userMessage, assistantReply: assistantMessage, captureChat: false, force: true
            }, userToken);
            assert.equal(captured.response.status, 201);
            const memoryId = captured.body.data.id;

            process.env.ROOM_MEMORY_EMBEDDING_API_URL = remoteUrl;
            process.env.ROOM_MEMORY_EMBEDDING_API_KEY = 'test-embedding-key';
            milvusStore.status = () => ({ ...originalStatus(), enabled: true });
            milvusStore.upsertUserMemory = async () => true;
            global.fetch = (input, options) => {
                if (String(input) !== remoteUrl) return originalFetch(input, options);
                remoteRequests += 1;
                const requestNumber = remoteRequests;
                return new Promise(resolve => {
                    const release = () => resolve(new Response(JSON.stringify({
                        data: [{ embedding: createEmbedding(requestNumber === 1 ? 'delayed old memory' : 'new edited memory') }]
                    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
                    if (requestNumber === 1) {
                        releaseSyncEmbedding = release;
                        embeddingStarted();
                    } else releaseEditEmbedding = release;
                });
            };

            syncPromise = roomMemoryService.syncPendingUserMemories('user-001', { force: true, limit: 1 });
            await started;
            const edited = await request(`/api/room/memory/${memoryId}`, {
                method: 'PATCH', headers: jsonHeaders(userToken),
                body: JSON.stringify({ summary: '用户手动修正的画室安排' })
            });
            assert.equal(edited.response.status, 200);
            assert.equal(edited.body.data.metadata.sourceKind, undefined);
            assert.equal(remoteRequests, 2, 'PATCH must finish while its remote embedding remains pending');
            const replaced = await putJson(`/api/room/chat/turn/${turnId}`, {
                expectedUserMessage: userMessage, expectedAssistantMessage: assistantMessage,
                userMessage: '画室安排后来做了调整。', assistantMessage: '我会按新安排回答。'
            }, userToken);
            assert.equal(replaced.response.status, 200);
            releaseSyncEmbedding();
            await syncPromise;
            releaseEditEmbedding();
            await new Promise(resolve => setImmediate(resolve));

            const afterSync = await request(`/api/room/memory/${memoryId}`, { headers: jsonHeaders(userToken) });
            assert.equal(afterSync.response.status, 200);
            assert.equal(afterSync.body.data.summary, '用户手动修正的画室安排');
            assert.equal(afterSync.body.data.metadata.sourceKind, undefined);
        } finally {
            releaseSyncEmbedding?.();
            releaseEditEmbedding?.();
            await syncPromise?.catch(() => {});
            global.fetch = originalFetch;
            milvusStore.status = originalStatus;
            milvusStore.upsertUserMemory = originalUpsert;
            if (originalApiUrl === undefined) delete process.env.ROOM_MEMORY_EMBEDDING_API_URL;
            else process.env.ROOM_MEMORY_EMBEDDING_API_URL = originalApiUrl;
            if (originalApiKey === undefined) delete process.env.ROOM_MEMORY_EMBEDDING_API_KEY;
            else process.env.ROOM_MEMORY_EMBEDDING_API_KEY = originalApiKey;
            await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('keeps vector sync pending when only memory metadata or importance changes in flight', async () => {
        const originalStatus = milvusStore.status;
        const originalUpsert = milvusStore.upsertUserMemory;
        let releaseUpsert;
        let startedUpsert;
        const started = new Promise(resolve => { startedUpsert = resolve; });
        let syncPromise;
        try {
            const created = await postJson('/api/room/memory', {
                type: 'project', summary: '画室清单', content: '请记住画室的初始清单。', force: true
            }, userToken);
            assert.equal(created.response.status, 201);
            const id = created.body.data.id;
            milvusStore.status = () => ({ ...originalStatus(), enabled: true });
            milvusStore.upsertUserMemory = () => new Promise(resolve => {
                releaseUpsert = () => resolve(true);
                startedUpsert();
            });
            syncPromise = roomMemoryService.syncPendingUserMemories('user-001', { limit: 1 });
            await started;
            const edited = await request(`/api/room/memory/${id}`, {
                method: 'PATCH', headers: jsonHeaders(userToken),
                body: JSON.stringify({ tags: ['手动确认'], importance: 0.95 })
            });
            assert.equal(edited.response.status, 200);
            releaseUpsert();
            await syncPromise;
            const row = db.prepare('SELECT vector_synced_at, vector_sync_error, importance FROM room_memories WHERE id = ?').get(id);
            assert.equal(row.vector_synced_at, null);
            assert.equal(row.vector_sync_error, 'Memory changed during vector sync');
            assert.equal(row.importance, 0.95);
        } finally {
            releaseUpsert?.();
            await syncPromise?.catch(() => {});
            milvusStore.status = originalStatus;
            milvusStore.upsertUserMemory = originalUpsert;
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('saves two identical modern chat turns with distinct turn IDs', async () => {
        const firstId = `repeat-first-${Date.now()}`;
        const secondId = `repeat-second-${Date.now()}`;
        const payload = { userMessage: '同一句问题', assistantMessage: '同一句回答' };
        try {
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId: firstId, ...payload
            }, userToken)).response.status, 201);
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId: secondId, ...payload
            }, userToken)).response.status, 201);
            const turns = db.prepare(`
                SELECT turn_id, COUNT(*) AS count FROM room_chat_messages
                WHERE user_id = ? AND turn_id IN (?, ?) GROUP BY turn_id
            `).all('user-001', firstId, secondId);
            assert.deepEqual(turns.map(row => [row.turn_id, row.count]).sort(), [[firstId, 2], [secondId, 2]].sort());
        } finally {
            await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('retires only generated memories for a replaced turn and rejects stale capture', async () => {
        const marker = `auto-turn-memory-${Date.now()}`;
        const turnId = `memory-replace-${Date.now()}`;
        const userMessage = `请记住我喜欢银蓝屋顶，偏好标识 ${marker}。`;
        const assistantMessage = `我会记住银蓝屋顶和偏好标识 ${marker}。`;
        const savedIds = [];
        try {
            const saved = await postJson('/api/room/chat/turn', { turnId, userMessage, assistantMessage }, userToken);
            assert.equal(saved.response.status, 201);
            const manual = await postJson('/api/room/memory', {
                userMessage,
                assistantReply: assistantMessage,
                captureChat: false,
                force: true,
                metadata: { sourceKind: 'chat-turn-auto', sourceTurnId: turnId }
            }, userToken);
            assert.equal(manual.response.status, 201);
            savedIds.push(manual.body.data.id);
            assert.notEqual(manual.body.data.metadata.sourceKind, 'chat-turn-auto');

            const autoPayload = { turnId, userMessage, assistantReply: assistantMessage, captureChat: false, force: true };
            const generated = await postJson('/api/room/memory', autoPayload, userToken);
            assert.equal(generated.response.status, 201);
            const generatedId = generated.body.data.id;
            savedIds.push(generatedId);
            assert.notEqual(generatedId, manual.body.data.id);
            assert.equal(generated.body.data.metadata.sourceKind, 'chat-turn-auto');
            assert.equal(generated.body.data.metadata.sourceTurnId, turnId);
            const duplicate = await postJson('/api/room/memory', autoPayload, userToken);
            assert.equal(duplicate.response.status, 200);
            assert.equal(duplicate.body.data.id, generatedId);

            const promoted = await request(`/api/room/memory/${generatedId}`, {
                method: 'PATCH',
                headers: jsonHeaders(userToken),
                body: JSON.stringify({ summary: `用户手动调整的记忆 ${marker}` })
            });
            assert.equal(promoted.response.status, 200);
            assert.equal(promoted.body.data.metadata.sourceKind, undefined);
            const replaceable = await postJson('/api/room/memory', autoPayload, userToken);
            assert.equal(replaceable.response.status, 201);
            const replaceableId = replaceable.body.data.id;
            savedIds.push(replaceableId);

            const updatedUserMessage = `我现在改成喜欢月白屋顶，偏好标识 ${marker}。`;
            const updatedAssistantMessage = `我会以月白屋顶为准，偏好标识 ${marker}。`;
            assert.equal((await putJson(`/api/room/chat/turn/${turnId}`, {
                expectedUserMessage: 'stale message',
                expectedAssistantMessage: assistantMessage,
                userMessage: updatedUserMessage,
                assistantMessage: updatedAssistantMessage
            }, userToken)).response.status, 409);
            assert.equal((await request(`/api/room/memory/${replaceableId}`, {
                headers: jsonHeaders(userToken)
            })).response.status, 200);
            const replacement = await putJson(`/api/room/chat/turn/${turnId}`, {
                expectedUserMessage: userMessage,
                expectedAssistantMessage: assistantMessage,
                userMessage: updatedUserMessage,
                assistantMessage: updatedAssistantMessage
            }, userToken);
            assert.equal(replacement.response.status, 200);
            assert.equal((await request(`/api/room/memory/${replaceableId}`, {
                headers: jsonHeaders(userToken)
            })).response.status, 404);
            assert.equal((await request(`/api/room/memory/${generatedId}`, {
                headers: jsonHeaders(userToken)
            })).response.status, 200);
            assert.equal((await request(`/api/room/memory/${manual.body.data.id}`, {
                headers: jsonHeaders(userToken)
            })).response.status, 200);

            const stale = await postJson('/api/room/memory', autoPayload, userToken);
            assert.equal(stale.response.status, 202);
            assert.equal(stale.body.data, null);
            const fresh = await postJson('/api/room/memory', {
                turnId,
                userMessage: updatedUserMessage,
                assistantReply: updatedAssistantMessage,
                captureChat: false,
                force: true
            }, userToken);
            assert.equal(fresh.response.status, 201);
            savedIds.push(fresh.body.data.id);
            assert.equal(fresh.body.data.metadata.sourceTurnId, turnId);
        } finally {
            await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
            for (const id of savedIds) {
                await request(`/api/room/memory/${id}`, { method: 'DELETE', headers: jsonHeaders(userToken) });
            }
        }
    });

    it('replaces only the latest owned complete turn and rejects stale edits', async () => {
        const firstId = `edit-first-${Date.now()}`;
        const latestId = `edit-latest-${Date.now()}`;
        try {
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId: firstId, userMessage: 'first', assistantMessage: 'first answer'
            }, userToken)).response.status, 201);
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId: latestId, userMessage: 'old question', assistantMessage: 'old answer'
            }, userToken)).response.status, 201);
            const payload = {
                expectedUserMessage: 'old question', expectedAssistantMessage: 'old answer',
                userMessage: 'edited question', assistantMessage: 'new answer'
            };
            assert.equal((await putJson(`/api/room/chat/turn/${firstId}`, {
                expectedUserMessage: 'first', expectedAssistantMessage: 'first answer',
                userMessage: 'earlier edit', assistantMessage: 'earlier reply'
            }, userToken)).response.status, 409);
            assert.equal((await putJson(`/api/room/chat/turn/${latestId}`, payload, managedUserToken)).response.status, 409);
            const updated = await putJson(`/api/room/chat/turn/${latestId}`, payload, userToken);
            assert.equal(updated.response.status, 200);
            assert.deepEqual(updated.body.data.filter(item => item.turnId === latestId).map(item => item.content), ['edited question', 'new answer']);
            assert.equal((await putJson(`/api/room/chat/turn/${latestId}`, payload, userToken)).response.status, 200);
            assert.equal((await putJson(`/api/room/chat/turn/${latestId}`, {
                ...payload, assistantMessage: 'stale overwrite'
            }, userToken)).response.status, 409);
            assert.equal((await postJson('/api/room/chat/turn', {
                turnId: latestId, userMessage: 'old question', assistantMessage: 'old answer'
            }, userToken)).response.status, 409);
        } finally {
            await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('syncs an assistant opener once without a synthetic user message or growth reward', async () => {
        const turnId = `opener-${Date.now()}`;
        const payload = { turnId, opener: true, assistantMessage: 'Good evening. How was your day?' };
        assert.equal((await postJson('/api/room/chat/turn', payload)).response.status, 401);
        const saved = await postJson('/api/room/chat/turn', payload, userToken);
        assert.equal(saved.response.status, 201);
        assert.equal(saved.body.growth, null);
        assert.deepEqual(saved.body.data.filter(item => item.turnId === turnId).map(item => item.role), ['assistant']);
        const retry = await postJson('/api/room/chat/turn', payload, userToken);
        assert.equal(retry.response.status, 200);
        assert.equal(retry.body.data.filter(item => item.turnId === turnId).length, 1);
        const another = await request('/api/room/chat', { headers: jsonHeaders(managedUserToken) });
        assert.equal(another.body.data.some(item => item.turnId === turnId), false);
        assert.equal((await postJson('/api/room/chat/turn', { ...payload, userMessage: 'fake' }, userToken)).response.status, 400);
        assert.equal((await postJson('/api/room/chat/turn', { turnId: 'empty', assistantMessage: 'Hello' }, userToken)).response.status, 400);
        await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
    });

    it('distinguishes unusable OSS credentials from transient image failures without exposing provider secrets', async () => {
        const original = { isConfigured: objectStorage.isConfigured, putObject: objectStorage.putObject };
        const log = console.error, diagnostics = [];
        const turnId = 'room-image-storage-failure';
        const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
        try {
            objectStorage.isConfigured = () => true;
            console.error = (...args) => diagnostics.push(args.join(' '));
            for (const providerStatus of [401, 403, 500]) {
                objectStorage.putObject = async () => { throw Object.assign(new Error('synthetic-secret-provider-xml'), {
                    code: 'OSS_UPLOAD_FAILED', providerStatus, ossCode: 'InvalidAccessKeyId', requestId: 'test-request-123'
                }); };
                const result = await postJson('/api/room/chat/images', { turnId, name: 'test.png', dataUrl }, userToken);
                assert.equal(result.response.status, providerStatus === 500 ? 502 : 503);
                if (providerStatus !== 500) {
                    assert.equal(result.body.code, 'ROOM_IMAGE_STORAGE_UNAVAILABLE');
                    assert.equal(result.body.retryable, false);
                    assert.match(result.body.message, /管理员.*凭据或权限/);
                }
                assert.doesNotMatch(JSON.stringify(result.body), /synthetic-secret|test-request|InvalidAccessKeyId/);
                assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room_chat_images WHERE turn_id = ?').get(turnId).n, 0);
            }
            assert.equal(diagnostics.length, 3);
            assert.match(diagnostics[0], /InvalidAccessKeyId/);
            assert.match(diagnostics[0], /test-request-123/);
            assert.doesNotMatch(diagnostics.join('\n'), /synthetic-secret/);
        } finally { Object.assign(objectStorage, original); console.error = log; }
    });

    it('keeps private OSS image previews after turn save and on another session, without inline database binaries', async () => {
        const original = { isConfigured: objectStorage.isConfigured, putObject: objectStorage.putObject, getObject: objectStorage.getObject, deleteObject: objectStorage.deleteObject };
        const binary = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
        const objects = new Map();
        const turnId = 'room-image-preview-regression';
        const payload = { turnId, name: 'IMG_5320.jpeg', dataUrl: `data:image/png;base64,${binary.toString('base64')}` };
        try {
            objectStorage.isConfigured = () => false;
            assert.equal((await postJson('/api/room/chat/images', payload, userToken)).response.status, 503);
            objectStorage.isConfigured = () => true;
            objectStorage.putObject = async options => {
                assert.equal(options.privateRead, true);
                assert.equal(options.uploadPath, 'room-private/${year}/${month}');
                const key = `test-room/${options.id}`;
                objects.set(key, options.buffer);
                return { key };
            };
            objectStorage.getObject = async key => ({ buffer: objects.get(key) });
            objectStorage.deleteObject = async key => { objects.delete(key); return true; };
            assert.equal((await postJson('/api/room/chat/images', payload)).response.status, 401);
            assert.equal((await postJson('/api/room/chat/images', { ...payload, dataUrl: 'data:image/png;base64,PHNjcmlwdD4=' }, userToken)).response.status, 400);
            assert.equal((await postJson('/api/room/chat/images', { ...payload, dataUrl: 'a'.repeat(720000) }, userToken)).response.status, 413);
            const uploaded = await postJson('/api/room/chat/images', payload, userToken);
            assert.equal(uploaded.response.status, 201);
            const image = uploaded.body.data;
            assert.match(image.url, /^\/api\/room\/chat\/images\/[a-f0-9-]+$/);
            db.prepare("UPDATE room_chat_images SET created_at = datetime('now', '-2 days') WHERE id = ?").run(image.id);
            assert.equal((await postJson('/api/room/chat/images', payload, userToken)).body.data.id, image.id);
            await require('../backend/services/room-chat-images').cleanup({ force: true });
            assert.equal(objects.size, 1, 'retry does not upload twice');
            assert.equal((await postJson('/api/room/chat/turn', { turnId, userMessage: '看这张图片', assistantMessage: '收到了', imageId: image.id }, managedUserToken)).response.status, 400);
            const saved = await postJson('/api/room/chat/turn', { turnId, userMessage: '看这张图片', assistantMessage: '收到了', imageId: image.id }, userToken);
            assert.equal(saved.response.status, 201);
            assert.equal(saved.body.data.find(row => row.turnId === turnId && row.role === 'user').image.id, image.id);
            const restored = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.equal(restored.body.data.find(row => row.turnId === turnId && row.role === 'user').image.url, image.url);
            assert.doesNotMatch(JSON.stringify(restored.body), /data:image|\[image:|object_key/);
            assert.equal((await fetch(`${baseUrl}${image.url}`, { headers: authHeader(managedUserToken) })).status, 404);
            assert.equal((await fetch(`${baseUrl}${image.url}`)).status, 401);
            const preview = await fetch(`${baseUrl}${image.url}`, { headers: authHeader(userToken) });
            assert.equal(preview.headers.get('content-type'), 'image/png');
            assert.match(preview.headers.get('cache-control'), /no-store/);
            assert.deepEqual(Buffer.from(await preview.arrayBuffer()), binary);
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM article_assets WHERE id = ?').get(image.id).n, 0);
            await request('/api/room/chat', { method: 'DELETE', headers: jsonHeaders(userToken) });
            assert.equal((await fetch(`${baseUrl}${image.url}`, { headers: authHeader(userToken) })).status, 404);
            assert.equal(objects.size, 0);
        } finally {
            Object.assign(objectStorage, original);
            db.prepare('DELETE FROM room_chat_images WHERE turn_id = ?').run(turnId);
            db.prepare('DELETE FROM room_chat_messages WHERE turn_id = ?').run(turnId);
        }
    });

    it('persists room chat turns per account and broadcasts content-free updates', async () => {
        const unauthenticated = await request('/api/room/chat');
        assert.equal(unauthenticated.response.status, 401);
        const unauthenticatedClear = await request('/api/room/chat', {
            method: 'DELETE',
            headers: jsonHeaders()
        });
        assert.equal(unauthenticatedClear.response.status, 401);

        let userStream;
        let managedStream;
        const preservedMemoryId = `chat-clear-memory-${Date.now()}`;
        try {
            [userStream, managedStream] = await Promise.all([
                openEventStream('/api/room/memory/events', userToken),
                openEventStream('/api/room/memory/events', managedUserToken)
            ]);
            await Promise.all([readEvent(userStream, 'ready'), readEvent(managedStream, 'ready')]);

            const turnId = `turn-${Date.now()}-account-a`;
            const saved = await postJson('/api/room/chat/turn', {
                turnId,
                userId: 'spoofed-account',
                userMessage: 'Cross-device room question',
                assistantMessage: 'Cross-device room answer'
            }, userToken);
            assert.equal(saved.response.status, 201);
            assert.deepEqual(saved.body.data.map(item => item.role), ['user', 'assistant']);

            const event = await readEvent(userStream, 'chat');
            assert.equal(event.action, 'turn-saved');
            assert.equal(event.messageIds.length, 2);
            assert.equal(Object.hasOwn(event, 'content'), false);
            assert.equal(Object.hasOwn(event, 'userId'), false);

            const isolated = await request('/api/room/chat', { headers: jsonHeaders(managedUserToken) });
            assert.equal(isolated.response.status, 200);
            assert.equal(isolated.body.data.length, 0);

            const duplicate = await postJson('/api/room/chat/turn', {
                turnId,
                userMessage: 'Cross-device room question',
                assistantMessage: 'Cross-device room answer'
            }, userToken);
            assert.equal(duplicate.response.status, 200);
            assert.equal(duplicate.body.data.length, 2);

            const imported = await postJson('/api/room/chat/import', {
                messages: [
                    { role: 'user', content: 'Imported local question' },
                    { role: 'assistant', content: 'Imported local answer' }
                ]
            }, managedUserToken);
            assert.equal(imported.response.status, 201);
            assert.deepEqual(imported.body.data.map(item => item.content), ['Imported local question', 'Imported local answer']);

            const userHistory = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.deepEqual(userHistory.body.data.map(item => item.content), ['Cross-device room question', 'Cross-device room answer']);

            db.prepare(`
                INSERT INTO room_memories (id, user_id, summary, content, embedding)
                VALUES (?, 'user-001', 'Preserved long-term memory', 'This must survive a chat reset.', '[]')
            `).run(preservedMemoryId);

            const cleared = await request('/api/room/chat', {
                method: 'DELETE',
                headers: jsonHeaders(userToken)
            });
            assert.equal(cleared.response.status, 200);
            assert.equal(cleared.body.data.deletedCount, 2);

            const clearedEvent = await readEvent(userStream, 'chat');
            assert.equal(clearedEvent.action, 'cleared');
            assert.deepEqual(clearedEvent.messageIds, []);
            assert.equal(Object.hasOwn(clearedEvent, 'content'), false);
            assert.equal(Object.hasOwn(clearedEvent, 'userId'), false);

            const emptyHistory = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.deepEqual(emptyHistory.body.data, []);
            const isolatedHistory = await request('/api/room/chat', { headers: jsonHeaders(managedUserToken) });
            assert.deepEqual(isolatedHistory.body.data.map(item => item.content), ['Imported local question', 'Imported local answer']);
            assert.equal(db.prepare('SELECT COUNT(*) AS count FROM room_memories WHERE id = ?').get(preservedMemoryId).count, 1);
        } finally {
            userStream?.controller.abort();
            managedStream?.controller.abort();
            await Promise.allSettled([userStream?.reader?.cancel(), managedStream?.reader?.cancel()]);
            db.prepare("DELETE FROM room_chat_messages WHERE user_id IN ('user-001', 'user-002')").run();
            db.prepare('DELETE FROM room_memories WHERE id = ?').run(preservedMemoryId);
        }
    });

    it('captures memory-only room turns for legacy tabs without duplicating modern saves', async () => {
        const userMessage = 'sync hello';
        const assistantMessage = 'sync reply';

        try {
            db.prepare("DELETE FROM room_chat_messages WHERE user_id = 'user-001'").run();

            const legacy = await postJson('/api/room/memory', {
                userMessage,
                assistantReply: assistantMessage
            }, userToken);
            assert.equal(legacy.response.status, 202);

            const captured = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.equal(captured.response.status, 200);
            assert.deepEqual(captured.body.data.map(item => item.content), [userMessage, assistantMessage]);

            const modernRetry = await postJson('/api/room/chat/turn', {
                turnId: `turn-${Date.now()}-legacy-retry`,
                userMessage,
                assistantMessage
            }, userToken);
            assert.equal(modernRetry.response.status, 200);
            assert.equal(modernRetry.body.data.length, 2);

            const repeatedLegacy = await postJson('/api/room/memory', {
                userMessage,
                assistantReply: assistantMessage
            }, userToken);
            assert.equal(repeatedLegacy.response.status, 202);

            const deduplicated = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.equal(deduplicated.body.data.length, 2);

            db.prepare("DELETE FROM room_chat_messages WHERE user_id = 'user-001'").run();
            const modernMemoryOnly = await postJson('/api/room/memory', {
                turnId: `turn-${Date.now()}-no-chat-capture`,
                userMessage,
                assistantReply: assistantMessage,
                captureChat: false
            }, userToken);
            assert.ok([200, 201, 202].includes(modernMemoryOnly.response.status));
            const modernHistory = await request('/api/room/chat', { headers: jsonHeaders(userToken) });
            assert.deepEqual(modernHistory.body.data, []);
        } finally {
            db.prepare("DELETE FROM room_chat_messages WHERE user_id = 'user-001'").run();
            db.prepare("DELETE FROM room_memories WHERE user_id = 'user-001'").run();
        }
    });

    it('clips Milvus text fields by UTF-8 bytes without breaking Unicode characters', () => {
        const source = '月'.repeat(800);
        const clipped = truncateUtf8(source, 1024);

        assert.equal(Buffer.byteLength(clipped, 'utf8') <= 1024, true);
        assert.equal(clipped, '月'.repeat(341));
        assert.doesNotMatch(clipped, /\uFFFD/);
    });

    it('builds useful local vectors and enforces user scope at the service boundary', () => {
        const preference = createEmbedding('我喜欢浅蓝色和淡紫色');
        const related = createEmbedding('用户偏好浅蓝色房间主题');
        const unrelated = createEmbedding('服务器数据库部署完成');

        assert.ok(similarity(preference, related) > similarity(preference, unrelated));
        assert.throws(() => requireUserId(''), /authenticated user/i);
        assert.match(scopeFilter('user', 'account-a'), /scope == "user" AND user_id == "account-a"/);
    });

    it('requires a logged-in user for server-side room memories', async () => {
        const { response, body } = await request('/api/room/memory/status');

        assert.equal(response.status, 401);
        assert.equal(body.success, false);
    });

    it('streams memory changes only to the authenticated account', async () => {
        const unauthenticated = await request('/api/room/memory/events');
        assert.equal(unauthenticated.response.status, 401);

        let userStream;
        let managedStream;
        let userMemoryId = '';
        let managedMemoryId = '';
        try {
            [userStream, managedStream] = await Promise.all([
                openEventStream('/api/room/memory/events', userToken),
                openEventStream('/api/room/memory/events', managedUserToken)
            ]);
            assert.equal(userStream.response.status, 200);
            assert.equal(managedStream.response.status, 200);
            assert.match(userStream.response.headers.get('content-type') || '', /text\/event-stream/);
            await Promise.all([
                readEvent(userStream, 'ready'),
                readEvent(managedStream, 'ready')
            ]);

            const marker = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const userCreated = await postJson('/api/room/memory', {
                userMessage: `Remember cross-device marker ${marker} for account A.`,
                assistantReply: `Stored marker ${marker}.`,
                force: true
            }, userToken);
            assert.equal(userCreated.response.status, 201);
            userMemoryId = userCreated.body.data.id;

            const userEvent = await readEvent(userStream, 'memory');
            assert.equal(userEvent.action, 'created');
            assert.deepEqual(userEvent.memoryIds, [userMemoryId]);
            assert.equal(Object.hasOwn(userEvent, 'userId'), false);
            assert.equal(Object.hasOwn(userEvent, 'content'), false);

            const managedCreated = await postJson('/api/room/memory', {
                userMessage: `Remember cross-device marker ${marker} for account B.`,
                assistantReply: `Stored account B marker ${marker}.`,
                force: true
            }, managedUserToken);
            assert.equal(managedCreated.response.status, 201);
            managedMemoryId = managedCreated.body.data.id;

            const managedEvent = await readEvent(managedStream, 'memory');
            assert.equal(managedEvent.action, 'created');
            assert.deepEqual(managedEvent.memoryIds, [managedMemoryId]);
            assert.notEqual(managedEvent.memoryIds[0], userMemoryId);
        } finally {
            userStream?.controller.abort();
            managedStream?.controller.abort();
            await Promise.allSettled([
                userStream?.reader?.cancel(),
                managedStream?.reader?.cancel()
            ]);
            if (userMemoryId) {
                await request(`/api/room/memory/${userMemoryId}`, {
                    method: 'DELETE',
                    headers: jsonHeaders(userToken)
                });
            }
            if (managedMemoryId) {
                await request(`/api/room/memory/${managedMemoryId}`, {
                    method: 'DELETE',
                    headers: jsonHeaders(managedUserToken)
                });
            }
        }
    });

    it('records, searches, isolates, and clears per-user memories', async () => {
        const created = await postJson('/api/room/memory', {
            userId: 'spoofed-other-account',
            visitorName: 'normal-user',
            userMessage: '请记住我喜欢浅蓝色和淡紫色的房间氛围。',
            assistantReply: '我记住了。下次会把房间的光调得更像浅蓝和淡紫的月色。',
            metadata: { test: true }
        }, userToken);
        assert.equal(created.response.status, 201);
        assert.match(created.body.data.summary, /浅蓝色/);
        assert.equal(created.body.data.type, 'preference');
        assert.ok(created.body.data.tags.includes('preference'));
        assert.ok(created.body.data.importance > 0);
        assert.equal(created.body.data.vectorPending, false);

        const merged = await postJson('/api/room/memory', {
            visitorName: 'normal-user',
            userMessage: '以后房间主题继续用浅蓝色和淡紫色，我喜欢这种清新的感觉。',
            assistantReply: '嗯，我会把这种偏好合并到记忆里。'
        }, userToken);
        assert.equal(merged.response.status, 200);
        assert.equal(merged.body.message, '记忆已合并更新');

        const search = await request('/api/room/memory?q=%E6%B5%85%E8%93%9D%E8%89%B2&limit=3', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(search.response.status, 200);
        assert.ok(search.body.data.some(item => item.summary.includes('浅蓝色')));
        assert.ok(search.body.data[0].score > 0);
        assert.equal(Object.prototype.hasOwnProperty.call(search.body.data[0], 'content'), false);

        const detail = await request(`/api/room/memory/${created.body.data.id}`, {
            headers: jsonHeaders(userToken)
        });
        assert.equal(detail.response.status, 200);
        assert.match(detail.body.data.content, /浅蓝色/);

        const updated = await request(`/api/room/memory/${created.body.data.id}`, {
            method: 'PATCH',
            headers: jsonHeaders(userToken),
            body: JSON.stringify({
                type: 'project',
                summary: '用户希望 room 页面保持浅蓝和淡紫的清新氛围。',
                tags: ['room', 'visual-style'],
                importance: 0.9,
                confidence: 0.88
            })
        });
        assert.equal(updated.response.status, 200);
        assert.equal(updated.body.data.type, 'project');
        assert.equal(updated.body.data.importance, 0.9);
        assert.ok(updated.body.data.tags.includes('visual-style'));

        const byType = await request('/api/room/memory?type=project', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(byType.response.status, 200);
        assert.ok(byType.body.data.some(item => item.type === 'project'));

        const isolated = await request('/api/room/memory?q=%E6%B5%85%E8%93%9D%E8%89%B2', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(isolated.response.status, 200);
        assert.equal(isolated.body.data.length, 0);

        const isolatedDetail = await request(`/api/room/memory/${created.body.data.id}`, {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(isolatedDetail.response.status, 404);

        const isolatedUpdate = await request(`/api/room/memory/${created.body.data.id}`, {
            method: 'PATCH',
            headers: jsonHeaders(managedUserToken),
            body: JSON.stringify({ summary: '不应允许跨账号修改' })
        });
        assert.equal(isolatedUpdate.response.status, 404);

        const isolatedDelete = await request(`/api/room/memory/${created.body.data.id}`, {
            method: 'DELETE',
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(isolatedDelete.response.status, 404);

        const status = await request('/api/room/memory/status', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(status.response.status, 200);
        assert.equal(status.body.data.scope, 'per-user');
        assert.equal(status.body.data.count, 1);
        assert.equal(status.body.data.embedding.activeModel, 'feature-hash-v2');
        assert.deepEqual(status.body.data.vectorSync, { pending: 0, failed: 0, pendingDeletions: 0, lastSyncedAt: '' });
        assert.ok(status.body.data.byType.some(item => item.type === 'project' && item.count === 1));

        const synced = await postJson('/api/room/memory/vector-sync', { limit: 500, userId: 'spoofed-other-account' }, userToken);
        assert.equal(synced.response.status, 200);
        assert.equal(synced.body.data.sync.enabled, false);

        const ignored = await postJson('/api/room/memory', {
            userMessage: '我现在有点饿。',
            assistantReply: '那先吃点东西吧。'
        }, userToken);
        assert.equal(ignored.response.status, 202);
        assert.equal(ignored.body.data, null);

        const forced = await postJson('/api/room/memory', {
            userMessage: '我现在有点饿。',
            assistantReply: '那先吃点东西吧。',
            force: true
        }, userToken);
        assert.equal(forced.response.status, 201);
        assert.equal(forced.body.data.type, 'conversation');

        const sensitive = await postJson('/api/room/memory', {
            userMessage: '请记住我的 API key 是 sk-secret-test。',
            assistantReply: '这类敏感信息不应该保存。',
            force: true
        }, userToken);
        assert.equal(sensitive.response.status, 202);
        assert.equal(sensitive.body.data, null);

        const cleared = await request('/api/room/memory', {
            method: 'DELETE',
            headers: jsonHeaders(userToken)
        });
        assert.equal(cleared.response.status, 200);
        assert.equal(cleared.body.data.count, 2);
    });

    it('does not merge unrelated memories on vector similarity alone', async () => {
        try {
            const scenarios = [
                {
                    type: 'conversation',
                    firstSummary: 'Astronomy telescope calibration notes',
                    firstContent: 'Orion nebula aperture tracking and equatorial mount alignment.',
                    secondSummary: 'Sourdough fermentation kitchen schedule',
                    secondContent: 'Rye starter hydration timing and cast iron baking temperature.'
                },
                {
                    type: 'preference',
                    firstSummary: 'Enjoys minimalist piano recordings',
                    firstContent: 'Prefers quiet solo piano albums during early morning reading.',
                    secondSummary: 'Chooses spicy Sichuan noodles',
                    secondContent: 'Orders extra chili oil with hand pulled noodles at lunch.'
                }
            ];

            for (const scenario of scenarios) {
                const first = await postJson('/api/room/memory', {
                    type: scenario.type,
                    summary: scenario.firstSummary,
                    content: scenario.firstContent,
                    force: true
                }, userToken);
                assert.equal(first.response.status, 201);

                const falsePositiveVector = createEmbedding(`${scenario.secondSummary}\n${scenario.secondContent}`);
                db.prepare('UPDATE room_memories SET embedding = ? WHERE id = ? AND user_id = ?')
                    .run(JSON.stringify(falsePositiveVector), first.body.data.id, 'user-001');

                const second = await postJson('/api/room/memory', {
                    type: scenario.type,
                    summary: scenario.secondSummary,
                    content: scenario.secondContent,
                    force: true
                }, userToken);
                assert.equal(second.response.status, 201);
                assert.notEqual(second.body.data.id, first.body.data.id);
            }

            const status = await request('/api/room/memory/status', {
                headers: jsonHeaders(userToken)
            });
            assert.equal(status.body.data.count, 4);
        } finally {
            await request('/api/room/memory', {
                method: 'DELETE',
                headers: jsonHeaders(userToken)
            });
        }
    });

    it('keeps related conversation turns separate and stores every fragment of an oversized turn', async () => {
        try {
            const first = await postJson('/api/room/memory', {
                type: 'conversation',
                content: '今晚一起讨论了月色和房间布置，决定先试蓝色窗帘。',
                force: true
            }, userToken);
            const second = await postJson('/api/room/memory', {
                type: 'conversation',
                content: '今晚一起讨论了月色和房间布置，后来决定改用紫色窗帘。',
                force: true
            }, userToken);
            assert.equal(first.response.status, 201);
            assert.equal(second.response.status, 201);
            assert.notEqual(first.body.data.id, second.body.data.id);

            const longContent = `请记住${'月'.repeat(6200)}尾段仍然存在`;
            const saved = await postJson('/api/room/memory', {
                type: 'conversation', content: longContent, force: true
            }, userToken);
            assert.equal(saved.response.status, 201);
            assert.ok(Array.isArray(saved.body.data));
            assert.ok(saved.body.data.length >= 3);
            const details = [];
            for (const item of saved.body.data) {
                const detail = await request(`/api/room/memory/${item.id}`, { headers: jsonHeaders(userToken) });
                assert.equal(detail.response.status, 200);
                assert.ok(detail.body.data.content.length <= 2500);
                details.push(detail.body.data);
            }
            assert.equal(details.map(item => item.content).join(''), longContent);
            assert.equal(new Set(details.map(item => item.id)).size, details.length);
            assert.equal(new Set(details.map(item => item.metadata.fragmentGroupId)).size, 1);
            assert.deepEqual(details.map(item => item.metadata.fragmentIndex), details.map((_, index) => index + 1));

            const emojiContent = `${'🌙'.repeat(2200)}收尾`;
            const emojiSaved = await postJson('/api/room/memory', {
                type: 'conversation', content: emojiContent, force: true
            }, userToken);
            assert.equal(emojiSaved.response.status, 201);
            const emojiDetails = [];
            for (const item of emojiSaved.body.data) {
                const detail = await request(`/api/room/memory/${item.id}`, { headers: jsonHeaders(userToken) });
                assert.equal(detail.response.status, 200);
                assert.ok(Buffer.byteLength(detail.body.data.content, 'utf8') <= 7500);
                emojiDetails.push(detail.body.data.content);
            }
            assert.equal(emojiDetails.join(''), emojiContent);

            const spacedContent = `please remember ${'moon glow '.repeat(700)}the last word`;
            const spacedSaved = await postJson('/api/room/memory', {
                type: 'conversation', content: spacedContent, force: true
            }, userToken);
            assert.equal(spacedSaved.response.status, 201);
            const spacedDetails = [];
            for (const item of spacedSaved.body.data) {
                const detail = await request(`/api/room/memory/${item.id}`, { headers: jsonHeaders(userToken) });
                spacedDetails.push(detail.body.data.content);
            }
            assert.equal(spacedDetails.join(''), spacedContent.replace(/\s+/g, ' ').trim());
        } finally {
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('does not overwrite a full memory or truncate an oversized edit', async () => {
        try {
            const firstContent = `我喜欢${'蓝'.repeat(2200)}星光A`;
            const secondContent = `我喜欢${'蓝'.repeat(2200)}星光B`;
            const first = await postJson('/api/room/memory', {
                type: 'preference', summary: '喜欢蓝色星光 A', content: firstContent, force: true
            }, userToken);
            const second = await postJson('/api/room/memory', {
                type: 'preference', summary: '喜欢蓝色星光 B', content: secondContent, force: true
            }, userToken);
            assert.equal(first.response.status, 201);
            assert.equal(second.response.status, 201);
            assert.notEqual(first.body.data.id, second.body.data.id);

            const oversized = await request(`/api/room/memory/${first.body.data.id}`, {
                method: 'PATCH', headers: jsonHeaders(userToken),
                body: JSON.stringify({ content: `${'字'.repeat(12000)}绝不可静默截断` })
            });
            assert.equal(oversized.response.status, 413);
            assert.match(oversized.body.message, /原记录未修改/);
            const detail = await request(`/api/room/memory/${first.body.data.id}`, { headers: jsonHeaders(userToken) });
            assert.equal(detail.body.data.content, firstContent);
            const secondDetail = await request(`/api/room/memory/${second.body.data.id}`, { headers: jsonHeaders(userToken) });
            assert.equal(secondDetail.body.data.content, secondContent);
        } finally {
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    for (const method of ['PUT', 'PATCH']) {
        it(`preserves edited paragraphs and zero-valued scores across ${method} edits`, async () => {
            try {
                const created = await postJson('/api/room/memory', {
                    type: 'project', summary: '画室安排', content: '请记住画室的长期安排。', force: true
                }, userToken);
                assert.equal(created.response.status, 201);
                const id = created.body.data.id;
                const originalContent = created.body.data.content;
                for (const [headers, status] of [[jsonHeaders(managedUserToken), 404], [jsonHeaders(), 401]]) {
                    const denied = await request(`/api/room/memory/${id}`, {
                        method, headers, body: JSON.stringify({ content: 'Unauthorized edit' })
                    });
                    assert.equal(denied.response.status, status);
                }
                assert.equal((await request(`/api/room/memory/${id}`, { headers: jsonHeaders(userToken) })).body.data.content, originalContent);
                const content = '    第一段：周一整理画具。\n\n  第二段：周五检查  颜料库存。\n';
                const edited = await request(`/api/room/memory/${id}`, {
                    method, headers: jsonHeaders(userToken),
                    body: JSON.stringify({ content, importance: 0, confidence: 0, tags: [] })
                });
                assert.equal(edited.response.status, 200);
                assert.equal(edited.body.data.content, content);
                assert.equal(edited.body.data.importance, 0);
                assert.equal(edited.body.data.confidence, 0);
                assert.deepEqual(edited.body.data.tags, []);

                const partial = await request(`/api/room/memory/${id}`, {
                    method, headers: jsonHeaders(userToken),
                    body: JSON.stringify({ summary: '画室  长期安排' })
                });
                assert.equal(partial.response.status, 200);
                assert.equal(partial.body.data.summary, '画室  长期安排');
                assert.equal(partial.body.data.content, content);
                assert.equal(partial.body.data.importance, 0);
                assert.equal(partial.body.data.confidence, 0);
                assert.equal((await request(`/api/room/memory/${id}`, { headers: jsonHeaders(userToken) })).body.data.content, content);

                const blank = await request(`/api/room/memory/${id}`, {
                    method, headers: jsonHeaders(userToken),
                    body: JSON.stringify({ content: '  \n  ' })
                });
                assert.equal(blank.response.status, 400);
                assert.equal((await request(`/api/room/memory/${id}`, { headers: jsonHeaders(userToken) })).body.data.content, content);
            } finally {
                await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
            }
        });
    }

    it('acknowledges a persisted edit without waiting for optional vector sync', async () => {
        const originalStatus = milvusStore.status;
        const originalUpsert = milvusStore.upsertUserMemory;
        let releaseSync;
        let timeout;
        try {
            const created = await postJson('/api/room/memory', {
                type: 'project', summary: '月光计划', content: '请记住月光计划的安排。', force: true
            }, userToken);
            assert.equal(created.response.status, 201);
            const id = created.body.data.id;
            milvusStore.status = () => ({ ...originalStatus(), enabled: true });
            milvusStore.upsertUserMemory = () => new Promise((resolve) => { releaseSync = resolve; });

            const updated = await Promise.race([
                request(`/api/room/memory/${id}`, {
                    method: 'PATCH', headers: jsonHeaders(userToken),
                    body: JSON.stringify({ content: '第一段：整理记录。\n\n第二段：确认完成。' })
                }),
                new Promise((_, reject) => {
                    timeout = setTimeout(() => reject(new Error('PATCH waited for optional vector sync')), 1500);
                })
            ]);
            clearTimeout(timeout);
            assert.equal(updated.response.status, 200);
            assert.equal(updated.body.data.content, '第一段：整理记录。\n\n第二段：确认完成。');
            assert.equal(updated.body.data.vectorPending, true);
            assert.equal(db.prepare('SELECT content FROM room_memories WHERE id = ?').get(id).content, updated.body.data.content);
            assert.equal(db.prepare('SELECT vector_synced_at FROM room_memories WHERE id = ?').get(id).vector_synced_at, null);
        } finally {
            clearTimeout(timeout);
            releaseSync?.(false);
            milvusStore.status = originalStatus;
            milvusStore.upsertUserMemory = originalUpsert;
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('never silently prunes older memories when more than 500 are stored', async () => {
        try {
            const insert = db.prepare(`
                INSERT INTO room_memories (id, user_id, memory_type, summary, content, embedding)
                VALUES (?, 'user-001', 'conversation', ?, ?, '[]')
            `);
            db.transaction(() => {
                for (let index = 0; index < 500; index += 1) {
                    insert.run(`memory-cap-test-${index}`, `旧记忆 ${index}`, `需要保留的旧记忆 ${index}`);
                }
            })();
            const saved = await postJson('/api/room/memory', {
                type: 'project', content: '请记住这个新项目也需要保存。', force: true
            }, userToken);
            assert.equal(saved.response.status, 201);
            assert.equal(db.prepare('SELECT COUNT(*) AS count FROM room_memories WHERE user_id = ?').get('user-001').count, 501);
            assert.equal(db.prepare('SELECT content FROM room_memories WHERE id = ?').get('memory-cap-test-0').content, '需要保留的旧记忆 0');
        } finally {
            await request('/api/room/memory', { method: 'DELETE', headers: jsonHeaders(userToken) });
        }
    });

    it('lets memory management page and filter the complete account history', async () => {
        try {
            const insert = db.prepare(`
                INSERT INTO room_memories (id, user_id, memory_type, summary, content, embedding)
                VALUES (?, 'user-001', ?, ?, ?, '[]')
            `);
            for (let index = 0; index < 85; index++) {
                insert.run(`memory-page-${index}`, 'episodic', `画室日志 ${index}`, `绘画过程 ${index}`);
            }
            insert.run('memory-page-other', 'preference', '茶饮偏好', '喜欢绿茶');
            const first = await request('/api/room/memory?view=manage&limit=80&type=episodic&q=%E7%94%BB%E5%AE%A4', { headers: jsonHeaders(userToken) });
            assert.equal(first.response.status, 200);
            assert.equal(first.body.data.total, 85);
            assert.equal(first.body.data.items.length, 80);
            assert.equal(first.body.data.hasMore, true);
            const second = await request('/api/room/memory?view=manage&limit=80&offset=80&type=episodic&q=%E7%94%BB%E5%AE%A4', { headers: jsonHeaders(userToken) });
            assert.equal(second.body.data.items.length, 5);
            assert.equal(second.body.data.hasMore, false);
            assert.equal((await request('/api/room/memory?view=manage', { headers: jsonHeaders(managedUserToken) })).body.data.total, 0);
        } finally {
            db.prepare('DELETE FROM room_memories WHERE user_id = ? AND id LIKE ?').run('user-001', 'memory-page-%');
        }
    });
});

describe('MCP bridge API', () => {
    it('requires a session and lists only the fixed MiniMax tools', async () => {
        const anonymous = await postJson('/api/mcp/token-plan', {
            jsonrpc: '2.0', id: 0, method: 'tools/list', params: {}
        });
        assert.equal(anonymous.response.status, 401);

        const { response, body } = await postJson('/api/mcp/token-plan', {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: {}
        }, userToken);

        assert.equal(response.status, 200);
        assert.equal(body.jsonrpc, '2.0');
        assert.equal(body.id, 1);
        assert.ok(body.result.tools.some(tool => tool.name === 'web_search'));
        assert.ok(body.result.tools.some(tool => tool.name === 'understand_image'));
    });

    it('rejects unsupported MCP methods and tools', async () => {
        const unsupportedMethod = await postJson('/api/mcp/token-plan', {
            jsonrpc: '2.0',
            id: 2,
            method: 'resources/list',
            params: {}
        }, userToken);
        assert.equal(unsupportedMethod.response.status, 400);
        assert.equal(unsupportedMethod.body.error.code, -32601);

        const unsupportedTool = await postJson('/api/mcp/token-plan', {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
                name: 'fetch_url',
                arguments: { url: 'https://example.com' },
                meta: { auth: { api_key: 'test-key' } }
            }
        }, userToken);
        assert.equal(unsupportedTool.response.status, 400);
        assert.equal(unsupportedTool.body.error.code, -32602);
    });
});

describe('chat API endpoint allowlist', () => {
    it('rejects a truncated provider stream instead of saving a partial reply', async () => {
        const originalFetch = globalThis.fetch;
        try {
            globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"半句"}}]}\n\n', {
                headers: { 'Content-Type': 'text/event-stream' }
            });
            await assert.rejects(() => createChatCompletionStream({
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions',
                model: 'deepseek-chat'
            }), /模型流式响应中断/);
            globalThis.fetch = async () => new Response('data: {"choices":[{"delta":{"content":"半句"},"finish_reason":"length"}]}\n\n', {
                headers: { 'Content-Type': 'text/event-stream' }
            });
            await assert.rejects(() => createChatCompletionStream({
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions',
                model: 'deepseek-chat'
            }), /长度上限/);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('normalizes OpenAI, Anthropic, Responses, and Ollama streams to incremental text', async () => {
        const originalFetch = globalThis.fetch;
        const fixtures = [
            {
                apiUrl: 'https://api.deepseek.com/chat/completions',
                contentType: 'text/event-stream',
                chunks: [
                    'data: {"model":"deepseek-chat","choices":[{"delta":{"content":"你"}}]}\n\n',
                    'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
                    'data: {"usage":{"prompt_tokens":3,"completion_tokens":2},"choices":[]}\n\n',
                    'data: [DONE]\n\n'
                ],
                expectedModel: 'deepseek-chat',
                expectedUsage: { prompt_tokens: 3, completion_tokens: 2 }
            },
            {
                apiUrl: 'https://api.anthropic.com/v1/messages',
                contentType: 'text/event-stream',
                chunks: [
                    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"你"}}\n\n',
                    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"好"}}\n\n',
                    'event: message_stop\ndata: {"type":"message_stop"}\n\n'
                ]
            },
            {
                apiUrl: 'https://api.openai.com/v1/responses',
                contentType: 'text/event-stream',
                chunks: [
                    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"你"}\n\n',
                    'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"好"}\n\n',
                    'event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":2,"output_tokens":2}}}\n\n'
                ],
                expectedUsage: { input_tokens: 2, output_tokens: 2 }
            },
            {
                apiUrl: 'http://127.0.0.1:11434/api/chat',
                contentType: 'application/x-ndjson',
                chunks: [
                    '{"model":"qwen2.5:7b","message":{"content":"你"},"done":false}\n',
                    '{"message":{"content":"好"},"done":false}\n',
                    '{"done":true,"prompt_eval_count":2,"eval_count":2}\n'
                ],
                expectedModel: 'qwen2.5:7b',
                expectedUsage: { prompt_tokens: 2, completion_tokens: 2 }
            }
        ];

        try {
            for (const fixture of fixtures) {
                let posted;
                const source = fixture.chunks.join('');
                const bytes = new TextEncoder().encode(source);
                globalThis.fetch = async (url, options) => {
                    posted = { url, options };
                    return new Response(new ReadableStream({
                        start(controller) {
                            // Split a multibyte character to exercise incremental UTF-8 decoding.
                            const midpoint = Math.max(1, bytes.indexOf(0xe4) + 1);
                            controller.enqueue(bytes.slice(0, midpoint));
                            controller.enqueue(bytes.slice(midpoint));
                            controller.close();
                        }
                    }), { headers: { 'Content-Type': fixture.contentType } });
                };
                const deltas = [];
                const result = await createChatCompletionStream({
                    message: 'hello', apiKey: 'test-key', apiUrl: fixture.apiUrl, model: 'test-model',
                    onDelta: text => deltas.push(text)
                });
                assert.equal(result.reply, '你好');
                assert.deepEqual(deltas, ['你', '好']);
                assert.equal(posted.url, fixture.apiUrl);
                assert.equal(JSON.parse(posted.options.body).stream, true);
                assert.equal(result.model, fixture.expectedModel || 'test-model');
                if (fixture.expectedUsage) assert.deepEqual(result.usage, fixture.expectedUsage);
            }
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('serves stream events and cancels upstream on caller abort', async () => {
        const originalFetch = globalThis.fetch;
        try {
            globalThis.fetch = async () => new Response(new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'));
                    controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
                    controller.close();
                }
            }), { headers: { 'Content-Type': 'text/event-stream' } });
            const streamed = await postEventStream('/api/chat/stream', {
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions', model: 'test-model'
            });
            assert.equal(streamed.response.statusCode, 200);
            assert.match(streamed.response.headers['content-type'], /text\/event-stream/);
            assert.match(streamed.text, /event: delta\ndata: \{"text":"Hello"\}/);
            assert.match(streamed.text, /event: done\ndata: \{"reply":"Hello","model":"test-model"\}/);

            let upstreamAborted = false;
            globalThis.fetch = async (_, options) => new Response(new ReadableStream({
                start(controller) {
                    options.signal.addEventListener('abort', () => {
                        upstreamAborted = true;
                        controller.error(options.signal.reason);
                    }, { once: true });
                }
            }), { headers: { 'Content-Type': 'text/event-stream' } });
            const abortController = new AbortController();
            const pending = createChatCompletionStream({
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions',
                signal: abortController.signal
            });
            abortController.abort(new Error('user stopped'));
            await assert.rejects(pending, /user stopped/);
            assert.equal(upstreamAborted, true);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('keeps stream endpoint validation and provider errors bounded', async () => {
        const rejected = await postEventStream('/api/chat/stream', {
            message: 'hello', apiKey: 'test-key', apiUrl: 'https://example.com/chat/completions', model: 'test-model'
        });
        assert.equal(rejected.response.statusCode, 400);

        const originalFetch = globalThis.fetch;
        try {
            globalThis.fetch = async () => new Response('sensitive upstream body', { status: 401 });
            const failed = await postEventStream('/api/chat/stream', {
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions', model: 'test-model'
            });
            assert.equal(failed.response.statusCode, 200);
            assert.match(failed.text, /event: error\ndata: \{"message":"模型请求失败（HTTP 401）"\}/);
            assert.doesNotMatch(failed.text, /sensitive upstream body/);
            const diagnostic = await postEventStream('/api/chat/stream', {
                message: 'hello', apiKey: 'test-key', apiUrl: 'https://api.deepseek.com/chat/completions', model: 'test-model', diagnostic: true
            });
            const metadata = JSON.parse(diagnostic.text.match(/^data: (.+)$/m)[1]);
            assert.deepEqual(metadata, { message: '模型请求失败（HTTP 401）', statusCode: 401 });
            assert.doesNotMatch(diagnostic.text, /sensitive upstream body|test-key/);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('normalizes supported provider chat endpoints', () => {
        assert.equal(
            normalizeChatUrl('https://api.openai.com/v1', 'gpt-4o-mini'),
            'https://api.openai.com/v1/responses'
        );
        assert.equal(
            normalizeChatUrl('https://api.deepseek.com', 'deepseek-chat'),
            'https://api.deepseek.com/chat/completions'
        );
    });

    it('uses Kimi-compatible temperature for Moonshot models', () => {
        const payload = buildChatPayload({
            chatUrl: 'https://api.moonshot.cn/v1/chat/completions',
            model: 'kimi-k2.6',
            systemPrompt: 'system',
            history: [],
            message: 'hello'
        });
        assert.equal(payload.temperature, 1);

        const normalPayload = buildChatPayload({
            chatUrl: 'https://api.deepseek.com/chat/completions',
            model: 'deepseek-chat',
            systemPrompt: 'system',
            history: [],
            message: 'hello'
        });
        assert.equal(normalPayload.temperature, 0.7);
    });

    it('does not impose a short Room reply limit', () => {
        const responsesPayload = buildChatPayload({
            chatUrl: 'https://api.openai.com/v1/responses',
            model: 'gpt-5.5',
            systemPrompt: ROOM_SYSTEM_PROMPT,
            history: [],
            message: '请完整说明。'
        });
        const compatiblePayload = buildChatPayload({
            chatUrl: 'https://api.deepseek.com/chat/completions',
            model: 'deepseek-v4-flash',
            systemPrompt: ROOM_SYSTEM_PROMPT,
            history: [],
            message: '请完整说明。'
        });
        const anthropicPayload = buildChatPayload({
            chatUrl: 'https://api.anthropic.com/v1/messages',
            model: 'claude-sonnet-4',
            systemPrompt: ROOM_SYSTEM_PROMPT,
            history: [],
            message: '请完整说明。'
        });

        assert.equal(Object.hasOwn(responsesPayload, 'max_output_tokens'), false);
        assert.equal(Object.hasOwn(compatiblePayload, 'max_tokens'), false);
        assert.ok(anthropicPayload.max_tokens >= 4096);
        assert.doesNotMatch(ROOM_SYSTEM_PROMPT, /不超过\s*\d+\s*字/);
    });

    it('normalizes loopback Ollama endpoints and builds native chat payloads', () => {
        const nativeUrl = normalizeChatUrl('localhost:11434', 'qwen2.5:7b');
        assert.equal(nativeUrl, 'http://localhost:11434/api/chat');
        assert.equal(isOllamaChatUrl(nativeUrl), true);
        assert.equal(
            normalizeChatUrl('http://127.0.0.1:11434/v1', 'llama3.1'),
            'http://127.0.0.1:11434/v1/chat/completions'
        );

        const payload = buildChatPayload({
            chatUrl: nativeUrl,
            model: 'qwen2.5:7b',
            systemPrompt: 'system',
            history: [{ role: 'assistant', content: 'hi' }],
            message: 'hello'
        });

        assert.equal(payload.model, 'qwen2.5:7b');
        assert.equal(payload.stream, false);
        assert.deepEqual(payload.messages.map(item => item.role), ['system', 'assistant', 'user']);
        assert.equal(payload.messages[2].content, 'hello');
    });

    it('allows no-key Ollama chat requests and parses native replies', async () => {
        const originalFetch = globalThis.fetch;
        const calls = [];
        globalThis.fetch = async (url, options) => {
            calls.push({ url, options });
            return {
                ok: true,
                json: async () => ({ model: 'qwen2.5:7b', message: { role: 'assistant', content: 'pong' } })
            };
        };

        try {
            const result = await createChatCompletion({
                message: 'ping',
                apiUrl: 'localhost:11434',
                model: 'qwen2.5:7b',
                systemPrompt: 'system'
            });

            assert.equal(result.reply, 'pong');
            assert.equal(calls[0].url, 'http://localhost:11434/api/chat');
            assert.equal(calls[0].options.headers.Authorization, undefined);
            const body = JSON.parse(calls[0].options.body);
            assert.equal(body.stream, false);
            assert.equal(body.messages.at(-1).content, 'ping');
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('rejects arbitrary chat apiUrl values before proxying', async () => {
        for (const apiUrl of [
            'http://127.0.0.1:1/latest/meta-data',
            'https://example.com/chat/completions',
            'https://api.openai.com/v1/chat/completions?target=http://127.0.0.1'
        ]) {
            const { response, body } = await postJson('/api/chat', {
                message: 'hello',
                apiKey: 'test-key',
                apiUrl,
                model: 'test-model'
            });

            assert.equal(response.status, 400);
            assert.equal(body.success, false);
            assert.match(body.message, /LLM API/);
        }
    });
});

describe('request and upload security', () => {
    it('accepts Agent OS login with browser-proven same-origin metadata', async () => {
        const result = await request('/api/auth/login', {
            method: 'POST',
            headers: {
                Origin: baseUrl,
                'Sec-Fetch-Site': 'same-origin',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                username: 'normal-user',
                password: 'user-test-password'
            })
        });

        assert.equal(result.response.status, 200);
        assert.equal(result.body.success, true);
    });

    it('rejects forged same-origin metadata from an untrusted origin', async () => {
        const result = await request('/api/auth/login', {
            method: 'POST',
            headers: {
                Origin: 'https://attacker.example',
                'Sec-Fetch-Site': 'same-origin',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                username: 'normal-user',
                password: 'user-test-password'
            })
        });

        assert.equal(result.response.status, 403);
        assert.equal(result.body.message, '请求被拒绝');
        assert.equal(Object.hasOwn(result.body, 'code'), false);
    });

    it('rejects cookie writes without trusted browser provenance', async () => {
        const loggedIn = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'user-test-password'
        });
        const cookie = authCookieFrom(loggedIn.response);
        const result = await request('/api/auth/logout', {
            method: 'POST',
            headers: { Cookie: cookie, 'Content-Type': 'application/json' },
            body: '{}'
        });
        assert.equal(result.response.status, 403);
        assert.equal(result.body.message, '请求被拒绝');
        assert.equal(Object.hasOwn(result.body, 'code'), false);
    });

    it('does not accept an AJAX header alone as CSRF proof', async () => {
        const loggedIn = await postJson('/api/auth/login', {
            username: 'normal-user',
            password: 'user-test-password'
        });
        const cookie = authCookieFrom(loggedIn.response);
        const result = await request('/api/auth/logout', {
            method: 'POST',
            headers: {
                Cookie: cookie,
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: '{}'
        });

        assert.equal(result.response.status, 403);
        assert.deepEqual(result.body, { success: false, message: '请求被拒绝' });
    });

    it('does not trust arbitrary yachiyo.hk subdomains for CORS', async () => {
        const result = await request('/api/health', {
            headers: { Origin: 'https://attacker.yachiyo.hk' }
        });
        assert.equal(result.response.headers.get('access-control-allow-origin'), null);
    });

    it('rejects executable or mismatched uploads for users and admins', async () => {
        const phpBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<?php echo 1; ?>')]);
        const payload = {
            dataUrl: `data:image/jpeg;base64,${phpBytes.toString('base64')}`,
            fileName: 'avatar.php',
            mimeType: 'image/jpeg',
            storage: 'local'
        };
        const userUpload = await postJson('/api/assets', payload, userToken);
        const adminUpload = await postJson('/api/assets', payload, adminToken);
        assert.equal(userUpload.response.status, 400);
        assert.equal(adminUpload.response.status, 400);

        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
        const svgUpload = await postJson('/api/assets', {
            dataUrl: `data:image/svg+xml;base64,${svg.toString('base64')}`,
            fileName: 'payload.svg',
            mimeType: 'image/svg+xml'
        }, userToken);
        assert.equal(svgUpload.response.status, 400);
    });

    it('keeps local uploads behind asset authorization', async () => {
        const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]);
        const upload = await postJson('/api/assets', {
            dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
            fileName: 'private-photo.jpg',
            mimeType: 'image/jpeg',
            storage: 'local'
        }, userToken);
        assert.equal(upload.response.status, 200);
        assert.match(upload.body.data.markdown_url, /^\/api\/assets\/proxy\//);

        const direct = await request(upload.body.data.url, { redirect: 'manual' });
        assert.equal(direct.response.status, 307);
        const protectedPath = direct.response.headers.get('location');
        assert.match(protectedPath, /^\/api\/assets\/local\//);

        const anonymous = await request(protectedPath);
        assert.equal(anonymous.response.status, 401);

        const owner = await request(protectedPath, { headers: authHeader(userToken) });
        assert.equal(owner.response.status, 200);
        assert.equal(owner.response.headers.get('content-type'), 'image/jpeg');
        assert.match(owner.response.headers.get('content-disposition') || '', /^inline/);

        const removed = await request(`/api/assets/${upload.body.data.id}`, {
            method: 'DELETE',
            headers: jsonHeaders(userToken)
        });
        assert.equal(removed.response.status, 200);
    });

    it('rejects active avatar data URLs', async () => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
        const result = await postJson('/api/user/avatar', {
            avatar: `data:image/svg+xml;base64,${svg.toString('base64')}`
        }, userToken);
        assert.equal(result.response.status, 400);
    });

    it('rejects GPT-SoVITS path traversal before contacting the local service', async () => {
        const result = await postJson('/api/tts', {
            text: '测试',
            provider: 'gpt-sovits',
            apiUrl: 'http://127.0.0.1:9880/tts',
            refAudioPath: 'reference_audio/yachiyo.wav',
            gptWeightPath: '../payload.ckpt',
            sovitsWeightPath: 'SoVITS_weights_v2ProPlus/yachiyo-v2pro_e12_s684.pth'
        });
        assert.equal(result.response.status, 400);
        assert.match(result.body.message, /相对路径|权重路径|浏览器直连/);
    });

    it('requires login and rejects private targets for the public GPT-SoVITS bridge', async () => {
        const settings = { text: '测试', provider: 'gpt-sovits', apiUrl: 'http://39.105.82.185:9880/tts', refAudioPath: 'reference_audio/yachiyo.wav' };
        const anonymous = await postJson('/api/tts', settings);
        assert.equal(anonymous.response.status, 401);
        for (const apiUrl of ['http://10.0.0.1:9880/tts', 'http://169.254.169.254/tts', 'http://2130706433:9880/tts?target=unsafe', 'http://39.105.82.185:9880/control']) {
            const result = await postJson('/api/tts', { ...settings, apiUrl }, userToken);
            assert.equal(result.response.status, 400);
            assert.equal(result.body.success, false);
        }
    });
});

describe('friend link applications API', () => {
    it('keeps applications private until an admin approves them', async () => {
        const publicBefore = await request('/api/friend-links');
        assert.equal(publicBefore.response.status, 200);
        assert.ok(Array.isArray(publicBefore.body.data));

        const anonymous = await postJson('/api/friend-links', {
            name: 'Example Friend',
            url: 'https://friend.example.test/',
            description: 'A small independent website.'
        });
        assert.equal(anonymous.response.status, 401);

        const unsafe = await postJson('/api/friend-links', {
            name: 'Unsafe Friend',
            url: 'javascript:alert(1)',
            description: 'This URL should never be accepted.'
        }, userToken);
        assert.equal(unsafe.response.status, 422);
        assert.equal(unsafe.body.code, 'INVALID_LINK_APPLICATION');

        const originalPrepareAvatar = friendLinkAvatarService.prepareFriendLinkAvatar;
        friendLinkAvatarService.prepareFriendLinkAvatar = async ({ avatarUrl }) => (
            avatarUrl || 'https://cdn.example.test/friend-avatar.png'
        );
        let created;
        try {
            created = await postJson('/api/friend-links', {
                name: 'Example Friend',
                url: 'https://friend.example.test/',
                description: 'A small independent website.',
                backlink_url: 'https://friend.example.test/links',
                note: 'API integration test'
            }, userToken);
        } finally {
            friendLinkAvatarService.prepareFriendLinkAvatar = originalPrepareAvatar;
        }
        assert.equal(created.response.status, 201);
        assert.equal(created.body.data.status, 'pending');
        assert.equal(created.body.data.avatar_url, 'https://cdn.example.test/friend-avatar.png');
        const linkId = created.body.data.id;

        const duplicate = await postJson('/api/friend-links', {
            name: 'Example Friend',
            url: 'https://friend.example.test/',
            description: 'A duplicate application should be rejected.'
        }, userToken);
        assert.equal(duplicate.response.status, 409);
        assert.equal(duplicate.body.code, 'LINK_PENDING');

        const mine = await request('/api/friend-links/mine', { headers: jsonHeaders(userToken) });
        assert.equal(mine.response.status, 200);
        assert.ok(mine.body.data.some(item => item.id === linkId && item.status === 'pending'));

        const hidden = await request('/api/friend-links');
        assert.equal(hidden.body.data.some(item => item.id === linkId), false);

        const adminList = await request('/api/admin/links', { headers: jsonHeaders(adminToken) });
        assert.equal(adminList.response.status, 200);
        assert.ok(adminList.body.data.some(item => item.id === linkId && item.applicant_username === 'normal-user'));

        const approved = await postJson(`/api/admin/links/${linkId}/status`, { status: 'active' }, adminToken);
        assert.equal(approved.response.status, 200);
        assert.equal(approved.body.data.status, 'active');

        const originalCheckFriendLink = friendLinkMonitorService.checkFriendLink;
        let checked;
        try {
            friendLinkMonitorService.checkFriendLink = async (link) => ({
                id: link.id,
                url: link.url,
                status: 'online',
                responseTimeMs: 128,
                httpStatus: 200,
                failCount: 0,
                hasBacklink: true,
                error: '',
                checkedAt: '2026-08-01T00:00:00.000Z'
            });
            checked = await postJson(`/api/admin/links/${linkId}/check`, {}, adminToken);
        } finally {
            friendLinkMonitorService.checkFriendLink = originalCheckFriendLink;
        }
        assert.equal(checked.response.status, 200);
        assert.equal(checked.body.data.monitor_status, 'online');
        assert.equal(checked.body.data.has_backlink, 1);

        friendLinkRepository.updateScreenshot(
            linkId,
            `/friend-link-previews/${linkId}/1.jpg`,
            '2026-08-01T00:00:00.000Z',
            `friend-links/screenshots/friend-link-${linkId}.jpg`
        );
        const originalGetObject = objectStorage.getObject;
        let preview;
        try {
            objectStorage.getObject = async () => ({
                buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
                etag: 'friend-preview-test',
                lastModified: 'Sat, 01 Aug 2026 00:00:00 GMT'
            });
            const stalePreview = await request(`/friend-link-previews/${linkId}/2.jpg`);
            assert.equal(stalePreview.response.status, 404);
            assert.match(stalePreview.response.headers.get('cache-control'), /no-store/);
            preview = await request(`/friend-link-previews/${linkId}/1.jpg`);
        } finally {
            objectStorage.getObject = originalGetObject;
        }
        assert.equal(preview.response.status, 200);
        assert.equal(preview.response.headers.get('content-type'), 'image/jpeg');
        assert.match(preview.response.headers.get('cache-control'), /immutable/);

        const visible = await request('/api/friend-links');
        assert.ok(visible.body.data.some(item => (
            item.id === linkId
            && item.name === 'Example Friend'
            && Object.hasOwn(item, 'avatar_url')
            && item.monitor_status === 'online'
            && item.screenshot_url === `/friend-link-previews/${linkId}/1.jpg`
        )));

        const source = await request('/api/friend-links/source');
        assert.equal(source.response.status, 200);
        assert.equal(source.body.data.author_url, config.publicSiteUrl);
        assert.ok(source.body.data.link_list.some(item => (
            item.id === linkId
            && item.link === 'https://friend.example.test/'
            && item.linkpage === 'https://friend.example.test/links'
            && item.monitor_status === 'online'
            && item.has_backlink === true
        )));

        const removed = await request(`/api/admin/links/${linkId}`, {
            method: 'DELETE',
            headers: jsonHeaders(adminToken)
        });
        assert.equal(removed.response.status, 200);
    });
});

describe('admin API permissions', () => {
    // A new app keeps the real per-IP budget independent of the public API
    // scenarios above. Both servers use the same temporary database.
    before(startTestServer);

    it('requires authentication for admin APIs', async () => {
        const { response, body } = await request('/api/admin/stats');

        assert.equal(response.status, 401);
        assert.equal(body.code, 'UNAUTHORIZED');
    });

    it('rejects normal user sessions for admin APIs', async () => {
        const { response, body } = await request('/api/admin/stats', {
            headers: jsonHeaders(userToken)
        });

        assert.equal(response.status, 401);
        assert.equal(body.code, 'UNAUTHORIZED');
    });

    it('keeps the four-week aggregate chart private and out of ordinary stats responses', async () => {
        const route = '/api/admin/stats?trend=1';
        const denied = await request(route, { headers: jsonHeaders(userToken) });
        assert.equal(denied.response.status, 401);
        const options = { headers: jsonHeaders(adminToken) };
        const { response, body } = await request(route, options);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('cache-control'), /no-store/);
        assert.equal(body.data.daily.length, 28);
        assert.equal(body.data.todayViews, body.data.daily.at(-1).visits ?? 0);
        assert.equal(typeof body.data.pendingGalleryComments, 'number');
        for (const day of body.data.daily) {
            assert.deepEqual(Object.keys(day).sort(), ['accounts', 'day', 'visits']);
            assert.match(day.day, /^\d{4}-\d{2}-\d{2}$/);
        }
        const plain = await request('/api/admin/stats', options);
        assert.equal(plain.body.data.daily, undefined);
    });

    it('allows an admin token to access admin APIs', async () => {
        const me = await request('/api/admin/me', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(me.response.status, 200);
        assert.equal(me.body.data.username, 'admin');
        assert.equal(me.body.data.role, 'super_admin');
        assert.ok(me.body.data.id);

        const articles = await request('/api/admin/articles', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(articles.response.status, 200);
        assert.ok(Array.isArray(articles.body.data));

        db.prepare(`
            INSERT INTO site_settings (key, value, updated_at)
            VALUES ('ossAccessKeySecret', 'stored-test-secret', CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
        `).run();
        const settings = await request('/api/admin/settings', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(settings.response.status, 200);
        assert.equal(Object.hasOwn(settings.body.data, 'ossAccessKeySecret'), false);

        const savedSettings = await postJson('/api/admin/settings', {
            siteTitle: 'Tsukuyomi Space',
            ossAccessKeySecret: ''
        }, adminToken);
        assert.equal(savedSettings.response.status, 200);
        assert.equal(
            db.prepare("SELECT value FROM site_settings WHERE key = 'ossAccessKeySecret'").get().value,
            'stored-test-secret'
        );
    });

    it('publishes and retires the New Year edition with a single authenticated boolean', async () => {
        const { newYear2027Enabled } = require('../backend/services/new-year-edition');
        const official = { isProduction: true, publicSiteUrl: 'https://yachiyo.hk' };
        assert.equal(newYear2027Enabled(undefined, official), true);
        assert.equal(newYear2027Enabled(false, official), false);
        assert.equal(newYear2027Enabled(undefined, { ...official, publicSiteUrl: 'https://other.test' }), false);
        const path = '/api/admin/settings';
        const headers = jsonHeaders(adminToken);
        const title = (await request(path, { headers })).body.data.siteTitle;
        assert.equal((await postJson(path, { newYear2027Enabled: true })).response.status, 401);
        assert.equal((await postJson(path, { newYear2027Enabled: 'false' }, adminToken)).response.status, 400);
        for (const enabled of [true, false]) {
            const saved = await postJson(path, { newYear2027Enabled: enabled }, adminToken);
            assert.equal(saved.response.status, 200);
            const admin = (await request(path, { headers })).body.data;
            assert.equal(admin.newYear2027Enabled, enabled);
            assert.equal(admin.siteTitle, title);
            assert.equal((await request('/api/settings')).body.data.newYear2027Enabled, enabled);
        }
    });

    it('protects saved OSS credentials from an autofilled password and requires an explicit valid replacement', async () => {
        const keys = ['ossProvider', 'ossAccessKeyId', 'ossAccessKeySecret', 'siteTitle'];
        const old = keys.map(key => db.prepare('SELECT * FROM site_settings WHERE key = ?').get(key));
        const id = 'LTAI' + 'a'.repeat(20), secret = 's'.repeat(30);
        const save = db.prepare('INSERT INTO site_settings (key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at');
        save.run('ossProvider', 'aliyun'); save.run('ossAccessKeyId', id); save.run('ossAccessKeySecret', secret);
        const title = db.prepare("SELECT value FROM site_settings WHERE key='siteTitle'").get()?.value;
        try {
            for (const payload of [
                { ossAccessKeySecret: 'password9', siteTitle: 'must-not-save' },
                { ossUpdateCredentials: true, ossAccessKeySecret: 'password9' },
                { ossUpdateCredentials: true, ossAccessKeyId: 'LTAI' + 'b'.repeat(20) }
            ]) {
                const result = await postJson('/api/admin/settings', payload, adminToken);
                assert.equal(result.response.status, 400);
                assert.equal(db.prepare("SELECT value FROM site_settings WHERE key='ossAccessKeySecret'").get().value, secret);
                assert.equal(db.prepare("SELECT value FROM site_settings WHERE key='siteTitle'").get()?.value, title);
            }
            const normal = await postJson('/api/admin/settings', { ossUpdateCredentials: false, ossAccessKeyId: id, ossAccessKeySecret: '' }, adminToken);
            assert.equal(normal.response.status, 200);
            const explicit = await postJson('/api/admin/settings', { ossUpdateCredentials: true, ossAccessKeySecret: 'n'.repeat(30) }, adminToken);
            assert.equal(explicit.response.status, 200);
            assert.equal(db.prepare("SELECT value FROM site_settings WHERE key='ossAccessKeySecret'").get().value, 'n'.repeat(30));
            assert.equal(db.prepare("SELECT value FROM site_settings WHERE key='ossUpdateCredentials'").get(), undefined);
            const response = await request('/api/admin/settings', { headers: jsonHeaders(adminToken) });
            assert.equal(Object.hasOwn(response.body.data, 'ossAccessKeySecret'), false);
            assert.equal(typeof response.body.data.ossCredentialsConfigured, 'boolean');
        } finally {
            for (let i = 0; i < keys.length; i++) {
                if (old[i]) db.prepare('INSERT INTO site_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run(old[i].key, old[i].value, old[i].updated_at);
                else db.prepare('DELETE FROM site_settings WHERE key=?').run(keys[i]);
            }
        }
    });

    it('exposes content moderation only through the administrator site session', async () => {
        const anonymous = await request('/api/moderation/me');
        assert.equal(anonymous.response.status, 401);

        const normalUser = await request('/api/moderation/me', {
            headers: jsonHeaders(userToken)
        });
        assert.equal(normalUser.response.status, 403);
        assert.equal(normalUser.body.code, 'FORBIDDEN');

        const me = await request('/api/moderation/me', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(me.response.status, 200);
        assert.match(me.response.headers.get('cache-control') || '', /private/);
        assert.match(me.response.headers.get('cache-control') || '', /no-store/);
        assert.equal(me.body.data.username, 'admin');
        assert.equal(me.body.data.role, 'admin');

        const [summary, articles, messages, gallery, attachments] = await Promise.all([
            request('/api/moderation/summary', { headers: jsonHeaders(adminToken) }),
            request('/api/moderation/articles?page=1&limit=2', { headers: jsonHeaders(adminToken) }),
            request('/api/moderation/messages?page=1&limit=2&status=all', { headers: jsonHeaders(adminToken) }),
            request('/api/assets/gallery?scope=all&page=1&limit=2', { headers: jsonHeaders(adminToken) }),
            request('/api/assets?scope=all&collection=attachments&page=1&limit=2', { headers: jsonHeaders(adminToken) })
        ]);
        for (const result of [summary, articles, messages, gallery, attachments]) {
            assert.equal(result.response.status, 200);
        }
        assert.ok(summary.body.data.articles >= 3);
        assert.equal(summary.body.data.messages.all, summary.body.data.messages.pending + summary.body.data.messages.approved);
        assert.ok(Array.isArray(articles.body.data.items));
        assert.equal(articles.body.data.items.length, 2);
        assert.equal(articles.body.data.pagination.limit, 2);
        assert.ok(articles.body.data.pagination.totalPages >= 2);
        assert.ok(Array.isArray(messages.body.data.items));
        assert.ok(messages.body.data.items.length <= 2);
        assert.equal(messages.body.data.pagination.total, summary.body.data.messages.all);
        assert.ok(Array.isArray(gallery.body.data.assets));
        assert.ok(Array.isArray(attachments.body.data.assets));
        assert.ok(attachments.body.data.assets.every(asset => asset.metadata?.collection !== 'gallery' && asset.metadata?.gallery !== true));

        const pendingMessages = await request('/api/moderation/messages?page=1&limit=10&status=pending', {
            headers: jsonHeaders(adminToken)
        });
        const approvedMessages = await request('/api/moderation/messages?page=1&limit=10&status=approved', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(pendingMessages.response.status, 200);
        assert.equal(approvedMessages.response.status, 200);
        assert.equal(pendingMessages.body.data.pagination.total, summary.body.data.messages.pending);
        assert.equal(approvedMessages.body.data.pagination.total, summary.body.data.messages.approved);
        assert.ok(pendingMessages.body.data.items.every(message => message.status !== 'approved'));
        assert.ok(approvedMessages.body.data.items.every(message => message.status === 'approved'));

        const terminalCookie = String(adminToken).split('; ').find(value => value.startsWith('tsukuyomi_admin_session='));
        assert.ok(terminalCookie);
        const terminalScope = await request('/api/moderation/me', {
            headers: jsonHeaders(tokenFromCookie(terminalCookie))
        });
        assert.equal(terminalScope.response.status, 403);
        assert.equal(terminalScope.body.code, 'TOKEN_SCOPE_INVALID');
    });

    it('lets a site admin delete an article with dependent content', async () => {
        const graph = seedArticleDeletionGraph('user-001', `admin-${Date.now()}`);
        try {
            const removed = await postJson(`/api/moderation/articles/${graph.id}/delete`, {}, adminToken);
            assert.equal(removed.response.status, 200);
            assert.equal(removed.body.success, true);
            assertArticleDeletionGraphRemoved(graph);
        } finally {
            cleanupArticleDeletionGraph(graph);
        }
    });

    it('lets admins pin and unpin articles', async () => {
        const pinned = await postJson(`/api/admin/articles/${articleId}/toggle-pin`, {}, adminToken);
        assert.equal(pinned.response.status, 200);
        assert.ok(pinned.body.data.pinned_at);

        const adminList = await request('/api/admin/articles', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(adminList.response.status, 200);
        assert.equal(adminList.body.data[0].id, articleId);
        assert.ok(adminList.body.data[0].pinned_at);

        const publicList = await request('/api/articles?limit=1');
        assert.equal(publicList.response.status, 200);
        assert.equal(publicList.body.data[0].id, articleId);
        assert.ok(publicList.body.data[0].pinned_at);

        const unpinned = await postJson(`/api/admin/articles/${articleId}/toggle-pin`, {}, adminToken);
        assert.equal(unpinned.response.status, 200);
        assert.equal(unpinned.body.data.pinned_at, null);
    });

    it('lets a super admin manage user roles and passwords', async () => {
        const users = await request('/api/admin/users', {
            headers: jsonHeaders(adminToken)
        });
        assert.equal(users.response.status, 200);
        const managed = users.body.data.find(item => item.username === 'managed-user');
        assert.ok(managed);
        assert.equal(managed.bio, 'managed test user');
        assert.equal(managed.role, 'user');

        const role = await postJson(`/api/admin/users/${managed.id}/role`, { role: 'admin' }, adminToken);
        assert.equal(role.response.status, 200);
        assert.equal(role.body.data.role, 'admin');
        assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get(managed.id).role, 'admin');

        const reset = await postJson(`/api/admin/users/${managed.id}/password`, {
            password: 'managed-new-password'
        }, adminToken);
        assert.equal(reset.response.status, 200);

        const staleSession = await request('/api/auth/me', {
            headers: jsonHeaders(managedUserToken)
        });
        assert.equal(staleSession.response.status, 403);

        const loginWithNewPassword = await postJson('/api/auth/login', {
            username: 'managed-user',
            password: 'managed-new-password'
        });
        assert.equal(loginWithNewPassword.response.status, 200);
        assert.equal(loginWithNewPassword.body.data.user.username, 'managed-user');
        managedUserToken = loginWithNewPassword.body.data?.token || authCookieFrom(loginWithNewPassword.response);

        const banned = await patchJson(`/api/admin/users/${managed.id}/role`, { role: 'banned' }, adminToken);
        assert.equal(banned.response.status, 200);
        assert.equal(banned.body.data.role, 'banned');
        const blockedLogin = await postJson('/api/auth/login', {
            username: 'managed-user',
            password: 'managed-new-password'
        });
        assert.equal(blockedLogin.response.status, 403);

        const restored = await patchJson(`/api/admin/users/${managed.id}/role`, { role: 'admin' }, adminToken);
        assert.equal(restored.response.status, 200);
    });

    it('pages terminal users without transferring unused inline avatars and searches beyond the first page', async () => {
        const ids = Array.from({ length: 30 }, (_, i) => `terminal-paged-${String(i).padStart(2, '0')}`);
        const insert = db.prepare('INSERT INTO users (id, username, nickname, email, password_hash, avatar, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        db.transaction(() => ids.forEach((id, i) => insert.run(id, id, `分页%用户_${i}`, `${id}@example.test`, 'never-expose-password-hash', `data:image/png;base64,${'A'.repeat(40000)}`, 'user', '2026-10-03 00:00:00')))();
        try {
            const query = (page, search = '分页') => request(`/api/admin/users?limit=8&page=${page}&search=${encodeURIComponent(search)}`, { headers: jsonHeaders(adminToken) });
            const first = await query(1);
            const second = await query(2);
            assert.equal(first.response.status, 200);
            assert.deepEqual(first.body.data.pagination, { page: 1, limit: 8, total: 30, totalPages: 4 });
            assert.equal(first.body.data.items.length, 8);
            assert.equal(second.body.data.items.length, 8);
            assert.equal(new Set([...first.body.data.items, ...second.body.data.items].map(user => user.id)).size, 16);
            assert.ok(JSON.stringify(first.body).length < 5000);
            assert.ok(first.body.data.items.every(user => !user.avatar && !user.password_hash));
            const outsideFirstPage = ids.find(id => !first.body.data.items.some(user => user.id === id));
            const searched = await query(1, outsideFirstPage);
            assert.equal(searched.body.data.pagination.total, 1);
            assert.equal(searched.body.data.items[0].id, outsideFirstPage);
            const last = await query(9999);
            assert.equal(last.body.data.pagination.page, 4);
            assert.equal(last.body.data.items.length, 6);
            assert.equal((await query(1, '%')).body.data.pagination.total, 30, 'percent must be a literal search character');
            assert.equal((await query(1, 'does_not_exist_%')).body.data.pagination.total, 0);
            assert.equal((await query(1, "' OR 1=1 --")).body.data.pagination.total, 0);
        } finally {
            db.transaction(() => ids.forEach(id => db.prepare('DELETE FROM users WHERE id = ?').run(id)))();
        }
    });

    it('rejects invalid user pagination and preserves administrator-only access', async () => {
        for (const query of ['limit=0', 'limit=101', 'page=-1', 'page=1.5', 'limit=8&limit=12', 'search[x]=bad', `search=${'x'.repeat(201)}`]) {
            const result = await request(`/api/admin/users?${query}`, { headers: jsonHeaders(adminToken) });
            assert.equal(result.response.status, 400, query);
        }
        const anonymous = await request('/api/admin/users?limit=8&page=1');
        assert.equal(anonymous.response.status, 401);
        const normal = await request('/api/admin/users?limit=8&page=1', { headers: jsonHeaders(userToken) });
        assert.equal(normal.response.status, 401);
        assert.equal(normal.body.code, 'UNAUTHORIZED');
    });

    it('persists independent nicknames through POST and PATCH without renaming login accounts', async () => {
        const id = 'terminal-nickname-api';
        db.prepare('INSERT INTO users (id, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
            .run(id, 'nickname-original', 'nickname@example.test', bcrypt.hashSync('nickname-test-password', 4), 'user');
        const messageId = db.prepare("INSERT INTO messages (author, content, user_id, status) VALUES (?, ?, ?, 'approved')")
            .run('nickname-original', 'nickname propagation test', id).lastInsertRowid;
        try {
            const saved = await postJson(`/api/admin/users/${id}/nickname`, { nickname: '  新昵称  ' }, adminToken);
            assert.equal(saved.response.status, 200);
            assert.equal(saved.body.data.nickname, '新昵称');
            assert.equal(saved.body.data.username, 'nickname-original');
            const list = await request('/api/admin/users', { headers: jsonHeaders(adminToken) });
            assert.equal(list.body.data.find(user => user.id === id).nickname, '新昵称');
            const message = require('../backend/repositories/message-repository').findMessageById(messageId);
            assert.equal(message.author, 'nickname-original');
            assert.equal(message.author_nickname, '新昵称');
            const signedIn = await postJson('/api/auth/login', { username: 'nickname-original', password: 'nickname-test-password' });
            assert.equal(signedIn.response.status, 200);
            assert.equal(signedIn.body.data.user.id, id);
            assert.equal(signedIn.body.data.user.nickname, '新昵称');
            const nicknameLogin = await postJson('/api/auth/login', { username: '新昵称', password: 'nickname-test-password' });
            assert.equal(nicknameLogin.response.status, 401);
            const compatible = await patchJson(`/api/admin/users/${id}/nickname`, { nickname: 'nickname-compatible' }, adminToken);
            assert.equal(compatible.response.status, 200);
            assert.equal(db.prepare('SELECT username FROM users WHERE id = ?').get(id).username, 'nickname-original');
            for (const method of [postJson, patchJson]) {
                const legacy = await method(`/api/admin/users/${id}/username`, { username: 'rename-attempt' }, adminToken);
                assert.equal(legacy.response.status, 403);
            }
        } finally {
            db.prepare('DELETE FROM messages WHERE id = ?').run(messageId);
            db.prepare('DELETE FROM users WHERE id = ?').run(id);
        }
    });

    it('allows duplicate and linked-admin nicknames while enforcing validation and management permissions', async () => {
        const id = 'terminal-nickname-guard';
        db.prepare('INSERT INTO users (id, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
            .run(id, 'nickname-guard', 'nickname-guard@example.test', 'unused', 'user');
        const staffUser = db.prepare('SELECT id, nickname FROM users WHERE username = ?').get('staff-admin');
        try {
            for (const nickname of [' ', 'a'.repeat(33), 'name\nspoof', '\u202eadmin', null, {}]) {
                const invalid = await postJson(`/api/admin/users/${id}/nickname`, { nickname }, adminToken);
                assert.equal(invalid.response.status, 400);
            }
            const duplicate = await postJson(`/api/admin/users/${id}/nickname`, { nickname: 'normal-user' }, adminToken);
            assert.equal(duplicate.response.status, 200);
            const unicode = await postJson(`/api/admin/users/${id}/nickname`, { nickname: '🌙'.repeat(32) }, adminToken);
            assert.equal(unicode.response.status, 200);
            const forbidden = await postJson(`/api/admin/users/${id}/nickname`, { nickname: 'blocked-nickname' }, staffAdminToken);
            assert.equal(forbidden.response.status, 403);
            const ownName = await postJson(`/api/admin/users/${staffUser.id}/nickname`, { nickname: '管理员昵称' }, adminToken);
            assert.equal(ownName.response.status, 200);
            const loginResult = await postJson('/api/admin/login', { username: 'staff-admin', password: 'staff-test-password' });
            assert.equal(loginResult.response.status, 200);
            assert.equal(loginResult.body.data.user.nickname, '管理员昵称');
            assert.equal(db.prepare('SELECT username FROM users WHERE id = ?').get(staffUser.id).username, 'staff-admin');
            const spoof = await postJson(`/api/admin/users/${id}/nickname`, { nickname: 'new', username: 'hijack' }, adminToken);
            assert.equal(spoof.response.status, 400);
        } finally {
            db.prepare('UPDATE users SET nickname = ? WHERE id = ?').run(staffUser.nickname, staffUser.id);
            db.prepare('DELETE FROM users WHERE id = ?').run(id);
        }
    });

    it('lets users edit their own nickname and propagates it while keeping IDs, ownership and public links stable', async () => {
        const id = 'nickname-self-api';
        const username = 'nickname-self-handle';
        db.prepare('INSERT INTO users (id, username, nickname, email, password_hash, role, bio) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(id, username, '最初昵称', 'nickname-self@example.test', bcrypt.hashSync('nickname-self-password', 4), 'user', 'keep bio');
        const articleId = db.prepare("INSERT INTO articles (title, content, author_id, status) VALUES (?, ?, ?, 'published')")
            .run('Nickname article', 'Nickname article content', id).lastInsertRowid;
        const messageId = db.prepare("INSERT INTO messages (author, content, user_id, status) VALUES (?, ?, ?, 'approved')")
            .run(username, 'Nickname message', id).lastInsertRowid;
        const replyId = db.prepare("INSERT INTO messages (author, content, user_id, parent_id, reply_to_id, reply_to_author, status) VALUES (?, ?, ?, ?, ?, ?, 'approved')")
            .run('normal-user', 'Nickname reply', 'user-001', messageId, messageId, username).lastInsertRowid;
        const ownReplyId = db.prepare("INSERT INTO messages (author, content, user_id, parent_id, reply_to_id, reply_to_author, status) VALUES (?, ?, ?, ?, ?, ?, 'approved')")
            .run(username, 'Nickname notification', id, messageId, replyId, 'normal-user').lastInsertRowid;
        try {
            const token = await login('/api/auth/login', username, 'nickname-self-password');
            await request('/api/messages'); // Prime the public cache before the rename.
            const saved = await putJson('/api/user/profile', { nickname: '  月下新名字 🌙  ' }, token);
            assert.equal(saved.response.status, 200);
            assert.equal(saved.body.data.nickname, '月下新名字 🌙');
            assert.equal(saved.body.data.username, username);
            const profile = await request('/api/user/profile', { headers: jsonHeaders(token) });
            assert.equal(profile.body.data.id, id);
            assert.equal(profile.body.data.bio, 'keep bio');
            const me = await request('/api/auth/me', { headers: jsonHeaders(token) });
            assert.equal(me.body.data.nickname, '月下新名字 🌙');
            const publicProfile = await request(`/api/user/public/${username}`);
            assert.equal(publicProfile.body.data.user.nickname, '月下新名字 🌙');
            assert.equal(publicProfile.body.data.user.username, username);
            const article = require('../backend/repositories/article-repository').findPublishedArticleById(articleId);
            assert.equal(article.author_nickname, '月下新名字 🌙');
            assert.equal(article.author_username, username);
            const messages = await request('/api/messages');
            assert.equal(messages.body.data.find(item => item.id === Number(messageId)).author_nickname, '月下新名字 🌙');
            const reply = require('../backend/repositories/message-repository').findMessageById(replyId);
            assert.equal(reply.reply_to_nickname, '月下新名字 🌙');
            assert.equal(reply.reply_to_author, username);
            const notification = require('../backend/services/approved-reply-notification').notifyApprovedMessage(ownReplyId);
            assert.ok(notification);
            const notice = db.prepare('SELECT title, metadata FROM notifications WHERE related_message_id = ?').get(ownReplyId);
            assert.equal(notice.title, '月下新名字 🌙 回复了你的留言');
            assert.equal(JSON.parse(notice.metadata).actorName, '月下新名字 🌙');
            for (const body of [{ nickname: 'new', id: 'user-001' }, { nickname: 'new', username: 'hijacked' }, { nickname: '' }, { nickname: 'x\ny' }, { nickname: 'x'.repeat(33) }]) {
                const rejected = await putJson('/api/user/profile', body, token);
                assert.equal(rejected.response.status, 400);
            }
            const beforeOther = db.prepare('SELECT nickname FROM users WHERE id = ?').get('user-001');
            const duplicate = await putJson('/api/user/profile', { nickname: 'normal-user', role: 'super_admin' }, token);
            assert.equal(duplicate.response.status, 200);
            assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get(id).role, 'user');
            assert.deepEqual(db.prepare('SELECT nickname FROM users WHERE id = ?').get('user-001'), beforeOther);
            const unauth = await putJson('/api/user/profile', { nickname: 'anonymous' });
            assert.equal(unauth.response.status, 401);
        } finally {
            db.prepare('DELETE FROM notifications WHERE related_message_id = ?').run(ownReplyId);
            db.prepare('DELETE FROM messages WHERE id IN (?, ?, ?)').run(ownReplyId, replyId, messageId);
            db.prepare('DELETE FROM articles WHERE id = ?').run(articleId);
            db.prepare('DELETE FROM users WHERE id = ?').run(id);
            require('../backend/services/response-cache').clear();
        }
    });

    it('prevents non-super admins from changing user permissions or passwords', async () => {
        const forbiddenRole = await postJson('/api/admin/users/user-001/role', {
            role: 'admin'
        }, staffAdminToken);
        assert.equal(forbiddenRole.response.status, 403);
        assert.equal(forbiddenRole.body.success, false);

        const forbiddenPassword = await postJson('/api/admin/users/user-001/password', {
            password: 'blocked-password'
        }, staffAdminToken);
        assert.equal(forbiddenPassword.response.status, 403);

        const forbiddenDelete = await request('/api/admin/users/user-001', {
            method: 'DELETE',
            headers: jsonHeaders(staffAdminToken)
        });
        assert.equal(forbiddenDelete.response.status, 403);

        const hiddenSettings = await request('/api/admin/settings', {
            headers: jsonHeaders(staffAdminToken)
        });
        assert.equal(hiddenSettings.response.status, 200);
        assert.equal(Object.hasOwn(hiddenSettings.body.data, 'ossAccessKeySecret'), false);

        const forbiddenSettings = await postJson('/api/admin/settings', {
            ossEndpoint: 'https://storage.example.test'
        }, staffAdminToken);
        assert.equal(forbiddenSettings.response.status, 403);

        const forbiddenOssTest = await postJson('/api/admin/settings/oss-test', {}, staffAdminToken);
        assert.equal(forbiddenOssTest.response.status, 403);

        const forbiddenOssImport = await postJson('/api/assets/oss-register', {}, staffAdminToken);
        assert.equal(forbiddenOssImport.response.status, 403);

        const injectedLink = await postJson('/api/admin/links', {
            name: 'unsafe',
            url: 'javascript:alert(1)'
        }, staffAdminToken);
        assert.equal(injectedLink.response.status, 400);
    });

    it('uses the terminal admin session for OSS large-file registration', async () => {
        const originalPublicUrlForKey = objectStorage.publicUrlForKey;
        const originalListObjects = objectStorage.listObjects;
        const objectKey = `movies/admin-session-${Date.now()}.mp4`;
        const scannedObjectKey = `movies/admin-scan-${Date.now()}.mp4`;
        const registeredAssetIds = [];
        objectStorage.publicUrlForKey = key => `https://oss.example.test/${key}`;
        objectStorage.listObjects = async () => ({
            objects: [{
                key: scannedObjectKey,
                size: 2048,
                etag: 'scan-etag',
                lastModified: '2026-07-23T00:00:00.000Z'
            }, { key: 'ops-archive/domestic-v1/fixture.cms' }],
            prefix: 'movies/'
        });

        try {
            const registered = await postJson('/api/assets/oss-register', {
                objectKey,
                title: 'Admin session movie',
                assetType: 'video',
                mimeType: 'video/mp4',
                size: 1024,
                visibility: 'private'
            }, adminToken);
            assert.equal(registered.response.status, 200);
            assert.equal(registered.body.success, true);
            assert.equal(registered.body.data.storage_key, objectKey);
            registeredAssetIds.push(registered.body.data.id);

            const linkedSiteUser = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
            assert.ok(linkedSiteUser?.id);
            assert.equal(registered.body.data.owner_id, linkedSiteUser.id);

            const scanned = await postJson('/api/assets/oss-scan', {
                prefix: 'movies/',
                visibility: 'private',
                assetType: 'video'
            }, adminToken);
            assert.equal(scanned.response.status, 200);
            assert.equal(scanned.body.data.importedCount, 1);
            assert.equal(scanned.body.data.skippedCount, 1);
            assert.equal(scanned.body.data.skipped[0].key, 'ops-archive/domestic-v1/fixture.cms');
            assert.equal(scanned.body.data.imported[0].storage_key, scannedObjectKey);
            assert.equal(scanned.body.data.imported[0].owner_id, linkedSiteUser.id);
            registeredAssetIds.push(scanned.body.data.imported[0].id);

            const forbidden = await postJson('/api/assets/oss-register', {
                objectKey: `movies/staff-session-${Date.now()}.mp4`
            }, staffAdminToken);
            assert.equal(forbidden.response.status, 403);
            assert.equal(forbidden.body.message, '需要超级管理员权限');
        } finally {
            objectStorage.publicUrlForKey = originalPublicUrlForKey;
            objectStorage.listObjects = originalListObjects;
            for (const assetId of registeredAssetIds) {
                db.prepare('DELETE FROM article_assets WHERE id = ?').run(assetId);
            }
        }
    });

    it('keeps linked administrator site identities immutable', async () => {
        const staffUser = db.prepare('SELECT id FROM users WHERE username = ?').get('staff-admin');
        assert.ok(staffUser?.id);

        const roleChange = await patchJson(`/api/admin/users/${staffUser.id}/role`, { role: 'user' }, adminToken);
        const usernameChange = await patchJson(`/api/admin/users/${staffUser.id}/username`, { username: 'renamed-admin' }, adminToken);
        const deleteResult = await request(`/api/admin/users/${staffUser.id}`, {
            method: 'DELETE',
            headers: jsonHeaders(adminToken)
        });
        assert.equal(roleChange.response.status, 403);
        assert.equal(usernameChange.response.status, 403);
        assert.equal(deleteResult.response.status, 403);

        const staffLogin = await postJson('/api/admin/login', {
            username: 'staff-admin',
            password: 'staff-test-password'
        });
        assert.equal(staffLogin.response.status, 200);
        assert.equal(staffLogin.body.data.user.email, '');
        assert.equal(staffLogin.body.data.user.has_real_email, false);
    });

    it('allows an admin to change their own terminal password', async () => {
        const changed = await postJson('/api/admin/password', {
            currentPassword: 'staff-test-password',
            newPassword: 'staff-new-password'
        }, staffAdminToken);
        assert.equal(changed.response.status, 200);

        const staleSession = await request('/api/admin/me', {
            headers: jsonHeaders(staffAdminToken)
        });
        assert.equal(staleSession.response.status, 403);

        const oldPassword = await postJson('/api/admin/login', {
            username: 'staff-admin',
            password: 'staff-test-password'
        });
        assert.equal(oldPassword.response.status, 401);

        const newPasswordToken = await login('/api/admin/login', 'staff-admin', 'staff-new-password');
        assert.ok(newPasswordToken);

        const siteUserToken = await login('/api/auth/login', 'staff-admin', 'staff-new-password');
        const changedFromSite = await putJson('/api/user/password', {
            currentPassword: 'staff-new-password',
            newPassword: 'staff-final-password'
        }, siteUserToken);
        assert.equal(changedFromSite.response.status, 200);

        const finalAdminToken = await login('/api/admin/login', 'staff-admin', 'staff-final-password');
        assert.ok(finalAdminToken);
    });
});

describe('legacy page paths', () => {
    it('never exposes repository files through the Express static fallback', async () => {
        const sourceFile = await request('/package.json');
        assert.equal(sourceFile.response.status, 404);

        const publicRuntime = await request('/live2d-core.js');
        assert.equal(publicRuntime.response.status, 200);
        assert.match(publicRuntime.response.headers.get('content-type') || '', /javascript/);
    });

    it('redirects the former pixel art path and preserves its query', async () => {
        const { response } = await request('/arena?art=42', { redirect: 'manual' });

        assert.equal(response.status, 301);
        assert.equal(response.headers.get('location'), '/pixel?art=42');
        assert.match(response.headers.get('cache-control') || '', /no-store/);
    });

    it('serves public profile documents without requiring a frontend build', async () => {
        const { response, body } = await request('/users/normal-user');

        assert.equal(response.status, 200);
        assert.match(body, /<h1/);
    });

    it('serves readable public stage documents and paginates every article without JavaScript', async () => {
        const browser = await request('/stage', {
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        assert.equal(browser.response.status, 200);
        assert.match(browser.body, /<h1[ >]/);

        const insert = db.prepare(`
            INSERT INTO articles (title, excerpt, content, publish_date, status)
            VALUES (?, ?, ?, ?, 'published')
        `);
        const ids = [];
        try {
            for (let index = 1; index <= 30; index += 1) {
                const day = String(index).padStart(2, '0');
                const result = insert.run(
                    `Stage complete article ${day}`,
                    'Stage crawler regression test',
                    'Stage crawler regression test content',
                    `2099-01-${day}`
                );
                ids.push(result.lastInsertRowid);
            }

            const crawler = await request('/stage?sort=latest', {
                headers: { 'User-Agent': 'Googlebot/2.1' }
            });
            assert.equal(crawler.response.status, 200);
            assert.doesNotMatch(crawler.response.headers.get('vary') || '', /User-Agent/i);
            assert.match(crawler.body, /Stage complete article 30/);
            const older = await request('/stage?sort=latest&page=6', { headers: { 'User-Agent': 'ChatGPT-User' } });
            assert.match(older.body, /Stage complete article 01/);
            assert.match(older.body, /canonical" href="https:\/\/yachiyo.hk\/stage\?page=6"/);
        } finally {
            const remove = db.prepare('DELETE FROM articles WHERE id = ?');
            for (const id of ids) remove.run(id);
        }
    });

    it('publishes and revokes one owned room turn without exposing private history', async () => {
        const turnId = `share-${Date.now()}-owned`;
        const assetId = `room-share-card-${Date.now()}`;
        try {
            db.prepare("DELETE FROM room_chat_messages WHERE user_id IN ('user-001', 'user-002')").run();
            await postJson('/api/room/chat/turn', {
                turnId,
                userMessage: '今晚一起看月亮吗？',
                assistantMessage: '当然，我会把这一刻记下来。'
            }, userToken);
            db.prepare(`
                INSERT INTO article_assets (id, owner_id, asset_type, mime_type, url, storage_key, metadata)
                VALUES (?, 'user-001', 'image', 'image/jpeg', ?, ?, '{}')
            `).run(assetId, `/api/assets/proxy/${assetId}`, `test/${assetId}.jpg`);

            const created = await postJson('/api/room/shares', {
                turnId,
                title: '月下的一次对话',
                ogImageAssetId: assetId,
                userMessage: 'forged content must be ignored',
                scene: {
                    weather: 'rain',
                    timePhase: 'night',
                    season: 'summer',
                    city: '香港',
                    temperature: 27,
                    ignored: '<script>alert(1)</script>'
                }
            }, userToken);
            assert.equal(created.response.status, 201);
            assert.match(created.body.data.shareKey, /^[A-Za-z0-9_-]{20,}$/);
            assert.equal(created.body.data.userMessage, '今晚一起看月亮吗？');
            assert.equal(Object.hasOwn(created.body.data, 'userId'), false);

            const publicShare = await request(`/api/room/shares/${created.body.data.shareKey}`);
            assert.equal(publicShare.response.status, 200);
            assert.equal(publicShare.body.data.assistantMessage, '当然，我会把这一刻记下来。');
            assert.equal(publicShare.body.data.scene.city, '香港');
            assert.equal(Object.hasOwn(publicShare.body.data.scene, 'ignored'), false);
            assert.equal(Object.hasOwn(publicShare.body.data, 'userId'), false);

            const denied = await postJson('/api/room/shares', {
                turnId,
                title: 'stolen',
                ogImageAssetId: assetId
            }, managedUserToken);
            assert.equal(denied.response.status, 404);
            assert.equal(denied.body.message, '只能分享当前账号中完整的一轮对话');

            const revoked = await request(`/api/room/shares/${created.body.data.shareKey}`, {
                method: 'DELETE',
                headers: jsonHeaders(userToken)
            });
            assert.equal(revoked.response.status, 200);
            const missing = await request(`/api/room/shares/${created.body.data.shareKey}`);
            assert.equal(missing.response.status, 404);
        } finally {
            db.prepare('DELETE FROM room_conversation_shares WHERE user_id = ?').run('user-001');
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(assetId);
            db.prepare("DELETE FROM room_chat_messages WHERE user_id IN ('user-001', 'user-002')").run();
        }
    });

    it('serves crawler snapshots for Hub, Pixel, Wiki entries, and public friend links', async () => {
        const crawlerHeaders = { 'User-Agent': 'Googlebot/2.1' };
        const pages = [
            ['/hub', /中枢大厅/],
            ['/pixel', /月光像素画工坊/],
            ['/wiki', /超时空辉夜姬角色与世界观 Wiki/],
            ['/wiki/characters/kaguya', /辉夜 - 角色词条/],
            ['/wiki/terms/tsukuyomi', /月读／TSUKUYOMI/],
            ['/friend-links', /友链导航/]
        ];

        for (const [pathname, expected] of pages) {
            const crawler = await request(pathname, { headers: crawlerHeaders });
            assert.equal(crawler.response.status, 200, pathname);
            assert.doesNotMatch(crawler.response.headers.get('vary') || '', /User-Agent/i, pathname);
            assert.match(crawler.body, expected, pathname);
            assert.match(crawler.body, /<meta name="description" content="[^"]+">/, pathname);
            assert.match(crawler.body, /<link rel="canonical" href="https:\/\/yachiyo\.hk\//, pathname);
        }

        const browserHub = await request('/hub', { headers: { 'User-Agent': 'Mozilla/5.0' } });
        assert.equal(browserHub.response.status, 200);
        assert.match(browserHub.body, /<h1[ >]/);
    });

    it('exposes active friend links as literal hrefs to non-bot link checkers', async () => {
        const link = friendLinkRepository.createActiveLink({
            name: 'GitHub Actions Friend',
            url: 'https://actions-friend.example.test/',
            description: 'Detectable reciprocal link'
        });

        try {
            const checker = await request('/friend-links', {
                headers: { 'User-Agent': 'axios/1.7 link-check-workflow' }
            });
            assert.equal(checker.response.status, 200);
            assert.match(checker.body, /<a[^>]+href="https:\/\/actions-friend\.example\.test\/"/);

            const spaShell = renderFriendLinksSpaHtml('<div id="app"></div>', [link]);
            assert.match(spaShell, /<a[^>]+href="https:\/\/actions-friend\.example\.test\/"/);
        } finally {
            friendLinkRepository.deleteLink(link.id);
        }
    });

    it('keeps crawler snapshot links on safe web protocols', () => {
        const html = renderSeoCollectionPage({
            path: '/friend-links',
            title: 'Protocol test',
            description: 'Crawler link protocol validation.',
            items: [{ title: 'Unsafe link', href: 'javascript:alert(1)', image: 'data:text/html,unsafe' }],
            actions: [{ label: 'Unsafe action', href: 'file:///etc/passwd' }]
        });

        assert.doesNotMatch(html, /javascript:|file:|data:text\/html/i);
        assert.match(html, /href="https:\/\/yachiyo\.hk\/?"/);

        const spaShell = renderFriendLinksSpaHtml('<div id="app"></div>', [
            { name: 'Unsafe link', url: 'javascript:alert(1)' },
            { name: 'Safe link', url: 'https://safe-friend.example.test/' }
        ]);
        assert.doesNotMatch(spaShell, /javascript:/i);
        assert.match(spaShell, /href="https:\/\/safe-friend\.example\.test\/"/);
    });

    it('publishes every Wiki entry, SEO topic, article cover, and gallery image in sitemaps', async () => {
        const { WIKI_ENTRIES, wikiEntryPath } = require('../backend/seo/wiki-content');
        const articleCover = 'https://oss.yachiyo.hk/seo/article-cover.webp?version=1&source=test';
        const galleryImage = 'https://oss.yachiyo.hk/seo/gallery-image.webp?version=2&source=test';
        const article = db.prepare(`
            INSERT INTO articles (title, slug, excerpt, content, category, tags, cover_image, publish_date, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published')
        `).run(
            'SEO image sitemap article',
            'seo-image-sitemap-article',
            'SEO article cover description',
            'SEO article body',
            '技术',
            '["SEO"]',
            articleCover,
            '2026-07-20'
        );
        const galleryAssetId = 'seo-gallery-image-sitemap';
        db.prepare(`
            INSERT INTO article_assets (id, asset_type, mime_type, url, storage_key, metadata)
            VALUES (?, 'gallery-image', 'image/webp', ?, ?, ?)
        `).run(galleryAssetId, galleryImage, 'seo/gallery-image.webp', JSON.stringify({ collection: 'gallery', title: 'SEO gallery image' }));

        try {
            const sitemap = await request('/sitemap.xml');
            assert.equal(sitemap.response.status, 200);
            for (const entry of WIKI_ENTRIES) {
                assert.match(sitemap.body, new RegExp(wikiEntryPath(entry).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
            }
            assert.match(sitemap.body, /\/friend-links/);
            assert.match(sitemap.body, /\/topics\/cosmic-princess-kaguya-wiki/);
            assert.match(sitemap.body, /\/topics\/pixel-art-community/);

            const imageSitemap = await request('/sitemap-images.xml');
            assert.equal(imageSitemap.response.status, 200);
            assert.match(imageSitemap.response.headers.get('content-type') || '', /xml/);
            assert.match(imageSitemap.body, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
            assert.match(imageSitemap.body, /article-cover\.webp\?version=1&amp;source=test/);
            assert.match(imageSitemap.body, /gallery-image\.webp\?version=2&amp;source=test/);
            assert.doesNotMatch(imageSitemap.body, /<image:title>|<image:caption>/);
            assert.doesNotMatch(imageSitemap.body, /<image:title>|<image:caption>/);

            const robots = await request('/robots.txt');
            assert.match(robots.body, /Sitemap: https:\/\/yachiyo\.hk\/sitemap-images\.xml/);
        } finally {
            db.prepare('DELETE FROM article_assets WHERE id = ?').run(galleryAssetId);
            db.prepare('DELETE FROM articles WHERE id = ?').run(article.lastInsertRowid);
        }
    });

    it('does not redirect removed static page routes', async () => {
        for (const pathname of ['/room.html', '/article.html?id=1', '/pages/room.html', '/pages/stage']) {
            const { response } = await request(pathname, { redirect: 'manual' });
            assert.equal(response.status, 404, `${pathname} should be gone`);
        }
    });
});
