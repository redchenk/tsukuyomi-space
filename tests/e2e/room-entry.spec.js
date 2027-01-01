const { filmContrast } = require('../e2e-film-contrast.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');
const { configureRoomFixture, expectRoomWelcome, waitForRoom } = require('../e2e-room-helpers.cjs');

async function pauseReveal(page) {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const splash = document.querySelector('.room-entry-splash[data-phase="revealing"]');
      const animation = splash?.getAnimations()[0];
      if (!animation || splash.dataset.captured) return;
      splash.dataset.captured = 'true';
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration * .35;
    }).observe(document, { attributes: true, childList: true, subtree: true });
  });
}

// Hold the renderer readiness event independently of the application / route.
// Real renderer coverage is below; these cases exercise failure and cancellation.
async function controlledRenderer(page) {
  await page.route('**/lib/live2dcubismcore-v5.min.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route(/live2d-room-neuro-live[^/]*\.js(?:\?.*)?$/, route => route.fulfill({ contentType: 'application/javascript', body: `
    window.initTsukuyomiLive2DRoom = () => {
      window.roomInitCount = (window.roomInitCount || 0) + 1;
      document.querySelector('#live2d-container').appendChild(document.createElement('canvas'));
    };
    window.destroyTsukuyomiLive2DRoom = () => document.querySelector('#live2d-container canvas')?.remove();
  ` }));
}
async function completeRenderer(page, fail = false, expectedStarts = 1) {
  await expect.poll(() => page.evaluate(() => window.roomInitCount)).toBe(expectedStarts);
  await page.evaluate(fail => {
    window.TSUKUYOMI_LIVE2D_READY = !fail;
    window.dispatchEvent(new CustomEvent(fail ? 'tsukuyomi:live2d-error' : 'tsukuyomi:live2d-ready', { detail: { message: 'Fixture asset failure' } }));
  }, fail);
}
async function openHub(page) {
  await page.goto('/hub');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
}
async function enterRoom(page) {
  await page.locator('.hero-composer button[type="submit"]').click();
}

test('SPA entry covers route loading, then reveals the same live room and releases focus', async ({ page }, info) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await pauseReveal(page);
  let releaseChunk;
  const blocked = new Promise(resolve => { releaseChunk = resolve; });
  await page.route('**/*RoomPage-*.js', async route => { await blocked; await route.continue(); });
  await openHub(page);
  await enterRoom(page);
  const splash = page.locator('.room-entry-splash');
  await expect(splash).toHaveAttribute('data-phase', 'loading');
  const film = splash.getByRole('dialog', { name: '月光之门' });
  await expect(film).toBeVisible();
  await expect(film.locator('.moon-entry-corridor')).toHaveAttribute('src', /moonlight-corridor/);
  await expect(film.locator('.moon-entry-frame')).toHaveCount(6);
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.locator('.app-shell')).toHaveAttribute('inert', '');
  releaseChunk();
  await expect(page).toHaveURL(/\/room$/);
  await expect(splash).toHaveAttribute('data-phase', 'loading');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const room = await page.locator('.room-page').elementHandle();
  const portrait = film.locator('.moon-entry-portrait img');
  await expect(portrait).toHaveAttribute('src', /yachiyo-tsukuyomi/);
  await expect.poll(() => portrait.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expectRoomWelcome(film);
  await expect(portrait).toBeInViewport({ ratio: 1 });
  const figure = await portrait.boundingBox();
  const dialogue = await film.locator('.moon-entry-slogan').boundingBox();
  expect(dialogue.x + dialogue.width <= figure.x + 1 || dialogue.y >= figure.y + figure.height - 1).toBe(true);
  await completeRenderer(page);
  await expect(splash).toHaveAttribute('data-captured', 'true');
  const timing = await splash.evaluate(node => node.getAnimations()[0].effect.getTiming().duration);
  expect(timing).toBe(650);
  await expect(splash).toHaveCSS('clip-path', /^path\(evenodd/);
  await expect(page.locator('.room-page')).toHaveCount(1);
  // A state update underneath the circle is visible in the actual destination.
  await expect(page.locator('.room-companion-identity')).toContainText('在这里');
  await splash.evaluate(node => node.getAnimations()[0].finish());
  await expect(splash).toHaveCount(0);
  expect(await room.evaluate(node => node === document.querySelector('.room-page'))).toBe(true);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.room-page')).toBeFocused();
  expect(await page.evaluate(() => window.roomInitCount)).toBe(1);
});

test('skipping counts for today and reloads still wait for a ready Room without fetching the intro', async ({ page }) => {
  await controlledRenderer(page);
  const scenes = [];
  page.on('request', request => {
    if (/MoonlightEntry-|moonlightEntryMotion-|moonlight-corridor|yachiyo-tsukuyomi/.test(request.url())) scenes.push(request.url());
  });
  for (let visit = 0; visit < 2; visit++) {
    scenes.length = 0;
    if (visit) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto('/room', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
    await expect(page.locator('.app-shell')).toHaveAttribute('inert', '');
    if (!visit) {
      expect(await filmContrast(page.locator('.moon-entry-skip'))).toBeGreaterThanOrEqual(4.5);
      await page.getByRole('button', { name: '跳过开场' }).press('Escape');
      await expect(page.getByRole('dialog', { name: '月光之门' })).toHaveCount(0);
      await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
    } else {
      await expect(page.locator('.moonlight-entry')).toHaveCount(0);
    }
    await completeRenderer(page);
    await expect(page.locator('.room-entry-splash')).toHaveCount(0);
    if (visit) expect(scenes).toEqual([]);
  }
});

test.describe('daily Room intro', () => {
  test.use({ timezoneId: 'Asia/Shanghai' });
  test('finishing the intro suppresses a same-day visit and resets at local midnight', async ({ page }) => {
    await configureRoomFixture(page);
    await controlledRenderer(page);
    await page.clock.setFixedTime(new Date('2026-12-31T15:59:00Z'));
    await page.goto('/room');
    await expectRoomWelcome(page.locator('.moonlight-entry'));
    await completeRenderer(page);
    await waitForRoom(page);
    await openHub(page);
    await enterRoom(page);
    await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
    await expect(page.locator('.moonlight-entry')).toHaveCount(0);
    await completeRenderer(page);
    await waitForRoom(page);

    await page.clock.setFixedTime(new Date('2026-12-31T16:01:00Z'));
    await page.reload();
    await expect(page.locator('.moon-entry-doors')).toBeVisible();
    await page.getByRole('button', { name: '跳过开场' }).click();
    await completeRenderer(page);
    await waitForRoom(page);
  });
});

// Drive the optional import and its deadlines independently of Playwright's
// tracing cost. Network responses for the room and locale remain independent.
async function holdEntryScene(page) {
  const now = Date.now();
  await page.clock.install({ time: new Date(now - 60_000) });
  await page.clock.pauseAt(new Date(now));
  const { promise, resolve } = Promise.withResolvers();
  let requested = false;
  await page.route('**/MoonlightEntry-*.js', async route => {
    requested = true;
    await promise;
    await route.continue();
  });
  return { wait: () => expect.poll(() => requested).toBe(true), release: resolve };
}

test('the direct English door can open or skip while the locale and Room route are still in flight', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  const scene = await holdEntryScene(page);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  const pending = new Set();
  for (const name of ['RoomPage', 'tsukuyomi-interface-en']) {
    await page.route(`**/*${name}-*.js`, async route => {
      pending.add(name);
      await blocked;
      await route.continue();
    });
  }
  try {
    await page.goto('/room', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => pending.size).toBe(2);
    await scene.wait();
    await page.clock.fastForward(1500);
    scene.release();
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('inert', '');
    await expect(page.locator('.moon-entry-words')).toContainText('I saved you a seat.');
    const eligible = await page.evaluate(() => typeof window.DecompressionStream === 'function'
      && !navigator.vendor?.startsWith('Apple') && !navigator.connection?.saveData);
    const hint = page.locator('link[data-room-preload*=".moc3"]');
    await expect(hint).toHaveCount(eligible ? 1 : 0);
    if (eligible) {
      await expect(hint).toHaveAttribute('href', /\.moc3\.gzip-r1$/);
      await expect(hint).toHaveAttribute('fetchpriority', 'low');
    }
    await page.getByRole('button', { name: 'Skip intro' }).press('Escape');
    await expect(page.locator('.moonlight-entry')).toHaveCount(0);
    await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  } finally {
    scene.release();
    release();
    await page.clock.resume();
  }
  await completeRenderer(page);
  await waitForRoom(page);
  await expect(page.locator('#chatInput')).toBeEditable();
});

test('an overdue scene script cannot keep a ready Room waiting for artwork', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  const scene = await holdEntryScene(page);
  try {
    await page.goto('/room', { waitUntil: 'domcontentloaded' });
    await scene.wait();
    await completeRenderer(page);
    await expect(page.locator('.room-page')).toHaveAttribute('aria-busy', 'false');
    await page.clock.fastForward(1199);
    await expect(page.locator('.moonlight-entry')).toHaveCount(1);
    await page.clock.fastForward(1);
    await expect(page.locator('.moonlight-entry')).toHaveCount(0);
  } finally {
    scene.release();
    await page.clock.resume();
  }
  await waitForRoom(page);
  await expect(page.locator('#chatInput')).toBeEditable();
});

test('a portrait still decoding keeps the doors closed and Escape can skip it immediately', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  const now = Date.now();
  await page.clock.install({ time: new Date(now - 60_000) });
  await page.clock.pauseAt(new Date(now));
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  let requested = false;
  await page.route('**/yachiyo-tsukuyomi.webp*', async route => {
    requested = true;
    await blocked;
    await route.continue();
  });
  try {
    await page.goto('/room', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => requested).toBe(true);
    await expect.poll(() => page.locator('.moon-entry-corridor').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.clock.runFor(500);
    expect(await page.locator('.moon-entry-door').first().evaluate(door => door.getAnimations().length)).toBe(0);
    await page.getByRole('button', { name: '跳过开场' }).press('Escape');
    await expect(page.locator('.moonlight-entry')).toHaveCount(0);
    await page.clock.resume();
    await completeRenderer(page);
    await waitForRoom(page);
    await expect(page.locator('#chatInput')).toBeEditable();
  } finally {
    release();
  }
});

