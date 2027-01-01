const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-seo-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: temp, DB_PATH: path.join(temp, 'seo.db'), REDIS_URL: '', ADMIN_PASSWORD: 'local-fixture-only', INDEXNOW_ENABLED: 'true', APP_RELEASES_OFFLINE: 'true' });
const config = require('../backend/config');
config.projectRoot = temp;
config.enableFrontendDist = true;
fs.mkdirSync(path.join(temp, 'dist/frontend'), { recursive: true });
fs.writeFileSync(path.join(temp, 'dist/frontend/index.html'), fs.readFileSync(path.join(__dirname, '../src/frontend/index.html'), 'utf8').replace('/main.js', '/assets/app-fixture.js'));
const { createApp } = require('../backend/app');
const app = createApp();
const db = require('../backend/db');
const indexnow = require('../backend/services/indexnow');
let server, base, articleId;
before(async () => {
    articleId = db.prepare("INSERT INTO articles(title,slug,content,excerpt,publish_date,status) VALUES (?,? ,?,'','2026-09-30','published')")
        .run('SEO <script> harmless title', 'seo-test', 'An actual public article about rendering. '.repeat(5)).lastInsertRowid;
    db.prepare("INSERT INTO articles(title,slug,content,publish_date,status) VALUES ('PRIVATE DRAFT','draft','PRIVATE BODY','2026-09-30','draft')").run();
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); fs.rmSync(temp, { recursive: true, force: true }); });
test('all visitors get the same readable public document, one canonical and the interactive app', async () => {
    for (const route of ['/', '/hub', '/stage', '/plaza', '/room', '/about', '/download', '/wiki', '/wiki/characters/yachiyo', '/pixel', '/gallery', '/game', '/game/gomoku', '/game/kaguya-run', '/friend-links', `/articles/${articleId}/seo-test`]) {
        let baseline;
        for (const ua of ['Mozilla/5.0', 'bingbot', 'OAI-SearchBot', 'ChatGPT-User']) {
            const response = await fetch(base + route, { headers: { 'User-Agent': ua } });
            const html = await response.text();
            assert.equal(response.status, 200, route);
            assert.match(html, /<h1[ >]/, route);
            assert.match(html, /data-seo-fallback/, route);
            assert.match(html, /app-fixture\.js/, route);
            assert.equal((html.match(/rel="canonical"/g) || []).length, 1, route);
            assert.equal((html.match(/type="application\/rss\+xml"/g) || []).length, 1, route);
            assert.match(html, /type="application\/rss\+xml"[^>]*href="https:\/\/yachiyo\.hk\/rss\.xml"/, route);
            assert.doesNotMatch(html, /PRIVATE BODY|PRIVATE DRAFT/);
            for (const schema of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(schema[1]));
            if (baseline) assert.equal(html, baseline, `${route} content must not depend on UA`);
            baseline = html;
        }
    }
});
test('legacy Reality bookmarks converge on About without indexing a second document', async () => {
    for (const path of ['/reality', '/reality/']) {
        const response = await fetch(base + path + '?from=wiki&lang=ja', { redirect: 'manual' });
        assert.equal(response.status, 301);
        assert.equal(response.headers.get('location'), '/about?from=wiki&lang=ja');
    }
    const about = await (await fetch(base + '/about')).text();
    assert.match(about, /rel="canonical" href="https:\/\/yachiyo\.hk\/about"/);
    assert.match(about, /MmzMing\/my-blog/);
    assert.match(about, /mem0ai\/mem0/);
    const sitemap = await (await fetch(base + '/sitemap.xml')).text();
    assert.equal(sitemap.split('<loc>https://yachiyo.hk/about</loc>').length - 1, 1);
    assert.doesNotMatch(sitemap + about, /\/reality/);
    assert.equal(indexnow.urlFor('yachiyo.hk', '/about'), 'https://yachiyo.hk/about');
    assert.throws(() => indexnow.urlFor('yachiyo.hk', '/reality'));
});

