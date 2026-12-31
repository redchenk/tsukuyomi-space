const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

require('./fixtures/isolated-env.cjs')([
    'PORT', 'UI_PREVIEW_FIXTURES', 'E2E_FRONTEND_ARTIFACT',
    'JINGYUE_PREVIEW', 'JINGYUE_DESIGN_PREVIEW', 'JINGYUE_PREVIEW_ENGLISH'
]);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-e2e-'));

process.env.NODE_ENV = 'test';
process.env.GOOGLE_CLIENT_ID = 'e2e-google-client';
process.env.GOOGLE_CLIENT_SECRET = 'e2e-google-secret';
process.env.HOST = '127.0.0.1';
process.env.PORT = process.env.PORT || '4174';
process.env.DATA_DIR = dataDir;
process.env.DB_PATH = path.join(dataDir, 'tsukuyomi.db');
process.env.JWT_SECRET = 'e2e-jwt-secret-with-more-than-32-characters';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@example.test';
process.env.ADMIN_PASSWORD = 'admin-test-password';
process.env.ROOM_WEATHER_OFFLINE = 'true';
process.env.ROOM_WEATHER_IP_LOOKUP = 'false';
process.env.ROOM_WEATHER_REVERSE_OFFLINE = 'true';
process.env.APP_RELEASES_OFFLINE = 'true';
process.env.PARTNER_OAUTH_ISSUER = `http://127.0.0.1:${process.env.PORT}`;

// Load configuration only after the test environment is set. Uploads and the
// SQLite database belong to this disposable fixture, never the developer's data.
const config = require('../backend/config');
// The isolated browser fixture never connects to a real SMTP provider.
config.smtp.user = 'fixture-sender@example.test';
config.smtp.pass = 'fixture-only';
const fixtureMailer = require('../backend/services/mailer');
for (const name of ['sendCampaignEmail', 'sendNotificationEmail', 'sendVerificationEmail', 'sendPlayTestInvitation']) fixtureMailer[name] = async () => {};
// Capture only synthetic registration mail inside this loopback-only test fixture.
const registrationLinks = new Map();
fixtureMailer.sendVerificationEmail = async (address, code, purpose, token) => {
    if (purpose === 'register' && /^factor-[a-z0-9-]+@example\.test$/.test(address)) registrationLinks.set(address, token);
};
// Only progress tests emulate the private object store. The real image route,
// authentication, validation and database receipt still run in this fixture.
const fixtureRequest = new (require('node:async_hooks').AsyncLocalStorage)();
const imageObjects = new Map();
const objectStorage = require('../backend/services/object-storage');
const realStorage = { ...objectStorage };
objectStorage.isConfigured = () => fixtureRequest.getStore() === true || realStorage.isConfigured();
objectStorage.putObject = async options => {
    if (fixtureRequest.getStore() !== true || !options.privateRead) return realStorage.putObject(options);
    const key = `private-fixture/${options.id}`;
    imageObjects.set(key, { buffer: options.buffer, mimeType: options.mimeType });
    return { key };
};
objectStorage.getObject = async key => imageObjects.get(key) || realStorage.getObject(key);
objectStorage.deleteObject = async key => imageObjects.delete(key) || realStorage.deleteObject(key);
const sourceRoot = config.projectRoot;
const fixtureRoot = path.join(dataDir, 'public');
fs.mkdirSync(path.join(fixtureRoot, 'dist'), { recursive: true });
fs.symlinkSync(process.env.E2E_FRONTEND_ARTIFACT || path.join(sourceRoot, 'dist/frontend'), path.join(fixtureRoot, 'dist/frontend'), process.platform === 'win32' ? 'junction' : 'dir');
for (const name of ['lib', 'models']) {
    if (fs.existsSync(path.join(sourceRoot, name))) fs.symlinkSync(path.join(sourceRoot, name), path.join(fixtureRoot, name), process.platform === 'win32' ? 'junction' : 'dir');
}
fs.mkdirSync(path.join(fixtureRoot, 'assets/uploads'), { recursive: true });
for (const entry of fs.readdirSync(path.join(sourceRoot, 'assets'), { withFileTypes: true })) {
    if (entry.name === 'uploads') continue;
    const source = path.join(sourceRoot, 'assets', entry.name), target = path.join(fixtureRoot, 'assets', entry.name);
    if (entry.isDirectory()) fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
    else if (entry.isFile()) fs.copyFileSync(source, target);
}
for (const name of ['favicon.ico', 'site.webmanifest', 'live2d-core.js']) if (fs.existsSync(path.join(sourceRoot, name))) fs.copyFileSync(path.join(sourceRoot, name), path.join(fixtureRoot, name));
config.projectRoot = fixtureRoot;
const { createApp } = require('../backend/app');
const db = require('../backend/db');

