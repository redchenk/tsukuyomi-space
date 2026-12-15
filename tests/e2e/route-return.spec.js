const { test, expect } = require('../e2e-fixtures.cjs');
const { renderPixelArtworkPng } = require('../../backend/services/pixel-art-image');

const listing = /\/api\/(?:live\/[^/]+\/)?articles\?/;
const hubPreview = /\/api\/(?:live\/[^/]+\/)?hub-preview(?:\?|$)/;
const article = { id: 3, title: '返回导航验收文章', slug: 'moon', author_id: 'e2e-user-001', author_username: 'e2e-user',
    category: '其他', content_format: 'markdown', published_at: '2026-10-08T00:00:00Z',
    content: '## 阅读正文\n\n' + '保留滚动位置和筛选条件。\n\n'.repeat(50) };
async function content(page) {
    const calls = { hub: 0, lists: [] };
    await page.route(hubPreview, route => {
        calls.hub++;
        return route.fulfill({ json: { success: true, data: { article, messages: [], stats: { articles: 18, users: 20 } } } });
    });
    await page.route(listing, route => {
        const params = new URL(route.request().url()).searchParams;
        calls.lists.push(params.get('page'));
        return route.fulfill({ json: { success: true, data: Array.from({ length: 6 }, (_, i) => ({ ...article, id: 3 + i, title: article.title + i })),
            pagination: { page: Number(params.get('page')), limit: 6, total: 18, totalPages: 3 } } });
    });
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/live\//, route => route.fulfill({ json: { success: true, data: article } }));
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/messages/, route => route.fulfill({ json: { success: true, data: [] } }));
    await page.addInitScript(() => { window.__documentStamp = Math.random(); });
    return calls;
}
async function settle(page) {
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.querySelector('.route-view-frame')?.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})) || []);
    });
}
async function navigate(page, path) {
    // Exercise the production delegated-link handler, rather than fake popstate.
    await page.evaluate(path => {
        const anchor = document.createElement('a'); anchor.href = path;
        document.querySelector('.route-stage').append(anchor); anchor.click(); anchor.remove();
    }, path);
    const target = new URL(path, page.url());
    await expect(page).toHaveURL(target.href);
    const key = ['/stage', '/plaza', '/wiki'].includes(target.pathname) ? target.pathname : target.pathname + target.search;
    await expect(page.locator('.route-view-frame')).toHaveAttribute('data-route-key', key);
}

test('list return and Hub return reuse pages, restore scroll and retain forward history', async ({ page }) => {
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const calls = await content(page);
    await page.goto('/hub');
    await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
    await expect.poll(() => calls.hub).toBe(1);
    await settle(page);
    const hubState = await page.evaluate(() => {
        window.__hubNode = document.querySelector('.hub');
        scrollTo({ top: 320, behavior: 'instant' });
        return { position: history.state.position, stamp: window.__documentStamp, y: scrollY };
    });
    await navigate(page, '/stage?sort=latest&page=2');
    await expect(page.locator('.journal-title')).toHaveCount(6);
    await expect(page.locator('.stage-page')).toHaveAttribute('aria-busy', 'false');
    await settle(page);
    const stageState = await page.evaluate(() => {
        window.__stageNode = document.querySelector('.stage-page');
        scrollTo({ top: 360, behavior: 'instant' });
        return { position: history.state.position, y: scrollY };
    });
    const listCount = calls.lists.length;
    // Programmatic click avoids moving the list to the first card before leaving.
    await page.locator('.journal-title').first().evaluate(anchor => anchor.click());
    await expect(page.locator('.article-reader h1')).toHaveText(article.title);
    await page.locator('.article-back').click();
    await expect(page).toHaveURL(/\/stage\?sort=latest&page=2$/);
    await expect.poll(() => page.evaluate(() => document.querySelector('.stage-page') === window.__stageNode)).toBe(true);
    await expect.poll(() => page.evaluate(() => history.state.position)).toBe(stageState.position);
    await expect.poll(() => page.evaluate(y => Math.abs(scrollY - y), stageState.y)).toBeLessThan(3);
    expect(calls.lists.length).toBe(listCount);
    await page.locator('.site-brand').evaluate(anchor => anchor.click());
    await expect(page).toHaveURL(/\/hub$/);
    await expect.poll(() => page.evaluate(() => document.querySelector('.hub') === window.__hubNode)).toBe(true);
    await expect.poll(() => page.evaluate(() => history.state.position)).toBe(hubState.position);
    await expect.poll(() => page.evaluate(y => Math.abs(scrollY - y), hubState.y)).toBeLessThan(3);
    expect(calls.hub).toBe(1);
    expect(await page.evaluate(() => window.__documentStamp)).toBe(hubState.stamp);
    await page.goForward();
    await expect(page).toHaveURL(/\/stage\?sort=latest&page=2$/);
    await expect.poll(() => page.evaluate(() => document.querySelector('.stage-page') === window.__stageNode)).toBe(true);
    await page.goForward();
    await expect(page.locator('.article-reader h1')).toHaveText(article.title);
    await page.goBack();
    await expect(page).toHaveURL(/\/stage\?sort=latest&page=2$/);
    expect(errors).toEqual([]);
});

