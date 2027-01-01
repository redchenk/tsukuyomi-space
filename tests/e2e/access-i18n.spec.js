const { chooseNavigation, toggleSiteTheme } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

async function language(page, lang) {
 await page.addInitScript(value=>{
  // Sandboxed game frames intentionally have no storage access.
  if(window.top!==window)return;
  localStorage.setItem('lang',value);localStorage.setItem('tsukuyomi_theme','light');
 },lang);
}
async function openSettingsNavigation(page) {
 await page.locator('.settings-detail-toolbar').getByRole('button').click();
}
test('the entry wordmark fits a narrow phone and keeps a localized heading in forced colors', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await language(page, 'ja');
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const title = page.getByRole('heading', { name: '月読空間', level: 1, exact: true });
  const mark = title.locator('.site-wordmark');
  await expect(mark).toBeInViewport({ ratio: 1 });
  // The same inline artwork colours the navigation and the large title.
  const ratio = await mark.evaluate(async node => {
    const style = getComputedStyle(node);
    const image = new Image();
    image.src = (style.maskImage || style.webkitMaskImage).slice(5, -2);
    await image.decode();
    const rect = node.getBoundingClientRect();
    return rect.width / rect.height;
  });
  expect(ratio).toBeCloseTo(660 / 200, 1);
  await expect(page.locator('.access-enter')).toBeInViewport();
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await expect(mark).toHaveCSS('mask-image', 'none');
    await expect(mark).toHaveText('月読空間');
    await expect(mark).not.toHaveCSS('font-size', '0px');
  }
});

test('the footer and drawer retain the wordmark and home link in both themes', async ({ page }) => {
  await language(page, 'en');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stage');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const brand = page.locator('.footer-brand');
  const mark = brand.locator('.site-wordmark');
  await expect(brand).toHaveAccessibleName('Tsukuyomi Space');
  await expect(brand).toHaveAttribute('href', '/hub');
  const mask = node => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage;
  const outline = await mark.evaluate(mask);
  expect(outline).toMatch(/wordmark(?:-[\w-]+)?\.svg/);
  await expect(mark).toHaveCSS('background-color', 'rgb(32, 35, 43)');
  await toggleSiteTheme(page);
  await expect(mark).toHaveCSS('background-color', 'rgb(241, 243, 250)');
  await expect(page.locator('main h1')).toHaveCSS('font-family', /Outfit/);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('.fushi-pull').click();
  const home = page.locator('.island-main a[href="/hub"]');
  const tools = page.locator('.island-tools');
  expect(await tools.evaluate(el => getComputedStyle(el, '::before').maskImage)).toBe(outline);
  for (const fontSize of ['100%', '200%']) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size; }, fontSize);
    await expect(home).toBeInViewport({ ratio: 1 });
    await expect(tools.locator('.header-search')).toBeInViewport({ ratio: 1 });
    expect(await tools.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await home.click();
  await expect(page).toHaveURL(/\/hub$/);
});

