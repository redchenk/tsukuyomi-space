const { toggleSiteTheme } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');
const { waitForRoom } = require('../e2e-room-helpers.cjs');

for (const [width, character] of [[390, 'off'], [1280, 'art']]) {
  test(`appearance preview, persistence and model-free entry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const models = [];
    const rooms = new Set();
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (/(\.moc3|\.model3\.json|live2dcubismcore\.|\.motion3\.json)/i.test(pathname)) models.push(pathname);
      if (/(?:classic|spring|summer|autumn|winter)-(?:day|night)(?!-scene-tile).*\.webp/i.test(pathname)) rooms.add(pathname);
    });
    await page.goto('/room/settings');
    const sample = page.locator('.scene-sample');
    await expect(sample).toHaveAttribute('data-scene', 'classic-day');
    const tiles = page.locator('.scene-thumbs img');
    await expect(tiles).toHaveCount(5);
    await expect.poll(() => tiles.evaluateAll(nodes => nodes.every(n => n.complete && n.naturalWidth > 0))).toBe(true);
    expect(rooms.size).toBe(1);
    await page.locator('.scene-thumbs').getByText('冬雪').click();
    await page.getByLabel('房间光线').selectOption('day');
    await expect(sample).toHaveAttribute('data-scene', 'winter-day');
    await page.locator('.scene-line select').first().selectOption(character);
    const quick = page.getByRole('switch', { name: '快捷话题' });
    await quick.click();
    await expect(quick).not.toBeChecked();
    await page.reload();
    await expect(quick).not.toBeChecked();
    await expect(sample).toHaveAttribute('data-scene', 'winter-day');
    await expect(sample.locator('img')).toHaveCount(character === 'off' ? 0 : 1);
    await sample.getByRole('button', { name: '进入房间' }).click();
    await waitForRoom(page);
    const room = page.locator('.room-page');
    await expect(room).toHaveAttribute('data-room-scene', 'winter-day');
    await expect(room).toHaveAttribute('data-display', character);
    await expect(room.locator('.room-chat-suggestions, #live2d-container')).toHaveCount(0);
    await expect(room.locator('.room-fallback-art')).toHaveCount(character === 'off' ? 0 : 1);
    if (character === 'art') {
      await expect.poll(() => room.locator('.room-fallback-art').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(page.locator('#chatInput')).toBeEditable();
    expect(models).toEqual([]);
  });
}

test('failed display persistence never replaces the previous settings or reports success', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'tsukuyomi_room_display_v1') throw new Error('QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.goto('/room/settings');
  await page.locator('.scene-thumbs').getByText('春樱').click();
  await expect(page.locator('.settings-page-heading [role=alert]')).toBeVisible();
  await expect(page.locator('.scene-saved')).toHaveCount(0);
  await expect(page.locator('.scene-sample')).toHaveAttribute('data-scene', 'classic-day');
});

test('Room switches reading colours and follows site lighting without resetting the draft or overriding a pinned sky', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('tsukuyomi_room_display_v1')) {
      localStorage.setItem('tsukuyomi_room_display_v1', JSON.stringify({ character: 'off' }));
    }
  });
  await page.goto('/room');
  await waitForRoom(page);
  const room = page.locator('.room-page');
  const draft = page.locator('#chatInput');
  const panel = room.locator('.room-conversation-surface');
  const bar = page.locator('.fushi-pull');
  const appearance = () => Promise.all([bar, panel, draft].map((node, i) => node.evaluate((el, index) => {
    const css = getComputedStyle(el);
    return index === 2 ? css.color : css.backgroundColor;
  }, i)));
  await expect(room).toHaveAttribute('data-room-scene', 'classic-day');
  await expect(panel).toHaveCSS('color-scheme', 'light');
  await draft.fill('等月亮升起');
  await draft.blur();
  const colors = await appearance();
  await toggleSiteTheme(page);
  await expect(room).toHaveAttribute('data-room-scene', 'classic-night');
  await expect(panel).toHaveCSS('color-scheme', 'dark');
  await expect.poll(async () => (await appearance()).every((color, i) => color !== colors[i])).toBe(true);
  await expect(draft).toHaveValue('等月亮升起');
  await page.reload();
  await waitForRoom(page);
  await expect(room).toHaveAttribute('data-room-scene', 'classic-night');
  await expect(panel).toHaveCSS('color-scheme', 'dark');
  await page.goto('/room/settings');
  await expect(page.locator('.scene-sample')).toHaveAttribute('data-scene', 'classic-night');
  await page.getByLabel('房间光线').selectOption('night');
  await toggleSiteTheme(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.scene-sample .enter-sample').click();
  await waitForRoom(page);
  await expect(room).toHaveAttribute('data-room-scene', 'classic-night');
  await expect(panel).toHaveCSS('color-scheme', 'light');
  await expect.poll(appearance).toEqual(colors);
});
