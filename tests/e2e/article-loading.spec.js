const { test, expect } = require('../e2e-fixtures.cjs');

const article = {
    id: 3, title: '长文章阅读测试', author_id: 'e2e-user-001', author_username: 'e2e-user',
    content_format: 'markdown', published_at: '2026-10-06T08:00:00Z', like_count: 2, bookmark_count: 1,
    content: Array.from({ length: 85 }, (_, i) => `## 第 ${i + 1} 节\n\n${'保留完整的正文、目录和阅读体验。'.repeat(24)}`).join('\n\n')
        + '\n\n| 功能 | 状态 |\n| --- | --- |\n| 阅读 | 正常 |\n\n```js\nconst ready = true;\n```\n\n脚注[^1]\n\n[^1]: 文末说明。'
};
const detail = /\/api\/(?:live\/[^/]+\/)?articles\/3\/live\//;
const comments = /\/api\/(?:live\/[^/]+\/)?articles\/3\/messages(?:\?.*)?$/;
const levels = /\/api\/(?:live\/[^/]+\/)?growth\/public(?:\?.*)?$/;
function gate() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}
async function reader(page, data = article) {
    await page.route(detail, route => route.fulfill({ json: { success: true, data } }));
}

test('wide cover lettering stays visible in both list positions and the reader on a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const story = { ...article, content: '正文', cover_image: '/cover-test.svg' };
    await page.route('**/cover-test.svg', route => route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><text x="60" y="320">月读空间</text></svg>'
    }));
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\?/, route => route.fulfill({
        json: { success: true, data: [story, { ...story, id: 4 }], pagination: { page: 1, totalPages: 1, total: 2 } }
    }));
    await reader(page, story);
    const checkCover = async image => {
        await image.scrollIntoViewIfNeeded();
        const bounds = await image.evaluate(async node => {
            await node.decode();
            const { width, height } = node.getBoundingClientRect();
            return { width, height };
        });
        expect(bounds.width).toBeGreaterThan(60);
        expect(Math.abs(bounds.height - bounds.width * 630 / 1200)).toBeLessThan(1);
    };
    await page.goto('/stage');
    const previews = page.locator('.journal-cover img');
    await expect(previews).toHaveCount(2);
    await checkCover(previews.first());
    await checkCover(previews.last());
    await page.goto('/articles/3');
    await checkCover(page.locator('.article-cover'));
});

test('the footer stays below a phone viewport when a slow article replaces its placeholder', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const pending = gate();
    await page.route(detail, async route => {
        await pending.promise;
        await route.fulfill({ json: { success: true, data: article } });
    });
    const footer = page.locator('.site-footer');
    try {
        await page.goto('/articles/3', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.article-page[aria-busy=true] .ts-skeleton')).toBeAttached();
        await expect(page.locator('#boot-splash')).toHaveCount(0);
        await expect(footer).toBeAttached();
        await expect(footer).not.toBeInViewport();
    } finally { pending.release(); }
    await expect(page.locator('.article-content h2')).toHaveCount(85);
    await expect(footer).not.toBeInViewport();
});

test('long article is readable while comments, levels and private status requests are still pending', async ({ page, baseURL }) => {
    const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest', 'Sec-Fetch-Site': 'same-origin' };
    const login = await page.request.post('/api/auth/login', { headers, data: { username: 'e2e-user', password: 'e2e-password' } });
    expect(login.ok()).toBe(true);
    await page.addInitScript(() => localStorage.setItem('tsukuyomi_user', JSON.stringify({ id: 'e2e-user-001', username: 'e2e-user', role: 'user' })));
    const pending = gate();
    const routes = [comments, levels, /\/api\/user\/(?:bookmarks|article-likes)\/3\/status/];
    const seen = new Set();
    for (const pattern of routes) await page.route(pattern, async route => {
        seen.add(pattern);
        await pending.promise;
        const data = pattern === routes[2] ? { count: 4, liked: true, bookmarked: true }
            : pattern === levels ? [{ userId: 'e2e-user-001', level: 8 }] : [];
        await route.fulfill({ json: { success: true, data } }).catch(() => {});
    });
    await reader(page);
    try {
        await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.article-content')).toBeVisible();
        await expect(page.locator('.article-content h2')).toHaveCount(85);
        await expect(page.locator('.article-toc a')).toHaveCount(85);
        await expect(page.locator('.article-content table')).toContainText('正常');
        await expect(page.locator('.article-content code')).toContainText('const ready = true;');
        await expect(page.locator('.article-content .footnotes')).toContainText('文末说明');
        await expect(page.locator('.article-meta')).toContainText(/约 \d+ 分钟/);
        await expect(page.locator('.article-meta .user-level-badge')).toHaveCount(0);
        await expect(page.locator('#article-comments')).toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('.article-like-btn')).toBeDisabled();
        await expect(page.getByRole('button', { name: /^收藏/ })).toBeDisabled();
        await expect.poll(() => seen.size).toBe(3);
    } finally { pending.release(); }
    await expect(page.locator('#article-comments')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.article-like-btn')).toBeEnabled();
    await expect(page.locator('.article-like-btn')).toContainText('已点赞 4');
    await expect(page.getByRole('button', { name: /^已收藏/ })).toBeEnabled();
    await expect(page.locator('.article-meta .user-level-badge')).toHaveAttribute('data-level', '8');
});

