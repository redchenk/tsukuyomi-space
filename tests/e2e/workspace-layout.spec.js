const { test, expect } = require('../e2e-fixtures.cjs');

test('wide terminal tables scroll independently and the selected tab stays in view', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/terminal');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await page.locator('[autocomplete="username"]').fill('admin');
    await page.locator('[autocomplete="current-password"]').fill('admin-test-password');
    await page.getByRole('button', { name: '连接终端' }).click();
    await page.locator('.terminal-stat-card').filter({ hasText: '用户总数' }).click();
    const table = page.getByRole('region', { name: '用户列表，可横向滚动' });
    const selected = page.locator('.terminal-nav-btn[aria-current="page"]');
    await expect(table).toBeVisible();
    await expect(selected).toHaveText('用户');
    for (const width of [320, 810, 1280, 390]) {
        await page.setViewportSize({ width, height: 740 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect.poll(() => selected.evaluate(el => {
            const nav = el.closest('.terminal-sidebar').getBoundingClientRect();
            const tab = el.getBoundingClientRect();
            return tab.left >= nav.left && tab.right <= nav.right;
        })).toBe(true);
    }
    await table.focus();
    await expect(table).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => table.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => scrollX)).toBe(0);
});

test('room settings search recovers from no matches and preserves form tab stops', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/room/settings');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    const search = page.getByRole('searchbox', { name: '搜索设置' });
    await search.fill('no-such-setting');
    await expect(page.locator('.settings-results [role="status"]')).toBeVisible();
    await search.press('Escape');
    await expect(search).toBeFocused();
    await expect(page.locator('.settings-category-grid')).toBeVisible();
    await search.fill('缩放');
    await page.locator('.settings-results').getByRole('button', { name: /角色大小与位置/ }).click();
    const target = page.locator('#room-model-settings input').first();
    await expect(target).toBeFocused();
    expect(await target.evaluate(node => node.tabIndex)).toBe(0);
    await search.fill('缩放');
    await page.locator('.settings-detail-toolbar').getByRole('button', { name: '全部设置' }).click();
    await expect(search).toHaveValue('');
    await expect(page.locator('.settings-category-grid')).toBeVisible();
});

test('editor cover and body show focus on their visible surfaces', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/login');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await page.locator('#loginAccount').fill('e2e-user');
    await page.locator('#loginPassword').fill('e2e-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(/\/hub$/);
    await page.goto('/editor');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await page.locator('[aria-controls="editor-details"]').click();
    await page.locator('.editor-asset-library-btn').focus();
    await page.keyboard.press('Tab');
    const upload = page.locator('#editorCover');
    await expect(upload).toBeFocused();
    await expect(upload).toHaveAccessibleName(/封面/);
    await expect(page.locator('.editor-cover-upload')).toHaveCSS('outline-style', 'solid');
    await page.locator('#editorContent').focus();
    await expect(page.locator('.editor-panes')).toHaveCSS('outline-style', 'solid');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('terminal trends retain missing days, support keyboard inspection and lead to the photo queue', async ({ page }, info) => {
    let reads = 0;
    await page.route(/\/api\/admin\/stats\?/, async route => {
        const response = await route.fetch();
        const json = await response.json();
        expect(response.ok()).toBe(true);
        expect(json.data.daily).toHaveLength(28);
        reads++;
        // Use predictable aggregate values without writing any visitor records.
        json.data.daily.forEach((day, i) => {
            day.visits = i === 26 ? null : 20 + i;
            day.accounts = i;
        });
        await route.fulfill({ response, json });
    });
    await page.goto('/terminal');
    await page.locator('[autocomplete="username"]').fill('admin');
    await page.locator('[autocomplete="current-password"]').fill('admin-test-password');
    await page.getByRole('button', { name: '连接终端' }).click();
    const scrubber = page.getByRole('slider', { name: '查看每日数据' });
    await expect(scrubber).toHaveValue('6');
    await expect(scrubber).toHaveAttribute('aria-valuetext', /每日访客 47$/);
    await scrubber.press('ArrowLeft');
    await expect(scrubber).toHaveAttribute('aria-valuetext', /暂无记录$/);
    await page.getByRole('combobox', { name: '统计时段' }).selectOption('28');
    await expect(scrubber).toHaveValue('27');
    await page.getByText('新增账号', { exact: true }).click();
    await scrubber.press('Home');
    await expect(scrubber).toHaveAttribute('aria-valuetext', /新增账号 0$/);
    await expect(page.locator('.console-chart canvas')).toBeVisible();
    expect(await page.locator('.console-chart canvas').evaluate(el => {
        const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
        return pixels.some((n, i) => i % 4 === 3 && n > 10);
    })).toBeTruthy();
    await page.screenshot({ path: info.outputPath('terminal-trend.png') });
    expect(reads).toBe(1);
    await page.locator('.console-review').getByRole('link', { name: /图片评论/ }).click();
    await expect(page).toHaveURL(/\/admin\?tab=galleryComments$/);
    await expect(page.locator('.admin-filter-group')).toBeVisible();
});
