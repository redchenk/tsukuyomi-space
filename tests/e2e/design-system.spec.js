const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

test.describe.configure({ mode: 'parallel' });

const actions = '[data-ui], .primary-btn, .ghost-btn, .danger-btn, .chip, .filter-btn, .tab-btn, .stage-page-btn, .stage-new-btn';
const routes = ['/hub', '/payments', '/wiki', '/stage', '/plaza', '/gallery', '/download', '/growth', '/friend-links', '/login', '/register', '/game', '/notifications', '/room/settings', '/apply', '/privacy', '/friend-links/apply', '/chatroom', '/drift', '/pixel', '/game/gomoku', '/about'];

// Inspect the text rectangles, including labels that a nested ellipsis or a fixed-height button would clip.
async function layout(page) {
  return page.evaluate(selector => {
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('page exceeds viewport: ' + document.documentElement.scrollWidth);
    const buttons = document.querySelectorAll(selector + ', .icon-button, .site-tool-button, [data-ui-shape="card"]');
    for (const button of buttons) {
      if (!button.getClientRects().length || button.matches('[data-ui-part]:not([data-ui-shape])')) continue;
      const style = getComputedStyle(button);
      const token = button.dataset.uiShape === 'card' ? '--r-media' : '--r-button';
      if (style.borderRadius !== style.getPropertyValue(token).trim()) problems.push('button shape: ' + button.outerHTML.slice(0, 120));
    }
    for (const el of document.querySelectorAll(selector)) {
      const bounds = el.getBoundingClientRect();
      if (!bounds.width || !bounds.height || bounds.right < 0 || bounds.left > innerWidth || getComputedStyle(el).visibility === 'hidden') continue;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, text = node.textContent.trim();
        if (!text || node.parentElement.closest('[hidden], .sr-only, .ts-visually-hidden, .visually-hidden')) continue;
        const range = document.createRange();
        for (const word of node.textContent.matchAll(/\b[A-Za-z]{2,12}\b/g)) {
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          const lines = new Set(Array.from(range.getClientRects()).filter(r => r.width > 1).map(r => Math.round(r.top)));
          if (lines.size > 1) problems.push(el.className + ' split word: ' + word[0]);
        }
        range.selectNodeContents(node);
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 1 && rect.height > 1);
        if (rects.some(rect => rect.left < bounds.left - 2 || rect.right > bounds.right + 2 || rect.top < bounds.top - 2 || rect.bottom > bounds.bottom + 2)) {
          problems.push(el.tagName + '.' + String(el.className).split(' ').join('.') + ' / ' + text.slice(0, 80));
        }
      }
    }
    return problems;
  }, actions);
}
for (const language of (process.env.UI_ENGLISH_EDITION === '1' ? ['en'] : ['zh', 'en', 'ja'])) {
  test('shared control labels fit on content and account routes in ' + language, async ({ page }) => {
    test.setTimeout(240000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(lang => {
      localStorage.setItem('lang', lang);
      localStorage.setItem('tsukuyomi_content_translation', 'off');
    }, language);
    await page.goto('/hub');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    if (language !== 'en' && await page.locator('meta[http-equiv="content-language"][content="en"]').count()) {
      test.skip(true, 'The compiled English edition fixes its interface language.');
    }
    await expect(page.locator('html')).toHaveAttribute('lang', new RegExp('^' + language + '(?:-|$)'));
    const errors = [];
    for (const route of routes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#boot-splash')).toHaveCount(0);
      await expect(page.locator('main:visible, [role="main"]:visible').first()).toBeVisible();
      if (route === '/gallery') {
        await page.locator('.gallery-more-tags summary').click();
        await expect(page.locator('.gallery-tag-options button').first()).toBeVisible();
      }
      const widths = [320, 390, 768, 1081, 1440];
      if (route === '/hub' || route === '/stage') widths.push(1221, 1501, 1601);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const problems = await layout(page);
        if (route === '/hub' || route === '/stage') {
          await expect(page.locator('.fushi-pull')).toHaveCount(1);
          if (width >= 1081) {
            await page.locator('.fushi-pull').click();
            const header = await page.locator('#site-navigation .ts-sheet-head').boundingBox();
            const entry = await page.locator('.header-compose').boundingBox();
            if (!entry || entry.y < header.y || entry.y + entry.height > header.y + header.height ||
                entry.x + entry.width > width) problems.push('Create link outside drawer');
            await page.keyboard.press('Escape');
            await expect(page.locator('#site-navigation')).toBeHidden();
          }
        }
        if (problems.length) errors.push(route + ' @' + width + ' ' + problems.join('; '));
      }
    }
    expect(errors).toEqual([]);
  });
}

