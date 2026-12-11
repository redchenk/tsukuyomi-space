const { test, expect } = require('../e2e-fixtures.cjs');

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('stage clears empty filters without discarding the chosen sort', async ({ page }) => {
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\?/, route => {
    const params = new URL(route.request().url()).searchParams;
    const data = params.has('q') ? [] : [{ id: 10, title: '春日', category: '技术' }];
    return route.fulfill({ json: { success: true, data, pagination: { page: 1, totalPages: 1, total: data.length } } });
  });
  await page.goto('/stage?q=none&sort=featured&category=技术&page=2');
  await page.locator('.stage-page .ui-empty button').click();
  await expect(page.locator('.journal-title')).toHaveText('春日');
  expect(new URL(page.url()).search).toBe('?sort=featured');
  await expect(page.locator('.journal-search input')).toHaveValue('');
});

test('gallery placeholders reserve the two mobile columns and retry the failed page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  const pages = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, async route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page'));
    pages.push(current);
    if (pages.length === 1) await gate;
    if (pages.length === 2) return route.fulfill({ json: { success: false, message: '读取失败' } });
    const assets = [1, 2].map(id => ({ id: current * 10 + id, url: '/favicon.ico', metadata: { title: `图 ${current}-${id}` } }));
    return route.fulfill({ json: { success: true, data: { assets, pagination: { page: current, total: 14, totalPages: 2 } } } });
  });
  await page.goto('/gallery');
  const slots = page.locator('.gallery-grid .ts-skeleton-media');
  const shapes = list => list.evaluateAll(nodes => nodes.slice(0, 2).map(node => [node.offsetWidth, node.offsetHeight]));
  let before;
  try {
    await expect(slots.first()).toBeVisible();
    await expect(page.locator('.gallery-grid.ts-skeleton')).toHaveCSS('animation-name', 'none');
    before = await shapes(slots);
    expect(before[0][0]).toBeLessThan(160);
    await page.setViewportSize({ width: 1280, height: 820 });
    const media = await slots.first().boundingBox();
    const body = await page.locator('.gallery-grid .ts-skeleton-body').first().boundingBox();
    expect(body.y).toBeGreaterThanOrEqual(media.y + media.height - 1);
    await page.setViewportSize({ width: 320, height: 820 });
  } finally { release(); }
  const thumbs = page.locator('.gallery-thumb');
  await expect(thumbs).toHaveCount(2);
  expect(await shapes(thumbs)).toEqual(before);
  await page.locator('.gallery-pagination button').last().click();
  await expect(page.locator('.gallery-empty[role=alert]')).toContainText('读取失败');
  await page.locator('.gallery-empty button').click();
  await expect(page.locator('.gallery-card-title').first()).toHaveText('图 2-1');
  expect(pages).toEqual([1, 2, 2]);
});

test('gallery keeps unavailable thumbnails usable and retries the current preview', async ({ page }) => {
  const asset = { id: 7, url: '/unavailable-image.svg', metadata: { title: '月色' } };
  let retry = false;
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route =>
    route.fulfill({ json: { success: true, data: { assets: [asset] } } }));
  await page.route('**/unavailable-image.svg', route => retry
    ? route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>' })
    : route.fulfill({ status: 404 }));
  await page.goto('/gallery');
  const open = page.locator('.gallery-open');
  await open.scrollIntoViewIfNeeded();
  await expect(page.locator('.gallery-placeholder')).toBeVisible();
  await open.click();
  await expect(page.locator('.gallery-preview-error')).toBeVisible();
  retry = true;
  await page.locator('.gallery-preview-error button').click();
  await expect(page.locator('.gallery-viewer-image img')).toHaveJSProperty('naturalWidth', 24);
  await page.keyboard.press('Escape');
  await expect(page.locator('.gallery-viewer')).toHaveCount(0);
});

test('plaza retries failures and distinguishes filtered results from a new wall', async ({ page }) => {
  let failed = false;
  await page.route(/\/api\/(?:live\/[^/]+\/)?messages\?.*view=plaza/, route => {
    if (!failed) {
      failed = true;
      return route.fulfill({ json: { success: false, message: '读取失败' } });
    }
    return route.fulfill({ json: { success: true, data: { messages: [], pagination: { page: 1, totalPages: 1, total: 0 } } } });
  });
  await page.goto('/plaza');
  const empty = page.locator('.plaza-wall .ui-empty');
  await expect(empty).toHaveAttribute('role', 'alert');
  await empty.locator('button').click();
  await expect(empty.locator('a')).toHaveAttribute('href', /login/);
  await page.locator('.plaza-search').fill('月光');
  await expect(empty.locator('button')).toHaveText('查看全部留言');
  await empty.locator('button').click();
  await expect(page.locator('.plaza-search')).toHaveValue('');
  await expect(page.locator('.plaza-search')).toBeFocused();
});