function seedE2EUser() {
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get('e2e-user');
    if (exists) return;
    db.prepare(`
        INSERT INTO users (id, username, email, password_hash, role)
        VALUES (?, ?, ?, ?, ?)
    `).run('e2e-user-001', 'e2e-user', 'e2e@example.test', bcrypt.hashSync('e2e-password', 10), 'user');
}

const app = createApp();
if (process.env.JINGYUE_DESIGN_PREVIEW === '1') {
    app.get('/design-system', (_req, res) => res.sendFile(path.join(fixtureRoot, 'dist/frontend/index.html')));
}
seedE2EUser();
// Each message journey has its own account quota. Sharing e2e-user across the
// whole suite (and retries) otherwise exhausts the real 12 writes / 10 minutes
// limiter. Keep the production limiter and exercise the real write endpoints.
for (const scenario of ['publish', 'replies', 'edit', 'terminal']) {
    const username = `main-message-${scenario}`;
    db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
        .run(username, username, `${username}@example.test`, bcrypt.hashSync('e2e-password', 4), 'user');
}
// Browser scenarios need independent identities: the drift quota is per user,
// and a full Chromium + mobile WebKit run must not consume a shared account.
for (const project of ['chromium', 'chromium-mobile', 'webkit-mobile']) {
    const recipient = 'site-inbox-' + project;
    db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)')
        .run(recipient, recipient, recipient + '@oauth.yachiyo.local', bcrypt.hashSync('e2e-password', 4));
    const badgeUser = 'badge-' + project;
    db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)')
        .run(badgeUser, badgeUser, badgeUser + '@example.test', bcrypt.hashSync('e2e-password', 4));
    for (const role of ['sender','reader','sync']) {
        const username = `chatroom-${role}-${project}`;
        db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)')
            .run(username, username, username+'@example.test', bcrypt.hashSync('e2e-password',4));
    }
    for (const scenario of ['keyboard', 'themes', 'film']) {
        for (const role of ['owner', 'reader']) {
            const username = `drift-${scenario}-${role}-${project}`;
            db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
                .run(username, username, `${username}@example.test`, bcrypt.hashSync('mem0-test-password', 4), 'user');
        }
    }
}
// A legacy manually marked invitation has no delivery receipt until explicitly sent.
db.prepare('INSERT INTO play_test_applications(id,email,status,consent_version,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run('play-invitation-legacy', 'legacy-invitation@example.test', 'invited', '2026-10-23', new Date().toISOString(), new Date().toISOString());
// Mail campaign tests exercise the persistent queue against the fixture sink.
{
    for (let i = 1; i <= 12; i++) {
        const id = `campaign-e2e-${String(i).padStart(2, '0')}`;
        db.prepare('INSERT INTO users(id,username,nickname,email,password_hash,role) VALUES(?,?,?,?,?,?)')
            .run(id, id, `月下旅人 ${i}`, `${id}@example.test`, 'fixture', 'user');
    }
    require('../backend/services/mail-campaigns').start();
}
// Stable login names with a server-selected article task on the current day.
// The disposable fixture exercises real rewards without a production test hook.
const articleTaskGrowth = require('../backend/services/user-growth');
for (const project of ['chromium', 'chromium-mobile', 'webkit-mobile']) {
    const password = bcrypt.hashSync('mem0-test-password',4);
    for (const scenario of ['zh','en','ja','retry','midnight']) {
        const name = `drift-daily-${scenario}-${project}`;
        let assigned = false;
        for (let index = 0; index < 100; index++) {
            const id = `${name}-${index}`;
            db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)').run(id,id,`${id}@example.test`,password);
            if (articleTaskGrowth.getState(id).today.tasks[2].key !== 'daily_drift_prompt') continue;
            db.prepare('UPDATE users SET username=? WHERE id=?').run(name,id);
            assigned = true;
            break;
        }
        if (!assigned) throw new Error('Could not seed bottle quest fixture');
    }
}
for (const name of ['article-task-like', 'article-task-bookmark']) {
    let assigned = false;
    const password = bcrypt.hashSync('article-task-password', 4);
    for (let i = 0; i < 100; i++) {
        const id = `${name}-${i}`;
        db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
            .run(id, id, `${id}@example.test`, password, 'user');
        if (articleTaskGrowth.getState(id).today.tasks[2].key !== 'daily_article_engage') continue;
        db.prepare('UPDATE users SET username=? WHERE id=?').run(name, id);
        assigned = true;
        break;
    }
    if (!assigned) throw new Error('Could not seed article task fixture');
}
db.prepare('INSERT INTO articles(id,title,content,author_id,status) VALUES(?,?,?,?,?)')
    .run(987601, '成长任务验收文章', '这是一篇用于验证点赞或收藏任务的公开文章。', 'e2e-user-001', 'published');