test('catalogue demonstrates shared actions, focus, busy state and wrapping', async ({ page }, info) => {
  await page.goto('/design-system');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const sample = page.locator('.samples-page');
  await expect(sample).toBeVisible();
  const selection = sample.locator('select');
  await selection.selectOption('en');
  await sample.locator('input[type="checkbox"]').first().check();
  const unread = sample.getByRole('button', { name: 'Unread' });
  await unread.click();
  await expect(unread).toHaveAttribute('aria-pressed', 'true');
  const saved = sample.getByRole('button', { name: 'Saved', exact: true });
  // Roving focus keeps one Tab stop per filter group on every platform.
  await unread.focus();
  await unread.press('ArrowRight');
  await expect(saved).toBeFocused();
  await saved.press('Enter');
  await expect(saved).toHaveAttribute('aria-pressed', 'true');
  const fill = control => control.evaluate(el => getComputedStyle(el).backgroundColor);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await fill(saved)) !== (await fill(unread))).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(saved).toHaveCSS('transition-duration', /^(?:0s)(?:, 0s)*$/);
  expect((await saved.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const save = sample.locator('button[type="submit"]');
  await sample.locator('input[type="checkbox"]').nth(1).check();
  await expect(save).toBeDisabled();
  await sample.locator('input[type="checkbox"]').nth(1).uncheck();
  for (const lang of ['zh','en','ja']) {
    await selection.selectOption(lang);
    for (const width of [320,390,1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await layout(page)).toEqual([]);
    }
  }
  await save.click();
  await expect(sample.locator('output')).toHaveText('八千代の部屋');
  await selection.selectOption('zh');
  await sample.locator('input[type="checkbox"]').first().uncheck();
  if (process.env.UI_CAPTURE_DIR) {
    const fs = require('node:fs'), path = require('node:path');
    fs.mkdirSync(process.env.UI_CAPTURE_DIR, { recursive: true });
    for (const [label,width] of [['desktop',1440],['mobile',390]]) {
      await page.setViewportSize({ width, height: label === 'desktop' ? 900 : 844 });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: path.join(process.env.UI_CAPTURE_DIR, 'catalogue-' + label + '.png'), fullPage: true });
    }
  }
});

