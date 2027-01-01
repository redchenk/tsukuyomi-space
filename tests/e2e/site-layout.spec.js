const { test, expect } = require('../e2e-fixtures.cjs');

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
});

test('missing links offer a relevant route back without an application bundle', async ({ page }) => {
  for (const [path, href] of [
    ['/article', '/stage'],
    ['/wiki/characters/no-such-entry', '/wiki'],
    ['/users/no-such-profile', '/plaza'],
    ['/pixel?art=missing', '/pixel'],
    ['/room/shared/expired-preview', '/room']
  ]) {
    const response = await page.goto(path);
    expect(response.status(), path).toBe(404);
    expect(response.headers()['x-robots-tag'] || await page.locator('meta[name="robots"]').getAttribute('content')).toContain('noindex');
    await expect(page.locator('main a')).toHaveAttribute('href', href);
    await expect(page.locator('main h1')).toBeInViewport();
    if (href !== '/stage') await expect(page.locator('main h1')).not.toContainText('文章不存在');
    if (href === '/room') {
      expect(response.headers()['cache-control']).toContain('no-store');
      await expect(page.locator('body')).not.toContainText('expired-preview');
    }
  }
});

test('guest, denied, retry and empty inbox states each have a usable next step', async ({ page }) => {
  await page.goto('/notifications');
  const inbox = page.locator('.notifications-shell');
  await expect(inbox.locator('a')).toHaveAttribute('href', '/login?redirect=/notifications');
  await expect(inbox.getByRole('alert')).toHaveCount(0);
  let status = 403;
  await page.route('**/api/user/notifications?*', route => route.fulfill({
    status, json: status === 200 ? { success: true, data: [], unread: 0 } : { success: false }
  }));
  await page.reload();
  await expect(inbox.locator('a')).toHaveAttribute('href', '/hub');
  status = 503;
  await page.reload();
  await expect(inbox.getByRole('alert')).toBeVisible();
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
  const retry = inbox.locator('.notifications-actions .primary-btn');
  await expect(retry).toBeEnabled();
  status = 200;
  await retry.press('Enter');
  await expect(inbox.locator('a')).toHaveAttribute('href', '/plaza');
  await expect(inbox.getByRole('alert')).toHaveCount(0);
});

test('mobile wiki closes the directory and focuses the selected section below sticky elements', async ({ page }) => {
  await page.goto('/wiki/terms/tsukuyomi');
  const menu = page.locator('.wiki-mobile-contents');
  await menu.locator('summary').click();
  const link = menu.locator('a').first();
  const hash = await link.getAttribute('href');
  await link.press('Enter');
  await expect(link).toBeHidden();
  await expect(page.locator(hash)).toBeFocused();
  await expect.poll(() => page.evaluate(id => {
    const rect = document.querySelector(id).getBoundingClientRect();
    const menu = document.querySelector('.wiki-mobile-contents').getBoundingClientRect();
    return rect.top >= menu.bottom - 1 && rect.top < innerHeight;
  }, hash)).toBe(true);
});

test('gallery search shows group focus and leaves room for the first row on mobile', async ({ page }) => {
  await page.goto('/gallery');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const field = page.locator('.gallery-search-field');
  await field.locator('input').focus();
  await expect(field).toHaveCSS('outline-style', 'solid');
  const toolbar = await page.locator('.gallery-discovery').boundingBox();
  await expect(page.locator('.mobile-dock')).toHaveCount(0);
  expect(page.viewportSize().height - toolbar.y - toolbar.height).toBeGreaterThan(190);
  await page.keyboard.press('Tab');
  await expect(field.locator('[type=submit]')).toBeFocused();
});

test('narrow header keeps all actions reachable with English labels and double text size', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
  await page.locator('.fushi-pull').click();
  for (const selector of ['.header-theme', '.header-compose', '.header-search', '.header-account']) {
    const control = page.locator('#site-navigation ' + selector);
    await expect(control).toBeInViewport({ ratio: .99 });
    const rect = await control.boundingBox();
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
  await page.locator('.island-more-trigger').click();
  for (const selector of ['.payment-center-link','a[href="/download"]']) {
    const link = page.locator('#site-navigation ' + selector + ':visible');
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport({ ratio: .98 });
  }
});

test('attachment retry uses the failed page and applied query, even with an unfinished edit', async ({ page, baseURL }) => {
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  await page.addInitScript(user => localStorage.setItem('tsukuyomi_user', JSON.stringify(user)), (await login.json()).data.user);
  const attempts = [];
  await page.route(/\/api\/assets\?/, route => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get('page'));
    attempts.push([current, query.get('search')]);
    if (attempts.length === 2) return route.fulfill({ status: 503, json: { success: false, message: '读取失败' } });
    const assets = [{ id: current, metadata: { title: '文件 ' + current } }];
    return route.fulfill({ json: { success: true, data: { assets, pagination: { page: current, totalPages: 2 } } } });
  });
  await page.goto('/attachments');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('.attachments-search-tools input').fill('未提交');
  await page.locator('.attachments-pager button').last().click();
  await expect(page.locator('.attachments-pager')).toHaveCount(0);
  await page.locator('.attachments-status button').click();
  await expect(page.locator('.attachments-card strong')).toHaveText('文件 2');
  await expect(page.locator('.attachments-search-tools input')).toHaveValue('未提交');
  expect(attempts).toEqual([[1, ''], [2, ''], [2, '']]);
});
