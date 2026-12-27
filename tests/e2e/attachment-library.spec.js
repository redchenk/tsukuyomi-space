const { test, expect } = require('../e2e-fixtures.cjs');

test('a cookie-only visit can filter files and copy permanent links without eagerly downloading the library', async ({ page, baseURL }) => {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Temporary test account only.');
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
  });
  const records = Array.from({ length: 32 }, (_, i) => ({
    id: 'library-' + i, metadata: { title: i === 0 ? '湖光.webp' : '月下'.repeat(32) + i + '.webp' },
    mime_type: ['video/mp4', 'audio/ogg', 'application/pdf'][i - 3] || 'image/webp',
    storage_key: 'file/' + 'x'.repeat(120), access_url: '/library-' + i + '.webp?temporary=1',
    markdown_url: '/api/assets/proxy/library-' + i
  }));
  const requests = [];
  await page.route(/\/library-\d+\.webp/, route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/library-1.webp') return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: 'image/webp', path: 'src/frontend/assets/walk/' + ['town', 'singer', 'gate', 'canal'][Number(path.match(/\d+/)[0]) % 4] + '.webp' });
  });
  await page.route(/\/api\/assets\?/, route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.has('scope')).toBe(false);
    const type = params.get('type');
    const assets = records.filter(r => type === 'all' || r.mime_type.startsWith(type));
    return route.fulfill({ json: { success: true, data: { assets, pagination: { page: 1, totalPages: 1 } } } });
  });
  await page.goto('/attachments');
  const cards = page.locator('.attachments-card');
  await expect(cards).toHaveCount(records.length);
  await expect.poll(() => cards.first().locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(cards.nth(1).locator('.asset-failed')).toBeVisible();
  await expect(cards.last().locator('img')).not.toHaveAttribute('src', /.+/);
  expect(requests).not.toContain('/library-31.webp');
  await expect(page.locator('.attachments-card :is(audio,video)[preload="none"]')).toHaveCount(2);
  await cards.first().locator('.asset-preview').click();
  expect(await page.evaluate(() => window.copied)).toBe('![湖光.webp](/api/assets/proxy/library-0)');
  await page.screenshot({ path: test.info().outputPath('library.png') });
  await page.locator('.asset-types').getByText('视频', { exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator('video')).toBeVisible();
  await page.locator('.asset-types').getByText('图片', { exact: true }).click();
  await expect(cards).toHaveCount(29);
  await cards.last().scrollIntoViewIfNeeded();
  await expect.poll(() => cards.last().locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