test('signed-in wallet and profile actions fit in the dark theme', async ({ page, baseURL }) => {
  test.skip(!['127.0.0.1','localhost'].includes(new URL(baseURL).hostname), 'Uses an isolated fixture account.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const res = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(res.status()).toBe(200);
  await page.addInitScript(user => {
    localStorage.setItem('tsukuyomi_user', JSON.stringify(user));
    localStorage.setItem('lang','en');
    localStorage.setItem('tsukuyomi_theme','dark');
  }, (await res.json()).data.user);
  await page.goto('/gallery');
  await chooseNavigation(page, '.header-account');
  const shelf = page.locator('#site-navigation');
  for (const path of ['/user-center','/notifications','/attachments','/growth']) {
    await expect(shelf.locator(`.account-menu a[href="${path}"]`)).toBeVisible();
  }
  await expect(shelf.locator('.account-menu a[href="/login"]')).toHaveCount(0);
  await shelf.locator('.account-menu a[href="/user-center"]').click();
  await expect(page).toHaveURL(/\/user-center$/);
  await expect(shelf).not.toBeVisible();
  for (const [route, selector] of [['/payments','.payment-section-nav'],['/user-center','.uc-page'],['/room/settings?section=llm','.settings-providers']]) {
    await page.goto(route);
    await expect(page.locator(selector).first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await page.evaluate(() => document.fonts.ready);
    const widths = route === '/user-center' ? [320, 390, 720, 721, 768, 860, 1150, 1151, 1440] : [320, 390, 860, 1440];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      expect(await layout(page), route + ' at ' + width).toEqual([]);
    }
  }
});

test('real seasonal themes preserve colour contrast, button sizes and busy geometry', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/design-system');
  const sample = page.locator('.samples-page');
  await expect(sample).toBeVisible();
  const seasons = sample.locator('.samples-palette [data-ui="choice"]');
  const mode = sample.locator('.samples-palette [aria-pressed]').last();
  const save = sample.locator('button[type="submit"]');
  const cssColours = [];
  for (const [index, season] of ['spring', 'summer', 'autumn', 'winter'].entries()) {
    await seasons.nth(index).click();
    await expect(page.locator('html')).toHaveAttribute('data-season', season);
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await mode.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const pairs = await sample.evaluate(el => {
        const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const rgb = css => {
          context.fillStyle = css; context.fillRect(0, 0, 1, 1);
          return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
        };
        const luminance = colour => rgb(colour).reduce((result, byte, i) => {
          const v = byte / 255;
          return result + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
        }, 0);
        const root = getComputedStyle(document.documentElement);
        const paint = name => root.getPropertyValue('--' + name).trim();
        const actual = selector => {
          const style = getComputedStyle(el.querySelector(selector));
          return [style.color, style.backgroundColor];
        };
        const colours = [actual('[data-ui="primary"]'),actual('[data-ui="secondary"]'),actual('[data-ui="danger"]'),
          actual('[data-ui="choice"][aria-pressed="true"]'),[paint('muted'), paint('paper')],[paint('ink'), paint('surface')],
          [paint('read-secondary'), paint('surface')], [paint('read-secondary'), paint('paper')]];
        return { accent: paint('accent'), contrast: colours.map(([fg,bg]) => {
          const values = [luminance(fg), luminance(bg)].sort((a,b) => b-a);
          return (values[0] + .05) / (values[1] + .05);
        }) };
      });
      cssColours.push(pairs.accent);
      for (const value of pairs.contrast) expect(value, season + ' / ' + theme).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(new Set(cssColours).size).toBe(8);
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  for (const [size, expected] of [['sm',touch ? 44 : 36],['md',44],['lg',48]]) {
    const element = sample.locator('.ui-panel button[data-size="' + size + '"]').first();
    const box = await element.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(expected);
    if (touch) expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 320, height: 900 });
  const narrow = sample.locator('input[type="checkbox"]').first();
  await narrow.check();
  for (const label of ['保存当前房间的全部语音设置'.repeat(3),'この部屋の字幕と音声設定を保存する'.repeat(3),'Publish artwork and save the current room preferences','ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(4)]) {
    await sample.locator('#test-action-label').fill(label);
    await expect(save).toContainText(label);
    expect(await layout(page)).toEqual([]);
    const box = await save.boundingBox();
    await sample.locator('input[type="checkbox"]').nth(1).check();
    await expect(save).toBeDisabled();
    await expect(save).toHaveAttribute('aria-busy','true');
    expect(await save.evaluate(el => [el.offsetWidth,el.offsetHeight])).toEqual([Math.round(box.width), Math.round(box.height)]);
    await expect(save).toContainText(label);
    await sample.locator('input[type="checkbox"]').nth(1).uncheck();
  }
});

test('double text size at a fixed viewport on editorial pages', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 950 });
  await page.goto('/stage');
  const articleLink = page.locator('.journal-row a[href^="/articles/"]').first();
  await expect(articleLink).toBeVisible();
  const article = await articleLink.getAttribute('href');
  for (const route of ['/gallery', '/plaza', '/stage', article, '/payments', '/design-system']) {
    await page.goto(route);
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('main h1').first()).toBeVisible();
    // Magnify rendered text only, including legacy pixel fonts. Keep viewport and controls at their original widths.
    const change = await page.locator('main:visible').last().evaluate(main => {
      const nodes = [main,...main.querySelectorAll('*')].filter(el =>
        el instanceof HTMLElement && (el.matches('button, input, select, textarea') ||
        [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())));
      const sizes = nodes.map(el => parseFloat(getComputedStyle(el).fontSize));
      nodes.forEach((el, i) => el.style.setProperty('font-size', (2 * sizes[i]) + 'px', 'important'));
      return nodes.every((el,i) => Math.abs(parseFloat(getComputedStyle(el).fontSize) - 2 * sizes[i]) < .1);
    });
    expect(change).toBe(true);
    expect(await page.evaluate(() => innerWidth)).toBe(1280);
    expect(await layout(page), route).toEqual([]);
  }
});