test('delayed comments still reveal the exact notification reply after the article appears', async ({ page }) => {
    const pending = gate();
    await reader(page);
    await page.route(comments, async route => {
        await pending.promise;
        await route.fulfill({ json: { success: true, data: [
            { id: 9200, article_id: 3, author: '楼主', content: '评论主楼' },
            { id: 9201, article_id: 3, parent_id: 9200, reply_to_id: 9200, author: '甲', content: '通知中的较早回复' },
            { id: 9202, article_id: 3, parent_id: 9200, reply_to_id: 9201, author: '乙', content: '最新回复' }
        ] } });
    });
    try {
        await page.goto('/article?id=3#comment-9201', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.article-content')).toBeVisible();
        await expect(page.locator('#comment-9201')).toHaveCount(0);
    } finally { pending.release(); }
    await expect(page.locator('#comment-9201')).toContainText('通知中的较早回复');
    await expect(page.locator('#comment-9201')).toBeInViewport();
});

test('a failed comment request can be retried without reloading the body or directory', async ({ page }) => {
    await reader(page);
    let requests = 0;
    await page.route(comments, route => {
        requests += 1;
        return route.fulfill({ status: requests === 1 ? 503 : 200, json: requests === 1
            ? { success: false } : { success: true, data: [{ id: 9300, article_id: 3, author: '旅人', content: '重试后的评论' }] } });
    });
    await page.goto('/article?id=3');
    await expect(page.locator('.article-content')).toBeVisible();
    await page.locator('#article-comments').getByRole('button', { name: '重试', exact: true }).click();
    await expect(page.locator('#comment-9300')).toContainText('重试后的评论');
    await expect(page.locator('.article-content h2')).toHaveCount(85);
    await expect(page.locator('.article-toc a')).toHaveCount(85);
    expect(requests).toBe(2);
});

test('navigation cancels old article work and never publishes its delayed comments into the new article', async ({ page }) => {
    await reader(page);
    const pending = gate();
    let oldRequest;
    await page.route(comments, async route => {
        oldRequest = route.request();
        await pending.promise;
        await route.fulfill({ json: { success: true, data: [{ id: 9400, article_id: 3, author: '旧作者', content: '旧文章的延迟评论' }] } }).catch(() => {});
    });
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/2\/live\//, route => route.fulfill({ json: { success: true, data: { ...article, id: 2, title: '另一篇文章', content: '新文章正文' } } }));
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/2\/messages/, route => route.fulfill({ json: { success: true, data: [{ id: 9401, article_id: 2, author: '新作者', content: '新文章评论' }] } }));
    try {
        await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.article-content')).toBeVisible();
        await expect.poll(() => Boolean(oldRequest)).toBe(true);
        // Exercise a SPA history navigation while ArticlePage is reused.
        await page.evaluate(() => {
            history.pushState({ ...history.state, current: '/articles/2', position: history.state.position + 1 }, '', '/articles/2');
            dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        });
        await expect(page.locator('.article-reader h1')).toHaveText('另一篇文章');
        await expect(page.locator('#comment-9401')).toBeVisible();
        await expect.poll(() => oldRequest.failure()?.errorText || '').toMatch(/ERR_ABORTED|cancelled/i);
    } finally { pending.release(); }
    await expect(page.locator('#comment-9400')).toHaveCount(0);
    await expect(page.locator('.article-content')).toHaveText('新文章正文');
    await expect(page.locator('.article-toc')).toHaveCount(0);
});

