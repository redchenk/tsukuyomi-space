const { chooseNavigation, toggleSiteTheme } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

const preview = /\/api\/(?:live\/[^/]+\/)?hub-preview(?:\?|$)/;
const listing = /\/api\/(?:live\/[^/]+\/)?articles\?/;

test('New Year edition follows appearance, preserves the cast and restores the chosen edition', async ({ page }) => {
  let enabled = true;
  await page.route('**/api/settings*', route => route.fulfill({
    json: { success: true, data: { newYear2027Enabled: enabled } }
  }));
  await page.addInitScript(() => {
    const key = 'tsukuyomi_season_theme_v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ mode: 'autumn', hemisphere: 'south' }));
  });
  const requests = [];
  page.on('request', request => {
    if (request.resourceType() === 'image' && /\/(first-sun|midnight)-/.test(request.url())) requests.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const image = page.locator('.home-hero-art');
  const toggle = page.locator('.new-year-slide');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'new-year');
  await expect(page.locator('.new-year-greeting')).toContainText('元旦快乐');
  await expect(page.locator('.hero-faces button')).toHaveCount(12);
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  const first = await image.evaluate(img => img.currentSrc);
  expect(first).toContain('first-sun-');
  expect(requests).toEqual([first]);
  expect(await page.locator('link[rel="preload"][as="image"]').evaluate(link => link.href)).toBe(first);
  await toggleSiteTheme(page);
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', /midnight-/);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.hero-expand').click();
  await expect(page.locator('dialog.hero-lightbox img')).toHaveAttribute('src', /midnight-/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hero-expand')).toBeFocused();
  await page.locator('.hero-faces button').nth(1).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', /still-kaguya/);
  await toggle.click();
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', /midnight-/);
  await chooseNavigation(page, '.header-account');
  await page.locator('.site-season-picker summary').click();
  const mode = page.locator('#site-season-mode');
  await mode.selectOption('winter');
  await expect(toggle).toHaveCount(0);
  await expect(page.locator('.new-year-greeting')).toHaveCount(0);
  await mode.selectOption('new-year');
  await expect(toggle).toBeVisible();
  await page.reload();
  await expect(image).toHaveAttribute('src', /midnight-/);
  await expect(page.locator('html')).toHaveAttribute('data-season', 'new-year');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  enabled = false;
  await page.goto('/gallery');
  await expect(page.locator('html')).toHaveAttribute('data-season', 'autumn');
  await expect(page.locator('.new-year-seal, option[value="new-year"]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tsukuyomi_season_theme_v1'))))
    .toEqual({ mode: 'autumn', hemisphere: 'south' });
});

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

test('Hub keeps one Wiki link on the selected hero and switching never loses a draft', async ({ page }) => {
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const cast = page.locator('.hero-faces button');
  const slugs = ['yachiyo', 'kaguya', 'iroha', 'akira', 'rai', 'noi', 'roka', 'mami', 'fushi', 'doge', 'otako', 'terukoto'];
  await expect(cast).toHaveCount(slugs.length);
  await expect(page.locator('.home-discover a[href^="/wiki"]')).toHaveCount(0);
  await expect(page.locator('.hub a[href^="/wiki/characters/"]')).toHaveCount(1);
  await page.locator('#home-chat').fill('月夜的风');
  for (const [index, slug] of slugs.entries()) {
    await cast.nth(index).click();
    await expect(page.locator('.hero-count')).toHaveText(String(index + 1).padStart(2, '0') + ' / 12');
    await expect(page.locator('.hero-profile')).toHaveAttribute('href', '/wiki/characters/' + slug);
    const art = page.locator('.home-hero-art[src*="still-' + slug + '"]');
    await expect.poll(() => art.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('#home-chat')).toHaveValue('月夜的风');
  }
  await page.getByRole('button', { name: '下一位', exact: true }).click();
  await expect(cast.first()).toBeInViewport({ ratio: 1 });
  await cast.first().press('ArrowLeft');
  await expect(cast.last()).toBeFocused();
  await cast.last().press('Enter');
  await expect(page.locator('.home-hero')).toHaveAttribute('data-person', 'terukoto');
  await page.getByRole('button', { name: '下一位', exact: true }).click();
  await expect(page.locator('.home-hero')).toHaveAttribute('data-person', 'yachiyo');
  await page.getByRole('button', { name: '上一位', exact: true }).click();
  await expect(cast.last()).toBeInViewport({ ratio: 1 });
  const clipped = await page.locator('.hero-faces').evaluate(strip => {
    const { left, right } = strip.getBoundingClientRect();
    return [...strip.querySelectorAll('button')].some(button => {
      const rect = button.getBoundingClientRect();
      const inside = Math.min(right, rect.right) - Math.max(left, rect.left);
      return inside > 1 && inside < rect.width - 1;
    });
  });
  expect(clipped).toBe(false);
  await page.locator('.hero-profile').click();
  await expect(page).toHaveURL(/\/wiki\/characters\/terukoto$/);
  await expect(page.locator('main h1')).toContainText('乙事照琴');
});

test('home paints its public selection while a private reaction read stalls and can retry without a second shelf fetch', async ({ page, baseURL }, info) => {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture account only.');
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'badge-' + info.project.name, password: 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  // Let the fixture finish the initial session change before entering the
  // account-scoped route cache, just like the sign-in screen.
  await page.goto('/user-center');
  await expect(page.locator('#ucBio')).toBeEnabled();
  const photo = { id: 'longshore', url: '/shore-photo.svg', title: '春潮', author: 'Moon', username: 'Moon', comment_count: 7, like_count: 8 };
  await page.route('**/shore-photo.svg', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="300"><rect width="512" height="300" fill="#176869"/></svg>'
  }));
  let list = 0, calls = 0, release;
  const pending = new Promise(resolve => { release = resolve; });
  page.on('request', request => { if (/\/assets\/gallery\?/.test(request.url())) list++; });
  await page.route(preview, route => route.fulfill({ json: {
    success: true, data: { article: null, messages: [], gallery: photo, highlights: [photo] }
  } }));
  await page.route('**/api/assets/gallery-likes?*', async route => {
    if (++calls === 1) {
      await pending;
      return route.fulfill({ status: 503, json: { success: false } });
    }
    return route.fulfill({ json: { success: true, data: [{ id: photo.id, viewer_liked: true, viewer_bookmarked: true, like_count: 11 }] } });
  });
  await page.goto('/hub');
  const card = page.locator('#picks .gallery-card').filter({ hasText: '春潮' });
  const saved = card.locator('.gallery-save');
  try {
    await page.locator('#picks').scrollIntoViewIfNeeded();
    await expect.poll(() => calls).toBe(1);
    const artwork = card.locator('.artwork-frame img');
    await expect(artwork).toHaveAttribute('src', '/shore-photo.svg');
    await expect.poll(() => artwork.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(card.locator('.photo-count')).toHaveText('7');
    await expect(saved).toBeDisabled();
  } finally { release(); }
  await page.getByRole('button', { name: '重新同步点赞与收藏' }).click();
  await expect(saved).toBeEnabled();
  await expect(saved).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.gallery-like-count')).toHaveText('11');
  expect(list).toBe(0);
});