test('Nova actions use native activation without inserting pointer effects', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/design-system');
  const panel = page.locator('.samples-page .ui-panel').filter({ has: page.locator('[data-ui="danger"]') }).first();
  for (const variant of ['primary', 'accent', 'secondary', 'choice', 'danger', 'ghost']) {
    const sample = page.locator(`.samples-page .ui-panel [data-ui="${variant}"]`).first();
    await expect(sample).toHaveCSS('border-radius', '9999px');
    await expect(sample).toHaveCSS('clip-path', 'none');
  }
  const target = panel.locator('button[data-slot="button"][data-ui="secondary"]:enabled').first();
  await expect(target).toHaveAttribute('type', 'button');
  await panel.evaluate(root => {
    window.activations = 0;
    window.decorations = 0;
    root.addEventListener('click', e => { if (e.target.closest('button')) window.activations++; });
    new MutationObserver(records => {
      for (const rec of records) window.decorations += rec.addedNodes.length;
    }).observe(root.querySelector('button[data-ui="secondary"]:enabled'), { childList: true, subtree: true });
  });
  if (info.project.use.isMobile) await target.tap();
  else await target.click();
  await expect(page.locator('.samples-page output')).toHaveText(await target.innerText());
  expect(await page.evaluate(() => window.activations)).toBe(1);
  await target.press('Enter');
  await target.press('Space');
  expect(await page.evaluate(() => window.activations)).toBe(3);
  await panel.locator('button:disabled').first().click({ force: true });
  expect(await page.evaluate(() => window.activations)).toBe(3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(target).toHaveCSS('transition-duration', /^(?:0s)(?:, 0s)*$/);
  await target.press('Enter');
  expect(await page.evaluate(() => [window.activations, window.decorations])).toEqual([4, 0]);
});

