const { test, expect } = require('../e2e-fixtures.cjs');

const preview = /\/api\/(?:live\/[^/]+\/)?hub-preview(?:\?|$)/;
const listing = /\/api\/(?:live\/[^/]+\/)?articles\?/;

test('a direct visit preloads only the first portrait and fetches seasonal artwork on demand', async ({ page }) => {
  const images = [];
  page.on('request', request => {
    if (request.resourceType() === 'image') images.push(request.url());
  });
  await page.addInitScript(() => localStorage.setItem('tsukuyomi_season_theme_v1', JSON.stringify({ mode: 'winter' })));
  await page.goto('/hub');
  const hero = page.locator('.home-hero[data-art-season="winter"] .home-hero-art');
  await expect.poll(() => hero.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  const src = await hero.evaluate(img => img.currentSrc);
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(1);
  expect(await page.locator('link[rel="preload"][as="image"]').evaluate(link => link.href)).toBe(src);
  expect(images.filter(url => url === src)).toHaveLength(1);

  expect(src).toContain('still-yachiyo');
  await page.locator('.hero-expand').click();
  const expanded = page.locator('dialog.hero-lightbox');
  await expect(expanded).toBeVisible();
  await expanded.getByRole('button', { name: '查看季节插画' }).click();
  await expect(expanded.locator('img')).not.toHaveAttribute('src', /still-yachiyo/);
  await page.keyboard.press('Escape');
  await expect(expanded).toHaveCount(0);
  await expect(page.locator('.hero-expand')).toBeFocused();
  await expect(hero).toHaveCount(1);
  await expect(hero).not.toHaveAttribute('src', new RegExp('still-yachiyo'));
  const seasonal = await hero.evaluate(img => img.currentSrc);
  await expect.poll(() => hero.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  expect(images.filter(url => url === seasonal)).toHaveLength(1);
  images.length = 0;
  await page.goto('/login');
  await expect(page.locator('#loginAccount')).toBeVisible();
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(0);
  expect(images).not.toContain(src);
  expect(images).not.toContain(seasonal);
});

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
  await expect(page.locator('#journal-title')).toBeFocused();
  await expect(page.locator('.home-error')).toHaveCount(0);
  expect(requests).toBe(2);
});

for (const slow of ['preview', 'listing']) {
  test(`Hub renders the first useful result without waiting for the ${slow}`, async ({ page }) => {
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    const hold = kind => kind === slow ? delayed : Promise.resolve();
    await page.route(preview, async route => {
      await hold('preview');
      await route.fulfill({ json: { success: true, data: { messages: [{ id: 101, author: '旅人', content: '独立的留言' }] } } });
    });
    await page.route(listing, async route => {
      await hold('listing');
      await route.fulfill({ json: { success: true, data: [{ id: 101, title: '独立的文章' }] } });
    });
    try {
      await page.goto('/hub');
      if (slow === 'preview') {
        await expect(page.locator('.featured-story')).toContainText('独立的文章');
        await expect(page.locator('.home-messages .ts-skeleton')).toBeVisible();
      } else {
        await expect(page.locator('.home-message')).toContainText('独立的留言');
        await expect(page.locator('.home-journal .ts-skeleton')).toBeVisible();
      }
    } finally { release(); }
    await expect(page.locator('.hub')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.featured-story')).toContainText('独立的文章');
    await expect(page.locator('.home-message')).toContainText('独立的留言');
  });
}

test('four portraits link to the matching Wiki and switching never loses a draft', async ({ page }) => {
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const cast = page.locator('.hero-faces button');
  await expect(cast).toHaveCount(4);
  await page.locator('#home-chat').fill('月夜的风');
  for (const [index, slug] of ['yachiyo', 'kaguya', 'iroha', 'akira'].entries()) {
    await cast.nth(index).click();
    await expect(page.locator('.hero-profile')).toHaveAttribute('href', '/wiki/characters/' + slug);
    const art = page.locator('.home-hero-art[src*="still-' + slug + '"]');
    await expect.poll(() => art.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('#home-chat')).toHaveValue('月夜的风');
  }
  await page.locator('.hero-profile').click();
  await expect(page).toHaveURL(/\/wiki\/characters\/akira$/);
  await expect(page.locator('main h1')).toContainText('帝アキラ');
});