test('a stalled corridor times out without holding the live room or leaving focus behind', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  let requested = false;
  await page.route('**/*moonlight-corridor-*.webp', async route => {
    requested = true;
    await blocked;
    await route.continue();
  });
  try {
    await page.goto('/room', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => requested).toBe(true);
    await completeRenderer(page);
    await expect(page.locator('.room-entry-splash')).toHaveCount(0, { timeout: 6000 });
    await expect(page.locator('.room-page')).toBeFocused();
    await expect(page.locator('#chatInput')).toBeEditable();
  } finally {
    release();
  }
});

test('background readiness also holds the splash after the renderer is ready', async ({ page }) => {
  await controlledRenderer(page);
  let releaseBackground;
  const background = new Promise(resolve => { releaseBackground = resolve; });
  await page.route(/\/(?:spring|summer|autumn|winter)-(?:day|night)-[^/]+\.webp/, async route => { await background; await route.continue(); });
  await page.goto('/room', { waitUntil: 'domcontentloaded' });
  await completeRenderer(page);
  await expect(page.locator('.room-page')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  releaseBackground();
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
});

test('reduced motion fades; resizing and BFCache finish without leaving interaction locked', async ({ page }) => {
  await configureRoomFixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await controlledRenderer(page);
  await pauseReveal(page);
  await page.goto('/room');
  await completeRenderer(page);
  const splash = page.locator('.room-entry-splash');
  await expect(splash).toHaveAttribute('data-captured', 'true');
  await expect(splash.locator('.moonlight-entry')).toHaveCount(0);
  const effect = await splash.evaluate(node => {
    const effect = node.getAnimations()[0].effect;
    return { duration: effect.getTiming().duration, circular: effect.getKeyframes().some(frame => frame.clipPath) };
  });
  expect(effect).toEqual({ duration: 140, circular: false });
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(splash).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  expect(await page.evaluate(() => document.documentElement.style.overflow)).not.toBe('hidden');
});

test('failed renderer offers recovery or an explicit room fallback', async ({ page }) => {
  await controlledRenderer(page);
  await page.goto('/room');
  await completeRenderer(page, true);
  const splash = page.locator('.room-entry-splash');
  await expect(splash).toHaveAttribute('data-phase', 'error');
  await expect(page.locator('.room-setup-dialog')).toHaveCount(0);
  await expect(splash.getByRole('button', { name: '重新加载' })).toBeVisible();
  await splash.getByRole('button', { name: '先进入房间' }).click();
  await expect(splash).toHaveCount(0);
  await expect(page.locator('.room-setup-dialog')).toHaveCount(0);
  await page.getByRole('button',{ name: '设置聊天服务', exact: true }).click();
  await expect(page.locator('.room-setup-dialog')).toBeVisible();
  await page.getByRole('button', { name: '稍后设置', exact: true }).click();
  await page.locator('#chatInput').fill('入场失败后仍然可以输入');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
});

test('translated room prompts remain usable after renderer failure on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('lang', 'en'));
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await page.goto('/room');
  await completeRenderer(page, true);
  await waitForRoom(page);
  const failure = page.locator('.room-stage-error');
  await expect(failure).toBeVisible();
  await expect(failure.getByRole('button', { name: 'Reconnect' })).toBeEnabled();
  await expect(page.locator('.chat-message.system').filter({ hasText: /Live2D/ })).toHaveCount(0);
  const suggestion = page.locator('.room-chat-suggestions button').first();
  await expect(suggestion).toHaveText('Walk by the water');
  await page.evaluate(() => document.fonts.ready);
  const links = await page.locator('.fushi-pull').boundingBox();
  const alert = await failure.boundingBox();
  const chat = await page.locator('.room-conversation-surface').boundingBox();
  expect(alert.y).toBeGreaterThanOrEqual(links.y + links.height);
  expect(chat.y).toBeGreaterThanOrEqual(alert.y + alert.height);
  const input = page.locator('#chatInput');
  const height = () => input.evaluate(node => node.clientHeight);
  const empty = await height();
  expect(empty).toBe(44);
  expect(await input.evaluate(node => node.scrollHeight)).toBe(empty);
  await suggestion.click();
  await expect(input).toHaveValue('Walk by the water');
  await input.fill('This message should wrap across several lines on a narrow screen. '.repeat(4));
  await expect.poll(height).toBeGreaterThan(empty);
  expect(await input.evaluate(node => node.scrollHeight > node.clientHeight && node.scrollWidth <= node.clientWidth)).toBe(true);
  await input.clear();
  await expect.poll(height).toBe(empty);
});