for (const size of [{width:390,height:844},{width:320,height:568},{width:844,height:390}]) {
 test(`access entry is visible before any gesture at ${size.width}x${size.height}`, async({page})=>{
  await page.setViewportSize(size);
  await page.route('**/*shrine*.mp4',route=>route.abort());
  await page.goto('/');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  const enter=page.locator('.access-enter');await expect(enter).toBeVisible();await expect(enter).toBeInViewport();
  expect(await enter.evaluate(node=>{const r=node.getBoundingClientRect();return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})).toBe(true);
  await page.screenshot({path:`.codex_tmp/access-i18n-20261008/access-${test.info().project.name}-${size.width}.png`});
  await enter.click();await expect(page).toHaveURL(/\/hub$/);
 });
}
test('access BFCache pageshow clears a transient exit state without a gesture',async({page})=>{
 await page.goto('/');await expect(page.locator('.access-enter')).toBeVisible();
 await page.locator('.access-enter').evaluate(button=>{
  button.click();window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 });
 await expect(page.locator('.access-page')).not.toHaveClass(/is-leaving/);await expect(page.locator('.access-enter')).toBeEnabled();
 await page.locator('.access-enter').click();await expect(page).toHaveURL(/\/hub$/);
});
for(const lang of ['en','ja'])test(`all public destinations render localized controls (${lang})`,async({page})=>{
 // Thirteen complete page loads plus every settings category.
 test.setTimeout(90000);
 await language(page,lang);const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const remoteTranslation=[];page.on('request',r=>{if(r.url().includes('/en-translate'))remoteTranslation.push(r.url());});
 const destinations=[['/','access-enter',lang==='en'?'Enter Tsukuyomi Space':'月読空間へ'],['/hub','.hub'],['/stage','.stage-page'],['/wiki','.wiki-page'],['/gallery','.gallery-page'],['/room/settings','.room-settings-page'],['/login','.auth-page'],['/register','.auth-page'],['/plaza','.plaza-page'],['/friend-links','.friend-links-page'],['/about','.about-page'],['/pixel','.pixel-workspace'],['/game','.game-center-page']];
 for(const [url,selector,label]of destinations){
  // Inspect each localized destination after a complete document load; route
  // transition/cancellation behavior is covered by the navigation suites.
  await page.goto(url);
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  if(selector==='access-enter')await expect(page.locator('.access-enter')).toContainText(label);else await expect(page.locator(selector)).toBeVisible();
  if(url==='/hub') {
    // Let the dynamic gallery import and its first request finish before
    // replacing the full document. WebKit reports a cancelled response as a page error.
    await page.locator('#picks').scrollIntoViewIfNeeded();
    await expect(page.locator('#picks .artwork-grid').first()).toBeVisible();
    await expect(page.locator('#picks [aria-busy="true"],#picks .ts-skeleton')).toHaveCount(0);
  }
  if(url==='/wiki')await expect(page.locator('.wiki-filter-bar').first()).toContainText(lang==='en'?'Main characters':'主人公');
 }
 await page.goto('/room/settings?section=llm');await expect(page.locator('.settings-main > .room-settings-card').first()).toContainText(lang==='en'?'Chat model':'チャットモデル');
 const tabs=page.locator('.settings-category-grid .settings-category-card');
 for(let i=0;i<await tabs.count();i++){await openSettingsNavigation(page);await tabs.nth(i).click();await expect(page.locator('.settings-main > .room-settings-card:visible').first()).toBeVisible();}
 expect(remoteTranslation).toEqual([]);expect(errors).toEqual([]);
});
for(const lang of ['en','ja'])test(`signed-in destinations retain translations and access (${lang})`,async({page})=>{
 await language(page,lang);await page.goto('/login');
 await expect(page.locator('#boot-splash')).toHaveCount(0);
 await page.locator('#loginAccount').fill('e2e-user');await page.locator('#loginPassword').fill('e2e-password');
 await page.locator('#loginPassword').press('Enter');await expect(page).toHaveURL(/\/hub$/);
 await page.locator('#picks').scrollIntoViewIfNeeded();
 await expect(page.locator('#picks .artwork-grid').first()).toBeVisible();
 await expect(page.locator('#picks [aria-busy="true"],#picks .ts-skeleton')).toHaveCount(0);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 for(const [url,selector]of [['/user-center','.uc-page'],['/growth','.growth-page'],['/attachments','.attachments-page'],['/notifications','.notifications-page'],['/editor','.editor-page'],['/gallery/manage','.gallery-page'],['/room','.room-page']]) {
  await page.goto(url);await expect(page.locator(selector)).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang',lang);
 }
 expect(errors).toEqual([]);
});
test('switching language preserves room settings drafts, keys and user-owned knowledge',async({page})=>{
 await page.goto('/room/settings?section=llm');await expect(page.locator('#settings-llm-key')).toBeAttached();

 // Values are data, including words that also happen to be interface keys.
 await page.evaluate(()=>{localStorage.setItem('roomKnowledgeSettings',JSON.stringify({enabled:true,entries:[{id:'owned',title:'保存设置',content:'删除 你好 搜索',tags:['保存'],enabled:true}]}));});
 await page.reload();await expect(page.locator('#boot-splash')).toHaveCount(0);const input=page.locator('#settings-llm-key');await input.fill('fixture-only-key-not-a-real-secret');
 await chooseNavigation(page, '.header-account');
 await page.getByRole('button',{name:'日本語',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('lang','ja');await expect(input).toHaveValue('fixture-only-key-not-a-real-secret');
 await page.keyboard.press('Escape');
 await openSettingsNavigation(page);
 await page.locator('.settings-category-grid .settings-category-card').filter({hasText:'キャラクターと会話'}).click();
 await expect(page.locator('.knowledge-item').filter({hasText:'保存设置'})).toContainText('删除 你好 搜索');
 await page.screenshot({path:'.codex_tmp/access-i18n-20261008/settings-ja.png',fullPage:true});
});
test('entry remains usable when its optional locale chunk cannot load',async({page})=>{
 await language(page,'ja');
 await page.route('**/*tsukuyomi-interface-ja*.js',route=>route.abort());
 await page.goto('/');await expect(page.locator('.access-enter')).toBeVisible();
 await page.locator('.access-enter').click();await expect(page).toHaveURL(/\/hub$/);
});
for(const lang of ['en','ja']) test(`terminal panels keep localized controls (${lang})`,async({page})=>{
 await language(page,lang);await page.goto('/terminal');
 await expect(page.locator('#boot-splash')).toHaveCount(0);
 await page.locator('input[autocomplete="username"]').fill('admin');
 await page.locator('input[autocomplete="current-password"]').fill('admin-test-password');
 await page.locator('.terminal-login-card button[type="submit"]').click();
 const tabs=page.locator('.terminal-nav-btn');await expect(tabs).toHaveCount(13);
 await expect(page.getByRole('button',{name:lang==='en'?'Send site message':'サイト内メッセージ送信',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:lang==='en'?'Official AI services':'公式 AI サービス', exact:true})).toBeVisible();
 for(let i=0;i<await tabs.count();i++) { await tabs.nth(i).click();await expect(page.locator('.terminal-panel')).toBeVisible(); }
 expect(await page.locator('.terminal-nav-group-label').allTextContents()).toEqual(lang==='en'?['Inspection','Content','System']:['点検','内容','システム']);
});
test('Chinese entry does not fetch the English or Japanese dictionaries',async({page})=>{
 const localeRequests=[];page.on('request',r=>{if(/tsukuyomi-interface-(en|ja)/.test(r.url()))localeRequests.push(r.url());});
 await page.goto('/');await expect(page.locator('.access-enter')).toBeVisible();expect(localeRequests).toEqual([]);
});
