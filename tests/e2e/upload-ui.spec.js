const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { test, expect } = require('../e2e-fixtures.cjs');
const { waitForRoom } = require('../e2e-room-helpers.cjs');
test.beforeEach(async ({ context }, info) => {
  const identity = createHash('sha256').update(info.testId).digest('hex');
  await context.setExtraHTTPHeaders({ 'X-Upload-Fixture-Delay': '1800', 'X-Real-IP': `2001:db8:${identity.slice(0,4)}:${identity.slice(4,8)}::1` });
});
const IMAGE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mNk+M/wn4GBgYGJAQoAHgQCAQb7R3sAAAAASUVORK5CYII=', 'base64');
async function login(page) {
  await page.goto('/login');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('#loginAccount').fill('e2e-user');
  await page.locator('#loginPassword').fill('e2e-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/\/hub$/);
}
async function fits(page, selector) {
  try {
    await expect.poll(async () => page.locator(selector).evaluateAll(nodes => nodes.every(n => { const r=n.getBoundingClientRect();return r.x>=-1&&r.right<=innerWidth+1&&n.scrollWidth<=n.clientWidth+2; }))).toBe(true);
  } catch(error) {
    console.log(await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>({class:n.className,rect:n.getBoundingClientRect().toJSON(),width:getComputedStyle(n).width,minWidth:getComputedStyle(n).minWidth,parent:n.parentElement.getBoundingClientRect().toJSON(),viewport:innerWidth}))));
    await page.screenshot({path:test.info().outputPath('overflow.png'),fullPage:true});
    throw error;
  }
  const boxes = await page.locator(selector).evaluateAll(nodes => nodes.map(n => ({ width:n.clientWidth, content:n.scrollWidth, x:n.getBoundingClientRect().x, right:n.getBoundingClientRect().right, viewport:innerWidth })));
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) { expect(b.content).toBeLessThanOrEqual(b.width + 2); expect(b.x).toBeGreaterThanOrEqual(-1); expect(b.right).toBeLessThanOrEqual(b.viewport + 1); }
}
test('measured slow upload, pause/resume and server confirmation remain readable on narrow screens', async ({ page, browserName }, info) => {
  test.setTimeout(90000);
  await login(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/attachments');
  await expect(page.locator('.attachments-hero')).toBeVisible();
  await expect.poll(() => page.locator('.attachments-search-tools :is(input,select), .attachments-upload-options select').evaluateAll(nodes => nodes.every(n => n.getBoundingClientRect().height >= 42))).toBe(true);
  await page.route('**/api/assets/uploads/*/complete', async route => {
    const response = await route.fetch();
    await new Promise(resolve => setTimeout(resolve, 2500));
    await route.fulfill({ response });
  });
  let cdp;
  if (browserName === 'chromium') {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline:false, latency:0, downloadThroughput:10000000, uploadThroughput:65536 });
  }
  const name = `附件中文长文件名_${info.project.name}_a-long-file-name-that-must-wrap-without-squeezing-buttons-or-clipping-any-progress-label.pdf`;
  const file = info.outputPath(name); const bytes = Buffer.alloc(256 * 1024, 65); bytes.write('%PDF-1.7'); fs.writeFileSync(file, bytes);
  await page.locator('input[type=file]').setInputFiles(file);
  const card = page.locator('.upload-progress-card');
  await expect(card).toBeVisible();
  if (cdp) {
    await expect.poll(async () => card.locator('progress').evaluate(n => n.value), { timeout:20000 }).toBeGreaterThan(0);
    expect(await card.locator('progress').evaluate(n => n.value)).toBeLessThan(100);
    await fits(page, '.upload-progress-card, .upload-progress-file, .attachments-search-tools');
    await page.screenshot({ path:info.outputPath('actual-byte-progress-320.png'),fullPage:true });
    await card.getByRole('button', { name:'暂停上传' }).click();
    await expect(card).toHaveAttribute('data-stage','paused');
    await page.locator('input[type=file]').setInputFiles(file);
  }
  await expect(card).toHaveAttribute('data-stage','processing', { timeout:20000 });
  await expect(card).toContainText('等待服务器确认');
  expect(await card.locator('progress').evaluate(n => n.value)).toBe(100);
  await fits(page, '.upload-progress-card, .upload-progress-file');
  await expect(card).toHaveAttribute('data-stage','complete',{timeout:20000});
  await expect(page.locator('.attachments-grid')).toContainText(name);
  if(cdp) await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  const assets = await (await page.request.get('/api/assets', { maxRetries: 1 })).json();
  const asset = assets.data.assets.find(a=>a.metadata.fileName===name); expect(asset).toBeTruthy();
  const downloaded = await page.request.get(`/api/assets/proxy/${asset.id}`, { maxRetries: 1 }); expect(await downloaded.body()).toEqual(bytes);
  await page.request.delete(`/api/assets/${asset.id}`,{headers:{Origin:new URL(page.url()).origin,'X-Requested-With':'XMLHttpRequest'}});
});
test('editor modal keeps controls readable and inserts the uploaded attachment', async ({ page }, info) => {
  // Four viewport screenshots followed by a real multi-stage upload.
  test.setTimeout(60000);
  await login(page); await page.goto('/editor');
  await page.getByRole('button',{name:'上传 / 选择附件',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'附件库'});
  for(const width of [320,390,768,1280]) {
    await page.setViewportSize({width,height:740});
    await fits(page,'.editor-asset-modal, .editor-asset-tools');
    await page.screenshot({path:info.outputPath(`editor-attachments-${width}.png`),fullPage:true});
  }
  await page.setViewportSize({width:320,height:740});
  await page.route('**/api/assets/uploads/*/complete',async route=>{const response=await route.fetch();await new Promise(resolve=>setTimeout(resolve,1200));await route.fulfill({response});});
  await dialog.locator('input[type=file]').setInputFiles({name:'文章编辑器长附件文件名-layout-verification.txt',mimeType:'text/plain',buffer:Buffer.from('Public local fixture attachment')});
  await expect(dialog.locator('.upload-progress-card')).toBeVisible();
  await fits(page,'.editor-asset-modal, .upload-progress-card, .upload-progress-file');
  await expect(dialog).not.toBeVisible({timeout:15000});
  await expect(page.locator('#editorContent')).toHaveValue(/文章编辑器长附件文件名-layout-verification/);
});
test('gallery and avatar show server processing before success',async({page},info)=>{
  await login(page); await page.setViewportSize({width:390,height:844});
  for(const [path,endpoint,input] of [['/gallery/manage','/api/assets','.gallery-file-input'],['/user-center','/api/user/avatar','input[type=file]']]) {
    await page.goto(path);
    await expect(page.locator(input)).toBeAttached();
    await page.locator(input).setInputFiles({name:'头像和图库图片排版验证.png',mimeType:'image/png',buffer:IMAGE});
    if (path.includes('gallery')) await page.locator('.art-edit-form button[type=submit]').click();
    const card=page.locator('.upload-progress-card');
    await expect(card).toHaveAttribute('data-stage','processing');
    await expect(card).toContainText('等待服务器确认');
    await fits(page,'.upload-progress-card, .upload-progress-file');
    await page.screenshot({path:info.outputPath(path.includes('gallery')?'gallery-processing.png':'avatar-processing.png'),fullPage:true});
    await expect(card).toHaveAttribute('data-stage','complete',{timeout:12000});
  }
});

