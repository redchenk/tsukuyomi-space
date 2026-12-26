const { test, expect } = require('../e2e-fixtures.cjs');

const article = {
    id: 3, title: '长文章跳转测试', content_format: 'markdown',
    content: Array.from({ length: 85 }, (_, i) => `## 第 ${i + 1} 节\n\n${'图片加载后正文高度会继续变化。'.repeat(28)}\n\n![插图 ${i}](/jump-image-${i}.svg)`).join('\n\n')
        + '\n\n' + '文末也保留完整的阅读内容。'.repeat(40)
};
async function fixture(page) {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const requested = new Set();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/live\//, route => route.fulfill({ json: { success: true, data: article } }));
    await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/messages/, route => route.fulfill({ json: { success: true, data: [] } }));
    await page.route(/\/jump-image-\d+\.svg$/, async route => {
        requested.add(new URL(route.request().url()).pathname);
        await pending;
        await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="1400"><rect width="1280" height="1400" fill="#aeb9d3"/></svg>' }).catch(() => {});
    });
    await page.goto('/article?id=3', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.article-content img')).toHaveCount(85);
    return { release, requested, loaded: () => page.locator('.article-content img').evaluateAll(images => images.filter(image => image.complete && image.naturalWidth).length) };
}

for (const width of [390, 1280]) {
    test(`a long article reaches comments and top without loading all intervening images at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const f = await fixture(page);
        try {
            const quick = page.getByRole('navigation', { name: '文章快捷导航' });
            await quick.getByRole('button', { name: '跳转评论', exact: true }).click();
            await expect(page.locator('.comments-head')).toBeInViewport();
            await expect(page.locator('#article-comments')).toBeFocused();
            f.release();
            await expect.poll(f.loaded).toBeGreaterThan(0);
            // Let the visible/nearby images decode; they must not move comments away.
            await expect.poll(async () => (await f.loaded()) >= f.requested.size).toBe(true);
            await expect(page.locator('.comments-head')).toBeInViewport();
            expect((await page.locator('.comments-head').boundingBox()).y).toBeGreaterThan(80);
            expect(f.requested.size).toBeLessThan(30);
            if (width <= 1080) {
                await page.locator('.article-reading-tools').getByRole('button', { name: '文章目录' }).click();
                await page.getByRole('dialog', { name: '文章目录' }).getByRole('button', { name: '回到顶部', exact: true }).click();
            } else await quick.getByRole('button', { name: '回到顶部', exact: true }).click();
            await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
            await expect(page.locator('#article-top')).toBeFocused();
        } finally { f.release(); }
    });
}

test('a distant directory link stays at the selected heading after images expand', async ({ page }) => {
    const f = await fixture(page);
    try {
        if (await page.locator('.article-reading-tools').isVisible()) {
            await page.locator('.article-reading-tools').getByRole('button', { name: '文章目录' }).click();
            await page.getByRole('dialog', { name: '文章目录' }).locator('a').last().click();
        } else {
        if (!await page.locator('.article-toc details').evaluate(element => element.open)) {
            await page.locator('.article-toc summary').click();
        }
        await page.locator('.article-toc a').last().click();
        }
        const heading = page.locator('#article-section-85');
        await expect(heading).toBeFocused();
        await expect(heading).toBeInViewport();
        f.release();
        await expect.poll(f.loaded).toBeGreaterThan(0);
        await expect.poll(async () => (await f.loaded()) >= f.requested.size).toBe(true);
        await expect(heading).toBeInViewport();
        await expect.poll(() => heading.evaluate(node => Math.round(node.getBoundingClientRect().top))).toBeLessThan(155);
        expect(f.requested.size).toBeLessThan(30);
    } finally { f.release(); }
});

test('manual scrolling cancels comment alignment even when images finish loading later', async ({ page, browserName }) => {
    const f = await fixture(page);
    try {
        // Disable browser anchoring to isolate the article navigation controller.
        await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; });
        await page.getByRole('navigation', { name: '文章快捷导航' }).getByRole('button', { name: '跳转评论', exact: true }).click();
        await expect(page.locator('.comments-head')).toBeInViewport();
        const atComments = await page.evaluate(() => scrollY);
        if (browserName === 'webkit') await page.keyboard.press('PageUp');
        else await page.mouse.wheel(0, -700);
        await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(atComments - 400);
        // Lenis settles wheel inertia, but WebKit's native PageUp animation
        // continues without that class. Measure after both have stopped moving.
        await expect(page.locator('html')).not.toHaveClass(/lenis-scrolling/);
        const manualPosition = await page.evaluate(() => new Promise(resolve => {
            let position = scrollY;
            let stableSince = performance.now();
            function sample(now) {
                if (scrollY !== position) { position = scrollY; stableSince = now; }
                if (now - stableSince >= 150) resolve(position);
                else requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
        }));
        f.release();
        await expect.poll(f.loaded).toBeGreaterThan(0);
        await expect.poll(async () => (await f.loaded()) >= f.requested.size).toBe(true);
        await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - manualPosition)).toBeLessThan(5);
    } finally { f.release(); }
});

test('phone readers keep the contents label and comment levels on one line', async ({ page }) => {
    const stamp = '2026-11-21 13:42:08';
    const messages = [
        { id: 801, article_id: 3, user_id: 'reader-a', author: 'reader-a', author_nickname: '月下同行的读者', content: '评论', created_at: stamp },
        { id: 802, parent_id: 801, article_id: 3, user_id: 'reader-b', author: 'reader-b', author_nickname: 'MoonlightReaderWithAVeryLongName月下同行', content: '回复', created_at: stamp }
    ];
    await page.route(/\/articles\/3\/messages(?:\?|$)/, route => route.fulfill({ json: { success: true, data: messages } }));
    await page.route(/\/growth\/public\?/, route => route.fulfill({ json: { success: true, data: messages.map(m => ({ userId: m.user_id, level: 9 })) } }));
    await page.route(/\/articles\/3\/live\//, route => route.fulfill({ json: { success: true, data: { ...article, content: '## 第一节\n\n正文' } } }));
    await page.setViewportSize({ width: 320, height: 780 });
    await page.goto('/article?id=3');
    const toolbar = page.locator('.article-reading-tools');
    const opener = toolbar.locator('button').first();
    const levels = page.locator('.comment-header .user-level-badge strong');
    await expect(levels).toHaveCount(2);
    for (const width of [320, 375, 390, 430]) {
        await page.setViewportSize({ width, height: 780 });
        const targets = [opener.locator('span'), ...await levels.all()];
        const label = await opener.locator('span').innerText();
        const lang = await page.locator('html').getAttribute('lang');
        expect(label).toBe(lang.startsWith('en') ? 'TOC' : lang.startsWith('ja') ? '目次' : '目录');
        for (const target of targets) {
            const fits = await target.evaluate(el => {
                const range = document.createRange();
                range.selectNodeContents(el);
                const rects = [...range.getClientRects()].filter(r => r.width && r.height);
                const box = (el.closest('.user-level-badge') || el).getBoundingClientRect();
                return rects.length === 1 && rects[0].left >= box.left - 1 && rects[0].right <= box.right + 1;
            });
            expect(fits, (await target.innerText()) + ' at ' + width).toBe(true);
        }
        expect(await page.locator('.comment-header').evaluateAll(nodes => nodes.every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
    }
    await opener.click();
    const contents = page.getByRole('dialog').filter({ has: page.locator('.mobile-article-toc') });
    await contents.locator('a').first().click();
    await expect(page.locator('#article-section-1')).toBeFocused();
});

for (const lang of ['zh', 'en', 'ja']) {
    test('reader actions keep complete labels with large text and leave the footer reachable in ' + lang, async ({ page }) => {
        await page.addInitScript(value => localStorage.setItem('lang', value), lang);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width: 320, height: 740 });
        const story = { ...article, content: '## 第一节\n\n' + '夜风吹过湖面。'.repeat(100) };
        await page.route(/\/articles\/3\/live\//, route => route.fulfill({ json: { success: true, data: story } }));
        await page.goto('/article?id=3');
        const bar = page.locator('.article-reading-tools');
        await expect(bar.locator('button')).toHaveCount(5);
        await expect(page.locator('html')).toHaveAttribute('lang', new RegExp('^' + lang));
        await page.evaluate(() => document.fonts.ready);
        for (const [width, scale] of [[390, 100], [320, 100], [320, 125], [320, 175]]) {
            await page.setViewportSize({ width, height: 740 });
            await page.evaluate(size => { document.documentElement.style.fontSize = size + '%'; }, scale);
            await expect(bar).toBeInViewport({ ratio: .99 });
            const issues = await bar.locator('button').evaluateAll(buttons => buttons.filter(button => {
                const icon = button.querySelector('svg').getBoundingClientRect();
                const label = button.querySelector('span');
                const box = button.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(label);
                const lines = [...range.getClientRects()].filter(r => r.width && r.height);
                return lines.length !== 1 || lines[0].top < icon.bottom - 1
                    || lines[0].left < box.left - 1 || lines[0].right > box.right + 1
                    || box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth;
            }).map(button => button.textContent));
            expect(issues, width + ' / ' + scale + '%').toEqual([]);
        }
        const privacy = page.locator('.site-footer a[href="/privacy"]').last();
        await privacy.scrollIntoViewIfNeeded();
        await privacy.click({ trial: true });
    });
}
