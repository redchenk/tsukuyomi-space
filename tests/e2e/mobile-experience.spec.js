const { settingsCategory, saveSettingsAndReturn } = require('../e2e-settings-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');
const { configureRoomFixture, waitForRoom } = require('../e2e-room-helpers.cjs');
test.beforeEach(async ({ page }) => configureRoomFixture(page));

test.use({ launchOptions: { args: ['--no-proxy-server'] } });

async function openPage(page, path, theme = 'dark') {
    await page.addInitScript((value) => localStorage.setItem('tsukuyomi_theme', value), theme);
    await page.goto(path);
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    if (path === '/room') await waitForRoom(page);
    await expect(page.locator('main')).toBeVisible();
}

for (const width of [360, 390, 430, 768]) {
    test(`public pages fit a ${width}px viewport in both themes`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        for (const theme of ['light', 'dark']) {
            for (const path of ['/hub', '/stage', '/plaza', '/gallery', '/pixel', '/room/settings']) {
                await openPage(page, path, theme);
                await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
                const toolbar = page.locator('.fushi-pull');
                await expect(toolbar).toBeVisible();
                const box = await toolbar.boundingBox();
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(width);
            }
        }
    });
}

test('the shared navigation stays reachable after scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await openPage(page, '/stage');
    await page.evaluate(() => window.scrollTo({ top: 260, behavior: 'instant' }));
    await expect(page.locator('.mobile-dock')).toHaveCount(0);
    await expect(page.locator('.fushi-pull')).toBeInViewport({ ratio: 1 });
    await page.locator('.fushi-pull').click();
    const links = page.locator('.island-main a');
    await expect(links).toHaveCount(5);
    for (const item of await links.all()) await expect(item).toBeInViewport({ ratio: 1 });
});

test('mobile navigation traps focus, locks scroll, restores focus and follows routes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, '/stage');
    await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }));
    await expect(page.locator('.fushi-pull')).toBeInViewport();
    await page.evaluate(() => window.scrollTo({ top: 100, behavior: 'instant' }));
    await expect(page.locator('.fushi-pull')).toBeInViewport();
    const scrollY = await page.evaluate(() => window.scrollY);
    const trigger = page.locator('.fushi-pull');
    // A locator click can scroll a sticky button's normal-flow position to the top.
    // Use its actual viewport coordinates so scroll locking is tested at 100px.
    await expect(trigger).toBeInViewport({ ratio: 1 });
    const hit = await trigger.boundingBox();
    await page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2);
    const dialog = page.locator('#site-navigation');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((node) => node.matches(':modal'))).toBe(true);
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.locator('.island-settings')).toBeFocused();
    for (let i = 0; i < 18; i++) {
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    await trigger.click();
    await dialog.getByRole('link', { name: /^画廊/ }).click();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('main h1')).toHaveText('月读画廊');
    await trigger.click();
    await page.mouse.click(5, 5);
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
});

test('navigation remains usable across landscape and desktop resizing', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 390 });
    await openPage(page, '/plaza');
    await page.locator('.fushi-pull').click();
    const dialog = page.locator('#site-navigation');
    await expect(dialog).toBeVisible();
    await dialog.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
    const box = await dialog.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(390);
    await dialog.locator('.island-settings').click();
    await dialog.getByRole('button', { name: '日本語', exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole('button', { name: '日本語', exact: true })).toBeInViewport();
    await page.setViewportSize({ width: 1280, height: 600 });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    await page.locator('.fushi-pull').click();
    await page.locator('.island-more-trigger').click();
    const agentLink = page.locator('#site-navigation').getByRole('link', { name: /^Agent OS/ });
    await agentLink.focus();
    await expect(agentLink).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.locator('#site-navigation')).not.toBeVisible();
    await expect(dialog).not.toBeVisible();
});

test('mobile content, settings controls and empty states stay compact and usable', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openPage(page, '/stage');
    const firstArticle = page.locator('.journal-title').first();
    await expect(firstArticle).toBeVisible();
    expect((await firstArticle.boundingBox()).y).toBeLessThan(500);
    await expect(page.locator('.section-heading .section-imprint')).toBeVisible();
    await page.route(/\/api\/(?:live\/[^/]+\/)?messages(?:\?|$)/, route => route.fulfill({ json: { success: true, data: { messages: [], activity: [], pagination: { total: 0, totalPages: 1, page: 1 } } } }));
    await page.goto('/plaza');
    await expect(page.locator('.plaza-wall')).toBeVisible();
    expect((await page.locator('.plaza-wall').boundingBox()).y).toBeLessThan(550);
    await expect(page.locator('.plaza-wall .plaza-empty[role="status"] h3')).toHaveCSS('border-top-width', '0px');
    await page.goto('/room/settings?section=llm');
    await expect(page.locator('main h1')).toHaveText('房间设置');
    await expect(page.locator('#settings-llm-model')).toHaveCSS('font-size', '16px');

    await settingsCategory(page, '语音与朗读');
    await expect(page.locator('#room-tts-settings')).toBeVisible();
    await expect(page.locator('.settings-detail-toolbar').getByRole('button', { name: '全部设置' })).toBeVisible();
});

test('Room tools stay collapsed in the mobile companion header', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, '/room');

    const disclosure = page.locator('.room-tools-disclosure');
    const trigger = disclosure.locator('summary');
    const menu = disclosure.locator('.room-mobile-tools');
    await expect(trigger).toBeVisible();
    await expect(disclosure).not.toHaveAttribute('open', '');
    await expect(menu).toBeHidden();

    const triggerBox = await trigger.boundingBox();
    expect(triggerBox.x).toBeGreaterThanOrEqual(0);
    expect(triggerBox.x + triggerBox.width).toBeLessThanOrEqual(390);

    await trigger.click();
    await expect(disclosure).toHaveAttribute('open', '');
    await expect(page.getByRole('button', { name: '日记', exact: true })).toBeVisible();

    await page.getByRole('button', { name: '日记', exact: true }).click();
    await expect(disclosure).not.toHaveAttribute('open', '');
    await expect(menu).toBeHidden();
    await expect(page.locator('#diaryPanel')).toBeVisible();
});

test('account pages show their own navigation title on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, '/login');
    await page.locator('#loginAccount').fill('e2e-user');
    await page.locator('#loginPassword').fill('e2e-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(/\/hub$/);
    for (const [path, title] of [['/user-center', '账号中心'], ['/notifications', '消息通知'], ['/attachments', '附件库']]) {
        await page.goto(path);
        await expect(page.locator('#boot-splash')).toHaveCount(0);
        await expect(page.locator('main h1')).toHaveText(title);
        if (path === '/user-center') await expect(page.locator('.uc-username')).toHaveText('e2e-user');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
});