test('a stalled load remains retryable and returning to Hub clears the cover', async ({ page }) => {
  await controlledRenderer(page);
  await openHub(page);
  await page.clock.install();
  await enterRoom(page);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  await expect.poll(() => page.evaluate(() => window.roomInitCount)).toBe(1);
  await page.clock.fastForward(21000);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'stalled');
  await page.getByRole('button', { name: '返回大厅', exact: true }).click();
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('tsukuyomi:live2d-ready')));
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
});

test('a failed room chunk allows retry into a fresh document', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let fail = true;
  await controlledRenderer(page);
  await page.route('**/*RoomPage-*.js', route => fail ? route.fulfill({ status: 503, body: 'Fixture unavailable' }) : route.continue());
  await openHub(page);
  await enterRoom(page);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  // Retrying opens a new document. An unconfirmed in-app route must not
  // have already downloaded the multi-megabyte model into the old one.
  await expect(page.locator('link[data-room-preload*=".moc3"]')).toHaveCount(0);
  fail = false;
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.getByRole('button', { name: '重新加载', exact: true }).click()
  ]);
  await expect(page).toHaveURL(/\/room$/);
  await completeRenderer(page);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a failed direct Room import can leave through one recovery panel', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/RoomPage-*.js', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.goto('/room');
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  await expect(page.locator('#boot-splash, .route-load-failure')).toHaveCount(0);
  await page.getByRole('button', { name: '返回大厅', exact: true }).click();
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  await page.locator('#home-chat').fill('重新开始');
  await expect(page.locator('#home-chat')).toHaveValue('重新开始');
  expect(errors).toEqual([]);
});

