const { test, expect } = require('../e2e-fixtures.cjs');

async function hub(page, width = 1280) { await page.setViewportSize({ width, height: 900 }); await page.goto('/hub'); await expect(page.locator('#boot-splash')).toHaveCount(0); }
test('shared search supports keyboard selection and preserves the homepage draft', async ({ page }) => {
  await hub(page);
  await page.locator('#home-chat').fill('尚未发送的消息');
  const trigger = page.locator('.fushi-pull');
  await trigger.focus(); await trigger.press('Enter');
  await page.locator('.header-search').press('Enter');
  const search = page.getByRole('dialog', { name: '想找些什么？' });
  const input = search.getByRole('combobox');
  await expect(input).toBeFocused(); await input.fill('八千代'); await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
  await page.keyboard.press('Escape'); await expect(search).not.toBeVisible(); await expect(trigger).toBeFocused();
  await expect(page.locator('#home-chat')).toHaveValue('尚未发送的消息');
  await page.keyboard.press('Control+k'); await input.fill('图库'); await input.press('Enter');
  await expect(page).toHaveURL(/\/gallery$/); await expect(search).not.toBeVisible();
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
});
test('search recovers from API failure and follows the selected article', async ({ page }) => {
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\?/, route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    return route.fulfill({ json: q === '故障' ? { success: false, message: 'search unavailable' } : { success: true, data: q ? [{ id: 77, title: `${q}的创作手记`, slug: 'moonlight' }] : [] } });
  });
  await hub(page); await page.locator('.fushi-pull').click(); await page.locator('.header-search').click();
  const search = page.getByRole('dialog', { name: '想找些什么？' });
  await search.getByRole('combobox').fill('故障'); await expect(search.getByText('文章暂时加载失败，页面入口仍可使用。')).toBeVisible();
  await search.getByRole('combobox').fill('月下'); await search.getByRole('option', { name: '月下的创作手记' }).click();
  await expect(page).toHaveURL(/\/articles\/77\/moonlight$/);
});
test('desktop download is in the More menu', async ({ page }) => {
  await hub(page); await page.locator('.fushi-pull').click();
  const download = page.locator('#site-navigation a[href="/download"]:visible');
  await expect(download).toBeVisible(); await download.click(); await expect(page).toHaveURL(/\/download$/);
});
test('native navigation opens once, traps focus and restores its trigger', async ({ page }) => {
  await hub(page); const trigger = page.locator('.fushi-pull');
  await trigger.focus(); await trigger.press('Enter'); const dialog = page.locator('#site-navigation');
  await expect(dialog).toBeVisible(); expect(await dialog.evaluate(el => el.matches(':modal'))).toBe(true);
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
  for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true); }
  await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused();
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
});
test('navigation hands off to search and releases its scroll lock', async ({ page }) => {
  await hub(page); await page.locator('.fushi-pull').click();
  await page.keyboard.press('Control+k'); await expect(page.locator('#site-navigation')).not.toBeVisible();
  await expect(page.getByRole('dialog', { name: '想找些什么？' }).getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
});
test('mobile navigation keeps download, account and secondary routes reachable', async ({ page }) => {
  await hub(page, 390); await expect(page.locator('.fushi-pull')).toBeVisible();
  await page.locator('.fushi-pull').click(); const dialog = page.locator('#site-navigation');
  await dialog.locator('.island-main a[href="/wiki"]').click(); await expect(page).toHaveURL(/\/wiki$/);
  await expect(dialog).not.toBeVisible();
  await page.locator('.fushi-pull').click(); await page.locator('.header-account').click(); await expect(dialog.locator('a[href="/login"]')).toBeVisible();
  await expect(dialog.locator('a[href="/register"]')).toBeVisible(); await page.keyboard.press('Escape');
  await page.locator('.fushi-pull').click();
  await dialog.locator('a[href="/download"]:visible').click(); await expect(page).toHaveURL(/\/download$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('Japanese navigation fits narrow screens and retains account actions', async ({ page }) => {
  await hub(page, 861); await page.locator('.fushi-pull').click(); await page.locator('.header-account').click();
  await page.locator('#site-navigation').getByRole('button', { name: '日本語', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.fushi-pull')).toBeInViewport({ ratio: 1 });
  await page.locator('.fushi-pull').click();
  const dialog = page.locator('#site-navigation');
  await expect(dialog).toBeInViewport({ ratio: .99 });
  for (const part of ['.ts-sheet-head', '.ts-sheet-body']) {
    expect(await dialog.locator(part).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.locator('.header-account').click();
  await expect(page.locator('#site-navigation a[href="/login"]')).toBeVisible();
});

test('search cycles through real links and lets an IME finish without navigating', async ({ page }) => {
  await hub(page);
  await page.keyboard.press('Control+k');
  const dialog = page.locator('#site-search');
  const input = dialog.getByRole('combobox');
  const options = dialog.getByRole('option');
  await expect(input).toBeFocused();
  await expect(options.first()).toHaveAttribute('data-highlighted', '');
  await input.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('data-highlighted', '');
  await input.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('data-highlighted', '');
  await input.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/hub$/);
  const url = new URL(await options.first().getAttribute('href'), page.url()).href;
  await input.press('Enter');
  await expect(page).toHaveURL(url);
  await expect(dialog).not.toBeVisible();
});

test('the standalone Tide Mirror viewer opens from desktop, mobile and search without preloading the scene', async ({ page }) => {
  const requests = [];
  await page.route('**/roam/**', route => {
    if (/\/thumb\d+\.webp$/.test(route.request().url())) return route.abort();
    requests.push(route.request().resourceType());
    return route.fulfill({ contentType: 'text/html', body: '<title>Tide Mirror fixture</title>' });
  });
  for (const width of [1280, 390]) {
    await hub(page, width);
    await page.locator('.fushi-pull').click();
    await page.locator('.island-more-trigger').click();
    const link = page.locator('#site-navigation a[href="/roam/"]:visible');
    await expect(link).toContainText('潮镜漫游');
    await link.click();
    await expect(page).toHaveTitle('Tide Mirror fixture');
  }
  await hub(page);
  await page.keyboard.press('Control+k');
  const field = page.locator('#site-search').getByRole('combobox');
  for (const query of ['自由漫游', '潮镜']) {
    await field.fill(query);
    await expect(page.locator('#site-search a[href="/roam/"]')).toContainText('潮镜漫游');
  }
  await field.press('Enter');
  await expect(page).toHaveTitle('Tide Mirror fixture');
  expect(requests).toEqual(['document', 'document', 'document']);
});

test('Hub rolls a new Tide Mirror stop per visit and links to the displayed preview', async ({ page }) => {
  const { tideStops } = await import('../../src/frontend/data/tideStops.mjs');
  const thumbs = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.includes('/tide-stop-')) thumbs.push(path);
  });
  await page.route('**/roam/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Tide Mirror fixture</title>' }));
  await hub(page, 390);
  const card = page.locator('.home-discover a[href^="/roam/#"]');
  async function stop() {
    await card.scrollIntoViewIfNeeded();
    const href = await card.getAttribute('href');
    const id = Number(href.split('#')[1]);
    expect(id).toBeGreaterThanOrEqual(1);
    expect(id).toBeLessThanOrEqual(80);
    await expect(card.locator('h3')).toHaveText(tideStops[id - 1][0]);
    await expect(card).toContainText('潮镜漫游');
    await expect(card.locator('img')).toHaveAttribute('src', new RegExp('/tide-stop-' + id + '(-[\\w-]+)?\\.webp$'));
    await expect.poll(() => card.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    return href;
  }
  const first = await stop();
  await expect(card.locator('img')).toHaveCSS('content', 'normal');
  await expect.poll(() => thumbs).toEqual([await card.locator('img').getAttribute('src')]);
  await page.locator('#home-chat').fill('保留草稿');
  await expect(card).toHaveAttribute('href', first);
  await page.locator('.home-discover a[href="/pixel"]').click();
  await expect(page).toHaveURL(/\/pixel$/);
  await page.goBack();
  const second = await stop();
  expect(second).not.toBe(first);
  await expect(page.locator('#home-chat')).toHaveValue('保留草稿');
  await page.reload();
  const third = await stop();
  expect(third).not.toBe(second);
  await card.click();
  await expect(page).toHaveURL(new URL(third, page.url()).href);
  await expect(page).toHaveTitle('Tide Mirror fixture');
});

test('an interrupted Drift import opens in a fresh tab without losing the Hub draft', async ({ page, context, browserName }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/DriftPage-*.js', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await hub(page, 320);
  const draft = page.locator('#home-chat');
  await draft.fill('留在这里，稍后再写');
  await page.locator('.home-letter').click();
  const notice = page.locator('.route-load-failure');
  await expect(notice).toBeVisible();
  const retry = notice.getByRole('link', { name: '在新标签页重试' });
  await expect(retry).toHaveAttribute('target', '_blank');
  await expect(retry).toHaveAttribute('rel', /noopener/);
  expect(await notice.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= innerWidth)).toBe(true);
  // Bring the module back online before handing navigation to a new page.
  await page.unroute('**/DriftPage-*.js');
  const target = new URL('/drift', page.url()).href;
  await expect(retry).toHaveAttribute('rel', /noreferrer/);
  let destination;
  if (browserName === 'webkit' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_OS === 'macOS') {
    // The hosted macOS 26 WebKit driver exits on native noopener popups,
    // including in headed mode. Check the trusted activation after all app
    // handlers and follow its actual URL in a separate page. Native popups
    // remain mandatory on local WebKit and in every Chromium run.
    testInfo.annotations.push({ type: 'WebKit', description: 'Hosted runner verifies click and destination separately' });
    await page.evaluate(() => {
      window.addEventListener('click', event => {
        const anchor = event.target.closest('a');
        window.retryNavigation = {
          href: anchor?.href, target: anchor?.target, isolated: anchor?.relList.contains('noopener'),
          trusted: event.isTrusted, cancelled: event.defaultPrevented
        };
        event.preventDefault();
      }, { once: true });
    });
    await retry.click();
    const nav = await page.evaluate(() => window.retryNavigation);
    expect(nav).toEqual({ href: target, target: '_blank', isolated: true, trusted: true, cancelled: false });
    destination = await context.newPage();
    await destination.goto(nav.href);
  } else {
    [destination] = await Promise.all([context.waitForEvent('page'), retry.click()]);
  }
  try {
    await expect(destination).toHaveURL(target);
    await expect(destination.locator('.drift-page')).toBeVisible();
    expect(await destination.evaluate(() => window.opener === null)).toBe(true);
  } finally {
    await destination.close();
  }
  await notice.getByRole('button', { name: '关闭提示' }).click();
  await expect(notice).toHaveCount(0);
  await expect(draft).toHaveValue('留在这里，稍后再写');
  await expect(page).toHaveURL(/\/hub$/);
  expect(errors).toEqual([]);
});

test('a failed direct Drift import exposes reload before the slow startup warning', async ({ page }) => {
  const errors = [], checks = [];
  page.on('request', request => {
    if (request.method() === 'HEAD') checks.push(new URL(request.url()).pathname);
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/DriftPage-*.js', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.goto('/drift?tab=sea', { waitUntil: 'domcontentloaded' });
  const retry = page.locator('.boot-splash-retry');
  await expect(retry).toBeVisible({ timeout: 6000 });
  expect(checks).toEqual([]);
  const apple = await page.evaluate(() => navigator.vendor?.startsWith('Apple'));
  await page.unroute('**/DriftPage-*.js');
  await Promise.all([page.waitForEvent('domcontentloaded'), retry.click()]);
  await expect(page).toHaveURL(/\/drift\?tab=sea$/);
  await expect(page.locator('.drift-page')).toHaveAttribute('data-tab', 'sea');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  expect(checks).toEqual(apple ? [expect.stringMatching(/^\/assets\/DriftPage-[\w-]+\.js$/)] : []);
  expect(errors).toEqual([]);
});

test('Fushi follows the pointer, opens the shared drawer and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await hub(page);
  const tab = page.locator('.fushi-pull');
  const look = target => target.locator('.fushi-guide').evaluate(el => Number(getComputedStyle(el).getPropertyValue('--look-x')));
  await expect(tab).toBeVisible();
  await page.mouse.move(10, 165);
  await expect.poll(() => look(tab)).toBeLessThan(-.5);
  await page.mouse.move(1260, 165);
  await expect.poll(() => look(tab)).toBeGreaterThan(.5);
  await tab.focus();
  await tab.press('Enter');
  const drawer = page.locator('#site-navigation');
  await expect(drawer.locator('.island-main')).toBeVisible();
  await expect(page.locator('.site-header,.mobile-dock')).toHaveCount(0);
  await expect(drawer).toHaveCSS('top', '0px');
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(1250, 100);
  await expect.poll(() => look(tab)).toBe(0);
});

test('the same record moves between the compact workspace and the floating player', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/pixel');
  const disc = page.locator('.music-player__disc');
  await expect(page.locator('.record-port .music-player__disc')).toBeVisible();
  const original = await disc.elementHandle();
  await expect(page.locator('.site-header,.mobile-dock')).toHaveCount(0);
  await expect(page.locator('.fushi-pull .fushi-guide')).toBeVisible();
  await disc.click();
  await expect(page.locator('.music-player[data-state="bar"]')).toBeVisible();
  await disc.click();
  await expect(page.locator('.record-port .music-player__disc')).toBeVisible();
  await page.locator('.fushi-pull').click();
  await page.locator('.island-main a[href="/hub"]').click();
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.locator('.fushi-pull')).toBeVisible();
  await expect(page.locator('.record-port')).toHaveCount(0);
  await expect(disc).toBeVisible();
  expect(await disc.evaluate((node, previous) => node === previous, original)).toBe(true);
});

test('the face and drawer trade places without flashing on open, close or backdrop click', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await hub(page, isMobile ? 390 : 1280);
  const trigger = page.locator('.fushi-pull');
  const drawer = page.locator('#site-navigation');
  for (const method of ['button', 'backdrop', 'escape']) {
    // showModal moves focus synchronously, before the animation has started.
    await trigger.evaluate(face => {
      window.openingFrame = null;
      document.addEventListener('focusin', function inspect(event) {
        const el = event.target.closest('#site-navigation[open]');
        if (!el) return;
        document.removeEventListener('focusin', inspect);
        window.openingFrame = [getComputedStyle(face).opacity, getComputedStyle(el).opacity];
      });
    });
    await trigger.click();
    await expect(drawer).toHaveJSProperty('open', true);
    expect(await page.evaluate(() => window.openingFrame)).toEqual(['1', '0']);
    if (method !== 'escape') await expect(drawer).not.toHaveAttribute('data-menu-phase', 'opening');
    // Check the handoff before removal, too. A settled locator misses a flash.
    await drawer.evaluate(el => {
      const face = document.querySelector('.fushi-pull');
      window.closingFrames = new Promise(resolve => {
        let closing = false, flashed = false;
        const observer = new MutationObserver(() => {
          if (el.isConnected && el.open) {
            if (el.dataset.menuPhase === 'closing') closing = true;
            else if (closing && getComputedStyle(el).opacity === '1') flashed = true;
            return;
          }
          observer.disconnect();
          resolve({ flashed, face: getComputedStyle(face).opacity });
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'data-menu-phase'] });
      });
    });
    if (method === 'escape') await page.keyboard.press('Escape');
    else if (method === 'backdrop') await page.mouse.click(5, 800);
    else await drawer.locator('[data-modal-close]').click();
    await expect(drawer).toHaveCount(0);
    expect(await page.evaluate(() => window.closingFrames)).toEqual({ flashed: false, face: '1' });
    await expect(trigger).toBeFocused();
  }
});

