const { test, expect } = require('../e2e-fixtures.cjs');

async function content(page) {
  const story = { id: 3, slug: 'night-lake', title: '沿着湖畔', content_format: 'markdown', content: '这里是独立正文。', author_username: '月下旅人', published_at: '2026-10-06T08:00:00Z' };
  const photo = { id: 'gallery-sky', url: '/evening.webp', access_url: '/evening.webp', title: '天边', metadata: { title: '天边' } };
  await page.route('**/evening.webp', route => route.fulfill({ path: 'src/frontend/assets/navigation/gallery-yachiyo.webp', contentType: 'image/webp' }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?hub-preview/, route => route.fulfill({
    json: { success: true, data: { article: story, messages: [], gallery: photo, highlights: [photo] } }
  }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\?/, route => route.fulfill({
    json: { success: true, data: [story, { ...story, id: 4, title: '花火' }, { ...story, id: 5, title: '夏夜' }] }
  }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/live\//, route => route.fulfill({ json: { success: true, data: story } }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\/3\/messages/, route => route.fulfill({ json: { success: true, data: [] } }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route => route.fulfill({ json: { success: true, data: { assets: [photo] } } }));
  await page.route(/\/api\/assets\/gallery\/gallery-sky\/comments\?/, route => route.fulfill({ json: { success: true, data: { items: [], total: 0 } } }));
}

test('the Hub opens a specific story preview and the complete curated shelf', async ({ page }) => {
  await content(page);
  await page.goto('/hub');
  await page.locator('#picks').scrollIntoViewIfNeeded();
  await page.locator('#picks .story-tile .tile-peek').click();
  await expect(page.locator('.story-peek')).toContainText('沿着湖畔');
  await page.locator('.story-peek .peek-close').click();
  await page.locator('#picks .edition-more').click();
  await expect(page).toHaveURL(/\/picks$/);
  const tiles = page.locator('.picks-page .artwork-card:visible');
  await expect(tiles).toHaveCount(4);
  await expect(tiles.nth(0)).toContainText('天边');
  await expect(tiles.nth(1)).toContainText('沿着湖畔');
  const filter = label => page.locator('.picks-filter [data-ui="choice"]').filter({ hasText: label }).click();
  await filter('画作');
  await expect(tiles).toHaveCount(1);
  await tiles.first().locator('.gallery-open').click();
  await expect(page.locator('.gallery-viewer .note-login')).toBeVisible();
  await page.locator('.gallery-viewer-close').click();
  await filter('文章');
  await expect(tiles).toHaveCount(3);
  await tiles.first().locator('.tile-peek').click();
  await page.locator('.story-peek a').click();
  await expect(page).toHaveURL(/\/articles\/3\/night-lake/);
  await expect(page.locator('.article-content')).toContainText('这里是独立正文。');
  await page.goBack();
  await expect(page.locator('.picks-filter')).toBeVisible();
  await expect(page.locator('.story-peek')).toHaveCount(0);
});

test('footer and page directory connect search, groups and working deep links', async ({ page }) => {
  await page.goto('/about');
  const footer = page.locator('.site-footer');
  await footer.getByRole('button', { name: '回到顶部' }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await footer.locator('a[href="/pages"]').click();
  await expect(page.locator('.atlas-cover')).toBeVisible();
  await page.locator('.atlas-nav [data-group=room]').click();
  await expect(page.locator('.atlas-group')).toHaveCount(1);
  await expect(page.locator('.atlas-group a[href="/room/settings"]')).toBeVisible();
  const query = page.locator('.atlas-find input');
  await query.fill('no pages matching this query');
  await expect(page.locator('.atlas-empty')).toBeVisible();
  await query.fill('/picks');
  await expect(page.locator('.atlas-group a')).toHaveCount(1);
  await page.locator('.atlas-group a').click();
  await expect(page.locator('.picks-page')).toBeVisible();
  await page.goto('/online');
  await expect(page.locator('.atlas-compact a[href="/gallery"]')).toBeVisible();
  await expect(page.locator('.atlas-compact a[href="/admin"]')).toHaveCount(0);
  await page.locator('.atlas-compact a[href="/gallery"]').click();
  await expect(page.locator('.gallery-page')).toBeVisible();
});