test('real renderer, seasonal background and live canvas reveal once', async ({ page }, info) => {
  await configureRoomFixture(page);
  test.setTimeout(60000);
  const modelLoads = [];
  const textures = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (response.ok() && path.startsWith('/models-v4/') && path.includes('/textures/')) textures.push(path);
    if (response.ok() && /\.moc3(?:\.gzip-r1)?$/.test(path)) modelLoads.push(path);
  });
  await pauseReveal(page);
  await page.goto('/room', { waitUntil: 'domcontentloaded' });
  const splash = page.locator('.room-entry-splash');
  await expect(splash).toHaveAttribute('data-captured', 'true', { timeout: 45000 });
  expect(await page.evaluate(() => window.TSUKUYOMI_LIVE2D_READY)).toBe(true);
  await expect(page.locator('#live2d-container canvas')).toHaveCount(1);
  expect(modelLoads, 'One model transfer for a fresh Room document').toHaveLength(1);
  expect(textures).toHaveLength(2);
  expect(new Set(textures).size).toBe(2);
  expect(textures.every(url => url.includes('/textures/desktop/'))).toBe(true);
  const stage = await page.locator('#live2d-container canvas').evaluate(canvas => {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    return { drawn: !gl.isContextLost(), depth: gl.getContextAttributes()?.depth };
  });
  expect(stage).toEqual({ drawn: true, depth: false });
  await page.screenshot({ path: `output/room-entry/${info.project.name}-circle.png` });
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: viewport.width + 1, height: viewport.height });
  await expect(splash).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  await page.screenshot({ path: `output/room-entry/${info.project.name}-room.png` });
});

