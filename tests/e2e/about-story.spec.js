const { test, expect } = require('../e2e-fixtures.cjs');

test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });

const scroll = (page, top) => page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), top);

test('About opens both sides of the cover, unfolds the strip, connects the pieces and assembles the album', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/about');
  const hero = page.locator('.home-hero');
  const tiles = page.locator('.home-hero__mosaic-tile');
  await expect(page.locator('.home-hero__cover-card')).toHaveCount(36);
  await expect(tiles).toHaveCount(24);
  await page.locator('.about-scroll').click();
  await expect(hero).toHaveAttribute('data-cover-state', 'open');
  await expect(page.locator('.home-hero__mosaic-grid .home-hero__line-row')).toBeVisible();
  await scroll(page, 420);
  await expect(page.locator('[data-strip]').first()).toHaveCSS('opacity', '1');
  await expect(tiles.first()).toHaveCSS('opacity', '0');
  await scroll(page, 1480);
  await expect(page.locator('[data-hero-mosaic-links]')).toHaveCSS('opacity', '1');
  await expect.poll(() => tiles.evaluateAll(nodes => nodes.filter(tile => tile.style.opacity === '1').length)).toBe(24);
  await scroll(page, 2740);
  await expect(page.locator('.home-hero__mosaic-complete')).toHaveCSS('opacity', '1');
  await expect(page.locator('.home-hero__mosaic-grid')).toBeHidden();
  await scroll(page, 3900);
  await expect(page.locator('.home-hero__dialogue-bubble')).toContainText('欢迎');
  await page.locator('.home-hero__dialogue-trigger').click();
  await expect(page.locator('.home-hero__dialogue-bubble')).toContainText('花瓣');
  await expect(hero).toHaveAttribute('data-plate', '1');
  await scroll(page, 0);
  await page.locator('.about-close').click();
  await expect(hero).toHaveAttribute('data-cover-state', 'closed');
  await expect(page.locator('.about-scroll')).toBeVisible();
  expect(errors).toEqual([]);
});

