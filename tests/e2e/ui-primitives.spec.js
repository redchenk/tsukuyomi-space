const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const fs = require('node:fs');
const { test, expect } = require('../e2e-fixtures.cjs');
const { configureRoomFixture, waitForRoom } = require('../e2e-room-helpers.cjs');

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function login(page, baseURL) {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture account only');
  const response = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(response.ok()).toBeTruthy();
  await page.addInitScript(user => localStorage.setItem('tsukuyomi_user', JSON.stringify(user)), (await response.json()).data.user);
}

async function open(page, route) {
  await page.goto(route);
  await expect(page.locator('#boot-splash')).toHaveCount(0);
}

test('the editor toolbar preserves a selection and the splitter handles keys, drag and stacking', async ({ page, baseURL }, info) => {
  await login(page, baseURL);
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/editor');
  const input = page.locator('#editorContent');
  const view = page.locator('.editor-view-switch');
  const toolbar = page.getByRole('toolbar', { name: 'Markdown 工具栏' });
  await input.fill('晴朗的月夜');
  await input.evaluate(el => el.setSelectionRange(3, 5));
  const bold = toolbar.getByRole('button', { name: '加粗' });
  await bold.focus();
  await bold.press('ArrowRight');
  await expect(toolbar.getByRole('button', { name: '斜体' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(bold).toBeFocused();
  await bold.press('Enter');
  await expect(input).toHaveValue('晴朗的**月夜**');
  await expect(page.locator('.editor-markdown-preview strong')).toHaveText('月夜');
  const divider = page.getByRole('separator', { name: '调整编辑区和预览区宽度' });
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  const fraction = () => page.locator('.editor-source-pane').evaluate(el => el.offsetWidth / el.parentElement.offsetWidth);
  const original = await fraction();
  expect(original).toBeGreaterThan(.46);
  expect(original).toBeLessThan(.54);
  await divider.press('ArrowRight');
  await expect.poll(fraction).toBeGreaterThan(original + .03);
  if (!info.project.use.isMobile) {
    const box = await divider.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x - 160, y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(fraction).toBeLessThan(original - .04);
  }
  await view.getByRole('button', { name: '预览' }).click();
  await expect(input).toBeHidden();
  await expect(divider).toHaveCount(0);
  await view.getByRole('button', { name: '撰写' }).click();
  await expect(input).toHaveValue('晴朗的**月夜**');
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', {name:'草稿与工具'}).click();
  await page.getByRole('dialog').getByRole('button', {name:'分栏'}).click();
  await expect(divider).toHaveCount(0);
  await expect(page.locator('.editor-markdown-preview strong')).toHaveText('月夜');
  const preview = await page.locator('.editor-preview-pane').boundingBox();
  const source = await input.boundingBox();
  expect(preview.y).toBeGreaterThanOrEqual(source.y + source.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the reader and shell share one viewport listener and restore actions after typing', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, baseURL);
  await page.addInitScript(() => {
    const viewport = new EventTarget();
    Object.assign(viewport, { height: 844, width: 390, offsetTop: 0, scale: 1 });
    const registered = new Set();
    const add = viewport.addEventListener.bind(viewport);
    const remove = viewport.removeEventListener.bind(viewport);
    viewport.addEventListener = (name, callback, options) => {
      if (name === 'resize') registered.add(callback);
      add(name, callback, options);
    };
    viewport.removeEventListener = (name, callback, options) => {
      if (name === 'resize') registered.delete(callback);
      remove(name, callback, options);
    };
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
    window.readerResizeListeners = () => registered.size;
  });
  await open(page, '/article?id=1');
  const actions = page.locator('.article-reading-tools');
  const comment = page.locator('#article-comments textarea').first();
  await expect(actions).toBeVisible();
  await comment.fill('输入中保留这段评论');
  expect(await page.evaluate(() => window.readerResizeListeners())).toBe(1);
  const resize = height => page.evaluate(height => {
    visualViewport.height = height;
    visualViewport.dispatchEvent(new Event('resize'));
  }, height);
  await resize(420);
  await expect(actions).toBeHidden();
  await comment.blur();
  await resize(844);
  await expect(actions).toBeVisible();
  await expect(comment).toHaveValue('输入中保留这段评论');
});

test('the component catalogue supports native fragment navigation without losing edits', async ({ page }) => {
  await open(page, '/design-system');
  const catalogue = page.getByRole('navigation', { name: '展示页目录' });
  const label = page.locator('#test-action-label');
  await label.fill('窄屏上的操作名称');
  for (const id of ['palette', 'reading-spec', 'controls']) {
    await catalogue.locator(`[href="#${id}"]`).click();
    await expect(page).toHaveURL(new RegExp('#' + id + '$'));
    await expect(page.locator('#' + id)).toBeInViewport();
    await expect(page.locator('#' + id)).toBeFocused();
  }
  await expect(label).toHaveValue('窄屏上的操作名称');
});

test('sorting uses one control per layout and closes the sheet when resized', async ({ page }) => {
  const requests = [];
  page.on('request', request => {
    if (/\/assets\/MobileSheet-.*\.js$/.test(request.url())) requests.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 830 });
  await open(page, '/stage');
  const desktop = page.getByRole('combobox', { name: '文章排序' });
  const mobile = page.getByRole('button', { name: '文章排序' });
  await desktop.selectOption('featured');
  await expect(page).toHaveURL(/sort=featured/);
  await expect(mobile).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(desktop).toHaveCount(0);
  await expect(mobile).toContainText('编辑精选');
  await mobile.click();
  const sheet = page.getByRole('dialog', { name: '文章排序' });
  await expect(sheet.getByRole('button', { name: '编辑精选' })).toHaveAttribute('aria-pressed', 'true');
  expect(requests.length).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1280, height: 830 });
  await expect(sheet).toHaveCount(0);
  await expect(desktop).toHaveValue('featured');
  await desktop.selectOption('daily');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(mobile).toContainText('每日推荐');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('search groups are labelled and retry returns focus without selecting a status message', async ({ page }) => {
  let attempt = 0;
  await page.route(/\/api\/(?:live\/[^/]+\/)?articles\?/, route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    if (q === '查找失散的月亮' && ++attempt === 1) {
      return route.fulfill({ json: { success: false, message: 'temporarily unavailable' } });
    }
    const data = q === '查找失散的月亮' ? [{ id: 77, title: '月亮找到了', slug: 'moonlight' }] : [];
    return route.fulfill({ json: { success: true, data } });
  });
  await open(page, '/hub');
  await chooseNavigation(page, '.header-search');
  const dialog = page.locator('#site-search');
  const query = dialog.getByRole('combobox');
  const options = dialog.getByRole('listbox');
  await expect(options.getByRole('group', { name: '阅读与发现' }).getByRole('option')).toHaveCount(4);
  await expect(options.getByRole('group', { name: '页面入口' })).toBeVisible();
  await query.fill('查找失散的月亮');
  const retry = dialog.getByRole('button', { name: '重试' });
  await expect(retry).toBeVisible();
  await expect(query).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.locator('#site-search-options button, #site-search-options [role="status"]')).toHaveCount(0);
  await retry.focus();
  await retry.press('Enter');
  await expect(query).toBeFocused();
  await expect(options.getByRole('group', { name: '公开文章' }).getByRole('option', { name: '月亮找到了' })).toBeVisible();
  await expect(query).toHaveAttribute('aria-expanded', 'true');
  await query.fill('完全没有匹配项的词语');
  await expect(dialog.getByRole('status')).toContainText('没有找到匹配内容');
  await expect(query).toHaveAttribute('aria-expanded', 'false');
  await expect(query).toBeFocused();
  expect(attempt).toBe(2);
});

test('category filters keep a single selection, keyboard order and URL', async ({ page }) => {
  await open(page, '/stage');
  const categories = page.locator('.journal-tabs');
  const all = categories.getByRole('button').first();
  const next = categories.getByRole('button').nth(1);
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(next).toBeVisible();
  await all.focus();
  await all.press('ArrowRight');
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.get('category')).toBe(await next.innerText());
  await next.click();
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).searchParams.has('category')).toBe(false);
  await open(page, '/plaza');
  const filters = page.locator('.plaza-filters');
  const selected = filters.locator('[aria-pressed="true"]');
  await expect(selected).toHaveCount(1);
  const filter = filters.getByRole('button').nth(1);
  await filter.click();
  await filter.click();
  await expect(selected).toHaveCount(1);
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
});

