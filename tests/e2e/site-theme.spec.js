const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

const preference = page => page.evaluate(() => localStorage.getItem('tsukuyomi_theme'));
const choice = (page, mode) => page.locator(`.theme-mode-picker button[value="${mode}"]`);

async function expectPalette(page, theme) {
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', theme);
  await expect(root).toHaveCSS('color-scheme', theme);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', theme);
  const canvas = await root.evaluate(el => getComputedStyle(el).getPropertyValue('--canvas').trim());
  expect(canvas).toMatch(/^#[0-9a-f]{6}$/i);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', canvas);
  const rgb = canvas.slice(1).match(/../g).map(hex => parseInt(hex, 16));
  await expect(root).toHaveCSS('background-color', `rgb(${rgb.join(', ')})`);
}

test('a slow app bundle uses the OS appearance or the existing manual preference before mount', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const theme of ['dark', 'light']) {
    let release;
    const bundle = new Promise(resolve => { release = resolve; });
    await page.route('**/assets/index-*.js', async route => {
      await bundle;
      await route.continue();
    }, { times: 1 });
    try {
      await page.goto('/hub', { waitUntil: 'commit' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', theme);
      await expect(page.locator('#boot-splash')).toBeVisible();
    } finally {
      release();
    }
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expectPalette(page, theme);
    if (theme === 'dark') await page.evaluate(() => localStorage.setItem('tsukuyomi_theme', 'light'));
  }
});

test('the open navigation profile follows the seasonal day and night artwork', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/register?redirect=%2Fhub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('.fushi-pull').click();
  const profile = page.locator('#site-navigation .island-profile');
  for (const [step, theme] of ['dark', 'light', 'dark'].entries()) {
    if (step) await profile.locator('.header-theme').click();
    await expectPalette(page, theme);
    const { image, mask, expected } = await profile.evaluate((el, mode) => {
      const artwork = getComputedStyle(el, '::before');
      const token = getComputedStyle(el).getPropertyValue('--site-background-' + mode);
      const [, path] = token.match(/url\(["']?([^"')]+)/);
      return {
        image: artwork.backgroundImage,
        mask: artwork.maskImage,
        expected: new URL(path, document.baseURI).href
      };
    }, theme);
    expect(image).toContain(expected);
    expect(mask).toContain('linear-gradient(');
  }
});

test('system changes preserve drafts and manual choices survive reload and OS changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expectPalette(page, 'dark');
  expect(await preference(page)).toBeNull();
  const draft = page.locator('#home-chat');
  await draft.fill('月夜');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectPalette(page, 'light');
  await expect(draft).toHaveValue('月夜');

  await chooseNavigation(page, '.header-account');
  await expect(choice(page, 'system')).toHaveAttribute('aria-pressed', 'true');
  await choice(page, 'dark').click();
  await expectPalette(page, 'dark');
  expect(await preference(page)).toBe('dark');
  await page.reload();
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expectPalette(page, 'dark');
  await chooseNavigation(page, '.header-account');
  await choice(page, 'light').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectPalette(page, 'light');
  expect(await preference(page)).toBe('light');
  await choice(page, 'system').click();
  await expectPalette(page, 'dark');
  expect(await preference(page)).toBe('system');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectPalette(page, 'light');
});

test('login and standalone topics share the preference across tabs and on restore', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/login');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const topic = await context.newPage();
  await topic.emulateMedia({ colorScheme: 'dark' });
  await topic.goto('/topics/chou-kaguya-hime');
  await expect(topic.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.bringToFront();
  await choice(page, 'light').click();
  await expectPalette(page, 'light');
  await expect(page.locator('.auth-card input').first()).toHaveCSS('color-scheme', 'light');
  await expect(topic.locator('html')).toHaveAttribute('data-theme', 'light');
  await topic.evaluate(() => localStorage.removeItem('tsukuyomi_theme'));
  await expectPalette(page, 'dark');
  await expect(choice(page, 'system')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    // Simulate a change while Safari kept this page frozen.
    localStorage.setItem('tsukuyomi_theme', 'light');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expectPalette(page, 'light');
});

test('login theme controls fit at 320px and work with storage blocked', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage disabled', 'SecurityError'); }
    });
  });
  await page.goto('/login');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expectPalette(page, 'dark');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  const fits = await page.locator('.theme-mode-picker').evaluate(el => {
    const group = el.getBoundingClientRect();
    const links = el.closest('footer').querySelector('.auth-links').getBoundingClientRect();
    return (group.top >= links.bottom || group.left >= links.right) && group.left >= 0 &&
      group.right <= innerWidth && [...el.querySelectorAll('button')].every(button => {
        const box = button.getBoundingClientRect();
        return box.left >= group.left && box.right <= group.right && box.width >= 44;
      });
  });
  expect(fits).toBe(true);
  await choice(page, 'light').click();
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expectPalette(page, 'light');
  await choice(page, 'system').click();
  await expectPalette(page, 'dark');
});