test('About map expands, swipes and opens the season deck without leaving the page', async ({ page }) => {
  await page.goto('/about');
  await page.locator('.fushi-pull').click();
  await page.locator('.about-shortcuts a[href$="#map"]').click();
  await expect(page).toHaveURL(/\/about#map$/);
  const map = page.locator('#map');
  await expect(map).toBeInViewport({ ratio: .98 });
  await page.locator('[data-guide-card="posts"] h3 button').click();
  await expect(map).toHaveAttribute('data-guide-detail', 'on');
  const top = page.locator('.post-card[data-on]');
  const original = await top.locator('img').getAttribute('src');
  const rect = await top.boundingBox();
  await page.mouse.move(rect.x + rect.width * .8, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * .2, rect.y + rect.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(top.locator('img')).not.toHaveAttribute('src', original);
  const viewer = page.locator('.about-viewer');
  await expect(viewer).toHaveCount(0);
  await top.click();
  await expect(viewer).toBeVisible();
  await viewer.getByRole('button', { name: '放大' }).click();
  await expect(viewer.locator('.about-viewer-photo')).toHaveClass(/zoom/);
  const before = await viewer.locator('img').getAttribute('src');
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('img')).not.toHaveAttribute('src', before);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await page.locator('[data-guide-card="index"] h3 button').click();
  await expect(page.locator('.acc__card[href="/stage"]')).toBeVisible();
  await page.locator('[data-guide-card="contact"] h3 button').click();
  await expect(page.locator('.guide-links a').first()).toBeVisible();
});

test('scrolling opens and refolds the parasol on the way to the letter, gallery and postcard', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/about#parasol-start');
  const journal = page.locator('#journey');
  const start = await journal.evaluate(el => el.getBoundingClientRect().top + window.scrollY - window.innerHeight);
  const height = await page.locator('[data-scenes-viewport]').evaluate(el => el.clientHeight);
  const reveal = progress => scroll(page, start + 6 * height * progress);
  const parasol = page.locator('[data-parasol]');
  const frame = parasol.locator('[data-parasol-frame]');
  // Sample the painted silhouette, excluding transparent space. The canvas
  // box alone can't distinguish a furled umbrella from an empty frame.
  const coverage = () => frame.evaluate(canvas => {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    let filled = 0;
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        if (data[4 * (y * width + x) + 3] > 180) filled += 16;
      }
    }
    return filled / Math.min(width, height) ** 2;
  });
  await expect(parasol).toHaveAttribute('data-moving', '');
  await expect(frame).toHaveCSS('opacity', '1');
  const folded = await coverage();
  expect(folded).toBeGreaterThan(.01);
  expect(folded).toBeLessThan(.05);
  const foldedY = await page.evaluate(() => scrollY);
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, height * .5);
  await expect.poll(coverage).toBeGreaterThan(.09);
  expect(await coverage()).toBeLessThan(.23);
  await page.locator('#parasol').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  await expect.poll(coverage).toBeGreaterThan(.46);
  expect(await coverage()).toBeLessThan(.58);
  await expect(parasol.locator('[data-parasol-sky]')).toHaveCSS('opacity', '1');
  // The camera passes under the spinning canopy, then the centre clears.
  await reveal(.07);
  await expect.poll(coverage).toBeGreaterThan(1.4);
  await expect.poll(() => frame.evaluate(el => +el.style.opacity)).toBeLessThan(.9);
  await reveal(.25);
  await expect(parasol).toBeHidden();
  await expect(page.locator('[data-blinds-stage]')).toBeVisible();
  await expect(page.locator('[data-intro-key]')).toHaveCount(6);
  await reveal(.82);
  await expect(page.locator('[data-scenes-portal]')).toBeVisible();
  await expect(page.locator('[data-scenes-portal-image]')).toHaveJSProperty('complete', true);
  await reveal(1);
  await expect(page.locator('[data-scenes-window]')).toHaveCSS('opacity', '1');
  await expect(page.locator('[data-home-blinds-scene]')).toHaveCount(7);
  await expect(page.locator('[data-scene-burn]')).toHaveCount(2);
  await scroll(page, start + 6 * height + 2600);
  await expect(page.locator('[data-scene-index="3"]')).toBeInViewport();
  await scroll(page, start + 7.45 * height + 5200);
  await expect(page.locator('[data-journey-postcard] [data-scene-print]')).toBeVisible();
  await expect(page.locator('[data-journey-postcard] cite')).toHaveCSS('opacity', '1');
  await reveal(1);
  await expect(page.locator('[data-scene-index="6"] [data-scene-print]')).toHaveCount(1);
  await reveal(.07);
  await expect(parasol).toBeVisible();
  await expect.poll(coverage).toBeGreaterThan(.46);
  await scroll(page, foldedY);
  await expect.poll(coverage).toBeCloseTo(folded, 2);
  await scroll(page, 1500);
  await expect(parasol).toBeHidden();
  await expect(page.locator('[data-hero-mosaic-links]')).toHaveCSS('opacity', '1');
  expect(errors).toEqual([]);
});

test('About wheel travel turns one page at a time and releases the scroll on exit', async ({ page }) => {
  await page.goto('/about');
  const hero = page.locator('.home-hero');
  await expect(hero).toHaveAttribute('data-cover-state', 'closed');
  await page.mouse.move(880, 295);
  await page.mouse.wheel(0, 120);
  await expect(hero).toHaveAttribute('data-cover-state', 'open');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.mouse.wheel(0, 1440);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1380);
  await expect(page.locator('[data-hero-mosaic-links]')).toHaveCSS('opacity', '1');
  await page.mouse.wheel(0, -1600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.mouse.wheel(0, -120);
  await expect(hero).toHaveAttribute('data-cover-state', 'closed');
  await page.locator('.about-actions a[href$="#guide"]').click();
  await expect(page.locator('#guide h1')).toBeInViewport();
  await page.locator('#guide a[href="/pages"]').click();
  await expect(page).toHaveURL(/\/pages$/);
  await expect(hero).toHaveCount(0);
});