test('leaving during renderer download cannot initialize a stale room after navigation', async ({ page }) => {
  await controlledRenderer(page);
  let releaseRuntime;
  const runtime = new Promise(resolve => { releaseRuntime = resolve; });
  await page.route('**/*live2d-room-neuro-live*.js', async route => { await runtime; await route.fallback(); });
  await openHub(page);
  await enterRoom(page);
  await expect(page).toHaveURL(/\/room$/);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  await page.goBack();
  await expect(page).toHaveURL(/\/hub$/);
  releaseRuntime();
  await expect.poll(() => page.evaluate(() => typeof window.initTsukuyomiLive2DRoom)).toBe('function');
  expect(await page.evaluate(() => window.roomInitCount || 0)).toBe(0);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  await enterRoom(page);
  await completeRenderer(page);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
});

const publicTurn = {
  shareKey: 'entry-fixture', title: '窗边的月亮', author: '旅人',
  userMessage: '今晚能看见月亮吗？', assistantMessage: '我们一起到窗边看看。',
  scene: { city: '月光岛', temperature: 0, weather: 'snow', season: 'winter', timePhase: 'night' }
};

test('shared room links open the reader before the same readiness and reveal flow', async ({ page }) => {
  await controlledRenderer(page);
  let requests = 0;
  const weatherRequests = [];
  page.on('request', request => {
    if (request.url().includes('/api/room/world')) weatherRequests.push(request.url());
  });
  await page.addInitScript(() => {
    window.positionRequests = 0;
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(_, reject) { window.positionRequests++; reject(new Error('Unavailable')); }
    } });
  });
  await page.route(/\/api\/room\/shares\/entry-fixture(?:\?|$)/, route => {
    requests++;
    return route.fulfill({ json: { success: true, data: publicTurn } });
  });
  await openHub(page);
  await page.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/room/shared/entry-fixture'));
  const reader = page.locator('.share-reader');
  await expect(reader.locator('h1')).toHaveText(publicTurn.title);
  await expect(reader).toContainText(publicTurn.userMessage);
  await expect(reader).toContainText(publicTurn.assistantMessage);
  await expect(page.locator('.room-entry-splash, .room-page')).toHaveCount(0);
  expect(await page.evaluate(() => window.roomInitCount || 0)).toBe(0);
  expect(requests).toBe(1);
  const mask = reader.getByRole('checkbox', { name: '隐藏署名' });
  const search = reader.getByRole('searchbox');
  await expect(mask).toBeChecked();
  await expect(reader).not.toContainText(publicTurn.author);
  await mask.uncheck();
  await expect(reader).toContainText(publicTurn.author);
  await mask.check();
  await search.fill('没有这条消息');
  await expect(reader).toContainText('没有匹配的消息');
  await expect(reader.getByRole('button', { name: '下载文本' })).toHaveCount(0);
  await search.fill('今晚');
  const [exported] = await Promise.all([
    page.waitForEvent('download'),
    reader.getByRole('button', { name: '下载文本' }).click()
  ]);
  const text = await require('node:fs/promises').readFile(await exported.path(), 'utf8');
  expect(text).toBe('访客\n' + publicTurn.userMessage);
  await search.clear();
  await expect(reader).toContainText(publicTurn.assistantMessage);
  expect(requests).toBe(1);
  await reader.getByRole('link', { name: '在房间继续对话' }).click();
  await expect(page).toHaveURL(/\/room\/shared\/entry-fixture\?continue=1$/);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  await completeRenderer(page);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  const room = page.locator('[data-route-name="roomShared"] .room-conversation-layout');
  await expect(room).toBeVisible();
  await expect(room).toContainText(publicTurn.assistantMessage);
  expect(requests).toBe(2);
  expect(await page.evaluate(() => window.positionRequests)).toBe(0);
  expect(weatherRequests).toEqual([]);
  await expect(room).toHaveAttribute('data-weather', 'snow');
  await page.locator('.room-scene-trigger').click();
  await expect(page.locator('.room-scene-info')).toContainText('月光岛 · 0°C 雪');
  await expect(page.locator('.room-scene-info')).toContainText('分享时的场景');
  await page.keyboard.press('Escape');
  await page.goBack();
  await expect(reader.locator('h1')).toHaveText(publicTurn.title);
  await expect(page.locator('.room-entry-splash, .room-page')).toHaveCount(0);
});