test('season display follows the real preference and the payment control opens the wallet', async ({ page }) => {
  await page.goto('/design-system');
  const palette = page.locator('.samples-palette');
  const next = palette.locator('.samples-plate-controls button');
  await expect(next).toBeVisible();
  const before = await page.locator('html').getAttribute('data-season');
  const mark = () => palette.locator('.plate-mark').evaluateAll(paths => paths.map(path => path.getAttribute('d')).join(''));
  const initialMark = await mark();
  await next.click();
  await expect(page.locator('html')).not.toHaveAttribute('data-season',before);
  await expect.poll(() => palette.locator('.plate-imprint').count()).toBe(1);
  await expect.poll(mark).not.toBe(initialMark);
  await expect(palette.locator('[data-ui="choice"][aria-pressed="true"]')).toHaveCount(1);
  await chooseNavigation(page, '.island-more-trigger');
  const link = page.locator('#site-navigation a[href="/payments"]:visible');
  await expect(link).toHaveAttribute('href','/payments');
  await link.click();
  await expect(page).toHaveURL(/\/payments(?:[?#]|$)/);
  await expect(page.locator('main h1').first()).toBeVisible();
  await expect(page.locator('.ui-liquid-wave')).toHaveCount(0);
});

test('text stays legible on the rendered button surfaces in all eight palettes', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1180,height:850});
  await page.goto('/design-system');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const sample = page.locator('.samples-page');
  const grid = sample.locator('.ui-grid');
  const seasons = sample.locator('.samples-palette [data-ui="choice"]');
  const mode = sample.locator('.samples-palette [aria-pressed]').last();
  for (const [index,season] of ['spring','summer','autumn','winter'].entries()) {
    await seasons.nth(index).click();
    await expect(page.locator('html')).toHaveAttribute('data-season',season);
    for (const theme of ['light','dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await mode.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      await grid.scrollIntoViewIfNeeded();
      // Sample the composited background behind each real text rectangle, with its glyphs temporarily transparent.
      const inkless = await grid.screenshot({ scale:'css', style:
        '.samples-page .ui-grid :is([data-ui],[data-ui] *) { -webkit-text-fill-color: transparent !important; }' });
      const ratios = await grid.evaluate(async (root, png) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + png;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(image,0,0);
        const pixels = ctx.getImageData(0,0,image.width,image.height).data;
        const origin = root.getBoundingClientRect();
        function luminance(rgb) {
          const linear = Array.from(rgb, v => v / 255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
          return .2126*linear[0] + .7152*linear[1] + .0722*linear[2];
        }
        const results = [];
        for (const el of root.querySelectorAll('[data-ui]:not(:disabled)')) {
          ctx.fillStyle = getComputedStyle(el).color;
          ctx.fillRect(0,0,1,1);
          const ink = luminance(ctx.getImageData(0,0,1,1).data.slice(0,3));
          const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            if (!walker.currentNode.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(walker.currentNode);
            for (const r of range.getClientRects()) {
              for (let y=Math.ceil(r.top-origin.top)+1; y<r.bottom-origin.top-1; y+=2) {
                for (let x=Math.ceil(r.left-origin.left)+1; x<r.right-origin.left-1; x+=2) {
                  const offset=(y*image.width+x)*4;
                  const bg=luminance(pixels.subarray(offset,offset+3));
                  results.push((Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05));
                }
              }
            }
          }
        }
        return results.length ? Math.min(...results) : 0;
      }, inkless.toString('base64'));
      expect(ratios, season+' '+theme+' rendered label contrast').toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('search artwork and page index follow the keyboard order at narrow and wide widths', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/gallery');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const trigger = page.locator('.fushi-pull');
  const search = page.locator('#site-search');
  const input = search.getByRole('combobox');
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await trigger.focus();
    await trigger.press('Enter');
    await page.locator('.header-search').press('Enter');
    await expect(input).toBeFocused();
    const covers = search.locator('.shelf-cover');
    await expect(covers).toHaveCount(4);
    await expect.poll(() => covers.locator('img').evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0))).toBe(true);
    for (const [index, option] of (await search.getByRole('option').all()).slice(0, 5).entries()) {
      if (index) await input.press('ArrowDown');
      await expect(option).toHaveAttribute('data-highlighted', '');
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('aria-activedescendant', await option.getAttribute('id'));
    }
    expect(await search.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await input.fill('wallet');
    await expect(covers).toHaveCount(0);
    await expect(search.locator('.shelf-index a[href="/payments"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

test('account shelf follows its trigger on desktop and keeps mobile preferences usable at double text size', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/gallery');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const trigger = page.locator('.fushi-pull');
  const dialog = page.locator('#site-navigation');
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await trigger.focus();
    await trigger.press('Enter');
    await page.locator('.header-account').press('Enter');
    await expect(dialog.locator('a[href="/login"]')).toBeVisible();
    await expect(dialog.locator('a[href="/register"]')).toBeVisible();
    const bounds = await dialog.boundingBox();
    if (width === 1440) {
      expect(bounds.width).toBeLessThan(450);
      expect(bounds.x + bounds.width).toBeGreaterThan((await trigger.boundingBox()).x);
      expect(bounds.y).toBeLessThan(140);
    } else {
      expect(bounds.y).toBe(0);
      expect(bounds.height).toBeLessThanOrEqual(820);
      expect(bounds.width).toBeLessThanOrEqual(width);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    }
    const picker = dialog.locator('.site-season-picker');
    await picker.locator('summary').click();
    await expect(picker.getByRole('combobox').first()).toBeVisible();
    expect(await dialog.evaluate(el => [...el.querySelectorAll('.ts-sheet-head,.ts-sheet-body,.menu-link,.site-preference-button')].every(n => n.scrollWidth <= n.clientWidth + 2))).toBe(true);
    await picker.locator('summary').click();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

test('header menus unfold from their trigger, stagger content, reverse and honor reduced motion', async ({ page }) => {
  await page.setViewportSize({width: 1280, height: 820});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/gallery');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.evaluate(() => {
    window.menuFrames = [];
    new MutationObserver(records => {
      for (const {target} of records) {
        if (target.id !== 'site-search' || !target.dataset.menuPhase) continue;
        const effects = target.getAnimations({subtree:true});
        const shell = effects.find(a=>a.id === 'menu-surface');
        if (!shell) continue;
        const from = shell.effect.getKeyframes()[0];
        const last = shell.effect.getKeyframes().at(-1);
        window.menuFrames.push({
          phase:target.dataset.menuPhase, origin:target.dataset.menuOrigin,
          differs:from.clipPath !== last.clipPath, rate:shell.playbackRate,
          duration:shell.effect.getTiming().duration,
          delays:effects.filter(a=>a.id==='menu-content').map(a=>a.effect.getKeyframes()[1].offset),
          carriesTrigger:effects.some(a=>a.id==='menu-trigger-mark')
        });
      }
    }).observe(document.body, {subtree:true,attributes:true,attributeFilter:['data-menu-phase']});
  });
  const trigger = page.locator('.fushi-pull');
  await trigger.focus();
  await trigger.press('Enter');
  await page.locator('.header-search').press('Enter');
  const search = page.locator('#site-search');
  await expect(search.getByRole('combobox')).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.menuFrames.length)).toBeGreaterThan(0);
  const [opening] = await page.evaluate(() => window.menuFrames);
  expect(opening).toMatchObject({phase:'opening', origin:'header', differs:true, rate:1, duration:700, carriesTrigger:true});
  expect(new Set(opening.delays).size).toBeGreaterThan(1);
  // Reversing needs a nonzero playhead. Closing at time zero completes immediately.
  await page.waitForFunction(() => {
    const el = document.querySelector('#site-search[open]');
    return el && (!el.dataset.menuPhase || el.getAnimations().find(a => a.id === 'menu-surface')?.currentTime > 0);
  });
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => window.menuFrames.some(f=>f.phase==='closing' && f.rate<0))).toBe(true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await trigger.press('Enter');
  await page.locator('.header-search').press('Enter');
  await expect(search.getByRole('combobox')).toBeFocused();
  expect(await search.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.id.startsWith('menu-')).length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('reading specimens keep the reading order, text sizes and live colour values', async ({ page }) => {
  await page.goto('/design-system');
  const comparison = page.locator('#reading-spec');
  const example = comparison.locator('.reading-demo');
  await expect(example.locator('.read-group-title')).toHaveCSS('font-size', '18px');
  await expect(example.locator('.read-name').first()).toHaveCSS('font-size', '16px');
  await expect(example.locator('.read-description').first()).toHaveCSS('margin-top', '4px');
  await expect(example.locator('.read-row').first()).toHaveCSS('padding-top', '8px');
  await page.setViewportSize({width: 390, height: 844});
  await comparison.getByRole('button', {name:'试读窄栏'}).click();
  await expect(example).toHaveCSS('width','220px');
  await expect(example.locator('.read-description').first()).toHaveCSS('font-size','14px');
  await comparison.getByRole('button', {name:'收录条件'}).click();
  await expect(example.getByText('建议添加本站友链')).toBeVisible();
  await comparison.getByRole('button', {name:'账号帮助'}).click();
  await expect(example.getByText('进入支付中心')).toHaveAttribute('href','/payments');
  const secondary = page.locator('[data-swatch="read-secondary"] + strong + code + small');
  await expect(secondary).toHaveText(/^#[0-9A-F]{6}$/);
  const before = await secondary.textContent();
  await page.locator('.samples-palette').getByRole('button',{name:'夜间模式'}).click();
  await expect(secondary).not.toHaveText(before);
  await page.getByRole('button', {name:'加载失败'}).click();
  await page.getByRole('button', {name:'重试示例'}).click();
  await expect(page.getByRole('heading',{name:'还没有站内信'})).toBeVisible();
  expect(await layout(page)).toEqual([]);
});
