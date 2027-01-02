const { test, expect } = require('../e2e-fixtures.cjs');

const sizes = [{ width: 375, height: 667 }, { width: 360, height: 780 }, { width: 390, height: 844 }, { width: 430, height: 932 }];
async function ready(page, path = '/hub') {
  await page.goto(path);
  await expect(page.locator('#boot-splash')).toHaveCount(0);
}
async function sheetSettled(sheet) {
  await expect(sheet).toBeVisible();
  // The top island's spring settles independently of Web Animations.
  await expect(sheet).not.toHaveAttribute('data-menu-phase', 'opening');
  await sheet.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
}
async function login(page, baseURL) {
  const response = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest', 'Sec-Fetch-Site': 'same-origin' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(response.ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem('tsukuyomi_user', JSON.stringify({ id: 'e2e-user-001', username: 'e2e-user', role: 'user' })));
}

for (const theme of ['light', 'dark']) for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  test(`mobile geometry across four screens: ${season} ${theme}`, async ({ page }, info) => {
    await page.addInitScript(({ theme, season }) => {
      localStorage.setItem('tsukuyomi_theme', theme);
      localStorage.setItem('tsukuyomi_season_theme_v1', JSON.stringify({ mode: season }));
    }, { theme, season });
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-season', season);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await expect(page.locator('.mobile-dock,.site-header')).toHaveCount(0);
      await expect.poll(async () => {
        const actions = await page.locator('.hero-actions').boundingBox();
        return actions.y > 0 && actions.y + actions.height <= size.height - 8;
      }).toBe(true);
      const description = await page.locator('.hero-description').boundingBox();
      expect(description.y + description.height).toBeLessThan((await page.locator('.hero-actions').boundingBox()).y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const target of ['.fushi-pull', '.hero-actions button', '.hero-actions a']) {
        const box = await page.locator(target).boundingBox();
        expect(box.width, target).toBeGreaterThanOrEqual(44); expect(box.height, target).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: `output/mobile-ux/${info.project.name}-${season}-${theme}-${size.width}.png`, animations: 'disabled' });
      await page.locator('.hero-composer').evaluate(node => node.scrollIntoView({block:'center',behavior:'instant'}));
      await expect(page.locator('#home-chat')).toBeInViewport();
      const send = await page.locator('.hero-composer button').boundingBox();
      expect(send.width).toBeGreaterThanOrEqual(44);
      expect(send.height).toBeGreaterThanOrEqual(44);
      const suggestions = await page.locator('.hero-suggestions').boundingBox();
      expect(suggestions.y + suggestions.height).toBeLessThan(size.height);
    }
  });
}