test('direct shared room reader releases boot, survives a retry and wraps long text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  // Serve the SPA shell without creating a persistent public share in the database.
  await page.route('**/room/shared/entry-fixture', async route => {
    const response = await route.fetch({ url: new URL('/hub', route.request().url()).href });
    await route.fulfill({ response });
  });
  let failedOnce = false;
  const longReply = 'https://example.org/' + 'x'.repeat(120);
  await page.route(/\/api\/room\/shares\/entry-fixture(?:\?|$)/, route => {
    if (failedOnce) return route.fulfill({ json: { success: true, data: { ...publicTurn, assistantMessage: longReply } } });
    failedOnce = true;
    return route.fulfill({ status: 503, json: { success: false } });
  });
  await page.goto('/room/shared/entry-fixture');
  await expect(page.locator('#boot-splash, .room-entry-splash')).toHaveCount(0);
  const reader = page.locator('.share-reader');
  await reader.getByRole('alert').getByRole('button', { name: '重试' }).press('Enter');
  await expect(reader).toContainText(longReply);
  const back = reader.locator('.transcript-nav a[href="/room"]');
  const emblem = await page.locator('.site-emblem').boundingBox();
  expect((await back.boundingBox()).y).toBeGreaterThanOrEqual(emblem.y + emblem.height);
  await expect(reader.locator('h1')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('an unavailable intro timeline cannot block entry or leave focus behind', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  const timeline = /\/moonlightEntryMotion(?:-[\w-]+)?\.js(?:\?.*)?$/;
  let requests = 0;
  await page.route(timeline, async route => { requests++; await route.abort('failed'); });
  await openHub(page);
  expect(requests).toBe(0);
  await enterRoom(page);
  await expect.poll(() => requests).toBeGreaterThan(0);
  await completeRenderer(page);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.room-page')).toBeFocused();
});

for (const chunk of ['moonlightEntryMotion', 'MoonlightEntry']) {
  test(`skipping a stalled intro does not wait for ${chunk}`, async ({ page }) => {
    await configureRoomFixture(page);
    await controlledRenderer(page);
    // Freeze the optional timeline's fallback deadline so only Escape can
    // dismiss the intro, even if recording a trace takes longer than the intro.
    const now = Date.now();
    await page.clock.install({ time: new Date(now - 60_000) });
    await page.clock.pauseAt(new Date(now));
    let release;
    let requested = false;
    const blocked = new Promise(resolve => { release = resolve; });
    await page.route(`**/*${chunk}*.js`, async route => {
      requested = true;
      await blocked;
      await route.continue();
    });
    try {
      await page.goto('/room', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => requested).toBe(true);
      const skip = page.getByRole('button', { name: '跳过开场' });
      await expect(skip).toBeVisible();
      await skip.press('Escape');
      await expect(skip).toHaveCount(0);
      await page.clock.resume();
      await completeRenderer(page);
      await expect(page.locator('.room-entry-splash')).toHaveCount(0);
      await expect(page.locator('#chatInput')).toBeEditable();
    } finally {
      release();
    }
  });
}

test('a failed runtime download can recover on the next in-app visit without reloading', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  let failed = true;
  const requests = new Set();
  await page.route(/live2d-room-neuro-live[^/]*\.js(?:\?.*)?$/, route => {
    requests.add(route.request().url());
    return failed ? route.fulfill({ status: 503, body: 'temporary' }) : route.fallback();
  });
  await openHub(page);
  await page.evaluate(() => { window.sameRoomDocument = true; });
  await enterRoom(page);
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  await page.getByRole('button', { name: '返回大厅', exact: true }).click();
  await expect(page).toHaveURL(/\/hub$/);
  failed = false;
  await enterRoom(page);
  await completeRenderer(page);
  await waitForRoom(page);
  expect(await page.evaluate(() => window.sameRoomDocument)).toBe(true);
  expect(requests.size).toBe(2);
  await expect(page.locator('.room-companion-identity')).toHaveClass(/is-ready/);
  await page.locator('#chatInput').fill('重新进入后可正常输入');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
});

