const { filmContrast } = require('../e2e-film-contrast.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');
const { expectRoomWelcome } = require('../e2e-room-helpers.cjs');
const { settingsCategory } = require('../e2e-settings-helpers.cjs');
for(const width of [320,390,1280]) test(`settings hub exposes all categories and keeps drafts at ${width}`,async({page},info)=>{
 await page.setViewportSize({width,height:844});
 await page.goto('/room/settings');
 const cards=page.locator('.settings-category-card');
 await expect(cards).toHaveCount(8);
 await expect(page.locator('.settings-detail-toolbar').getByRole('button')).toHaveCount(0);
 await expect(page.locator('.scene-sample')).toBeInViewport();
 if (width === 390) {
   for(const card of await cards.all()) {
     await card.scrollIntoViewIfNeeded();
     await expect(card).toBeInViewport();
   }
   await page.evaluate(() => window.scrollTo(0, 0));
 }
 await expect(page.locator('.settings-savebar')).toHaveCount(0);
 await expect(page.locator('.site-music-drawer')).not.toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:info.outputPath('settings-hub.png')});
 await settingsCategory(page,'角色与对话');
 const panel=page.getByTestId('room-dialogue-settings');
 await expect(panel.getByLabel('启用卡片世界书',{exact:false})).toBeVisible();
 await panel.getByLabel('希望八千代怎样认识你',{exact:true}).fill('草稿保留测试');
 await settingsCategory(page,'长期记忆');
 await settingsCategory(page,'角色与对话');
 await expect(panel.getByLabel('希望八千代怎样认识你',{exact:true})).toHaveValue('草稿保留测试');
 await page.getByRole('searchbox',{name:'搜索设置',exact:true}).fill('世界书');
 await page.locator('.settings-results').getByRole('button',{name:/角色卡与世界书/}).click();
 await expect(panel).toBeInViewport();
 await page.locator('.settings-page-heading').getByRole('link',{name:'返回房间'}).click();
 const leave=page.getByRole('dialog',{name:'保存修改后离开？'});
 await expect(leave).toBeVisible();
 await leave.getByRole('button',{name:'继续编辑'}).click();
 await expect(panel.getByLabel('希望八千代怎样认识你',{exact:true})).toHaveValue('草稿保留测试');
 await page.locator('.settings-savebar').getByRole('button',{name:'保存修改'}).click();
 await expect(page.locator('.settings-save-state')).toContainText('已保存');
 await page.reload();
 await settingsCategory(page,'角色与对话');
 await expect(panel.getByLabel('希望八千代怎样认识你',{exact:true})).toHaveValue('草稿保留测试');
});

test('the overview defers the eight panels and does not contact a saved provider', async ({ page }) => {
  const loaded = [];
  page.on('request', request => {
    const match = new URL(request.url()).pathname.match(/\/(Appearance|ChatModel|Diary|Dialogue|Tools|Memory|Voice|Live2D)Settings-.*\.js$/);
    if (match) loaded.push(match[1]);
  });
  let calls = 0;
  await page.route('https://api.deepseek.com/**', route => {
    calls++;
    return route.fulfill({ json: { data: [{ id: 'fixture-chat' }] } });
  });
  await page.addInitScript(() => localStorage.setItem('roomLLMSettings', JSON.stringify({
    apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: 'fixture', model: 'fixture-chat'
  })));
  await page.goto('/room/settings');
  await expect(page.locator('.settings-category-card')).toHaveCount(8);
  await expect(page.locator('.settings-main article')).toHaveCount(0);
  expect(loaded).toEqual([]);
  await settingsCategory(page, '外观与布局');
  await expect(page.locator('#room-model-settings')).toBeVisible();
  expect(loaded).toEqual(['Appearance']);
  expect(calls).toBe(0);
  await settingsCategory(page, '聊天模型');
  await expect(page.locator('#settings-llm-model')).toHaveValue('fixture-chat');
  await expect.poll(() => calls).toBe(1);
  expect(loaded).toEqual(['Appearance', 'ChatModel']);
});

test('pressing a category may warm its code but a cancelled press never opens the panel or calls a provider', async ({ page }) => {
  let requests = 0;
  let provider = 0;
  await page.route('**/assets/ChatModelSettings-*.js', route => {
    requests++;
    return route.continue();
  });
  await page.route('https://api.deepseek.com/**', route => {
    provider++;
    return route.fulfill({ json: { data: [{ id: 'fixture-chat' }] } });
  });
  await page.addInitScript(() => localStorage.setItem('roomLLMSettings', JSON.stringify({
    apiUrl: 'https://api.deepseek.com/chat/completions', apiKey: 'fixture', model: 'fixture-chat'
  })));
  await page.goto('/room/settings');
  const card = page.locator('.settings-category-card[aria-label="聊天模型"]');
  await expect(card).toBeVisible();
  await card.dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', isPrimary: true });
  await card.dispatchEvent('pointercancel', { button: 0, pointerType: 'touch', isPrimary: true });
  await expect(page.locator('.settings-home')).toBeVisible();
  await expect(page.locator('#room-llm-settings')).toHaveCount(0);
  expect(provider).toBe(0);
  await card.click();
  await expect(page.locator('#settings-llm-model')).toHaveValue('fixture-chat');
  expect(requests).toBe(1);
  await expect.poll(() => provider).toBe(1);
});

