const interfaceCopy = require('../../src/frontend/i18n/interface-catalog.json');
const label = source => process.env.UI_ENGLISH_EDITION === '1' ? interfaceCopy[source].en : source;
const { test, expect } = require('../e2e-fixtures.cjs');
const { configureRoomFixture, waitForRoom, waitForRenderedRoom } = require('../e2e-room-helpers.cjs');
test.beforeEach(async ({ page }) => configureRoomFixture(page));
const fs = require('node:fs');
const path = require('node:path');

test('the Room record stays in the lower left and clears the composer without losing a saved position', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('siteMusicPosition', JSON.stringify({ side: 'right', edge: 23, bottom: 90 }));
        localStorage.setItem('tsukuyomi_room_display_v1', JSON.stringify({ character: 'off' }));
    });
    await page.goto('/room');
    await waitForRoom(page);
    const disc = page.locator('.music-player__disc');
    await expect(page.locator('.record-port')).toHaveCount(0);
    await expect(page.locator('.music-player')).toHaveAttribute('data-anchor', 'left');
    for (const size of [{ width: 1280, height: 800 }, { width: 768, height: 820 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(size);
        await disc.click({ trial: true });
        await expect.poll(async () => {
            const rect = await disc.boundingBox();
            return rect && Math.max(rect.x, size.height - rect.y - rect.height);
        }).toBeLessThanOrEqual(24);
        const box = await disc.boundingBox();
        const composer = await page.locator('.chat-input-row').boundingBox();
        expect(box.x + box.width).toBeLessThan(composer.x);
        if (size.width >= 768) {
            const signature = await page.locator('.room-stage-signature').boundingBox();
            expect(box.x + box.width).toBeLessThan(signature.x);
        }
        if (size.width === 768) {
            await disc.click();
            await page.locator('.music-player__btn--volume').click({ trial: true });
            const controls = await page.locator('.music-player__bar').boundingBox();
            const chat = await page.locator('.room-conversation-surface').boundingBox();
            const volume = await page.locator('.music-player__btn--volume').boundingBox();
            expect(volume.x + volume.width).toBeLessThanOrEqual(controls.x + controls.width);
            expect(controls.x + controls.width).toBeLessThan(chat.x);
            await disc.click();
        }
    }
    await disc.click();
    await expect(page.locator('.music-player')).toHaveAttribute('data-state', 'bar');
    await page.locator('#chatInput').click({ trial: true });
    await disc.click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('.site-emblem').click();
    await expect(page).toHaveURL(/\/hub$/);
    await expect(page.locator('.music-player')).toHaveAttribute('data-anchor', 'right');
});