test('a wiki term traps focus, supports Escape and restores its inline trigger', async ({ page }) => {
  await open(page, '/wiki');
  const trigger = page.locator('.wiki-term-link').first();
  await trigger.focus();
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName(/月读/);
  const close = dialog.getByRole('button', { name: '关闭词条速览' });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await page.getByRole('dialog').getByRole('link').click();
  await expect(page).toHaveURL(/\/wiki\/.*tsukuyomi/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('provider presets reset manually edited models and keep keys scoped to their origin', async ({ page }) => {
  await open(page, '/room/settings?section=llm');
  const providers = page.locator('.settings-providers');
  const deepseek = providers.getByRole('button', { name: 'DeepSeek', exact: true });
  const openai = providers.getByRole('button', { name: 'OpenAI', exact: true });
  const model = page.locator('#settings-llm-model');
  const key = page.locator('#settings-llm-key');
  await deepseek.click();
  await expect(deepseek).toHaveAttribute('aria-pressed', 'true');
  const initial = await model.inputValue();
  expect(initial).toBeTruthy();
  await model.fill('fixture-edited-model');
  await key.fill('fixture-local-only');
  await page.getByRole('button', { name: '显示 API 密钥' }).click();
  await expect(key).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: '隐藏 API 密钥' }).click();
  await expect(key).toHaveAttribute('type', 'password');
  await deepseek.click();
  await expect(model).toHaveValue(initial);
  await expect(key).toHaveValue('fixture-local-only');
  await deepseek.press('ArrowRight');
  await expect(openai).toBeFocused();
  await page.keyboard.press('Space');
  await expect(openai).toHaveAttribute('aria-pressed', 'true');
  await expect(key).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('roomLLMSettings'))).toBeNull();
});