test('exploration, account, sort and music share a dismissible sheet with focus restoration', async ({ page }) => {
  await page.setViewportSize(sizes[2]);
  await ready(page);
  const trigger = page.locator('.fushi-pull'), sheet = page.locator('#site-navigation');
  await trigger.click(); await sheetSettled(sheet);
  const tiles = sheet.locator('.island-grid a');
  await expect(tiles).toHaveCount(8);
  expect(await tiles.evaluateAll(links => links.map(link => link.pathname))).toEqual([
    '/room','/chatroom','/drift','/pixel','/game','/picks','/download','/about'
  ]);
  expect((await sheet.boundingBox()).y).toBe(0);
  for (const action of ['.header-search','.header-compose','.header-account','.header-theme']) {
    const box = await sheet.locator(action).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await sheet.locator('.menu-music').click();
  const music = page.locator('.site-music-drawer'); await sheetSettled(music);
  await expect(music.getByRole('button', { name: 'Play music', exact: true }).first()).toBeVisible();
  await music.locator('[data-modal-close]').click(); await expect(music).toHaveCount(0);
  await trigger.click(); await sheetSettled(sheet);
  const grip = await sheet.locator('.sheet-handle').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down(); await page.mouse.move(grip.x + grip.width / 2, grip.y - 125, { steps: 12 }); await page.mouse.up();
  await expect(sheet).not.toBeVisible(); await expect(trigger).toBeFocused();
  await trigger.click(); await sheetSettled(sheet);
  await page.keyboard.press('Escape'); await expect(sheet).not.toBeVisible(); await expect(trigger).toBeFocused();
  await page.locator('.fushi-pull').click(); await page.locator('.header-account').click(); await sheetSettled(sheet);
  await expect(sheet.locator('.account-menu')).toBeVisible();
  await sheet.locator('[data-modal-close]').click(); await expect(trigger).toBeFocused();
  await ready(page, '/stage');
  await page.locator('.journal-sort-button').click();
  const sort = page.getByRole('dialog', { name: '文章排序' }); await sheetSettled(sort);
  await sort.getByRole('button', { name: '每日推荐', exact: true }).click();
  await expect(page).toHaveURL(/sort=daily/); await expect(sort).not.toBeVisible();
  await expect(page.locator('.journal-sort-button')).toBeFocused();
});

test('reading keeps actions reachable and directory navigation returns focus to the heading', async ({ page }) => {
  await page.setViewportSize(sizes[2]);
  await ready(page, '/stage');
  const first = page.locator('.journal-title').first(); const title = await first.innerText();
  await first.click(); await expect(page.locator('.article-content')).toBeVisible();
  await expect(page.locator('.mobile-dock')).toHaveCount(0);
  const toolbar = page.locator('.article-reading-tools'); await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: '文章目录' }).click();
  const contents = page.getByRole('dialog', { name: '文章目录' }); await sheetSettled(contents);
  const link = contents.locator('a').last();
  if (await link.count()) {
    const id = await link.getAttribute('href'); await link.click();
    await expect(contents).not.toBeVisible(); await expect(page.locator(id)).toBeInViewport();
  } else { await contents.locator('[data-modal-close]').click(); }
  await toolbar.getByRole('button', { name: '分享', exact: true }).click();
  const share = page.getByRole('dialog', { name: '分享', exact: true }); await sheetSettled(share);
  await expect(share.locator('.social-share-copy')).toContainText(title);
  await share.locator('[data-modal-close]').click();
  await page.goBack(); await expect(page.locator('.journal-list')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-route-transition', 'active');
});

test('a mobile post draft survives dismissing, reopening and changing the layout', async ({ page, baseURL }) => {
  await page.setViewportSize(sizes[2]); await login(page, baseURL); await ready(page, '/plaza');
  await page.locator('.plaza-compose-trigger').click();
  const input = page.locator('#plaza-message-input'); await expect(input).toBeVisible();
  await input.fill('关闭抽屉后，这段草稿应该仍然保留。');
  const sheet = page.getByRole('dialog', { name: '今天有什么想分享的？' });
  await sheet.locator('[data-modal-close]').click(); await expect(sheet).not.toBeVisible();
  await page.locator('.plaza-compose-trigger').click(); await expect(input).toHaveValue('关闭抽屉后，这段草稿应该仍然保留。');
  await page.setViewportSize({ width: 1280, height: 900 }); await expect(input).toHaveCount(1); await expect(input).toHaveValue('关闭抽屉后，这段草稿应该仍然保留。');
});

test('safe area, reduced motion and an overlay keyboard preserve the mobile controls', async ({ page }) => {
  await page.setViewportSize(sizes[2]); await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const viewport = new EventTarget(); Object.assign(viewport, { height: 844, width: 390, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
  });
  await ready(page);
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).toContain('viewport-fit=cover');
  await page.evaluate(() => { document.documentElement.style.setProperty('--safe-t', '44px'); document.documentElement.style.setProperty('--safe-b', '34px'); });
  const island = page.locator('.fushi-pull');
  await expect(island).toHaveCSS('padding-top', '44px');
  const disc = await page.locator('.music-player__disc').boundingBox();
  expect(disc.y + disc.height).toBeLessThanOrEqual(844 - 34);
  await page.locator('.hero-composer input').fill('键盘测试');
  await page.evaluate(() => { visualViewport.height = 430; visualViewport.dispatchEvent(new Event('resize')); });
  await expect(island).toHaveCount(0);
  await page.locator('.hero-composer input').blur();
  await page.evaluate(() => { visualViewport.height = 844; visualViewport.dispatchEvent(new Event('resize')); });
  await expect(island).toBeVisible();
  await page.locator('.fushi-pull').click();
  expect(await page.locator('#site-navigation').evaluate(node => node.getAnimations().length)).toBe(0);
});

