const { test, expect } = require('../e2e-fixtures.cjs');

test('account tabs preserve an unsaved bio and reveal the current section on small screens', async ({ page, baseURL }, info) => {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture only.');
  const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' };
  const login = await page.request.post('/api/auth/login', { headers, data: { username: 'badge-' + info.project.name, password: 'e2e-password' } });
  expect(login.ok()).toBe(true);
  await page.route('**/official-api/**', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.goto('/user-center');
  const paths = page.locator('.account-paths');
  await page.locator('#ucBio').fill('尚未提交的海风');
  await paths.locator('[href*="tab=bookmarks"]').click();
  await expect(page).toHaveURL(/user-center\?tab=bookmarks/);
  await expect(page.locator('#ucBio')).toHaveCount(0);
  const tabs = page.locator('#ucSection');
  if (await tabs.isVisible()) await tabs.selectOption('articles');
  else await page.locator('.uc-tabs .tab-btn').filter({ hasText: '我的文章' }).click();
  await expect(page).toHaveURL(/user-center\?tab=articles/);
  await paths.locator('[href*="tab=bookmarks"]').click();
  await expect(page).toHaveURL(/user-center\?tab=bookmarks/);
  await paths.locator('[href="/user-center"]').click();
  await expect(page.locator('#ucBio')).toHaveValue('尚未提交的海风');
  await page.locator('.uc-edit').click();
  await expect(page.locator('#ucNickname')).toBeFocused();
  await page.locator('#ucBio').fill('');
  for (const path of ['/growth', '/notifications', '/payments']) {
    await paths.locator('[href="' + path + '"]').click();
    await expect(page).toHaveURL(new RegExp(path + '$'));
    await expect(paths.locator('[aria-current]')).toHaveAttribute('href', path);
    await expect(paths.locator('[aria-current]')).toBeInViewport({ ratio: .9 });
  }
  const wallet = page.locator('.payment-wallet');
  await expect(wallet.locator('.payment-balance')).toContainText('¥');
  await wallet.getByRole('button', { name: '隐藏余额' }).click();
  await expect(wallet).not.toContainText('¥');
  await wallet.getByRole('button', { name: '显示余额' }).click();
  await expect(wallet.locator('.payment-balance')).toContainText('¥');
  await page.locator('.payment-section-nav a[href="#orders"]').click();
  await expect(page).toHaveURL(/payments#orders/);
  await expect(page.locator('#orders')).toBeInViewport();
  await expect(page.locator('main')).toContainText('暂时无法读取直供服务');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