test('cover preparation stays distinct from article upload and publication waits for confirmation',async({page},info)=>{
  await login(page);await page.goto('/editor');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('[aria-controls="editor-details"]').click();
  await page.locator('.editor-cover-upload input[type=file]').setInputFiles({name:'文章封面.png',mimeType:'image/png',buffer:IMAGE});
  const cover=page.locator('.upload-progress-card').filter({hasText:'文章封面.png'});
  await expect(cover).toHaveAttribute('data-stage','complete');
  await expect(cover).toContainText('发布文章时上传');
  expect(await cover.locator('progress').count()).toBe(0);
  await page.locator('#editorTitle').fill(`附件界面本地测试-${info.project.name}`);
  await page.locator('#editorContent').fill('This is a public local fixture verifying article cover upload confirmation.');
  await page.locator('.editor-form button[type=submit]').click();
  const publishing=page.locator('.upload-progress-card[data-stage=processing]');
  await expect(publishing).toBeVisible();
  await expect(publishing).toContainText('等待服务器确认');
  await expect(page).toHaveURL(/\/stage$/,{timeout:15000});
});

test('Room images wait for private upload confirmation before starting the reply', async ({page},info) => {
  // Private image upload, a rendered reply and the generated share-card upload.
  test.setTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem('roomLLMSettings', JSON.stringify({useProxy:true,apiUrl:'https://api.deepseek.com/chat/completions',apiKey:'fixture-room-key',model:'deepseek-chat'}));
    localStorage.setItem('roomMemorySettings', JSON.stringify({enabled:false}));
  });
  const weather = {
    city: '月海市', address: '月海市望月路', temperature: 0, windSpeed: 3, weather: 'snow', season: 'winter',
    location: { lat: 25.55, lon: 125.55, accuracy: 10 }, source: 'open-meteo', locationSource: 'browser-geolocation'
  };
  await page.route(/\/api\/room\/world\/live\//, route => route.fulfill({ json: { success: true, data: weather } }));
  let replyStarted=false;
  await page.route('**/api/chat/stream', route => {
    replyStarted=true;
    return route.fulfill({status:200,contentType:'text/event-stream',body:'event: delta\ndata: {"text":"图片收到了。"}\n\nevent: done\ndata: {"reply":"图片收到了。"}\n\n'});
  });
  await login(page); await page.setViewportSize({width:390,height:844}); await page.goto('/room'); await waitForRoom(page);
  await page.locator('#chatImageInput').setInputFiles({name:'聊天图片-very-long-file-name-that-should-wrap-without-squeezing-the-remove-or-send-buttons.png',mimeType:'image/png',buffer:IMAGE});
  const card=page.locator('.room-image-upload');
  await expect(card).toContainText('发送时上传');
  expect(await card.locator('progress').count()).toBe(0);
  await fits(page,'.room-image-upload, .upload-progress-file, #chatImagePreview');
  const gate = createHash('sha256').update(info.testId).digest('hex');
  await page.request.post(`/__e2e/upload-hold?key=${gate}`);
  await page.setExtraHTTPHeaders({ 'X-Upload-Fixture-Gate': gate });
  try {
    await page.locator('#chatInput').fill('看看这张图片'); await page.locator('#sendChatBtn').click();
    await expect(card).toHaveAttribute('data-stage','processing');
    await expect(card).toContainText('等待服务器确认');
    expect(replyStarted).toBe(false);
    await fits(page,'.room-image-upload, .upload-progress-file');
    await page.screenshot({path:info.outputPath('room-image-processing-390.png'),fullPage:true});
  } finally {
    await page.request.post(`/__e2e/upload-release?key=${gate}`);
  }
  await expect(card).toHaveAttribute('data-stage','complete');
  await expect(card).toContainText('图片已上传');
  await expect(page.locator('.chat-message.assistant:not([aria-busy="true"])').last()).toContainText('图片收到了。');
  await expect(page.locator('#sendChatBtn')).toBeVisible();
  const assistant=page.locator('.chat-message.assistant').last();
  const shareButton=assistant.getByRole('button',{name:'分享这轮对话'});
  if (!await shareButton.isVisible()) await assistant.locator('.room-message-options summary').click();
  await shareButton.click();
  const dialog=page.getByRole('dialog',{name:'对话分享卡'});
  const scope = dialog.getByRole('combobox', { name: '分享地点' });
  const title = dialog.getByRole('textbox', { name: '标题' });
  await expect(scope).toHaveValue('city');
  await expect(title).toHaveValue('月海市 · 与八千代的一次对话');
  await expect(dialog.locator('#room-share-place')).toHaveText('将显示 月海市');
  await scope.selectOption('address');
  await expect(dialog.locator('#room-share-place')).toContainText('月海市望月路');
  await scope.selectOption('hidden');
  await expect(title).toHaveValue('与八千代的一次对话');
  await title.fill('冬日来信');
  await scope.selectOption('city');
  await expect(title).toHaveValue('冬日来信');
  await scope.selectOption('hidden');
  await expect(dialog.locator('.room-share-preview img')).toHaveAttribute('alt', '冬日来信');
  await fits(page, '.room-share-dialog, .room-share-preview, #room-share-scope');
  const submitted = page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/room/shares');
  await dialog.getByRole('button',{name:'创建公开链接'}).click();
  const shareCard=dialog.locator('.upload-progress-card');
  await expect(shareCard).toHaveAttribute('data-stage','processing');
  await fits(page,'.room-share-dialog, .room-share-dialog .upload-progress-card, .room-share-dialog .upload-progress-file');
  await expect(shareCard).toHaveAttribute('data-stage','complete');
  await expect(shareCard).toContainText('分享卡已上传');
  const payload = (await submitted).postDataJSON();
  expect(payload.title).toBe('冬日来信');
  expect(payload.scene).toMatchObject({ weather: 'snow', temperature: 0 });
  expect(Object.keys(payload.scene).sort()).toEqual(['season','temperature','timePhase','weather','windSpeed']);
  expect(JSON.stringify(payload.scene)).not.toContain('月海市');

  const response = await (await submitted).response();
  expect(response.status()).toBe(201);
  const created = await response.json();
  expect(created.success).toBe(true);
  const { path, shareKey } = created.data;
  const endpoint = '/api/room/shares/' + encodeURIComponent(shareKey);
  // Read back the actual link as a visitor. The logged-in author and the
  // reader do not share a browser storage partition.
  const visitor = await page.context().browser().newPage({ baseURL: new URL(page.url()).origin, viewport: { width: 320, height: 640 } });
  try {
    const opened = await visitor.request.get(endpoint);
    expect(opened.status()).toBe(200);
    expect(opened.headers()['cache-control']).toContain('no-store');
    const { data } = await opened.json();
    expect(data.scene).toMatchObject({ city: '月读空间', address: '', weather: 'snow', temperature: 0 });
    expect(JSON.stringify(data)).not.toMatch(/月海市|望月路|25\.55|125\.55|browser-geolocation/);
    const image = await visitor.request.get(data.ogImageUrl);
    expect(image.status()).toBe(200);
    expect(image.headers()['cache-control']).toContain('no-store');
    expect(image.headers()['content-type']).toContain('image/jpeg');
    await visitor.goto(path);
    const reader = visitor.locator('.share-reader');
    await expect(reader.locator('h1')).toHaveText('冬日来信');
    await expect(reader).toContainText('图片收到了。');
    await expect(reader).not.toContainText('月海市');
    await fits(visitor, '.share-reader, .share-reader .ui-actions');
    await dialog.getByRole('button', { name: '撤销公开链接' }).click();
    await expect(scope).toBeVisible();
    const missing = await visitor.request.get(endpoint);
    expect(missing.status()).toBe(404);
    expect(missing.headers()['cache-control']).toContain('no-store');
    const withdrawn = await visitor.request.get(data.ogImageUrl);
    expect(withdrawn.status()).toBe(401);
    expect(withdrawn.headers()['cache-control']).toContain('no-store');
    const revoked = await visitor.reload();
    expect(revoked.status()).toBe(404);
    expect(revoked.headers()['cache-control']).toContain('no-store');
    await expect(visitor.getByRole('heading', { name: '无法打开这段对话' })).toBeVisible();
    await expect(visitor.locator('main a')).toHaveAttribute('href', '/room');
    expect(await revoked.text()).not.toMatch(/图片收到了。|冬日来信/);
  } finally {
    await visitor.close();
  }
});