test('chat detents resize without hiding the input or moving the scene', async ({ page }) => {
  await page.setViewportSize(sizes[2]);
  await page.route('**/lib/live2dcubismcore-v5.min.js', route => route.fulfill({ status: 404, body: '' }));
  await ready(page, '/room');
  await page.getByRole('button', { name: '先进入房间', exact: true }).click();
  await expect(page.locator('.room-setup-dialog')).toHaveCount(0);
  const panel = page.locator('.room-conversation-surface'), handle = page.locator('.room-sheet-handle');
  const initialScene = await page.locator('.room-stage').boundingBox();
  for (const detent of ['peek', 'half', 'full', 'peek']) {
    await expect(panel).toHaveAttribute('data-detent', detent);
    await expect(page.locator('#chatInput')).toBeInViewport();
    expect((await page.locator('.room-stage').boundingBox()).height).toBe(initialScene.height);
    await handle.click();
  }
  await handle.press('End'); await expect(panel).toHaveAttribute('data-detent', 'full');
  await handle.press('Home'); await expect(panel).toHaveAttribute('data-detent', 'peek');
  await panel.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down(); await page.mouse.move(grip.x + grip.width / 2, 90, { steps: 16 }); await page.mouse.up();
  await expect(panel).toHaveAttribute('data-detent', 'full');
});

for (const theme of ['light', 'dark']) test(`legacy utilities fit a narrow viewport and the editor stays usable in ${theme}`, async ({ page, baseURL }) => {
  await page.setViewportSize(sizes[1]); await login(page, baseURL);
  await page.addInitScript(theme => localStorage.setItem('tsukuyomi_theme', theme), theme);
  for (const path of ['/notifications', '/users/e2e-user', '/attachments', '/friend-links', '/editor', '/terminal', '/about', '/pixel']) {
    await ready(page, path);
    await expect(page.locator('main').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), path).toBe(true);
    const smallInputs = await page.locator('main input, main textarea, main select').evaluateAll(nodes => nodes.filter(node => node.checkVisibility() && !['file', 'checkbox', 'radio', 'range', 'color', 'hidden'].includes(node.type) && parseFloat(getComputedStyle(node).fontSize) < 16).map(node => node.id));
    expect(smallInputs, path).toEqual([]);
  }
  await ready(page, '/editor');
  await page.locator('#editorTitle').fill('手机上的一篇新文章');
  await page.locator('#editorContent').fill('## 月光下\n\n手机上也能安心写作。');
  await page.locator('.editor-view-switch button').last().click();
  await expect(page.locator('.editor-markdown-preview h2')).toHaveText('月光下');
  await page.locator('.editor-view-switch button').first().click();
  await expect(page.locator('#editorContent')).toHaveValue('## 月光下\n\n手机上也能安心写作。');
});