test('late panel responses respect the latest choice and a failed import can retry without losing drafts', async ({ page }) => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/DiarySettings-*.js', async route => {
    await waiting;
    await route.continue();
  });
  let calls = 0;
  await page.route(/\/assets\/ToolsSettings-[\w-]+\.js(?:\?.*)?$/, route => ++calls === 1
    ? route.fulfill({ status: 503, body: 'fixture unavailable' })
    : route.continue());
  await page.goto('/room/settings?section=model');
  const scale = page.locator('#room-model-settings input').first();
  await scale.press('End');
  await expect(scale).toHaveValue('160');
  try {
    const request = page.waitForRequest('**/assets/DiarySettings-*.js');
    await settingsCategory(page, '日记与存档');
    await request;
    await settingsCategory(page, '工具与扩展');
    await expect(page.locator('.settings-main [role="alert"]')).toContainText('加载失败');
  } finally {
    release();
  }
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(page.locator('#room-mcp-settings')).toBeVisible();
  expect(calls).toBe(2);
  await expect(page.locator('#room-diary-settings')).toHaveCount(0);
  await settingsCategory(page, '外观与布局');
  await expect(scale).toHaveValue('160');
  await expect(page.locator('.settings-save-state')).toContainText('未保存');
});

test('repeated failures offer a full refresh only once other drafts are safe', async ({ page }) => {
  const urls = new Set();
  await page.route(/\/assets\/ToolsSettings-[\w-]+\.js(?:\?.*)?$/, route => {
    urls.add(route.request().url());
    return route.fulfill({ status: 503, body: 'fixture unavailable' });
  });
  await page.goto('/room/settings?section=model');
  await page.locator('#room-model-settings input').first().press('End');
  await settingsCategory(page, '工具与扩展');
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
  }
  const refresh = page.getByRole('button', { name: '刷新页面', exact: true });
  await expect(refresh).toBeDisabled();
  expect(urls.size).toBe(4);
  await page.getByRole('button', { name: '保存修改', exact: true }).click();
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect(page.locator('#room-model-settings input').first()).toHaveValue('160');
});

test('the intro preview shares the room scene, keeps drafts, and never starts Live2D', async ({ page }) => {
  const renderers = [];
  page.on('request', request => {
    if (/live2d-room-neuro-live|live2dcubismcore|\.moc3/.test(request.url())) renderers.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/room/settings?section=model');
  const scale = page.locator('#room-model-settings input[type="range"]').first();
  const preview = page.getByRole('button', { name: '预览房间开场' });
  const modal = page.getByRole('dialog', { name: '预览房间开场' });
  await scale.press('ArrowRight');
  await expect(scale).toHaveValue('101');
  await expect(page.locator('.settings-stage img')).toHaveCSS('transform', /^matrix\(1\.01,/);
  let releasePortrait;
  const portrait = new Promise(resolve => { releasePortrait = resolve; });
  const guide = '**/*yachiyo-room-guide-*.webp';
  let requested = false;
  await page.route(guide, async route => {
    requested = true;
    await portrait;
    await route.continue();
  }, { times: 1 });
  try {
    await preview.click();
    expect(await filmContrast(modal.locator('.moon-entry-skip'))).toBeGreaterThanOrEqual(4.5);
    await expect(modal.locator('.moon-entry-doors')).toBeAttached();
    await expect.poll(() => requested).toBe(true);
    await expect.poll(() => modal.locator('.moon-entry-corridor').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    expect(await modal.locator('.moon-entry-door').first().evaluate(door => door.getAnimations().length)).toBe(0);
    await modal.getByRole('button').press('Escape');
  } finally {
    releasePortrait();
  }
  await expect(modal).toHaveCount(0);
  await expect(preview).toBeFocused();
  await expect(scale).toHaveValue('101');
  await preview.click();
  await expectRoomWelcome(modal);
  await expect(modal).toHaveCount(0, { timeout: 6500 });
  await expect(preview).toBeFocused();
  expect(renderers).toHaveLength(0);
  await expect(page).toHaveURL(/\/room\/settings/);
  expect(await page.evaluate(() => localStorage.getItem('roomModelSettings'))).toBeNull();
});

test('reduced motion shows a dismissible still in the room intro preview', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/room/settings?section=model');
  await page.getByRole('button', { name: '预览房间开场' }).click();
  const preview = page.getByRole('dialog', { name: '预览房间开场' });
  await expect(preview.locator('.moon-entry-portrait')).toHaveCSS('opacity', '1');
  await expect(preview.locator('.moon-entry-doors')).toBeHidden();
  await preview.getByRole('button', { name: '关闭预览' }).click();
  await expect(preview).toHaveCount(0);
});
