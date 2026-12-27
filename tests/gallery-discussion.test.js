const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

require('./fixtures/isolated-env.cjs')();
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'moon-gallery-'));
Object.assign(process.env, {
    NODE_ENV: 'test', DATA_DIR: temp, DB_PATH: path.join(temp, 'fixture.db'), REDIS_URL: '',
    JWT_SECRET: randomUUID(), ROOM_WEATHER_OFFLINE: 'true', ENABLE_FRONTEND_DIST: 'false',
    APP_RELEASES_OFFLINE: 'true'
});
const { createApp } = require('../backend/app');
const db = require('../backend/db');
const { generateToken } = require('../backend/middleware/auth');
const notifications = require('../backend/repositories/notification-repository');
let server, origin;
const tokens = {};
const photo = '/api/assets/gallery/first';
const endpoint = photo + '/comments';
const queue = '/api/moderation/gallery-comments';

async function call(suffix, actor, body, method = body ? 'POST' : 'GET') {
    const res = await fetch(origin + suffix, {
        method,
        headers: {
            Origin: origin, 'X-Requested-With': 'XMLHttpRequest',
            ...(actor ? { Authorization: 'Bearer ' + tokens[actor] } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, cache: res.headers.get('cache-control'), ...await res.json() };
}
before(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
    for (const user of ['writer', 'owner', 'reviewer', 'test-reader', 'test-host', 'test-visitor', 'test-rollback']) {
        db.prepare(`INSERT INTO users(id,username,email,password_hash,role) VALUES (?,?,?,?,?)`)
            .run(user, user, user + '@example.test', 'unused', user === 'reviewer' ? 'admin' : 'user');
        tokens[user] = generateToken({ id: user });
    }
    for (const name of ['first', 'other', 'private', 'file', 'deleted']) {
        const metadata = {
            collection: name === 'file' ? 'attachments' : 'gallery', visibility: name === 'private' ? 'private' : 'public',
            title: 'test ' + name
        };
        db.prepare(`INSERT INTO article_assets(id,owner_id,asset_type,mime_type,url,storage_key,metadata)
            VALUES(?, 'owner','gallery-image','image/png',?,?,?)`).run(name, '/' + name + '.png', name + '.png', JSON.stringify(metadata));
    }
});
after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(temp, { recursive: true, force: true });
});

test('photos need an active public gallery entry and authenticated writes', async () => {
    assert.equal((await call(endpoint, null, { content: '访客' })).status, 401);
    for (const id of ['private', 'file', 'absent']) {
        const url = '/api/assets/gallery/' + id;
        assert.equal((await call(url + '/comments')).status, 404);
        assert.equal((await call(url + '/comments', 'writer', { content: '写入' })).status, 404);
        assert.equal((await call(url + '/bookmark', 'writer', {})).status, 404);
    }
    assert.equal((await call(endpoint + '?before=13a')).status, 400);
    assert.equal((await call(endpoint + '?limit=-2')).status, 400);
    for (const content of ['    ', '日'.repeat(501), '<i>hello</i>', 2]) {
        assert.equal((await call(endpoint, 'test-visitor', { content })).status, 422);
    }
    assert.equal((await call(endpoint)).data.total, 0);
});