test('the narrow room keeps scene selection and payment navigation reachable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/room');
    await waitForRoom(page);
    const scene = page.locator('.room-scene-trigger');
    await expect(scene).toHaveAccessibleName(/\S/);
    await expect(scene.locator('svg').first()).toBeVisible();
    for (const height of [740, 568]) {
        await page.setViewportSize({ width: 320, height });
        const box = await scene.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        const settings = await page.locator('.room-tools-disclosure > summary').boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(settings.x + 1);
        expect(box.x).toBeGreaterThanOrEqual(0);
    }
    await scene.click();
    await expect(scene).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.room-scene-info strong')).toHaveText(/\S/);
    await scene.click();
    await page.locator('.fushi-pull').click();
    await page.locator('.island-more-trigger').click();
    await page.locator('#site-navigation a[href="/payments"]:visible').click();
    await expect(page).toHaveURL(/\/payments$/);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 390, height: 667 }, { width: 844, height: 390 }]) {
    test(`scene menu stays above chat and reaches settings at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
            localStorage.setItem('tsukuyomi_season_theme_v1', JSON.stringify({ version: 1, mode: 'autumn', hemisphere: 'north' }));
            localStorage.setItem('roomChatHistory:guest', JSON.stringify(Array.from({ length: 16 }, (_, index) => ({
                id: `scene-menu-${index}`, role: index % 2 ? 'assistant' : 'user',
                content: '一起看看红叶。\n这是一条用于验证菜单点击的聊天记录。\n继续慢慢聊。',
                createdAt: Date.now() - (16 - index) * 60000
            }))));
        });
        await page.goto('/room');
        await waitForRenderedRoom(page);
        const transcript = page.locator('#chatMessages');
        await expect(transcript.locator('.chat-message')).toHaveCount(16);
        await expect.poll(() => transcript.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThan(24);
        const stage = await page.locator('.room-stage').boundingBox();
        // Live2D's breathing/pointer animation changes transformed bounds.
        // Compare the underlying layout so opening a menu cannot resize it.
        const canvasLayout = () => page.locator('#live2d-container').evaluate(node => ({
            width: node.clientWidth, height: node.clientHeight, left: node.offsetLeft, top: node.offsetTop
        }));
        const canvas = await canvasLayout();
        const scroll = await transcript.evaluate(node => node.scrollTop);
        const trigger = page.locator('.room-scene-trigger');
        const menu = page.locator('.room-scene-info');
        await expect(trigger).toHaveAccessibleName(/\S/);
        if (viewport.width > viewport.height) {
            await expect(trigger.locator('span')).toBeVisible();
        } else {
            const box = await trigger.boundingBox();
            const tools = await page.locator('.room-tools-disclosure > summary').boundingBox();
            expect(box.x + box.width).toBeLessThanOrEqual(tools.x + 1);
            expect(box.x).toBeGreaterThanOrEqual(0);
        }
        await trigger.click();
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        await expect(menu).toBeVisible();
        await expect.poll(() => menu.evaluate(element => {
            const box = element.getBoundingClientRect();
            return [0.15, 0.5, 0.85].every(fraction => {
                const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height * fraction);
                return element.contains(target);
            });
        })).toBe(true);
        const menuBox = await menu.boundingBox();
        expect(menuBox.x).toBeGreaterThanOrEqual(0);
        expect(menuBox.y).toBeGreaterThanOrEqual(0);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(viewport.height);
        expect(await page.locator('.room-stage').boundingBox()).toEqual(stage);
        expect(await canvasLayout()).toEqual(canvas);
        expect(await transcript.evaluate(node => node.scrollTop)).toBe(scroll);
        const evidence = path.resolve('.codex_tmp/room-scene-menu-20261006');
        fs.mkdirSync(evidence, { recursive: true });
        await page.screenshot({ path: path.join(evidence, `${testInfo.project.name}-${viewport.width}x${viewport.height}.png`) });
        // Chat outside the menu remains usable and closes the popover.
        await page.locator('#chatInput').click();
        await expect(menu).toHaveCount(0);
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await page.locator('#chatInput').blur();
        await trigger.click();
        const settings = menu.getByRole('button', { name: label('房间与角色设置') });
        await settings.scrollIntoViewIfNeeded();
        expect(await settings.evaluate(element => {
            const box = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        })).toBe(true);
        await settings.click();
        await expect(page).toHaveURL(/\/room\/settings$/);
    });
}

test('a full diary keeps its sync and close buttons above the mobile scene controls', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        localStorage.setItem('roomDiaryArchive:guest', JSON.stringify({ data: { diary: [{
            diaryId: 'long-entry', date: '2026/11/01', time: '04:08', content: '一段测试日记。'.repeat(800)
        }] } }));
    });
    await page.goto('/room'); await waitForRoom(page);
    await page.locator('.room-tools-disclosure > summary').click();
    await page.getByRole('button', { name: label('日记'), exact: true }).click();
    const diary = page.locator('#diaryPanel');
    const sync = diary.getByRole('button', { name: label('同步'), exact: true });
    const update = page.evaluate(() => new Promise(resolve => {
        window.addEventListener('tsukuyomi:room-diary-sync-updated', e => resolve(e.detail.status), { once: true });
    }));
    await sync.click();
    expect(await update).toBe('local');
    await expect(diary).toContainText(label('访客日记只保存在当前浏览器，登录后可跨设备同步'));
    await diary.getByRole('button', { name: 'Close panel' }).click();
    await expect(diary).toHaveCount(0);
    await page.locator('.room-scene-trigger').click();
    await expect(page.locator('.room-scene-info')).toBeVisible();
});

for (const timezoneId of ['Asia/Shanghai', 'America/Los_Angeles']) {
    test.describe(`Room bubble times on a ${timezoneId} device`, () => {
        test.use({ timezoneId });

        test('saved UTC history and live timestamps stay UTC+8 after reload and desktop resize', async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.addInitScript(() => {
                localStorage.setItem('roomChatHistory:guest', JSON.stringify([
                    { id: 'utc-sqlite', role: 'user', content: '数据库历史时间', createdAt: '2026-09-25 09:42:00' },
                    { id: 'utc-iso', role: 'assistant', content: '跨过午夜的回复', createdAt: '2026-09-25T16:05:00Z' },
                    { id: 'explicit-offset', role: 'user', content: '带时区的时间', createdAt: '2026-09-26T00:06:00+08:00' },
                    { id: 'live-epoch', role: 'assistant', content: '即时消息时间', createdAt: Date.UTC(2026, 8, 25, 16, 7) }
                ]));
            });
            await page.goto('/room'); await waitForRoom(page);
            const times = page.locator('.chat-message-time');
            const expected = ['17:42', '00:05', '00:06', '00:07'];
            await expect(times).toHaveText(expected);
            await expect(times.first()).toHaveAttribute('title', 'UTC+8');
            await page.reload();
            await expect(times).toHaveText(expected);
            await page.setViewportSize({ width: 1440, height: 1000 });
            await expect(times).toHaveText(expected);
        });
    });
}

test('mobile history stays in place during a reply and returns to the latest bubble', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        localStorage.setItem('roomLLMSettings', JSON.stringify({ useProxy: true, apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: 'fixture-room-key', model: 'deepseek-chat' }));
        localStorage.setItem('roomMemorySettings', JSON.stringify({ enabled: false }));
        localStorage.setItem('roomChatHistory:guest', JSON.stringify(Array.from({ length: 12 }, (_, index) => ({
            id: `history-${index}`, role: index % 2 ? 'assistant' : 'user',
            content: `第 ${index + 1} 条聊天，今晚一起看月亮。`, createdAt: Date.now() - (12 - index) * 60000
        }))));
    });
    let completeReply;
    const ready = new Promise(resolve => { completeReply = resolve; });
    await page.route('**/api/chat/stream', async route => {
        await ready;
        await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: done\ndata: {"reply":"我在这里，慢慢看。"}\n\n' });
    });
    await page.goto('/room'); await waitForRoom(page);
    await expect(page.locator('#loadingOverlay')).toHaveCount(0);
    const transcript = page.locator('#chatMessages');
    await expect(transcript.locator('.assistant')).toHaveCount(6);
    const remaining = () => transcript.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight);
    await expect.poll(remaining).toBeLessThan(24);
    const surface = page.locator('.room-conversation-surface');
    await expect(surface).toHaveAttribute('data-detent', 'half');
    await surface.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
    const conversation = await surface.boundingBox();
    expect(conversation.y).toBeGreaterThan(844 * .2);
    expect(conversation.y).toBeLessThan(844 * .51);
    await expect(page.locator('.room-conversation-surface')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.locator('#chatInput').fill('最新的一条消息');
    await page.locator('#sendChatBtn').click();
    await expect(page.locator('#stopChatBtn')).toBeVisible();
    await page.locator('.room-tools-disclosure > summary').click();
    await page.getByRole('button', { name: label('查看对话开头'), exact: true }).click();
    await expect.poll(() => transcript.evaluate(node => node.scrollTop)).toBeLessThan(2);
    completeReply();
    await expect(transcript.locator('.assistant').last()).toContainText('我在这里，慢慢看。');
    expect(await transcript.evaluate(node => node.scrollTop)).toBeLessThan(2);
    await page.getByRole('button', { name: label('回到最新消息'), exact: true }).click();
    await expect.poll(remaining).toBeLessThan(24);
    await expect(page.getByRole('button', { name: label('回到最新消息'), exact: true })).toBeHidden();
    const composer = await page.locator('.chat-input-row').boundingBox();
    await expect(page.locator('.mobile-bottom-nav')).toHaveCount(0);
    expect(composer.y + composer.height).toBeLessThanOrEqual(844 - 12);
    expect(composer.y + composer.height).toBeGreaterThan(844 - 40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