test('the glass stays attached through a reversal and a second full opening', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await hub(page, isMobile ? 390 : 1280);
  const trigger = page.locator('.fushi-pull');
  const trace = await trigger.evaluate(async button => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const surface = button.querySelector('.island-surface');
    const glass = surface.querySelector('.island-glass');
    const face = button.querySelector('.fushi-guide');
    const compact = button.getBoundingClientRect();
    const results = [];
    for (const interrupt of [true, false, false]) {
      button.click();
      let panel;
      do {
        await frame();
        panel = document.querySelector('#site-navigation[open]');
      } while (!panel);
      const target = panel.getBoundingClientRect();
      const cycle = { attached: true, earlyReveal: false, flash: false, peak: 0, width: target.width };
      let closing = false, previous = 1;
      do {
        const r = surface.getBoundingClientRect();
        const alpha = Number(getComputedStyle(panel).opacity);
        cycle.attached &&= glass.isConnected && getComputedStyle(glass).clipPath !== 'none'
          && r.top === 0 && r.height >= compact.height - 2 && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1;
        cycle.peak = Math.max(cycle.peak, r.height / target.height);
        if (closing) {
          if (alpha > previous + .01) cycle.flash = true;
        } else {
          if (r.height < target.height * .85 && alpha > .01) cycle.earlyReveal = true;
          if (interrupt ? r.height > target.height * .35 : !panel.dataset.menuPhase) {
            cycle.visible = alpha;
            panel.querySelector('[data-modal-close]').click();
            closing = true;
          }
        }
        previous = alpha;
        await frame();
      } while (panel.open);
      cycle.restored = surface.getBoundingClientRect().height === compact.height && getComputedStyle(face).opacity === '1';
      results.push(cycle);
    }
    return results;
  });
  for (const [index, cycle] of trace.entries()) {
    expect(cycle).toMatchObject({ attached: true, earlyReveal: false, flash: false, restored: true,
      visible: index ? 1 : 0, width: isMobile ? 362 : 666 });
    expect(cycle.peak).toBeGreaterThan(index ? 1 : .35);
    expect(cycle.peak).toBeLessThan(index ? 1.08 : .85);
  }
});