db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
    .run('upload-super-admin', 'upload-super-admin', 'upload-super-admin@example.test', bcrypt.hashSync('upload-super-password', 4), 'super_admin');
const partnerPort = Number(process.env.PORT) + 1;
const partnerCallback = `https://127.0.0.1:${partnerPort}/callback`;
require('../backend/services/partner-oauth').registerClient({
    id: 'e2e-partner', name: '第八千代测试应用', redirectUris: [partnerCallback], secret: 'e'.repeat(43)
});
for (const project of ['chromium', 'chromium-mobile', 'webkit-mobile']) {
    for (const kind of ['affection', 'affection-cap', 'affection-other']) {
        const owner = `${kind}-${project}`;
        db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
            .run(owner, owner, owner + '@example.test', bcrypt.hashSync('mem0-test-password', 4), 'user');
    }
    const id = `diary-cross-device-${project}`;
    db.prepare('INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,?,?)')
      .run(id, id, id + '@example.test', bcrypt.hashSync('mem0-test-password', 4), 'user');
    const chat = require('../backend/repositories/room-chat-repository');
    db.transaction(() => {
        for (let i = 0; i < 130; i++) chat.saveTurn(id, { turnId: `diary-${i}`, userMessage: i === 0 ? '手机早上说的早餐和旅行计划' : `跨设备交流第${i}轮`, assistantMessage: i === 129 ? '手机晚上的月亮和晚安' : `回复第${i}轮` });
    })();
}
for (const username of [...['plaza', 'article'].flatMap(location => ['chromium', 'webkit-mobile'].map(project => `translation-drafts-${location}-${project}`)), 'memory-414-chromium', 'memory-414-webkit-iphone11', 'mem0-browser', 'mem0-isolated', 'mem0-fallback-browser', 'turn-context-account', 'feedback-browser', 'reply-owner', 'reply-reader', 'reply-writer',
    'memory-source-local-desktop', 'memory-source-local-mobile', 'memory-source-cloud', 'memory-source-retry',
    'terminal-nickname-desktop', 'terminal-nickname-mobile', 'nickname-own-desktop', 'nickname-own-mobile']) {
    db.prepare('INSERT INTO users (id, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
      .run(username, username, username + '@example.test', bcrypt.hashSync('mem0-test-password', 4), 'user');
}
db.prepare('INSERT INTO admins (username, password_hash, role) VALUES (?, ?, ?)')
    .run('notify-staff', bcrypt.hashSync('notify-staff-password', 4), 'admin');
for (const username of ['notify-staff', 'notify-site-admin']) {
    db.prepare('INSERT INTO users (id, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
        .run(username, username, username + '@example.test', bcrypt.hashSync('notify-staff-password', 4), 'admin');
}
const designStories = process.env.JINGYUE_DESIGN_PREVIEW === '1'
    && process.env.JINGYUE_PREVIEW === 'true' && process.env.JINGYUE_PREVIEW_ENGLISH !== '1';
if (process.env.UI_PREVIEW_FIXTURES === 'true') {
    const article = require('./fixtures/editorial-article.cjs');
    db.prepare('UPDATE articles SET title = ?, content = ?, content_format = ?, cover_image = ?, read_time = ? WHERE id = ?')
        .run(article.title, article.content, article.content_format, article.cover_image, article.read_time, article.id);
}
if (process.env.UI_PREVIEW_FIXTURES === 'true' && !designStories) {
    const insertMessage = db.prepare('INSERT INTO messages (author, content, user_id, status) VALUES (?, ?, ?, ?)');
    for (const content of ['今天也给日常留一点月光。', '一起分享喜欢的作品，期待下一次相遇。', '浅色与深色主题都应该清楚易读。']) {
        insertMessage.run('月下旅人', content, 'e2e-user-001', 'approved');
    }
}
if (process.env.JINGYUE_PREVIEW === 'true') require('./fixtures/jingyue-preview.cjs')({ db, sourceRoot, fixtureRoot });
if (designStories) require('./fixtures/design-stories.cjs')(db);
// A separate origin exercises the real 303 redirect, without external DNS or
// Playwright route interception (which only sees the first URL in a redirect).
const partnerKey = path.join(dataDir, 'partner-key.pem');
const partnerCert = path.join(dataDir, 'partner-cert.pem');
require('node:child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-keyout', partnerKey, '-out', partnerCert], { stdio: 'ignore' });
const partnerServer = require('node:https').createServer({ key: fs.readFileSync(partnerKey), cert: fs.readFileSync(partnerCert) }, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<p>合作方回调测试页</p>');
}).listen(partnerPort, process.env.HOST);
const uploadConfirmations = new Map();
const serveRequest = process.env.JINGYUE_DESIGN_PREVIEW === '1' && process.env.JINGYUE_PREVIEW_ENGLISH === '1'
    ? require('./fixtures/design-preview-english.cjs')(app) : app;