test('cancelling the unsaved settings dialog leaves the draft intact', async ({ page }) => {
  await open(page, '/room/settings?section=llm');
  await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
  const model = page.locator('#settings-llm-model');
  await model.fill('unpublished');
  const back = page.locator('.settings-page-heading').getByRole('link', { name: '返回房间', exact: true });
  await back.focus();
  await back.press('Enter');
  const dialog = page.getByRole('dialog', { name: '保存修改后离开？' });
  await expect(dialog.getByRole('button', { name: '继续编辑' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(back).toBeFocused();
  await expect(model).toHaveValue('unpublished');
  await expect(page.locator('.settings-save-state')).toHaveText('未保存');
});

async function openHubAnnouncement(page, content) {
  await page.route(/\/api\/settings\?/, route => route.fulfill({ json: { success: true, data: {
    siteAnnouncement: content, visitPopupEnabled: false, visitPopupContent: ''
  } } }));
  await open(page, '/hub');
  return page.locator('.home-notice');
}

test('the Hub defers its announcement body until opened and keeps safe links', async ({ page }) => {
  const notice = await openHubAnnouncement(page, '**月读消息**\n\n[阅读](/stage)');
  await expect(notice.locator('.notice-title')).toHaveText('月读消息');
  await expect(notice.locator('.home-notice-content')).toHaveCount(0);
  await notice.locator('summary').click();
  await expect(notice.locator('strong')).toHaveText('月读消息');
  await expect(notice.getByRole('link', { name: '阅读' })).toHaveAttribute('href', /\/stage$/);
  await notice.locator('summary').click();
  await expect(notice.locator('.home-notice-content')).toHaveCount(0);
});

for (const chunk of ['notice-markdown', 'NoticeMarkdown']) {
  test(`the Hub shows escaped announcement text if ${chunk} cannot load`, async ({ page }) => {
    let requests = 0;
    await page.route(`**/assets/${chunk}-*.js`, route => {
      requests++;
      return route.abort();
    });
    const source = '**晚安** <em>保留</em> [公告](/stage)';
    const notice = await openHubAnnouncement(page, source);
    await notice.locator('summary').click();
    await expect(notice.locator('p')).toHaveText(source);
    await expect(notice.locator('em,strong,a')).toHaveCount(0);
    expect(requests).toBeGreaterThan(0);
  });
}

test('the visit notice is modal, labelled and remembered only after dismissal', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('tsukuyomi_visit_popup_after_access', '1'));
  await page.route(/\/api\/settings\?/, route => route.fulfill({ json: { success: true, data: {
    visitPopupEnabled: true, visitPopupTitle: '阅览提醒', visitPopupContent: '**阅读前请留意**', visitPopupButton: '我知道了'
  } } }));
  await open(page, '/hub');
  const dialog = page.getByRole('dialog', { name: '阅览提醒' });
  await expect(dialog).toHaveAccessibleDescription('阅读前请留意');
  expect(await page.evaluate(() => localStorage.getItem('tsukuyomi_visit_popup_seen'))).toBeNull();
  await dialog.getByRole('button', { name: '我知道了' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tsukuyomi_visit_popup_seen'))).toBeTruthy();
  await open(page, '/hub');
  await expect(dialog).toHaveCount(0);
});

async function dropFile(target, mime, name) {
  const data = mime === 'image/png' ? fs.readFileSync('assets/icons/icon-192.png').toString('base64') : 'aGVsbG8=';
  const transfer = await target.page().evaluateHandle(({ data, mime, name }) => {
    const transfer = new DataTransfer();
    const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name, { type: mime });
    transfer.items.add(file);
    return transfer;
  }, { data, mime, name });
  try {
    for (const type of ['dragenter', 'dragover', 'drop']) await target.dispatchEvent(type, { dataTransfer: transfer });
  } finally { await transfer.dispose(); }
}

test('gallery drops keep file validation and upload each accepted image once', async ({ page, baseURL }) => {
  await login(page, baseURL);
  let uploads = 0;
  await page.route(/\/api\/assets$/, route => {
    if (route.request().method() !== 'POST') return route.continue();
    uploads++;
    return route.fulfill({ json: { success: true } });
  });
  await open(page, '/gallery/manage');
  const zone = page.locator('.gallery-dropzone');
  await dropFile(zone, 'text/plain', 'document.txt');
  await expect(page.locator('.gallery-notice')).toContainText('只支持上传图片');
  expect(uploads).toBe(0);
  await dropFile(zone, 'image/png', 'fixture.png');
  await expect(page.locator('#workTitle')).toHaveValue('fixture');
  expect(uploads).toBe(0);
  await page.locator('.art-edit-form button[type=submit]').click();
  await expect(page.locator('.gallery-notice')).toContainText('图片已加入图库');
  await expect(zone).not.toHaveClass(/is-drag-active/);
  expect(uploads).toBe(1);
});

test('Room tabs preserve the dropped image and text while roving by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await configureRoomFixture(page);
  await page.goto('/room');
  await waitForRoom(page);
  const draft = page.locator('#chatInput');
  await draft.fill('尚未发送的文字');
  await dropFile(page.locator('.chat-body'), 'image/png', 'room.png');
  await expect(page.locator('#chatImagePreview img')).toBeVisible();
  const tabs = page.locator('.room-tabs-track').getByRole('tab');
  await tabs.first().focus();
  await tabs.first().press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(draft).toHaveValue('尚未发送的文字');
  await expect(page.locator('#chatImagePreview img')).toBeVisible();
});

test('mobile companion mode hides the conversation without discarding the draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 667 });
  await configureRoomFixture(page);
  await page.goto('/room');
  await waitForRoom(page);
  const input = page.locator('#chatInput');
  const menu = page.locator('.room-tools-disclosure > summary');
  await input.fill('切换陪伴模式后再回来');
  await menu.click();
  await page.getByRole('button', { name: '安静陪伴', exact: true }).click();
  await expect(input).toBeHidden();
  await menu.click();
  await page.getByRole('button', { name: '返回聊天', exact: true }).click();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('切换陪伴模式后再回来');
});