test('a retried comment and a reply stay on one photo and notify once', async () => {
    const content = '  左下角的灯笼真好看  ';
    const body = { content, request_id: randomUUID() };
    const results = await Promise.all([call(endpoint, 'writer', body), call(endpoint, 'writer', body)]);
    assert.equal(results[0].status, 200, results[0].message);
    const row = results[0].data.item;
    assert.equal(row.content, content.trim());
    assert.equal(row.id, results[1].data.item.id);
    assert.equal((await call(endpoint, 'writer', { ...body, content: '其他' })).status, 409);
    const notes = notifications.listNotifications('owner').filter(n => n.metadata?.kind === 'gallery');
    assert.equal(notes.length, 1);
    assert.equal(notes[0].link, '/gallery?image=first&comment=' + row.id);
    const fromWrongPhoto = await call('/api/assets/gallery/other/comments', 'owner', { content: '回复', reply_to_id: row.id });
    assert.equal(fromWrongPhoto.status, 404);
    const reply = await call(endpoint, 'owner', { content: '谢谢', reply_to_id: row.id });
    assert.equal(reply.data.item.reply_to_name, 'writer');
    assert.equal(notifications.listNotifications('writer').length, 1);
    assert.equal((await call(photo)).data.comment_count, 2);
    const first = await call(endpoint + '?limit=1');
    assert.equal(first.data.total, 2);
    assert.equal(first.data.next, reply.data.item.id);
    const located = await call(endpoint + '?limit=1&anchor=' + row.id);
    assert.equal(located.data.anchor.id, row.id);
    assert.deepEqual(located.data.items, first.data.items);
    assert.equal(located.data.next, first.data.next);
    assert.equal((await call('/api/assets/gallery/other/comments?anchor=' + row.id)).data.anchor, null);
    assert.equal((await call(endpoint + '?anchor=9oops')).status, 400);
    assert.equal((await call(queue + '/' + row.id + '/delete', 'reviewer', {})).status, 400);
    const states = (await call('/api/assets/gallery-likes?ids=first&details=1', 'writer')).data;
    assert.equal(states[0].comment_count, 2);
    assert.equal(states[0].viewer_bookmarked, false);
    const earlier = await call(endpoint + '?before=' + first.data.next);
    assert.equal(earlier.data.items.length, 1);
    assert.equal(earlier.data.items[0].id, row.id);
    assert.equal(earlier.data.items[0].request_id, undefined);
    assert.equal(earlier.data.items[0].email, undefined);
    assert.equal(earlier.data.next, null);
    assert.equal((await call('/api/assets/gallery/other/comments')).data.total, 0);
    assert.match(first.cache, /private.*no-store/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE content=?').get(row.content).n, 0);
    const url = endpoint + '/' + row.id;
    for (let i=0; i<2; i++) assert.equal((await call(url + '/like', 'owner', {})).data.like_count, 1);
    assert.equal((await call(endpoint, 'owner')).data.items.at(-1).viewer_liked, true);
    assert.equal((await call(endpoint)).data.items.at(-1).viewer_liked, false);
    assert.equal((await call(url + '/like', 'owner', null, 'DELETE')).data.like_count, 0);
    assert.equal((await call(url, 'owner', null, 'DELETE')).status, 403);
    assert.equal((await call(url, 'writer', null, 'DELETE')).data.total, 1);
    assert.equal((await call(endpoint)).data.items[0].reply_to_id, null);
});

test('moderation hides unapproved text, rejects stale reviews, and honours current visibility', async () => {
    const prior = notifications.listNotifications('owner').length;
    const submission = await call(endpoint, 'test-host', { content: '图片在 https://example.org/page' });
    const item = submission.data.item;
    assert.equal(item.status, 'pending');
    assert.equal((await call(endpoint)).data.total, 1);
    assert.equal((await call(endpoint, 'owner')).data.items.length, 1);
    assert.equal((await call(endpoint, 'test-host')).data.items[0].id, item.id);
    assert.equal((await call(endpoint, 'owner', { reply_to_id:item.id, content:'不应公开' })).status, 404);
    assert.equal((await call(endpoint + '/' + item.id + '/like', 'owner', {})).status, 404);
    assert.equal((await call(queue, 'writer')).status, 403);
    assert.equal(notifications.listNotifications('owner').length, prior);
    const review = (await call(queue + '?status=pending&search=test-host', 'reviewer')).data;
    assert.equal(review.pagination.total, 1);
    const approve = queue + '/' + item.id + '/approve';
    const payload = { reviewDigest: review.items[0].moderation.reviewDigest };
    assert.equal((await call(approve, 'reviewer', {})).status, 409);
    assert.equal((await call(approve, 'reviewer', payload)).status, 409);
    const full = { ...payload, confirmExternalLink: true };
    assert.equal((await call(approve, 'reviewer', full)).data.changed, true);
    assert.equal((await call(approve, 'reviewer', full)).data.changed, false);
    assert.equal(notifications.listNotifications('owner').length, prior + 1);
    assert.equal((await call(endpoint)).data.total, 2);
    assert.equal((await call(queue + '/' + item.id + '/delete', 'reviewer', { asset_id:'other' })).status, 404);
    assert.equal((await call(queue + '/' + item.id + '/delete', 'reviewer', { asset_id:'first' })).data.total, 1);
});

test('saved views are account-specific and clean up together with deleted assets', async () => {
    const shelf = '/api/assets/gallery?scope=saved';
    const key = '/api/assets/gallery/deleted';
    assert.equal((await call(shelf)).status, 401);
    await call(key + '/bookmark', 'writer', {});
    await call(key + '/bookmark', 'writer', {});
    assert.equal((await call(shelf, 'writer')).data.pagination.total, 1);
    assert.equal((await call(shelf, 'owner')).data.pagination.total, 0);
    assert.equal((await call(key)).data.viewer_bookmarked, false);
    assert.equal((await call(key, 'writer')).data.viewer_bookmarked, true);
    const obj = (await call(key + '/comments', 'test-reader', { content: '画面' })).data.item;
    await call(key + '/comments/' + obj.id + '/like', 'writer', {});
    const details = key + '/details';
    const edit = { title: '花火与夜景', description: '夏夜的第一朵花火', category: 'illustration' };
    assert.equal((await call(details, 'writer', edit)).status, 404);
    assert.equal((await call(details, 'owner', { ...edit, title: ' ' })).status, 422);
    assert.equal((await call(details, 'owner', { ...edit, title: '天'.repeat(61) })).status, 422);
    assert.equal((await call(details, 'owner', { ...edit, description: '<script>alert(1)</script>' })).status, 422);
    assert.equal((await call(details, 'owner', { ...edit, description: '月'.repeat(301) })).status, 422);
    assert.equal((await call(details, 'owner', { ...edit, category: 'other' })).status, 422);
    assert.equal((await call(details, 'owner', { ...edit, visibility: 'private', storage: 'oss' })).status, 200);
    assert.equal((await call(key)).data.metadata.description, edit.description);
    assert.equal((await call(key)).data.metadata.visibility, 'public');
    const category = async type => (await call('/api/assets/gallery?category=' + type)).data.assets.some(item => item.id === 'deleted');
    assert.equal(await category('illustration'), true);
    assert.equal(await category('scene'), false);
    const visibility = key + '/listing';
    assert.equal((await call(visibility, 'writer', { listing: 'hidden' })).status, 404);
    assert.equal((await call(visibility, 'owner', { listing: 'hidden' })).status, 200);
    assert.equal((await call(shelf, 'writer')).data.pagination.total, 0);
    assert.equal((await call('/api/assets/gallery?scope=mine&listing=hidden', 'owner')).data.pagination.total, 1);
    assert.equal((await call(key + '/comments', 'writer')).status, 404);
    assert.equal((await call(visibility, 'owner', { listing: 'listed' })).status, 200);
    assert.equal((await call(shelf, 'writer')).data.pagination.total, 1);
    const change = db.prepare("UPDATE article_assets SET metadata=? WHERE id='deleted'");
    change.run('{"collection":"gallery","visibility":"private"}');
    assert.equal((await call(shelf, 'writer')).data.pagination.total, 0);
    assert.equal((await call(key + '/comments', 'writer')).status, 404);
    db.prepare("DELETE FROM article_assets WHERE id='deleted'").run();
    for (const table of ['gallery_bookmarks', 'gallery_comment_likes']) {
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_comments WHERE asset_id='deleted'").get().n, 0);
});

test('a notification failure rolls back the associated comment', async () => {
    const notify = notifications.createNotification;
    try {
        notifications.createNotification = () => { throw new Error('fixture'); };
        assert.equal((await call(endpoint, 'test-rollback', { content: '未提交' })).status, 500);
    } finally {
        notifications.createNotification = notify;
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_comments WHERE user_id='test-rollback'").get().n, 0);
});

test('plaza cards use one moderated text, only public covers, and private per-user bookmarks', async () => {
    const feed = '/api/messages?view=plaza';
    const draft = { category: 'creative', title: '湖畔小札', content: '记下今天的创作灵感', gallery_id: 'other' };
    assert.equal((await call('/api/messages', 'owner', { ...draft, gallery_id: 'private' })).status, 404);
    assert.equal((await call('/api/messages', 'owner', { ...draft, article_id: 1 })).status, 400);
    assert.equal((await call('/api/messages', 'owner', { ...draft, title: 'A\nB' })).status, 400);
    assert.equal((await call('/api/messages', 'owner', { ...draft, title: '<script>alert(1)</script>' })).status, 422);
    const response = await call('/api/messages', 'owner', draft);
    assert.equal(response.status, 201);
    const id = response.data.id;
    assert.equal(response.data.content, draft.title + '\n' + draft.content);
    db.prepare("UPDATE messages SET status='approved' WHERE id=?").run(id);
    const getPost = result => result.data.messages.find(item => item.id === id);
    const card = getPost(await call(feed + '&category=creative'));
    assert.equal(card.gallery_id, 'other');
    assert.equal(card.has_title, true);
    assert.equal(getPost(await call(feed + '&category=chat')), undefined);
    assert.equal((await call(feed + '&category=any')).status, 400);
    assert.equal((await call(feed + '&sort=saved')).status, 401);
    const url = '/api/messages/' + id + '/bookmark';
    for (let i = 0; i < 2; i++) assert.equal((await call(url, 'writer', {})).data.bookmarked, true);
    const saved = await call(feed + '&sort=saved', 'writer');
    assert.match(saved.cache, /private.*no-store/);
    assert.equal(getPost(saved).id, id);
    assert.equal(getPost(await call(feed + '&sort=saved', 'owner')), undefined);
    assert.deepEqual((await call('/api/messages/liked?details=1&ids=' + id, 'writer')).saved,[id]);
    db.prepare('UPDATE article_assets SET metadata=? WHERE id=?').run(JSON.stringify({ collection:'gallery', visibility:'private' }), 'other');
    assert.equal(getPost(await call(feed + '&sort=saved', 'writer')).gallery_id, undefined);
    assert.equal((await call(url, 'writer', null, 'DELETE')).data.bookmarked, false);
    assert.equal(getPost(await call(feed + '&sort=saved', 'writer')), undefined);
    db.prepare("UPDATE messages SET status='pending' WHERE id=?").run(id);
    assert.equal((await call(url, 'writer', {})).status, 404);
});

test('the private library pages articles and artwork together, without stale or cross-user entries', async () => {
    const path = '/api/user/library';
    assert.equal((await call(path)).status, 401);
    assert.equal((await call(path + '?tab=unknown', 'test-reader')).status, 400);
    const create = db.prepare(`INSERT INTO articles(title, content, category, status, author_id)
        VALUES (?, 'Sample', 'Art', ?, 'owner')`);
    const save = db.prepare("INSERT INTO article_bookmarks(user_id, article_id) VALUES ('test-reader', ?)");
    for (let i = 1; i <= 14; i++) {
        save.run(create.run('Article ' + i, i === 14 ? 'draft' : 'published').lastInsertRowid);
    }
    await call(photo + '/bookmark', 'test-reader', {});
    await call(photo + '/like', 'test-reader', {});
    const first = await call(path + '?tab=saved', 'test-reader');
    assert.equal(first.status, 200);
    assert.match(first.cache, /private.*no-store/);
    assert.deepEqual(first.data.totals, { saved: 14, liked: 1, works: 0 });
    const last = await call(path + '?tab=saved&page=99', 'test-reader');
    assert.equal(first.data.items.length, 12);
    assert.equal(last.data.page, 2);
    assert.equal(last.data.items.length, 2);
    const items = [...first.data.items, ...last.data.items];
    assert.equal(new Set(items.map(v => v.kind + ':' + v.id)).size, 14);
    assert.ok(!items.some(v => v.title === 'Article 14' || v.metadata || v.storage_key));
    const likes = await call(path + '?tab=liked', 'test-reader');
    assert.equal(likes.data.items[0].kind, 'image');
    assert.equal((await call(path + '?user_id=test-reader', 'test-visitor')).data.totals.saved, 0);
    assert.ok((await call(path + '?tab=works', 'owner')).data.totals.works >= 13);
    await call(photo + '/listing', 'owner', { listing: 'hidden' });
    assert.equal((await call(path, 'test-reader')).data.totals.saved, 13);
    assert.equal((await call(path, 'test-reader')).data.totals.liked, 0);
});
