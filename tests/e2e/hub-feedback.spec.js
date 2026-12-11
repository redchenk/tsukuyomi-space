const { test, expect } = require('../e2e-fixtures.cjs');

const preview = /\/api\/(?:live\/[^/]+\/)?hub-preview(?:\?|$)/;
const listing = /\/api\/(?:live\/[^/]+\/)?articles\?/;

test('Hub distinguishes pending previews, empty stories and an empty plaza', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  let finish;
  const ready = new Promise(resolve => { finish = resolve; });
  await page.route(preview, async route => {
    await ready;
    await route.fulfill({ json: { success: true, data: { messages: [] } } });
  });
  await page.route(listing, route => route.fulfill({ json: { success: true, data: [] } }));
  try {
    await page.goto('/hub');
    await expect(page.locator('.home-journal .ts-skeleton')).toBeVisible();
    await expect(page.locator('.home-messages .ts-skeleton')).toBeVisible();
    await expect(page.locator('.hub .ui-empty')).toHaveCount(0);
  } finally { finish(); }
  await expect(page.locator('.home-journal .ui-empty a')).toHaveAttribute('href', '/editor');
  await expect(page.locator('.home-messages .ui-empty')).toBeVisible();
  await expect(page.locator('.featured-story')).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const dots = page.locator('.discovery-dots');
  await expect.poll(() => dots.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('Hub preserves available stories and restores keyboard focus after retrying a failed preview', async ({ page }) => {
  await page.route(listing, route => route.fulfill({ json: {
    success: true, data: [{ id: 21, title: '可独立读取的文章' }]
  } }));
  let requests = 0;
  await page.route(preview, route => ++requests === 1
    ? route.fulfill({ status: 503, json: { success: false } })
    : route.fulfill({ json: { success: true, data: { messages: [{ id: 12, author: '旅人', content: '晚安' }] } } }));
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(page.locator('.featured-story')).toHaveAttribute('href', '/articles/21');
  await expect(page.locator('.home-messages .ui-empty')).toHaveCount(0);
  const retry = page.locator('.home-messages [role="alert"] button');
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.home-message')).toContainText('晚安');
  await expect(page.locator('#community-title')).toBeFocused();
  await expect(page.locator('.home-error')).toHaveCount(0);
  expect(requests).toBe(2);
});