test('stale cached Hub remains readable while refreshing and on refresh failure', async ({ page }) => {
    await content(page);
    await page.goto('/hub');
    await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.discovery-item').first()).toBeVisible();
    await page.evaluate(() => { window.__hubNode = document.querySelector('.hub'); });
    await navigate(page, '/stage');
    await expect(page.locator('.journal-title')).toHaveCount(6);
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 35000; });
    let refreshed = false, release;
    const waiting = new Promise(resolve => { release = resolve; });
    await page.route(hubPreview, async route => {
        refreshed = true; await waiting;
        await route.fulfill({ status: 503, json: { success: false } }).catch(() => {});
    });
    try {
        await page.locator('.site-brand').evaluate(anchor => anchor.click());
        await expect.poll(() => refreshed).toBe(true);
        await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('.discovery-item').first()).toBeVisible();
        expect(await page.evaluate(() => document.querySelector('.hub') === window.__hubNode)).toBe(true);
    } finally { release(); }
    await expect(page.locator('.home-error')).toHaveCount(0);
    await expect(page.locator('.discovery-item').first()).toBeVisible();
});

test('Hub previews the latest pixel artwork and refreshes new and edited works on workshop return', async ({ page }, testInfo) => {
    const calls = await content(page);
    let pixel = { id: 501, title: '最新像素画', width: 4, height: 2, background_color: '#112233',
        palette: ['#ff0000', '#00ff00'], pixels: Array(8).fill(0), updated_at: '2026-11-13 01:00:00' };
    await page.route(hubPreview, route => {
        calls.hub++;
        return route.fulfill({ json: { success: true, data: { article, pixel, messages: [] } } });
    });
    await page.route(/\/api\/pixel-art\/\d+\/image\.png\?v=/, route => route.fulfill({
        contentType: 'image/png', body: renderPixelArtworkPng(pixel)
    }));
    // Keep the cache clock fixed so return refreshes cannot rely on the 30s TTL.
    await page.addInitScript(() => { const now = Date.now(); Date.now = () => now; });
    await page.goto('/hub');
    await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    const card = page.locator('.discovery-item[href="/pixel"]'), image = card.locator('img');
    await card.scrollIntoViewIfNeeded();
    await expect(image).toHaveAttribute('src', '/api/pixel-art/501/image.png?v=2026-11-13%2001%3A00%3A00');
    await expect(image).toHaveAttribute('alt', '最新像素画');
    await expect(image).toHaveCSS('object-fit', 'contain');
    await expect(image).toHaveCSS('image-rendering', 'pixelated');
    const firstPixel = () => image.evaluate(img => {
        if (!img.complete || !img.naturalWidth) return null;
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
        return [...ctx.getImageData(0, 0, 1, 1).data];
    });
    await expect.poll(firstPixel).toEqual([255, 0, 0, 255]);
    await navigate(page, '/pixel');
    pixel = { ...pixel, id: 502, title: '刚发布的像素画', pixels: Array(8).fill(1), updated_at: '2026-11-13 01:00:01' };
    await page.locator('.site-brand').evaluate(anchor => anchor.click());
    await expect(image).toHaveAttribute('src', '/api/pixel-art/502/image.png?v=2026-11-13%2001%3A00%3A01');
    await expect(image).toHaveAttribute('alt', '刚发布的像素画');
    await card.scrollIntoViewIfNeeded();
    await expect.poll(firstPixel).toEqual([0, 255, 0, 255]);
    await navigate(page, '/pixel');
    pixel = { ...pixel, pixels: Array(8).fill(0), updated_at: '2026-11-13 01:00:02' };
    await page.locator('.site-brand').evaluate(anchor => anchor.click());
    await expect(image).toHaveAttribute('src', '/api/pixel-art/502/image.png?v=2026-11-13%2001%3A00%3A02');
    await card.scrollIntoViewIfNeeded();
    await expect.poll(firstPixel).toEqual([255, 0, 0, 255]);
    expect(calls.hub).toBe(3);
    await card.screenshot({ path: `output/hub-pixel/${testInfo.project.name}.png` });
});

