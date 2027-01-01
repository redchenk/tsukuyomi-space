const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');
const snapshot = require('../../shared/native-app-release.json');
const { RELEASES_API } = require('../../shared/native-app-release.cjs');

function release(tag) {
  const value = structuredClone(snapshot); const version = tag.slice(1).split('-')[0];
  value.tag_name = tag; value.prerelease = tag.includes('-');
  value.html_url = `https://github.com/redchenk/tsukuyomi-space-app/releases/tag/${tag}`;
  for (const asset of value.assets) {
    asset.name = asset.name.replace(/tsukuyomi-space-\d+\.\d+\.\d+-/, `tsukuyomi-space-${version}-`);
    asset.browser_download_url = `https://downloads.yachiyo.hk/releases/${tag}/${asset.name}`;
  }
  return value;
}
const body = releases => ({ success: true, data: { releases, source: 'distribution', stale: false } });

test('signed-in visitors reach App downloads from More on desktop and small phones', async ({ page, baseURL }) => {
  await page.route('**/api/app/releases', route => route.fulfill({ json: body([snapshot]) }));
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect((await login.json()).success).toBe(true);
  await page.goto('/hub');
  const menu = page.locator('.fushi-pull');
  const link = page.locator('#site-navigation a[href="/download"]:visible');
  for (const width of [320, 332, 390, 861, 1280, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(link).toBeVisible();
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(28);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.locator('#site-navigation .ts-sheet-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(link).toBeHidden();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await menu.click();
  await link.click();
  await expect(page).toHaveURL(/\/download$/);
  await menu.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'Android', exact:true}).click();
  await expect(page.locator('[data-platform="android"] > .download-button')).toBeVisible();
});

test('automatically chooses the newer beta and keeps all six downloads on the chosen version', async ({ page }) => {
  await page.route('**/api/app/releases', route => route.fulfill({ json: body([release('v0.6.10'), release('v0.6.11-beta.1')]) }));
  await page.goto('/download');
  await expect(page.locator('.download-version strong')).toHaveText('v0.6.11-beta.1');
  for (const key of ['windows', 'macos', 'android', 'ohos', 'linux', 'ios']) {
    await expect(page.locator(`[data-platform="${key}"] > .download-button`)).toHaveAttribute('href', /\/v0\.6\.11-beta\.1\//);
  }
  await page.getByRole('button', { name: '正式版', exact: true }).click();
  await expect(page.locator('.download-version strong')).toHaveText('v0.6.10');
  await expect(page.locator('[data-platform="ios"] > .download-button')).toHaveAttribute('href', /ios-arm64-unsigned\.ipa$/);
  await page.getByRole('button', { name: '测试版', exact: true }).click();
  await expect(page.locator('.download-version strong')).toHaveText('v0.6.11-beta.1');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('manual checks discover a new release; later failures keep working download links and show the error', async ({ page }) => {
  let tag = 'v0.6.11-beta.1', failed = false;
  await page.route(RELEASES_API, route => route.abort());
  await page.route('**/api/app/releases', route => failed
    ? route.fulfill({ status: 503, json: { success: false } })
    : route.fulfill({ json: body([release(tag)]) }));
  await page.goto('/download');
  await expect(page.locator('.download-version strong')).toHaveText(tag);
  tag = 'v0.6.12-beta.1';
  await page.getByRole('button', { name: '检查更新', exact: true }).click();
  await expect(page.locator('.download-version strong')).toHaveText(tag);
  failed = true;
  await page.getByRole('button', { name: '检查更新', exact: true }).click();
  await expect(page.locator('.download-status')).toContainText('保留上次获取的发行版');
  await expect(page.locator('[data-platform="android"] > .download-button')).toHaveAttribute('href', /\/v0\.6\.12-beta\.1\//);
});

test('visible page refreshes after the cache interval and stops checking after leaving downloads', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-10T14:00:00Z') });
  let tag = 'v0.6.11-beta.1', calls = 0;
  await page.route('**/api/app/releases', route => { calls++; return route.fulfill({ json: body([release(tag)]) }); });
  await page.goto('/download');
  await expect(page.locator('.download-version strong')).toHaveText(tag);
  tag = 'v0.6.12-beta.1';
  await page.clock.fastForward(300001);
  await expect(page.locator('.download-version strong')).toHaveText(tag);
  const beforeLeave = calls;
  await chooseNavigation(page, '.island-main a[href="/hub"]');
  await expect(page).toHaveURL(/\/hub$/);
  await page.clock.fastForward(600001);
  expect(calls).toBe(beforeLeave);
});

test('first paint waits for current links, then recovers from a site outage using the public catalog', async ({ page }) => {
  let resume;
  const held = new Promise(resolve => { resume = resolve; });
  await page.route('**/api/app/releases', async route => {
    await held;
    await route.fulfill({ status: 503, json: { success: false } });
  });
  const fresh = release('v0.9.1');
  await page.route(RELEASES_API, route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' }, json: [fresh]
  }));
  await page.goto('/download', { waitUntil: 'domcontentloaded' });
  const links = page.locator('.download-page a[href^="https://downloads.yachiyo.hk/"]');
  try {
    await expect(page.locator('.download-version')).toContainText('正在检查更新');
    await expect(page.locator('.download-hero .download-button')).toBeDisabled();
    await expect(page.locator('.download-platform .download-button:disabled')).toHaveCount(6);
    await expect(links).toHaveCount(0);
    await expect(page.locator('.download-web-link')).toHaveAttribute('href', '/room');
  } finally { resume(); }
  await expect(page.locator('.download-version strong')).toHaveText(fresh.tag_name);
  await expect(page.locator('.download-platform a.download-button')).toHaveCount(6);
  expect((await links.evaluateAll(items => items.map(item => item.href)))
    .every(href => fresh.assets.some(asset => href === asset.browser_download_url))).toBe(true);
});

test('an initial outage keeps the verified fallback, guide, checksums and a working retry', async ({ page }) => {
  let offline = true;
  await page.route(RELEASES_API, route => route.abort());
  await page.route('**/api/app/releases', route => offline
    ? route.fulfill({ status: 503, json: { success: false } })
    : route.fulfill({ json: body([release('v0.9.1')]) }));
  await page.goto('/download');
  await expect(page.locator('.download-status')).toContainText('上次验证');
  await expect(page.locator('.download-status a')).toHaveAttribute('href', snapshot.html_url);
  await expect(page.locator('.download-version strong')).toHaveText(snapshot.tag_name);
  await expect(page.locator('.download-platform a.download-button')).toHaveCount(6);
  const hrefs = await page.locator('.download-page a').evaluateAll(links => links.map(a => a.href));
  for (const asset of snapshot.assets.filter(a => a.name !== 'THIRD_PARTY_NOTICES.md')) {
    expect(hrefs).toContain(asset.browser_download_url);
  }
  offline = false;
  await page.locator('.download-version').getByRole('button', { name: /重新检查/ }).click();
  await expect(page.locator('.download-version strong')).toHaveText('v0.9.1');
  await expect(page.locator('.download-version button')).toHaveCount(0);
  await expect(page.locator('.download-status')).toHaveCount(0);
});

test('switches devices, shows the selected package checksum and opens both full previews', async ({ page }) => {
  await page.route('**/api/app/releases', route => route.fulfill({ json: body([snapshot]) }));
  await page.goto('/download');
  for (const name of ['查看桌面端对比图', '查看移动端对比图']) {
    await page.getByRole('button', {name}).click();
    const dialog = page.getByRole('dialog', {name});
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  await page.getByRole('button', {name: 'HarmonyOS', exact:true}).click();
  const current = page.locator('.download-platform:visible');
  await expect(current).toHaveAttribute('data-platform','ohos');
  await current.getByText('文件校验',{exact:true}).click();
  const hap = snapshot.assets.find(asset => asset.name.endsWith('.hap'));
  await expect(current.locator('.download-file details code')).toContainText(hap.digest.slice(7));
  await page.getByRole('button',{name:'全部文件'}).click();
  await expect(current).toHaveCount(6);
  await page.getByRole('button',{name:'按设备选择'}).click();
  await expect(current).toHaveAttribute('data-platform','ohos');
});