// Playwright reuses API sockets between fixtures. The default 5s idle
// timeout can expire during a multi-page assertion just as a worker posts.
const server = require('node:http').createServer({ keepAliveTimeout: 65_000 }, (req, res) => {
    const fixtureUrl = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && fixtureUrl.pathname === '/__e2e/registration-link') {
        const email = fixtureUrl.searchParams.get('email');
        const token = registrationLinks.get(email);
        registrationLinks.delete(email);
        res.writeHead(token ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ token }));
        return;
    }
    // Each analytics run needs a fresh article, even on retries in a shared
    // test database. Backdate it so it never replaces the newest article.
    if (req.method === 'POST' && fixtureUrl.pathname === '/__e2e/report-article') {
        const title = '阅读统计验收 ' + require('node:crypto').randomUUID().slice(0, 8);
        const { lastInsertRowid: id } = db.prepare(
            'INSERT INTO articles(title,content,author_id,status,created_at) VALUES(?,?,?,?,?)'
        ).run(title, '用于核对阅读和回访。', 'e2e-user-001', 'published', '2000-01-01 00:00:00');
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ id, title }));
    }
    // Native XHR progress requires an actual request, not Playwright routing.
    // Let upload tests hold the server acknowledgement until assertions finish.
    if (req.method === 'POST' && ['/__e2e/upload-hold', '/__e2e/upload-release'].includes(fixtureUrl.pathname)) {
        const key = fixtureUrl.searchParams.get('key');
        if (fixtureUrl.pathname.endsWith('hold')) {
            let release;
            const pending = new Promise(resolve => { release = resolve; });
            uploadConfirmations.set(key, { pending, release });
        } else {
            uploadConfirmations.get(key)?.release();
            uploadConfirmations.delete(key);
        }
        res.writeHead(204); res.end(); return;
    }
    // A test-only response delay lets native XHR send its body before the API
    // acknowledgement. Other suites and all production servers stay unaffected.
    if (req.headers['x-upload-fixture-delay'] === '1800' && ['POST', 'PUT'].includes(req.method)
        && ['/api/assets', '/api/user/avatar', '/api/articles', '/api/room/chat/images'].includes(req.url.split('?')[0])) {
        const end = res.end.bind(res);
        const gate = uploadConfirmations.get(req.headers['x-upload-fixture-gate']);
        res.end = (...args) => {
            if (gate) gate.pending.then(() => end(...args));
            else setTimeout(() => end(...args), 1800);
            return res;
        };
    }
    fixtureRequest.run(req.headers['x-upload-fixture-delay'] === '1800' && req.url.split('?')[0] === '/api/room/chat/images', () => serveRequest(req, res));
}).listen(Number(process.env.PORT), process.env.HOST, () => {
    const address = server.address();
    console.log(`E2E server listening on http://${address.address}:${address.port}`);
});

require('../backend/services/community-live').attach(server);

function shutdown() {
    partnerServer.close();
    server.close(() => {
        db.close();
        fs.rmSync(dataDir, { recursive: true, force: true });
        process.exit(0);
    });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