test('aborting an old detail request does not end the new article loading state or publish an error', async ({ page }) => {
    const first = gate(), second = gate();
    let oldRequest, newRequested = false;
    await page.route(detail, async route => {
        oldRequest = route.request();
        await first.promise;
        await route.fulfill({ json: { success: true, data: article } }).catch(() => {});
    });
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/2\/live\//, async route => {
        newRequested = true;
        await second.promise;
        await route.fulfill({ json: { success: true, data: { ...article, id: 2, title: '新请求的文章', content: '当前正文' } } });
    });
    try {
        await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
        await expect.poll(() => Boolean(oldRequest)).toBe(true);
        await page.evaluate(() => {
            history.pushState({ ...history.state, current: '/articles/2', position: history.state.position + 1 }, '', '/articles/2');
            dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        });
        await expect.poll(() => newRequested).toBe(true);
        await expect.poll(() => oldRequest.failure()?.errorText || '').toMatch(/ERR_ABORTED|cancelled/i);
        await expect(page.locator('.article-page')).toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('.article-status.error')).toHaveCount(0);
    } finally { first.release(); second.release(); }
    await expect(page.locator('.article-reader h1')).toHaveText('新请求的文章');
    await expect(page.locator('.article-content')).toHaveText('当前正文');
});

test('plain articles do not request the code or formula engines', async ({ page }) => {
    const requests = [];
    page.on('request', request => {
        if (/\/markdown-(?:math|highlight)-[\w-]+\.js/.test(request.url())) requests.push(request.url());
    });
    await reader(page, { ...article, content: '## 夜空\n\n一篇普通的日记，内联 `code` 和单价 $9。' });
    await page.goto('/article?id=3');
    await expect(page.locator('.article-content')).toContainText('一篇普通的日记');
    await expect(page.locator('.article-content code')).toHaveText('code');
    expect(requests).toEqual([]);
});

const richSource = ':spoiler[尾声]\n\n$x^2$\n\n$$y^2$$\n\n```js\nconst value = "<b>字面量</b>";\n```';
test('late math and highlighting enhance only their own text and retain keyboard focus', async ({ page }) => {
    await reader(page, { ...article, content: richSource });
    const pending = gate();
    await page.route(/\/markdown-(?:math|highlight)-[\w-]+\.js/, async route => {
        await pending.promise;
        await route.continue();
    });
    const body = page.locator('.article-content');
    const spoiler = body.locator('.markdown-spoiler');
    try {
        await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
        await expect(body.locator('[data-md-formula]')).toHaveCount(2);
        await expect(body.locator('[data-md-code]')).toContainText('<b>字面量</b>');
        await spoiler.focus();
        await spoiler.press('Enter');
        await expect(spoiler).toHaveAttribute('aria-expanded', 'true');
    } finally {
        pending.release();
    }
    await expect(body.locator('math')).toHaveCount(2);
    await expect(body.locator('code .hljs-keyword')).toHaveText('const');
    await expect(body.locator('code b')).toHaveCount(0);
    await expect(spoiler).toHaveAttribute('aria-expanded', 'true');
    await expect(spoiler).toBeFocused();
});

test('a failed optional engine leaves safe readable text, copy and retry-free navigation', async ({ page }) => {
    await reader(page, { ...article, content: richSource });
    const seen = new Set();
    await page.route(/\/markdown-(?:math|highlight)-[\w-]+\.js/, route => {
        seen.add(route.request().url());
        return route.abort('failed');
    });
    await page.goto('/article?id=3');
    const body = page.locator('.article-content');
    await expect.poll(() => seen.size).toBe(2);
    await expect(body.locator('[data-md-formula]').first()).toHaveText('x^2');
    await expect(body.locator('code b')).toHaveCount(0);
    await expect(body.locator('[data-md-code]')).toContainText('<b>字面量</b>');
    await expect(body.locator('[data-md-copy]')).toBeEnabled();
    await body.locator('.markdown-spoiler').press('Enter');
    await expect(body.locator('.markdown-spoiler')).toHaveAttribute('aria-expanded', 'true');
});