test('Hub keeps the seasonal pixel cover when no shared artwork exists', async ({ page }) => {
    await content(page);
    await page.goto('/hub');
    await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
    const image = page.locator('.discovery-item[href="/pixel"] img');
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(image).toHaveAttribute('src', /\/assets\/sakura-station-[^/]+\.webp$/);
    await expect(image).not.toHaveClass(/pixel-preview/);
});

test('Plaza drafts survive a public page return and are discarded after logout', async ({ page }) => {
    await content(page);
    await page.goto('/login');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await page.locator('#loginAccount').fill('e2e-user');
    await page.locator('#loginPassword').fill('e2e-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(/\/hub$/);
    await navigate(page, '/plaza');
    const draft = page.locator('#plaza-message-input');
    const openComposer = async () => {
        const trigger = page.locator('.plaza-compose-trigger');
        if (await trigger.isVisible()) await trigger.click();
    };
    await openComposer();
    await draft.fill('未发布的草稿');
    await settle(page);
    await expect(draft).toBeFocused();
    await expect(page.locator('.plaza-composer-top .plaza-char-count')).toHaveText('6 / 300');
    await navigate(page, '/gallery');
    await expect(page.locator('.gallery-page')).toHaveAttribute('aria-busy', 'false');
    await page.goBack();
    await expect(page).toHaveURL(/\/plaza$/);
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    await openComposer();
    await expect(draft).toHaveValue('未发布的草稿');
    const sheet = page.getByRole('dialog', { name: '今天有什么想分享的？' });
    if (await sheet.isVisible()) await sheet.locator('[data-modal-close]').click();
    await page.getByRole('button', { name: '账号菜单', exact: true }).click();
    await page.locator('#site-navigation').getByRole('button', { name: '退出', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/plaza$/);
    await expect(page.locator('.plaza-composer-locked')).toBeVisible();
    await expect(draft).toHaveCount(0);
    await navigate(page, '/login?redirect=%2Fplaza');
    await page.locator('#loginAccount').fill('e2e-user');
    await page.locator('#loginPassword').fill('e2e-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(/\/plaza$/);
    await openComposer();
    await expect(draft).toHaveValue('');
});

test('direct article return stays inside the site and immersive pages are released', async ({ page }) => {
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await content(page);
    await page.goto('/articles/3/moon');
    await expect(page.locator('.article-reader h1')).toHaveText(article.title);
    await page.locator('.article-back').click();
    await expect(page).toHaveURL(/\/stage$/);
    await expect(page.locator('.journal-title')).toHaveCount(6);
    await navigate(page, '/room');
    await expect(page.locator('#chatInput')).toBeVisible();
    await page.locator('#chatInput').fill('不会留在公共页面缓存里的房间草稿');
    await page.locator('.room-home-link').evaluate(anchor => anchor.click());
    await expect(page).toHaveURL(/\/hub$/);
    await expect(page.locator('#chatInput')).toHaveCount(0);
    await expect(page.locator('.room-page canvas')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#chatInput')).toBeVisible();
    await expect(page.locator('#chatInput')).toHaveValue('');
    expect(errors).toEqual([]);
});


test('cached Stage filters stay visible during a slow or failed refresh', async ({ page }) => {
    const calls = await content(page);
    await page.goto('/stage?q=moon&sort=daily&page=2');
    await expect(page.locator('.journal-title')).toHaveCount(6);
    await page.evaluate(() => { window.__stageNode = document.querySelector('.stage-page'); });
    await page.locator('.journal-title').first().evaluate(anchor => anchor.click());
    await expect(page.locator('.article-reader h1')).toHaveText(article.title);
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 35000; });
    let started = false, release;
    const waiting = new Promise(resolve => { release = resolve; });
    await page.route(listing, async route => {
        started = true; await waiting;
        await route.fulfill({ status: 503, json: { success: false } }).catch(() => {});
    });
    try {
        await page.locator('.article-back').click();
        await expect.poll(() => started).toBe(true);
        await expect(page.locator('.journal-title')).toHaveCount(6);
        await expect(page.locator('.stage-page')).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('.journal-search input')).toHaveValue('moon');
        await expect(page).toHaveURL(/[?&]sort=daily(?:&|$)/);
        if (page.viewportSize().width <= 860) {
            await expect(page.getByRole('button', { name: '文章排序' })).toContainText('每日推荐');
            await expect(page.locator('.journal-tools select')).toHaveCount(0);
        } else {
            await expect(page.getByRole('combobox', { name: '文章排序' })).toHaveValue('daily');
        }
        expect(await page.evaluate(() => document.querySelector('.stage-page') === window.__stageNode)).toBe(true);
    } finally { release(); }
    await expect(page.locator('.journal-error')).toHaveCount(0);
    await expect(page.locator('.journal-title')).toHaveCount(6);
    expect(calls.lists.length).toBe(1);
});

test('a cached Gallery retains filters and cannot open a delayed image modal on another page', async ({ page }) => {
    await content(page);
    let lists = 0;
    const asset = { id: 'fixture-image', metadata: { title: '月光' }, preview_url: '/assets/sakura/nav-gallery.webp' };
    await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route => {
        lists++; return route.fulfill({ json: { success: true, data: { assets: [asset], pagination: { page: 1, total: 1, totalPages: 1 } } } });
    });
    await page.goto('/gallery');
    await expect(page.locator('.gallery-thumb')).toHaveCount(1);
    await page.evaluate(() => { window.__galleryNode = document.querySelector('.gallery-page'); });
    await page.locator('.gallery-thumb').click();
    await expect(page.locator('.gallery-viewer')).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
    // A normal button cannot be clicked behind a modal; delegated navigation can
    // still occur from notification/keyboard shortcuts.
    await navigate(page, '/stage');
    await expect(page.locator('.journal-title')).toHaveCount(6);
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    await page.goBack();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect.poll(() => page.evaluate(() => document.querySelector('.gallery-page') === window.__galleryNode)).toBe(true);
    await expect(page.locator('.gallery-viewer')).toHaveCount(0);
    expect(lists).toBe(1);
    let requested = false, release;
    const waiting = new Promise(resolve => { release = resolve; });
    await page.route(/\/api\/assets\/gallery\/delayed-image(?:\?.*)?$/, async route => {
        requested = true; await waiting;
        await route.fulfill({ json: { success: true, data: { ...asset, id: 'delayed-image' } } }).catch(() => {});
    });
    await navigate(page, '/gallery?image=delayed-image');
    await expect.poll(() => requested).toBe(true);
    await navigate(page, '/stage');
    try {
        release();
        await expect(page.locator('.journal-title')).toHaveCount(6);
        await expect(page.locator('.gallery-viewer')).toHaveCount(0);
        await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    } finally { release(); }
});


test('public page instance storage stays bounded across many Gallery URLs', async ({ page }) => {
    await content(page);
    await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route => route.fulfill({ json: {
        success: true, data: { assets: [], pagination: { page: 1, total: 0, totalPages: 1 } }
    } }));
    await page.goto('/gallery?visit=0');
    await expect(page.locator('.gallery-page')).toHaveAttribute('aria-busy', 'false');
    await page.evaluate(() => { window.__firstGallery = document.querySelector('.gallery-page'); });
    for (let index = 1; index <= 5; index++) {
        await navigate(page, '/gallery?visit=' + index);
        await expect(page.locator('.gallery-page')).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('.route-view-frame')).toHaveCount(1);
    }
    await page.goBack();
    await expect(page).toHaveURL(/visit=4$/);
    await navigate(page, '/gallery?visit=0');
    await expect(page.locator('.gallery-page')).toHaveAttribute('aria-busy', 'false');
    expect(await page.evaluate(() => document.querySelector('.gallery-page') === window.__firstGallery)).toBe(false);
});
