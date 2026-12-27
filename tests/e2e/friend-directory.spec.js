const { test, expect } = require('../e2e-fixtures.cjs');

test('directory search, status disclosure, guest preview and moderated application', async ({ page, baseURL }, info) => {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture only.');
  const directory = [
    ['MmzMing的知识库', 'https://tblog.mmzhiku.xyz/', '哈基米，南北绿豆'],
    ['二叉树树', 'https://2x.nz/', ''],
    ['同学的小站', 'https://redchenk.com/', '']
  ].map(([name, url, description], id) => ({
    name, url, description, id: id + 1, monitor_status: 'online', response_time_ms: 71,
    has_backlink: true, last_checked_at: '2026-01-01T00:00:00Z', screenshot_url: '/icons/test.png'
  }));
  let saves = 0, thirdParty = 0, screenshots = 0, fail = true;
  await page.route('https://preview.invalid/**', route => { thirdParty++; return route.abort(); });
  await page.route('**/icons/test.png', route => { screenshots++; return route.fulfill({ status: 404 }); });
  await page.route(/\/api\/(?:live\/[^/]+\/)?friend-links/, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/mine')) return route.fulfill({ json: { success: true, data: [] } });
    if (path.endsWith('/discover-avatar')) return route.fulfill({ json: { success: true, data: { avatar_url: 'https://preview.invalid/icon.png' } } });
    if (request.method() === 'POST') {
      saves++;
      expect(request.postDataJSON().description).toBe('一起望向月亮和湖面');
      return route.fulfill({ json: { success: true, message: '等待审核' } });
    }
    if (fail) {
      fail = false;
      return route.fulfill({ status: 503, json: { success: false, message: '请重试' } });
    }
    return route.fulfill({ json: { success: true, data: directory } });
  });
  await page.goto('/friend-links');
  await expect(page.locator('.neighbor-notice')).toContainText('请重试');
  await page.locator('.neighbor-notice button').click();
  const cards = page.locator('.friend-links-card');
  await expect(cards).toHaveCount(3);
  await expect(cards.first().locator('.artwork-ready')).toBeVisible();
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.locator('.artwork-ready')).toHaveCount(3);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const find = page.getByRole('searchbox', { name: '查找站点' });
  await page.screenshot({ path: info.outputPath('neighbors.png') });
  await find.fill('绿豆 mmz');
  await expect(cards).toHaveCount(1);
  await expect(cards.locator('a')).toHaveAttribute('href', directory[0].url);
  expect(screenshots).toBe(0);
  await cards.locator('summary').click();
  await expect(cards.locator('.neighbor-details')).toContainText('71ms');
  await expect.poll(() => screenshots).toBe(1);
  await find.fill('无效关键字');
  await page.locator('.neighbor-notice button').click();
  await expect(cards).toHaveCount(3);
  await page.locator('main a[href="/friend-links/apply"]').click();
  const name = page.locator('input[name="form-name"]');
  const address = page.locator('input[name="form-url"]');
  const description = page.locator('[minlength="6"]');
  await name.fill('星野来信');
  await address.fill('https://preview.invalid');
  await description.fill('一起望向月亮和湖面');
  await expect(cards).toContainText('星野来信');
  await expect(cards).toContainText('preview.invalid');
  await expect(cards.locator('a')).toHaveCount(0);
  await page.locator('.friend-link-form-actions button').click();
  await expect(page).toHaveURL(/login\?redirect=/);
  expect(saves).toBe(0);
  await page.goBack();
  await expect(name).toHaveValue('星野来信');
  const auth = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'badge-' + info.project.name, password: 'e2e-password' }
  });
  expect(auth.ok()).toBe(true);
  await page.reload();
  const submit = page.locator('.friend-link-form-actions [type=submit]');
  await expect(submit).toBeDisabled();
  await name.fill('星野来信');
  await address.fill('file:///preview.invalid');
  await description.fill('一起望向月亮和湖面');
  await expect(submit).toBeDisabled();
  await address.fill('https://preview.invalid');
  await page.locator('.friend-link-avatar-action').click();
  await expect(page.locator('.friend-link-avatar-entry input')).toHaveValue('https://preview.invalid/icon.png');
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.locator('.friend-link-success')).toContainText('等待审核');
  expect(saves).toBe(1);
  expect(thirdParty).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