for (const format of ['markdown', 'block']) {
    test(`${format} photos wait for the reader and keep the original for an explicit zoom`, async ({ page }) => {
        const first = '/api/assets/proxy/reader-first';
        const last = '/api/assets/proxy/reader-last';
        const text = Array.from({ length: 60 }, (_, i) => '落在湖面上的光。'.repeat(8) + i);
        const body = format === 'block'
            ? JSON.stringify([{ type: 'image', url: first, alt: '湖边' },
                ...text.map(value => ({ type: 'paragraph', text: value })), { type: 'image', url: last, alt: '远山' }])
            : ['![湖边](' + first + ')', ...text, '[![远山](' + last + ')](/wiki)'].join('\n\n');
        const requested = [];
        await page.route('**/api/assets/proxy/reader-*', route => {
            const url = new URL(route.request().url());
            requested.push(url.pathname + url.search);
            if (url.pathname === last && url.search) return route.fulfill({ status: 404, body: '' });
            return route.fulfill({ path: 'src/frontend/assets/navigation/gallery-yachiyo.webp', contentType: 'image/webp' });
        });
        await reader(page, { ...article, content: body, content_format: format });
        await page.goto('/articles/3');
        const photos = page.locator('.article-content img[data-reader-src]');
        await expect(photos).toHaveCount(2);
        await photos.first().scrollIntoViewIfNeeded();
        await expect(photos.first()).toHaveAttribute('data-photo-state', 'ready');
        await expect(photos.last()).not.toHaveAttribute('src', /.+/);
        expect(requested).toHaveLength(1);
        expect(requested[0]).toMatch(/^\/api\/assets\/proxy\/reader-first\?thumb=(320|640|960|1200)$/);
        const zoom = page.locator('.reader-photo').first();
        await zoom.press('Enter');
        await expect(page.locator('.full-plate img')).toHaveAttribute('src', first);
        await expect.poll(() => requested.filter(src => src === first).length).toBe(1);
        await page.keyboard.press('Escape');
        await expect(zoom).toBeFocused();
        await photos.last().scrollIntoViewIfNeeded();
        await expect.poll(() => photos.last().evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
        await expect(photos.last()).toHaveAttribute('src', last);
        if (format === 'markdown') await expect(page.locator('.article-content a[href="/wiki"] img')).toHaveCount(1);
        expect(requested.filter(src => src === last)).toHaveLength(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
    });
}

test('a public analysis resolves in place and keeps a manual section separate from AI topics', async ({ page }) => {
    await reader(page, { ...article, category: '其他', content: '文章可以先读，分类完成后再更新。' });
    await page.route('**/api/content-analysis/status', route =>
        route.fulfill({ json: { success: true, data: { enabled: true, online: true } } }));
    const finished = gate();
    let reads = 0;
    await page.route('**/api/content-analysis/items/article/3', async route => {
        if (++reads > 1) await finished.promise;
        const data = reads === 1 ? { automatic: true, current: '其他', state: 'pending', tags: [] }
            : { automatic: true, state: 'ready', current: '技术', suggestion: '技术', tags: ['开发', '教程'] };
        await route.fulfill({ json: { success: true, data } });
    });
    try {
        await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('文章可以先读，分类完成后再更新。', { exact:true }).first()).toBeVisible();
        await expect(page.locator('.classification-line')).toContainText('正在自动分类');
    } finally { finished.release(); }
    const label = page.locator('.classification-line');
    await expect(label).toContainText('开发 · 教程');
    await expect(page.locator('.article-kicker')).toContainText('技术');
    await page.unroute('**/api/content-analysis/items/article/3');
    await page.route('**/api/content-analysis/items/article/3', route => route.fulfill({
        json: { success:true, data: { automatic:false, state:'ready', current:'其他', suggestion:'二创', tags:['绘画'] } }
    }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(label).toContainText('AI 标签');
    await expect(label).toContainText('绘画');
    await expect(page.locator('.article-kicker')).toContainText('其他');
    await expect(page.locator('.article-kicker')).not.toContainText('二创');
});