test('a synchronous renderer error leaves no stale readiness timeout', async ({ page }) => {
  await controlledRenderer(page);
  await configureRoomFixture(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*live2d-room-neuro-live*.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: "window.initTsukuyomiLive2DRoom = () => { throw new Error('Cannot initialize fixture'); };"
  }));
  await page.clock.install();
  await page.goto('/room');
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  await waitForRoom(page);
  await page.clock.fastForward(212000);
  await expect(page.locator('#chatInput')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('opt-in direct entry skips the film assets while still waiting for a ready room', async ({ page }) => {
  const scenes = [];
  page.on('request', request => {
    if (/MoonlightEntry-|moonlight-corridor|yachiyo-tsukuyomi/.test(request.url())) scenes.push(request.url());
  });
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await page.goto('/room/settings?section=model');
  const option = page.getByRole('switch', { name: '跳过房间开场' });
  await expect(option).not.toBeChecked();
  await option.check();
  await page.locator('.settings-savebar').getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(page.locator('.settings-save-state')).toContainText('已保存');
  await page.reload();
  await expect(option).toBeChecked();
  await page.locator('.settings-page-heading').getByRole('link', { name: '返回房间', exact: true }).click();
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'loading');
  await expect(page.locator('.moonlight-entry')).toHaveCount(0);
  await completeRenderer(page);
  await waitForRoom(page);
  await page.locator('#chatInput').fill('直接进入');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
  expect(scenes).toEqual([]);
});

test('an interrupted direct Room import can retry from the door with the original URL', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await controlledRenderer(page);
  await page.route('**/RoomPage-*.js', route => route.abort('failed'));
  await page.goto('/room?source=hub', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  await page.unroute('**/RoomPage-*.js');
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.getByRole('button', { name: '重新加载', exact: true }).click()
  ]);
  await expect(page).toHaveURL(/\/room\?source=hub$/);
  await completeRenderer(page);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
  expect(errors).toEqual([]);
});

test('an interrupted model request cannot update the room after a WebGL reset', async ({ page }) => {
  const errors = [];
  const textures = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (response.ok() && path.startsWith('/models-v4/') && path.includes('/textures/')) textures.push(path);
  });
  page.on('pageerror', error => errors.push(error.message));
  await configureRoomFixture(page);
  await page.addInitScript(() => {
    // Lose the context while the first real manifest is in flight. The old
    // request can finish even when its AbortSignal has already fired.
    const original = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      const response = await original(url, options);
      if (!window.firstModelSignal && String(url).endsWith('.model3.json')) {
        window.firstModelSignal = options.signal;
        document.querySelector('#live2d-container canvas').dispatchEvent(new Event('webglcontextlost'));
      }
      return response;
    };
  });
  await page.goto('/room', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => window.firstModelSignal?.aborted)).toBe(true);
  await waitForRoom(page);
  expect(textures.sort()).toEqual([0, 1].map(i => '/models-v4/tsukimi-yachiyo/textures/ios/texture_0' + i + '.webp'));
  expect(await page.evaluate(() => window.TSUKUYOMI_LIVE2D_DPR)).toBeLessThanOrEqual(1.5);
  await expect(page.locator('#live2d-container canvas')).toHaveCount(1);
  expect(await page.evaluate(() => window.TSUKUYOMI_LIVE2D_READY)).toBe(true);
  await expect(page.locator('.room-stage-error')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a live WebGL reset keeps the draft and a second loss leaves text chat usable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await page.goto('/room');
  await completeRenderer(page);
  await waitForRoom(page);
  const draft = page.locator('#chatInput');
  await draft.fill('留下这一条消息');
  const canvas = page.locator('#live2d-container canvas');
  await page.evaluate(() => {
    const other = document.createElement('canvas');
    document.body.appendChild(other);
    other.dispatchEvent(new Event('webglcontextlost'));
    other.remove();
  });
  await expect(canvas).toHaveCount(1);
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await completeRenderer(page, false, 2);
  await expect(page.locator('.room-companion-identity')).toHaveClass(/is-ready/);
  await expect(canvas).toHaveCount(1);
  await expect(page.locator('.room-page')).toHaveAttribute('data-room-rebuilt', 'true');
  await expect(page.locator('.room-conversation-surface')).toHaveCSS('backdrop-filter', 'none');
  await expect(draft).toHaveValue('留下这一条消息');
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await expect(page.locator('.room-stage-error')).toBeVisible();
  await expect(canvas).toHaveCount(0);
  await expect(draft).toHaveValue('留下这一条消息');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
  expect(await page.evaluate(() => window.roomInitCount)).toBe(2);
  const reconnect = page.getByRole('button', { name: '重连角色' });
  await reconnect.click();
  await expect(reconnect).toBeDisabled();
  await completeRenderer(page, false, 3);
  await expect(page.locator('.room-stage-error')).toHaveCount(0);
  await expect(page.locator('.room-companion-identity')).toHaveClass(/is-ready/);
  await expect(canvas).toHaveCount(1);
  await expect(draft).toHaveValue('留下这一条消息');
  expect(errors).toEqual([]);
});

