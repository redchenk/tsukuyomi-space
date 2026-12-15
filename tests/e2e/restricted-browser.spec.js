const { test, expect } = require('../e2e-fixtures.cjs');

test.describe('Storage denied', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      for (const key of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, key, {
          configurable: true,
          get() { throw new DOMException('Browser storage is disabled', 'SecurityError'); }
        });
      }
    });
  });

  test('public routes and account entry stay available', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [url, selector] of [
      ['/', '.access-page'], ['/hub', '.hub'], ['/stage', '.stage-page'], ['/gallery', '.gallery-page'],
      ['/plaza', '.plaza-page'], ['/wiki', '.wiki-page'], ['/login', '.auth-page-login']
    ]) {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#boot-splash'), url).toHaveCount(0);
      await expect(page.locator('main' + selector), url + ' / ' + errors.join(' | ')).toBeVisible();
      expect(errors, url).toEqual([]);
    }
  });

  test('room preferences report write failure and preserve the unsaved values', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/room/settings?section=model');
    const scale = page.locator('#room-model-settings input').first();
    await scale.press('End');
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(page.locator('.plaza-toast[role=alert]')).toContainText('存储不可用');
    await expect(page.locator('.settings-save-state')).toContainText('未保存');
    await expect(scale).toHaveValue('160');
    expect(errors).toEqual([]);
  });
});

test.describe('Text-first response', () => {
  test.use({ javaScriptEnabled: false });

  test('a reader without scripts can see the Wiki, its images and follow a real entry', async ({ page, baseURL }) => {
    // Do not contact external portrait hosts.
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === new URL(baseURL).origin) return route.continue();
      return route.abort();
    });
    await page.goto('/wiki');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const image = page.locator('main img').first();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(item => item.naturalWidth)).toBeGreaterThan(0);
    const link = page.locator('a[href*="/wiki/characters/kaguya"]').first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/wiki\/characters\/kaguya$/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText('辉夜');
  });
});