test('the entry island keeps its links clear of the close button at every breakpoint', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('.access-explore').click();
  const sheet = page.locator('.access-sheet[open]');
  await expect(sheet.locator('.access-nav a')).toHaveCount(8);
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 750 });
    await expect.poll(() => sheet.evaluate(el => {
      const close = el.querySelector('[data-modal-close]').getBoundingClientRect();
      const links = [...el.querySelectorAll('.island-main a')];
      return links.length === 4 && links.every(link => {
        const rect = link.getBoundingClientRect();
        return rect.right <= close.left && rect.left >= el.getBoundingClientRect().left;
      }) && el.scrollWidth <= el.clientWidth;
    })).toBe(true);
  }
  await sheet.locator('[data-modal-close]').click();
  await expect(page.locator('.access-explore')).toBeFocused();
});

test('closing on the first animation frame never jumps to the expanded drawer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await hub(page);
  const trigger = page.locator('.fushi-pull');
  const drawer = page.locator('#site-navigation');
  // Interrupt in the same task, even when the navigation module loads slowly.
  const handoff = await trigger.evaluate(face => new Promise(resolve => {
    const observer = new MutationObserver(() => {
      const el = document.querySelector('#site-navigation[open]');
      if (!el) return;
      observer.disconnect();
      const from = face.querySelector('.island-surface').getBoundingClientRect().height - face.getBoundingClientRect().height;
      el.querySelector('[data-modal-close]').click();
      resolve({ from, face: getComputedStyle(face).opacity, sheet: getComputedStyle(el).opacity });
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    face.click();
  }));
  expect(handoff).toEqual({ from: 0, face: '1', sheet: '0' });
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('floating controls clear page links and buttons on compact, landscape and wide screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [path, ready] of [
    ['/login?redirect=%2Fhub', '.auth-card-footer .theme-mode-picker'],
    ['/register', '.auth-card-footer .theme-mode-picker'],
    ['/', '.access-brand .site-wordmark'],
    ['/hub', '#home-title'],
    ['/chatroom', '.mc-heading'],
    ['/game/kaguya-run', '.run-stage']
  ]) {
    await page.goto(path);
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator(ready)).toBeVisible();
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390], [1280, 800]]) {
      await page.setViewportSize({width, height});
      await expect(page.locator('.fushi-pull')).toBeVisible();
      if (path !== '/') {
        await expect(page.locator('.site-emblem')).toBeVisible();
        await expect(page.locator('.music-player__disc')).toBeVisible();
      }
      const collisions = await page.evaluate(() => {
        const chrome = [...document.querySelectorAll('.site-emblem, .music-player__disc, .fushi-pull')];
        const targets = document.querySelectorAll('.auth-shell :is(a,button), .access-brand .site-wordmark, #home-title, .mc-heading button, .run-stage a');
        return chrome.flatMap(control => {
          const a = control.getBoundingClientRect();
          return [...targets].filter(node => {
            const b = node.getBoundingClientRect();
            return b.width && b.height && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
          }).map(node => [control.className, node.className]);
        });
      });
      expect(collisions, path + ' at ' + width).toEqual([]);
    }
  }
});