test('automatic publishing distinguishes an omitted selection, an explicit Other and a late capability check', async ({ page, baseURL }) => {
  test.skip(!['127.0.0.1','localhost'].includes(new URL(baseURL).hostname));
  await login(page);
  await page.setViewportSize({ width: 320, height: 675 });
  const status = '**/api/content-analysis/status';
  await page.route(status, route => route.fulfill({json:{success:true,data:{enabled:true,online:true}}}));
  const categories = [];
  await page.route('**/api/articles', route => {
    if (route.request().method() !== 'POST') return route.continue();
    categories.push(route.request().postDataJSON().category);
    return route.fulfill({status:422,json:{success:false,message:'请检查内容'}});
  });
  await page.goto('/editor');
  const selector = page.locator('#editorCategory');
  await expect(selector.locator('option:checked')).toHaveText('AI 自动分类');
  await page.locator('#editorTitle').fill('开发分享');
  await page.locator('#editorContent').fill('这是一篇关于图片延迟加载与滚动性能的文章。');
  const send = page.locator('.editor-form button[type=submit]');
  await send.click();
  await expect.poll(() => categories).toEqual(['']);
  await selector.selectOption({label:'其他'});
  await send.click();
  await expect.poll(() => categories).toEqual(['','其他']);
  await page.unroute(status);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(status, async route => {
    await held;
    await route.fulfill({json:{success:true,data:{enabled:true}}}).catch(() => {});
  });
  const uploads = [];
  await page.route('**/api/assets', route => {
    if (route.request().method() !== 'POST') return route.continue();
    uploads.push(route.request().postDataJSON().artwork);
    return route.fulfill({status:422,json:{success:false,message:'本地测试'}});
  });
  try {
    await page.goto('/gallery/manage');
    await page.locator('.gallery-file-input').setInputFiles({name:'月夜.png',mimeType:'image/png',buffer:IMAGE});
    await page.locator('.art-edit-form button[type=submit]').click();
    await expect.poll(() => uploads[0]?.category).toBe('');
  } finally { release(); }
});