test('short article shares redirect to the existing canonical, including renamed slugs, without indexing duplicates', async () => {
    const slug = '语音合成一键包分享测试';
    db.prepare('UPDATE articles SET slug=? WHERE id=?').run(slug, articleId);
    try {
        const canonicalPath = `/articles/${articleId}/${encodeURIComponent(slug)}`;
        for (const route of [`/articles/${articleId}`, `/articles/${articleId}/seo-test`]) {
            const redirect = await fetch(base + route, { redirect: 'manual' });
            assert.equal(redirect.status, 301);
            assert.equal(redirect.headers.get('location'), canonicalPath);
            const document = await fetch(base + route);
            assert.equal(document.status, 200);
            const html = await document.text();
            assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
            assert.ok(html.includes(`<link rel="canonical" href="https://yachiyo.hk${canonicalPath}">`));
            assert.ok(html.includes(`property="og:url" content="https://yachiyo.hk${canonicalPath}"`));
            assert.match(html, /actual public article about rendering/);
        }
        const sitemap = await (await fetch(base + '/sitemap.xml')).text();
        assert.ok(sitemap.includes(`<loc>https://yachiyo.hk${canonicalPath}</loc>`));
        assert.ok(!sitemap.includes(`<loc>https://yachiyo.hk/articles/${articleId}</loc>`));
        assert.equal((await fetch(base + '/articles/9999999', { redirect: 'manual' })).status, 404);
        const draft = db.prepare("SELECT id FROM articles WHERE slug='draft'").get();
        assert.equal((await fetch(base + `/articles/${draft.id}`, { redirect: 'manual' })).status, 404);
    } finally {
        db.prepare("UPDATE articles SET slug='seo-test' WHERE id=?").run(articleId);
    }
});
test('native app downloads are public, usable without JavaScript and go directly to official distribution assets', async () => {
    const snapshot = require('../shared/native-app-release.json');
    const html = await (await fetch(base + '/download')).text();
    const downloads = [...html.matchAll(/href="(https:\/\/downloads\.yachiyo\.hk\/releases\/[^\"]+)"/g)].map(match => match[1]);
    for (const suffix of ['windows-x64-setup.exe', 'macos-universal.dmg', 'android-arm64-v8a.apk', 'linux-x64.deb', 'ios-arm64-unsigned.ipa', 'ohos-arm64-unsigned.hap', 'OHOS-INSTALL.md', 'OHOS-SHA256SUMS.txt', 'SHA256SUMS.txt']) {
        const asset = snapshot.assets.find(asset => asset.name.endsWith(suffix));
        assert.ok(downloads.includes(asset.browser_download_url), suffix);
    }
    assert.match(html, /未签名|自行签名|需自签/);
    assert.match(html, /官方下载服务器/);
    assert.doesNotMatch(html, /直接从 GitHub 下载|直接由 GitHub 提供/);
    assert.doesNotMatch(html, /href="[^\"]*\/(?:api|cdn)\/(?:download|installer)/);
    assert.match(await (await fetch(base + '/sitemap.xml')).text(), /<loc>https:\/\/yachiyo.hk\/download<\/loc>/);
});
test('private pages stay noindex and missing public detail pages return 404', async () => {
    for (const route of ['/user-center', '/terminal', '/room/settings', '/attachments', '/login', '/gallery/manage', '/drift', '/editor', '/chatroom', '/payments']) {
        const response = await fetch(base + route);
        assert.match(response.headers.get('x-robots-tag'), /noindex/, route);
        assert.match(await response.text(), /name="robots" content="noindex,follow"/);
    }
    for (const route of ['/article', '/wiki/characters/not-real', '/wiki/terms/not-real', '/pixel?art=9999999', '/articles/9999999/absent', '/unknown-page']) assert.equal((await fetch(base + route)).status, 404, route);
});
test('stage pagination exposes older articles with page-specific canonical and filters do not index', async () => {
    const html = await (await fetch(base + '/stage?page=2&from=tracking')).text();
    assert.match(html, /canonical" href="https:\/\/yachiyo.hk\/stage\?page=2"/);
    const response = await fetch(base + '/stage?q=public');
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
});
test('topic landings retain their existing standalone view and public authors expose no private fields', async () => {
    const topic = await (await fetch(base + '/topics/chou-kaguya-hime')).text();
    assert.match(topic, /<h1/);
    assert.doesNotMatch(topic, /app-fixture\.js/);
    const username = '创作者';
    db.prepare("INSERT INTO users(id,username,nickname,email,password_hash,bio) VALUES ('seo-author',?, '公开昵称','private-seo@example.test','never-output-hash','公开简介')").run(username);
    const response = await fetch(base + '/users/' + encodeURIComponent(username));
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /公开昵称/);
    assert.match(html, /公开简介/);
    assert.doesNotMatch(html, /private-seo@example|never-output-hash/);
    assert.equal((await fetch(base + '/users/nonexistent-seo-author')).status, 404);
});
test('sitemaps contain only public metadata and never invent daily static modifications', async () => {
    const html = await (await fetch(base + '/sitemap.xml')).text();
    assert.doesNotMatch(html, /draft|PRIVATE/);
    const home = html.match(/<url>\s*<loc>https:\/\/yachiyo.hk\/<\/loc>([\s\S]*?)<\/url>/)[1];
    assert.doesNotMatch(home, /lastmod/);
    const images = await (await fetch(base + '/sitemap-images.xml')).text();
    assert.doesNotMatch(images, /image:title|image:caption/);
});
test('IndexNow verifies ownership without exposing keys in HTML, and forbids arbitrary or private URLs', async () => {
    const key = indexnow.verificationKey();
    const response = await fetch(base + `/indexnow-${key}.txt`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), key);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    for (const route of ['/room/settings', '//attacker.test/', '/api/room/memory', '/articles/1/x?token=secret', '/pixel?art=1&private=yes']) assert.throws(() => indexnow.urlFor('yachiyo.hk', route));
    assert.throws(() => indexnow.urlFor('attacker.test', '/stage'));
    assert.equal(indexnow.urlFor('tsukuyomi-space.com', '/articles/247/中文标题'), 'https://tsukuyomi-space.com/articles/247');
});
test('IndexNow queues only committed publications, coalesces changes, retries and survives lost responses', async () => {
    db.prepare('DELETE FROM seo_indexnow_outbox').run();
    assert.throws(() => db.transaction(() => { db.prepare("UPDATE articles SET title='ROLLED BACK' WHERE id=?").run(articleId); throw new Error('rollback'); })());
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM seo_indexnow_outbox').get().n, 0);
    db.prepare("UPDATE articles SET title='changed' WHERE id=?").run(articleId);
    db.prepare("UPDATE articles SET title='changed again' WHERE id=?").run(articleId);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM seo_indexnow_outbox WHERE path LIKE ?').get(`/articles/${articleId}/%`).n, 2);
    db.prepare('UPDATE seo_indexnow_outbox SET available_at=0').run();
    let submissions = [];
    await indexnow.drain({ now: Date.now(), transport: async (url, opts) => { submissions.push(JSON.parse(opts.body)); throw new Error('response lost'); } });
    assert.equal(submissions.length, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM seo_indexnow_outbox WHERE status='pending' AND attempts=1").get().n, 6);
    db.prepare('UPDATE seo_indexnow_outbox SET available_at=0').run();
    await indexnow.drain({ transport: async () => new Response('', { status: 202 }) });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM seo_indexnow_outbox WHERE status='done' AND attempts=2").get().n, 6);
    db.prepare("UPDATE articles SET title='new revision' WHERE id=?").run(articleId);
    db.prepare('UPDATE seo_indexnow_outbox SET available_at=0').run();
    await indexnow.drain({ transport: async () => { db.prepare("UPDATE articles SET title=title||'x' WHERE id=?").run(articleId); return new Response('', { status: 200 }); } });
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM seo_indexnow_outbox WHERE status='pending'").get().n > 0, 'new edits must not be acknowledged by old requests');
    db.prepare("UPDATE seo_indexnow_outbox SET status='running',available_at=0").run();
    await indexnow.drain({ transport: async () => new Response('', { status: 403 }) });
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM seo_indexnow_outbox WHERE status='failed'").get().n > 0);
});

test('direct wiki metadata and breadcrumbs use the editorial page, independently of compatibility UI', async () => {
    const html = await (await fetch(base + '/wiki/characters/yachiyo')).text();
    const { search } = require('../backend/seo/wiki-documents.json')['character/yachiyo'];
    assert.ok(html.includes(`<title>${search.title} | 月读空间</title>`));
    assert.ok(html.includes(`name="description" content="${search.description}"`));
    const { parseDocument, DomUtils } = require('htmlparser2');
    const tree = parseDocument(html);
    const fallback = DomUtils.findOne(el => 'data-seo-fallback' in el.attribs, tree.children);
    assert.ok(fallback);
    assert.equal(DomUtils.textContent(DomUtils.findOne(el => el.name === 'h1', [fallback])), '月见八千代');
    assert.ok(DomUtils.findOne(el => el.name === 'h2' && DomUtils.textContent(el) === '资料来源', [fallback]));
    for (const element of DomUtils.findAll(el => el.name === 'noscript', [fallback])) {
        assert.equal(DomUtils.textContent(element).trim(), '');
        assert.ok(element.children.every(child => ['img', 'picture'].includes(child.name)));
    }
    const heading = DomUtils.findOne(el => el.name === 'h1', [fallback]);
    for (let parent = heading.parent; parent; parent = parent.parent) assert.notEqual(parent.name, 'noscript');
    const schema = JSON.parse(html.match(/<script[^>]+data-seo-json="breadcrumb">([^<]+)<\/script>/)[1]);
    assert.equal(schema.itemListElement.at(-1).name, search.title);
    for (const route of ['/apply', '/growth', '/chatroom']) {
        const res = await fetch(base + route);
        assert.match(res.headers.get('x-robots-tag'), /noindex/);
        const shell = await res.text();
        assert.ok(shell.includes(`rel="canonical" href="https://yachiyo.hk${route}"`));
        assert.match(shell, /name="robots" content="noindex,follow"/);
    }
});

test('placeholder articles stay readable and eligibility follows edits across HTML, detail API and both sitemaps', async () => {
    const id = db.prepare("INSERT INTO articles(title,slug,content,category,publish_date,status) VALUES ('1','test-placeholder','1','任务','2026-11-20','published')").run().lastInsertRowid;
    const route = `/articles/${id}/test-placeholder`;
    async function check(excluded) {
        const res = await fetch(base + route);
        assert.equal(res.status, 200);
        assert.equal(Boolean(res.headers.get('x-robots-tag')?.includes('noindex')), excluded);
        const html = await res.text();
        const api = await (await fetch(base + '/api/articles/' + id)).json();
        assert.equal(api.data.search.noindex, excluded);
        assert.ok(html.includes(`name="robots" content="${excluded ? 'noindex' : 'index'},follow"`));
        assert.ok(html.includes(`name="description" content="${api.data.search.description}"`));
        const sitemap = await (await fetch(base + '/sitemap.xml')).text();
        assert.equal(sitemap.includes(route + '</loc>'), !excluded);
        const images = await (await fetch(base + '/sitemap-images.xml')).text();
        assert.equal(images.includes(route + '</loc>'), Boolean(api.data.cover_image && !excluded));
    }
    try {
        await check(true);
        db.prepare("UPDATE articles SET cover_image='/assets/icons/icon-512.png' WHERE id=?").run(id);
        await check(false);
        db.prepare("UPDATE articles SET cover_image=NULL, content='![作品](/assets/icons/icon-512.png)' WHERE id=?").run(id);
        await check(false);
        db.prepare("UPDATE articles SET title='冬夜', content='一轮月照着未归的人。' WHERE id=?").run(id);
        await check(false);
        db.prepare("UPDATE articles SET title='签到', content='签到' WHERE id=?").run(id);
        await check(true);
    } finally {
        db.prepare('DELETE FROM articles WHERE id=?').run(id);
    }
});

test('article structure and source-backed metadata are available before the app starts', async () => {
    const { composePage } = require('../backend/seo/compose-page');
    const { renderArticleHtml } = require('../backend/seo/render-article');
    const { renderMarkdown } = require('../shared/markdown.cjs');
    const draft = { title: '潮声', author_username: '作者甲', publish_date: '2026-11-30', id: 200, slug: 'tide',
        content_format: 'html', content: '<p>听潮记录</p><img src="/shore.jpg" title="退潮后的海岸"><img src="/line.png" alt=""><audio controls src="/tide.mp3"></audio>' };
    const html = composePage('<html><head></head><body><div id="app"></div></body></html>', renderArticleHtml(draft));
    assert.match(html, /作者甲于 2026-11-30/);
    assert.match(html, /<p>听潮记录<\/p>/);
    assert.match(html, /alt="退潮后的海岸"/);
    assert.match(html, /line\.png" alt=""/);
    assert.match(html, /<noscript><img [^>]*src="\/shore\.jpg"[^>]*><\/noscript>/);
    assert.match(html, /<noscript><audio [^>]+><\/audio><\/noscript>/);
    assert.match(renderMarkdown('# 盐田\n\n## 潮汐'), /<h2>盐田<\/h2>[\s\S]*<h3>潮汐<\/h3>/);
    assert.match(renderMarkdown('## 海岸'), /<h2>海岸<\/h2>/);
});

test('topic collections recommend matching articles and keep unrelated category peers out', async () => {
    for (const [slug,title] of [['good-test','八千代的语音合成笔记'],['unrelated-test','周末数学作业']]) {
        db.prepare("INSERT INTO articles(title,slug,content,category,publish_date,status) VALUES (?,?,'公开笔记','技术','2026-12-01','published')").run(title,slug);
    }
    const text = await (await fetch(base + '/topics/ai-character-room')).text();
    assert.match(text, /八千代的语音合成笔记/);
    assert.doesNotMatch(text, /周末数学作业/);
});

test('the published reading guide only links stable public documents on each site', async () => {
    const { publicGuide } = require('../shared/public-guide.cjs');
    const response = await fetch(base + '/llms.txt', { headers: { 'X-Forwarded-Host': 'untrusted.invalid' } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/plain; charset=utf-8/i);
    assert.equal(await response.text(), publicGuide('zh'));
    const sitemap = await (await fetch(base + '/sitemap.xml')).text();
    for (const [lang, host] of [['en', 'tsukuyomi-space.com'], ['zh', 'yachiyo.hk']]) {
        const guide = publicGuide(lang);
        assert.match(guide, /Cosmic Princess Kaguya!/);
        assert.doesNotMatch(guide, /untrusted|PRIVATE|\/drift|\/api\/|\/login|\/room\/|\/chatroom|\/admin|\/editor|\/payments|\/user-center/);
        const pages = [...guide.matchAll(/^- \[.+?\]\((https:\/\/[^)]+)\)/gm)].map(match => new URL(match[1]));
        const paths = new Set(pages.map(url => url.pathname));
        assert.equal(pages.length, 19);
        assert.equal(paths.has('/reality'), false);
        assert.equal(paths.size, pages.length);
        for (const path of ['/pages', '/about', '/picks']) assert.ok(paths.has(path), path);
        for (const path of ['/mine', '/online']) assert.equal(paths.has(path), false, path);
        for (const url of pages) {
            assert.equal(url.host, host);
            if (url.pathname.endsWith('.xml')) continue;
            assert.ok(sitemap.includes('<loc>https://yachiyo.hk' + url.pathname + '</loc>'), url.pathname);
            if (lang === 'zh') {
                const html = await (await fetch(base + url.pathname)).text();
                assert.match(html, /<h1[ >]/, url.pathname);
                assert.doesNotMatch(html, /name="robots" content="noindex/i);
                assert.ok(html.includes('hreflang="en" href="https://tsukuyomi-space.com' + url.pathname + '"'), url.pathname);
            }
        }
    }
});

test('gallery documents preload only listed responsive previews and read storage configuration once', async t => {
    const storage = require('../backend/services/object-storage');
    const options = {ossProvider:'aliyun',ossBucket:'example',ossEndpoint:'https://oss-cn-hongkong.aliyuncs.com',
        ossAccessKeyId:'fixture',ossAccessKeySecret:'never-print-the-secret',ossPublicBaseUrl:'https://static.example.test'};
    const read = t.mock.method(storage, 'getSettings', () => options);
    const add = db.prepare(`INSERT INTO article_assets(id,asset_type,mime_type,url,storage_key,metadata)
        VALUES(?, 'gallery-image', 'image/png', ?, ?, ?)`);
    t.after(() => db.prepare("DELETE FROM article_assets WHERE id LIKE 'preload-%'").run());
    for (const suffix of ['1','2','3','hidden','private']) {
        const key = 'preload-' + suffix;
        add.run(key,'/' + key + '.png',key + '.png',JSON.stringify({ collection:'gallery',storage:'oss',
            visibility:suffix === 'private' ? 'private' : 'public',galleryListing:suffix === 'hidden' ? 'hidden' : 'listed' }));
    }
    const response = await fetch(base + '/gallery');
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(read.mock.callCount(), 1);
    assert.doesNotMatch(html,/preload-(hidden|private)|never-print-the-secret/);
    const hints = html.match(/<link [^>]*data-gallery-preview[^>]*>/g) || [];
    assert.equal(hints.length,2);
    const {artworkSources} = await import('../src/frontend/utils/imagePreview.mjs');
    const {data} = await (await fetch(base+'/api/assets/gallery?limit=12')).json();
    for (const [i, link] of hints.entries()) {
        assert.match(link,/rel="preload" as="image"/);
        assert.ok(link.includes('imagesizes="' + require('../shared/gallery-layout.json').spacious + '"'));
        assert.equal(link.match(/imagesrcset="([^"]+)"/)[1].replaceAll('&amp;', '&'), artworkSources(data.assets[i]).srcset);
        assert.equal(link.includes('fetchpriority="high"'), i === 0);
    }
    for (const [url,headers] of [['/gallery?image=preload-1',{}],['/gallery',{'Save-Data':'on'}]]) {
        const page = await (await fetch(base+url,{headers})).text();
        assert.doesNotMatch(page,/data-gallery-preview/);
    }
});