test('a reset before the replacement canvas is ready retries once without taking focus from chat', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await page.goto('/room');
  await completeRenderer(page);
  await waitForRoom(page);
  const draft = page.locator('#chatInput');
  const canvas = page.locator('#live2d-container canvas');
  const indicator = page.locator('.room-companion-identity');
  await draft.fill('等月亮出来');

  // The GPU can reject the smaller replacement immediately, before it draws.
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await expect.poll(() => page.evaluate(() => window.roomInitCount)).toBe(2);
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await expect(canvas).toHaveCount(0);
  await expect(draft).toBeFocused();
  await draft.press('End');
  await page.keyboard.insertText('再出发');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
  await completeRenderer(page, false, 3);
  await expect(indicator).toHaveClass(/is-ready/);
  await expect(canvas).toHaveCount(1);
  await expect(draft).toHaveValue('等月亮出来再出发');
  await expect(draft).toBeFocused();

  // A new failure after a successful recovery still requires manual reconnect.
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await expect(page.getByRole('button', { name: '重连角色' })).toBeEnabled();
  await expect(draft).toHaveValue('等月亮出来再出发');
  expect(await page.evaluate(() => window.roomInitCount)).toBe(3);
});

test('leaving during WebGL recovery cancels the pending rebuild', async ({ page }) => {
  await configureRoomFixture(page);
  await controlledRenderer(page);
  await openHub(page);
  await page.clock.install();
  await enterRoom(page);
  const canvas = page.locator('#live2d-container canvas');
  await expect(canvas).toHaveCount(1);
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 5000)));
  await canvas.dispatchEvent('webglcontextlost', { bubbles: false });
  await expect(canvas).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/hub$/);
  await page.clock.fastForward(2000);
  expect(await page.evaluate(() => window.roomInitCount)).toBe(1);
  await expect(page.locator('.room-entry-splash')).toHaveCount(0);
});

test('no WebGL offers text entry immediately and reconnects when available', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await configureRoomFixture(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (!window.allowRoomGPU && kind.includes('webgl') && this.matches('#live2d-container canvas')) return null;
      return getContext.call(this, kind, ...args);
    };
  });
  await page.goto('/room', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.room-entry-splash')).toHaveAttribute('data-phase', 'error');
  await expect(page.locator('#live2d-container canvas')).toHaveCount(0);
  await waitForRoom(page);
  const draft = page.locator('#chatInput');
  await draft.fill('先聊一会儿，等你回来。');
  await expect(page.locator('#sendChatBtn')).toBeEnabled();
  await page.evaluate(() => { window.allowRoomGPU = true; });
  await page.getByRole('button', { name: '重连角色' }).click();
  await expect(page.locator('.room-stage-error')).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator('#live2d-container canvas')).toHaveCount(1);
  expect(await page.evaluate(() => window.TSUKUYOMI_LIVE2D_READY)).toBe(true);
  await expect(draft).toHaveValue('先聊一会儿，等你回来。');
  expect(errors).toEqual([]);
});