test('a direct About puzzle link opens the scattered pieces in dark mode', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tsukuyomi_theme', 'dark');
    localStorage.setItem('lang', 'en');
  });
  await page.goto('/about#puzzle');
  await expect(page.locator('.home-hero')).toHaveAttribute('data-cover-state', 'open');
  await expect(page.locator('[data-hero-mosaic-links]')).toHaveCSS('opacity', '1');
  await expect(page.locator('.home-hero__title').first()).toHaveText('春信');
  await expect(page.locator('.home-hero__mosaic-grid .home-hero__line-row')).toContainText('moonlight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('About map switches real counters, follows the latest post and copies the site feed', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { write: async ([item]) => { window.copiedRss = await (await item.getType('text/plain')).text(); } }
  }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?site-feed\?/, route => route.fulfill({ json: {
    success: true,
    data: {
      stats: { articles: 127, galleryItems: 9, pixelArtworks: 1, plazaMessages: 27, users: 38, todayVisitors: 4 },
      items: [{ title: '月夜的小屋', url: 'https://yachiyo.hk/plaza#msg-1' }]
    }
  } }));
  await page.goto('/about#map');
  const map = page.locator('#map');
  await expect(map).toBeInViewport({ ratio: .95 });
  const section = id => map.locator('[data-guide-card="' + id + '"] h3 button').click();
  await section('stats');
  await expect(map.locator('.stat-card__value').first()).toHaveText('127');
  await map.locator('.map-tabs').getByText('画卷幕后').click();
  await expect(map.locator('.stat-card').nth(1)).toContainText('拼图片数24');
  await map.locator('.map-tabs').getByText('社区动态').click();
  await expect(map.locator('.stat-card').first()).toContainText('公开文章127');
  await section('index');
  await expect(map.locator('.map-latest')).toBeVisible();
  await expect(map.locator('.map-latest')).toHaveAttribute('href', '/plaza#msg-1');
  await section('contact');
  await expect(map.locator('.guide-links a')).toHaveCount(6);
  await map.getByRole('button', { name: '复制订阅地址' }).click();
  await expect.poll(() => page.evaluate(() => window.copiedRss)).toBe(new URL('/rss.xml', page.url()).href);
});

test('About map keeps its offline guide and actions at double text size with reduced motion', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(/\/api\/(?:live\/[^/]+\/)?site-feed\?/, route => route.fulfill({ status: 503 }));
  await page.goto('/about#map');
  const map = page.locator('#map');
  await expect(map).toBeInViewport({ ratio: .8 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await map.locator('[data-guide-card="stats"] h3 button').click();
  await expect(map.locator('.map-tabs')).toHaveCount(0);
  await expect(map.locator('.stat-card').nth(1)).toContainText('拼图片数24');
  await map.locator('[data-guide-card="contact"] h3 button').click();
  const detail = map.locator('.guide-card--active .guide-card__detail');
  await expect(detail).toBeVisible();
  expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await detail.locator('a[href$="#support"]').click();
  await expect(page).toHaveURL(/\/about#support$/);
  await expect(page.locator('#support')).toBeInViewport();
  await expect(page.locator('#support-info')).toBeVisible();
  expect(errors).toEqual([]);
});

test('About map stays usable during a slow public read and after a cancelled one', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const endpoint = /\/api\/(?:live\/[^/]+\/)?site-feed\?/;
  let attempts = 0;
  await page.route(endpoint, async route => {
    if (++attempts > 1) return route.abort('aborted');
    // Exercise a response slower than the old 6.5 s cutoff on overseas routes.
    await new Promise(resolve => setTimeout(resolve, 7200));
    await route.fulfill({ json: { success: true, data: {
      stats: { articles: 135, galleryItems: 2, pixelArtworks: 1, plazaMessages: 6, users: 8, todayVisitors: 3 }
    } } });
  });
  await page.goto('/about#map');
  const map = page.locator('#map');
  const first = map.locator('.stat-card__value').first();
  await expect(first).toHaveText('36');
  await expect(first).toHaveText('135', { timeout: 16000 });
  const cancelled = page.waitForEvent('requestfailed', request => endpoint.test(request.url()));
  await page.reload();
  await cancelled;
  await map.locator('[data-guide-card="stats"] h3 button').click();
  await expect(first).toHaveText('36');
  await expect(map.locator('.map-tabs')).toHaveCount(0);
  expect(errors).toEqual([]);
});