test('the stage menus support arrow navigation, Escape and focus return', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await configureRoomFixture(page);
  // Isolate the menu from device-specific WebGL startup. room-entry covers the real player.
  await page.route('**/lib/live2dcubismcore-v5.min.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/*live2d-room-neuro-live*.js', route => route.fulfill({ contentType: 'application/javascript', body: `
    window.initTsukuyomiLive2DRoom = () => {
      window.TSUKUYOMI_LIVE2D_READY = true;
      window.dispatchEvent(new CustomEvent('tsukuyomi:live2d-ready'));
    };
    window.destroyTsukuyomiLive2DRoom = () => {};
  ` }));
  await page.goto('/room');
  await waitForRoom(page);
  await page.locator('.room-stage-signature').click();
  const expressions = page.getByRole('button', { name: '表情', exact: true });
  await expect(expressions).toBeEnabled();
  await expressions.focus();
  await page.keyboard.press('ArrowDown');
  const options = page.getByRole('menuitem');
  await expect(options).toHaveCount(4);
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(expressions).toBeFocused();
  const scene = page.locator('.room-scene-trigger');
  await scene.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.room-scene-info')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(scene).toBeFocused();
  await expect(page.locator('.room-stage-signature')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('.room-stage-signature').click();
  await expect(page.getByRole('switch', { name: '播放房间音乐' })).toHaveAttribute('aria-checked', 'false');
});