test('the About album reaches each section on a narrow screen with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page, '/about');
  const slides = page.locator('.about-slides a');
  await expect(slides).toHaveCount(4);
  await expect(page.locator('.home-hero-track, .home-blinds')).toHaveCount(0);
  await slides.nth(2).scrollIntoViewIfNeeded();
  await expect(page.locator('.about-dots span').nth(2)).toHaveClass('active');
  await slides.nth(2).click();
  await expect(page).toHaveURL(/\/about#privacy$/);
  await expect(page.locator('#privacy dt')).toHaveCount(5);
  await expect(page.locator('#privacy summary')).toBeInViewport();
  await expect(page.locator('#privacy')).toContainText('IndexedDB');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('mobile About starts on the scroll cover and opens the puzzle and parasol in sequence', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page, '/about');
  await expect(page.locator('.about-slides, .about-exit')).toHaveCount(0);
  await expect(page.locator('.about-scroll')).toBeInViewport();
  await expect(page.locator('.home-hero')).toHaveAttribute('data-cover-state', 'closed');
  await expect(page.locator('.home-hero__cover-front').first()).toHaveCSS('z-index', '2');
  await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' }));
  await expect(page.locator('.home-hero')).toHaveAttribute('data-cover-state', 'open');
  await expect(page.locator('.home-hero__mosaic-tile')).toHaveCount(24);
  await expect(page.locator('[data-hero-mosaic-links]')).toHaveCSS('opacity', '1');
  await page.locator('#journey').evaluate(el => {
    const height = document.querySelector('[data-scenes-viewport]').clientHeight;
    window.scrollBy({ top: el.getBoundingClientRect().top - window.innerHeight + height * .42, behavior: 'instant' });
  });
  await expect(page.locator('[data-parasol]')).toHaveAttribute('data-moving', '');
  await expect(page.locator('[data-parasol-frame]')).toBeInViewport({ ratio: .8 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('.site-emblem').click();
  await expect(page).toHaveURL(/\/hub$/);
});

test('mobile About season controls and the floating record are independently reachable', async ({ page, hasTouch }) => {
  const activate = control => hasTouch ? control.tap() : control.click();
  await page.setViewportSize({ width: 540, height: 736 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page, '/about');
  const island = await page.locator('.fushi-pull').boundingBox();
  const emblem = page.locator('.site-emblem');
  await expect(emblem).toHaveAttribute('href', '/hub');
  const logo = await emblem.boundingBox();
  expect(logo.x + logo.width).toBeLessThan(island.x);
  await activate(page.locator('.about-scroll'));
  await expect(page.locator('.home-hero')).toHaveAttribute('data-cover-state', 'open');
  const face = page.locator('.home-hero__cover-front').first();
  await expect(face).toHaveCSS('z-index', '-2');
  await activate(page.locator('.about-close'));
  await expect(face).toHaveCSS('z-index', '2');
  await expect(page.locator('.home-hero')).toHaveAttribute('data-cover-state', 'closed');
  const seasons = page.locator('.about-seasons button');
  const record = page.locator('.music-player__disc');
  for (const size of [{ width: 540, height: 736 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await expect(seasons).toHaveCount(4);
    const home = await emblem.boundingBox();
    const disc = await record.boundingBox();
    expect(disc.y).toBe(home.y);
    expect(disc.width).toBe(home.width);
    expect(size.width - disc.x - disc.width).toBeCloseTo(home.x, 0);
    expect((await seasons.last().boundingBox()).x + 44).toBeLessThan((await page.locator('.about-scroll').boundingBox()).x);
    for (const season of await seasons.all()) {
      await activate(season);
      await expect(season).toHaveAttribute('aria-pressed', 'true');
    }
    await record.click({ trial: true });
  }
  await activate(record);
  await expect(record).toHaveAttribute('aria-expanded', 'true');
});

test('a direct About map link leaves the tabs clear of the record and links the orbit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page, '/about#map');
  const map = page.locator('#map');
  await expect(map).toBeInViewport({ ratio: .98 });
  await map.locator('[data-guide-card="contact"] h3 button').click();
  await expect(map).toHaveAttribute('data-guide-detail', 'on');
  const statsTab = map.locator('[data-guide-card="stats"] h3 button');
  const disc = page.locator('.music-player__disc');
  const tabBox = await statsTab.boundingBox();
  const record = await disc.boundingBox();
  expect(record.y + record.height).toBeLessThan(tabBox.y);
  const item = map.locator('.guide-links a[href="/plaza"]');
  await expect(item).toBeVisible();
  await item.focus();
  await expect(item).toBeFocused();
  await item.dispatchEvent('pointerleave');
  await expect(map.locator('.orbit__face[href="/plaza"]')).toHaveClass(/linked/);
  await map.locator('.orbit__face[href="/plaza"]').click();
  await expect(page).toHaveURL(/\/plaza$/);
});
