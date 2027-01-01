const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const fs = require('node:fs');
const { test, expect } = require('../e2e-fixtures.cjs');

test('a plaza creation retains a public photograph, a private save and a draft on return', async ({ page, baseURL }, info) => {
  test.skip(!['127.0.0.1','localhost'].includes(new URL(baseURL).hostname), 'Only write to local fixtures.');
  const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' };
  const actor = 'badge-' + info.project.name;
  const marker = '花火札记' + Date.now() + info.workerIndex;
  const login = await page.request.post('/api/auth/login', { headers, data: { username: actor, password: 'e2e-password' } });
  expect(login.ok()).toBe(true);
  const dataUrl = 'data:image/webp;base64,' + fs.readFileSync('src/frontend/assets/navigation/gallery-yachiyo.webp').toString('base64');
  const photo = await page.request.post('/api/assets', { headers, data: { dataUrl, collection:'gallery', storage:'local', fileName:marker+'.webp' } });
  const { data: asset } = await photo.json();
  expect(asset.id).toBeTruthy();
  await page.goto('/plaza');
  await page.locator('.plaza-compose-trigger').click();
  const panel = page.locator('dialog').filter({has:page.locator('.plaza-writing')});
  await panel.getByRole('button',{name:'创作',exact:true}).click();
  const headline = panel.locator('.post-title-field');
  await headline.fill(marker);
  await panel.locator('textarea').fill('月夜里远远升起一朵花火。');
  await panel.getByRole('button',{ name:'添加配图',exact:true }).click();
  await panel.locator('.post-pictures button').filter({ has:page.locator(`img[src*="${asset.id}"]`) }).first().click();
  await panel.locator('[data-modal-close]').click();
  await expect(panel).not.toBeVisible();
  await page.locator('.plaza-compose-trigger').click();
  await expect(headline).toHaveValue(marker);
  await expect(panel.locator('.post-illustration img')).toHaveCount(1);
  await panel.locator('.primary-btn').click();
  await expect(panel).not.toBeVisible();
  const card = page.locator('.plaza-msg-card').filter({hasText:marker});
  await expect(card.locator('h3')).toHaveText(marker);
  await expect(card.locator('.entry-cover img')).toHaveClass(/artwork-ready/);
  await expect(card.locator('.entry-cover')).toHaveAttribute('href','/gallery?image='+encodeURIComponent(asset.id));
  await page.locator('.plaza-filters').getByRole('button',{ name:'创作' }).click();
  await expect.poll(async () => page.locator('.plaza-wall').getAttribute('aria-busy')).toBe('false');
  const save = card.locator('.entry-save');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed','true');
  await card.locator('.entry-cover').click();
  await expect(page.locator('.gallery-viewer')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/plaza$/);
  await expect(save).toHaveAttribute('aria-pressed','true');
  await page.reload();
  const sort = page.locator('.plaza-feed-controls select');
  const saved = page.waitForResponse(r => r.url().includes('/messages?') && r.url().includes('sort=saved'));
  await sort.selectOption('saved');
  await saved;
  await expect(save).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await save.click();
  await expect(card).toHaveCount(0);
});

test('creation destinations open an empty article or a local plaza attachment', async ({ page, baseURL }, info) => {
  test.skip(!['127.0.0.1','localhost'].includes(new URL(baseURL).hostname), 'Only use local fixtures.');
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
    data: { username: 'badge-' + info.project.name, password: 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  await page.goto('/hub');
  await expect(page.locator('.quick-note textarea')).toBeVisible();
  await chooseNavigation(page, '.header-compose');
  const destinations = page.locator('.creation-choices a');
  await expect(destinations).toHaveCount(5);
  for (const href of ['/editor','/plaza?compose=1','/gallery?upload=1','/pixel','/drift']) {
    await expect(page.locator(`.creation-choices a[href="${href}"]`)).toBeVisible();
  }
  await page.locator('.creation-choices a[href="/editor"]').click();
  await expect(page.locator('#editorTitle')).toBeVisible();
  await expect(page.locator('.editor-preview-intro, .editor-markdown-preview')).toHaveCount(0);
  await chooseNavigation(page, '.header-compose');
  await page.locator('.creation-choices a[href="/plaza?compose=1"]').click();
  const panel = page.locator('dialog:has(.plaza-writing)');
  await panel.getByRole('button', {name:'添加配图', exact:true}).click();
  const file = page.waitForEvent('filechooser');
  await panel.getByRole('button', {name:'上传图片', exact:true}).click();
  await (await file).setFiles('src/frontend/assets/navigation/gallery-yachiyo.webp');
  await expect(panel.getByRole('button', {name:'上传并添加配图', exact:true})).toBeVisible();
  await expect(panel.locator('.primary-btn')).not.toBeVisible();
});