test('password visibility preserves the value and never submits credentials', async ({ page }) => {
  await open(page, '/login');
  const password = page.locator('#loginPassword');
  const toggle = page.locator('.auth-password-toggle:visible');
  await password.fill('local-only');
  await expect(password).toHaveAttribute('type', 'password');
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(password).toHaveAttribute('type', 'text');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveValue('local-only');
  await expect(page).toHaveURL(/\/login$/);
});

test('pixel tools, swatches and panels preserve keyboard and saved layout semantics', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.addInitScript(() => {
    const key = 'tsukuyomi-pixel-panels-v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ color: true, brush: false }));
  });
  await open(page, '/pixel');
  const tools = page.locator('.ps-tool-group .ps-tool');
  const color = page.locator('#ps-panel-color .ps-panel-head button').first();
  const swatches = page.locator('#ps-panel-swatches .ps-panel-head button').first();
  const colors = page.locator('#ps-panel-swatches .ps-swatch-grid').first().locator('button');
  await expect(color).toHaveAttribute('aria-expanded', 'false');
  await color.press('Space');
  await expect(color).toHaveAttribute('aria-expanded', 'true');
  const hue = page.locator('.pw-hue [role="slider"]');
  await expect(hue).toBeVisible();
  await color.press('ArrowDown');
  await expect(swatches).toBeFocused();
  await swatches.press('ArrowDown');
  await expect(page.locator('#ps-panel-brush .ps-panel-head button').first()).toBeFocused();
  await hue.press('ArrowDown');
  await expect(hue).toBeFocused();
  await colors.first().press('ArrowRight');
  await expect(colors.nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(colors.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await tools.first().press('ArrowDown');
  await expect(tools.nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tools.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('b');
  await expect(tools.first()).toHaveAttribute('aria-pressed', 'true');
  await swatches.press('Space');
  await expect(swatches).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await expect(color).toHaveAttribute('aria-expanded', 'true');
  await expect(swatches).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.ps-chip-fg').click();
  await expect(colors.first()).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(swatches).toHaveAttribute('aria-expanded', 'false');
  await expect(colors.first()).toBeHidden();
});

test('keyboard shortcuts reach main content and the wiki article, and dialog triggers stay linked', async ({ page, browserName }) => {
  // WebKit's default keyboard navigation skips links unless Option is held.
  const nextLink = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await open(page, '/wiki?chapter=full');
  const site = page.locator('a[href="#site-content"]');
  const article = page.locator('a[href="#wiki-article"]');
  await expect(site).toHaveText('跳至主要内容');
  await expect(article).toHaveText('跳至 Wiki 正文');
  await page.keyboard.press(nextLink);
  await expect(site).toBeFocused();
  await expect(site).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#site-content')).toBeFocused();
  await page.keyboard.press(nextLink);
  await expect(article).toBeFocused();
  await expect(article).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#wiki-article')).toBeFocused();
  await expect(page.locator('.wiki-reference-list a').first()).toHaveCSS('text-decoration-line', 'underline');
  await expect(page.locator('.wiki-notice a')).toHaveCSS('text-decoration-line', 'underline');
  for (const [trigger, target] of [['.header-search', 'site-search'], ['.header-account', 'site-navigation']]) {
    const button = page.locator('.fushi-pull');
    await expect(button).not.toHaveAttribute('aria-controls');
    await button.click();
    await expect(button).toHaveAttribute('aria-controls', 'site-navigation');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.locator(trigger).click();
    await expect(page.locator('#' + target)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#' + target)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).not.toHaveAttribute('aria-controls');
  }
});

test('the conversation skip link reaches the chat workspace without losing an unsent message', async ({ page }) => {
  await configureRoomFixture(page);
  await page.goto('/room');
  await waitForRoom(page);
  const composer = page.locator('#chatInput');
  await composer.fill('一条未发送的消息');
  const jump = page.locator('a[href="#room-chat-workspace"]');
  await expect(jump).toHaveText('跳至对话区');
  await jump.focus();
  await expect(jump).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#room-chat-workspace')).toBeFocused();
  await expect(composer).toHaveValue('一条未发送的消息');
});

test('pixel colour controls preserve hue, support keys and save only on request', async ({ page }, info) => {
  await open(page, '/pixel');
  const controls = page.locator('#arena-controls-panel');
  const picker = controls.locator('.pw-color-picker');
  if (!(await picker.isVisible())) await page.locator('.ps-chip-fg').click();
  const hex = picker.getByRole('textbox', { name: '自由颜色 HEX' });
  const native = picker.locator('input[type="color"]');
  const plane = picker.locator('.pw-color-plane');
  const hue = picker.getByRole('slider', { name: '色相', exact: true });
  const cursor = picker.getByRole('slider', { name: /饱和度.*明度/ });
  await expect(hex).toBeVisible();
  await expect(picker.locator('.pw-hue-track')).toHaveCSS('background-image', /linear-gradient/);
  await expect(plane).toHaveCSS('background-image', /linear-gradient/);
  await hex.fill('#0000FF');
  await hex.press('Enter');
  await expect(native).toHaveValue('#0000ff');
  await expect(hue).toHaveAttribute('aria-valuenow', '240');
  await hex.fill('808080');
  await hex.press('Enter');
  await expect(native).toHaveValue('#808080');
  await hue.press('ArrowRight');
  await expect(hue).toHaveAttribute('aria-valuenow', '241');
  await expect(native).toHaveValue('#808080');
  await hue.press('ArrowLeft');
  await expect(hue).toHaveAttribute('aria-valuenow', '240');
  await cursor.press('Shift+ArrowRight');
  await expect(native).toHaveValue('#737380');
  await expect(cursor).toBeFocused();

  await plane.scrollIntoViewIfNeeded();
  const rect = await plane.boundingBox();
  if (info.project.use.hasTouch) {
    await plane.tap({ position: { x: Math.floor(rect.width - 10), y: 10 } });
    await cursor.press('Shift+ArrowRight');
    await cursor.press('Shift+ArrowUp');
  } else {
    await page.mouse.move(rect.x + 7, rect.y + rect.height - 7);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width + 3, rect.y - 2, { steps: 4 });
    await page.mouse.up();
  }
  await expect(native).toHaveValue('#0000ff');
  await hex.fill('bad');
  await hex.press('Enter');
  await expect(hex).toHaveValue(/^0000ff$/i);
  await hex.fill('1948AF');
  await hex.blur();
  await expect(native).toHaveValue('#1948af');
  const saved = controls.getByRole('button', { name: /我的颜色 #1948af/i });
  await expect(saved).toHaveCount(0);
  await controls.getByRole('button', { name: '存入色板' }).click();
  await expect(saved).toHaveCount(1);
  await expect(saved).toHaveAttribute('aria-pressed', 'true');
});

test('a cancelled or repeated gallery file choice never duplicates an upload', async ({ page, baseURL }) => {
  await login(page, baseURL);
  let uploads = 0;
  await page.route(/\/api\/assets$/, route => {
    if (route.request().method() !== 'POST') return route.continue();
    uploads++;
    return route.fulfill({ json: { success: true } });
  });
  await open(page, '/gallery/manage');
  const input = page.locator('.gallery-file-input');
  const upload = page.getByRole('button', { name: '添加画作', exact: true }).first();
  const choose = async files => {
    await expect(upload).toBeEnabled();
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), upload.click()]);
    expect(picker.isMultiple()).toBe(false);
    await picker.setFiles(files);
    await expect(input).toHaveValue('');
  };
  await expect(input).toHaveAttribute('accept', 'image/*');
  await choose([]);
  await choose({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('Not an image') });
  await expect(page.locator('.gallery-notice')).toContainText('只支持上传图片');
  expect(uploads).toBe(0);
  const image = { name: 'repeat.png', mimeType: 'image/png', buffer: fs.readFileSync('assets/icons/icon-192.png') };
  for (const count of [1, 2]) {
    await choose(image);
    const form = page.locator('.art-edit-form');
    await expect(form.locator('#workTitle')).toHaveValue('repeat');
    expect(uploads).toBe(count - 1);
    await form.locator('button[type=submit]').click();
    await expect(form).toHaveCount(0);
    await expect.poll(() => uploads).toBe(count);
    await expect(page.locator('.gallery-notice')).toContainText('图片已加入图库');
    await expect(upload).toBeEnabled();
    expect(uploads).toBe(count);
  }
});

test('the lake artwork stays above the footer and deferred film layers avoid loading on the inbox', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/drift');
  await expect(page.locator('.drift-lake-scene')).toHaveCount(0);
  const scene = page.locator('.tide-cover');
  const footer = page.locator('.site-footer');
  await expect(scene).toBeVisible();
  for (const [width, height] of [[390, 844], [430, 932], [320, 568], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    const art = await scene.boundingBox();
    const base = await footer.boundingBox();
    expect(art.y + art.height, 'Scene ends before the footer at ' + width).toBeLessThanOrEqual(base.y + 1);
  }
});

test('a wrapped room toolbar leaves the character signature and music title legible', async ({ page }) => {
  await configureRoomFixture(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/room');
  await waitForRoom(page);
  await page.locator('.room-stage-signature').click();
  for (const width of [1280, 1104, 1024, 861]) {
    await page.setViewportSize({ width, height: 768 });
    const signature = await page.locator('.room-stage-signature').boundingBox();
    const tools = await page.locator('.room-stage-toolbar').boundingBox();
    expect(tools.y + tools.height).toBeLessThan(signature.y);
    expect(tools.y).toBeGreaterThanOrEqual(0);
    const title = page.locator('.room-stage-track strong');
    await expect(title).toBeVisible();
    expect(await title.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});

test('editor details stay attached to the live preview when collapsed', async ({ page, baseURL }) => {
  await login(page, baseURL);
  await open(page, '/editor');
  await page.locator('#editorTitle').fill('水面上的月亮');
  await page.locator('[aria-controls="editor-details"]').click();
  await page.locator('#editorExcerpt').fill('给远方的人');
  await page.locator('[aria-controls="editor-details"]').click();
  await expect(page.locator('#editorExcerpt')).toBeHidden();
  await page.locator('.editor-view-switch').getByRole('button', { name: '预览' }).click();
  await expect(page.locator('.editor-preview-intro h2')).toHaveText('水面上的月亮');
  await expect(page.locator('.editor-preview-intro p')).toHaveText('给远方的人');
  await page.locator('.editor-jump').click();
  await expect(page.locator('#editorContent')).toBeFocused();
  await page.locator('[aria-controls="editor-details"]').click();
  await expect(page.locator('#editorExcerpt')).toHaveValue('给远方的人');
});

test('a cookie-only first visit recovers the editor after a delayed identity check', async ({ page, baseURL }) => {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture account only');
  const response = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(response.ok()).toBeTruthy();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/api/auth/me*', async route => {
    await wait;
    await route.continue();
  });
  try {
    await page.goto('/editor', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.editor-page')).toBeVisible();
    await expect(page.locator('.editor-login-notice')).toHaveCount(0);
  } finally { release(); }
  await expect(page.locator('#editorTitle')).toBeEditable();
  await expect(page.locator('#editorContent')).toBeEditable();
});

test('article editor keeps its example out of submissions, restores drafts and supports undo and redo', async ({page,baseURL}) => {
  await login(page,baseURL);
  await page.setViewportSize({width:1280,height:850});
  await open(page,'/editor');
  const body = page.locator('#editorContent');
  const title = page.locator('#editorTitle');
  const send = page.locator('.editor-form [type=submit]');
  await expect(body).toHaveValue('');
  await expect(send).toBeDisabled();
  await page.getByRole('button',{name:'载入示例',exact:true}).click();
  await expect(title).toHaveValue('沿着湖畔，走到灯亮时');
  await expect(body).toHaveValue(/日落以前/);
  await expect(send).toBeEnabled();
  await page.getByRole('button',{name:'撤销编辑'}).click();
  await expect(body).toHaveValue('');
  await expect(send).toBeDisabled();
  await page.getByRole('button',{name:'重做编辑'}).click();
  await expect(body).toHaveValue(/日落以前/);
  await body.fill('## 真实草稿');
  await expect(page.locator('.draft-state')).toContainText('已存本机');
  await page.reload();
  await expect(body).toHaveValue('## 真实草稿');
  await expect(page.locator('.editor-preview-intro img')).toHaveAttribute('src',/^data:image/);
  await page.getByRole('button',{name:'草稿与工具'}).click();
  await page.getByRole('button',{name:'清空草稿',exact:true}).click();
  await page.getByRole('button',{name:'清空草稿',exact:true}).click();
  await expect(title).toHaveValue('');
  await expect(send).toBeDisabled();
  await page.getByRole('button',{name:'撤销编辑'}).click();
  await expect(body).toHaveValue('## 真实草稿');
  await expect(send).toBeEnabled();
});

test('article editor protects a newer draft written from another tab', async ({page,baseURL}) => {
  await login(page,baseURL);
  await open(page,'/editor');
  const body = page.locator('#editorContent');
  await body.fill('初稿');
  await expect(page.locator('.draft-state')).toHaveText('已存本机');
  const key = await page.evaluate(() => Object.keys(localStorage).find(name => name.startsWith('tsukuyomi_article_draft_v1:')));
  expect(key).toBeTruthy();
  await page.evaluate(name => localStorage.setItem(name,JSON.stringify({ ...JSON.parse(localStorage.getItem(name)), content:'新窗口' })),key);
  await body.fill('本窗口');
  await expect(page.locator('.draft-warning')).toContainText('其他标签页已修改');
  await expect(body).toHaveValue('本窗口');
  expect(await page.evaluate(name => JSON.parse(localStorage.getItem(name)).content,key)).toBe('新窗口');
});
