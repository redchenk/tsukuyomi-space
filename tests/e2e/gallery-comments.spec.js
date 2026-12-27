const fs = require('node:fs');
const { test, expect } = require('../e2e-fixtures.cjs');

function localOnly(baseURL) {
  test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Writes only to the temporary test database.');
}
test('a photograph owns its conversation, saved state and in-memory draft', async ({ page, baseURL }, info) => {
  localOnly(baseURL);
  const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' };
  async function post(path, data) {
    const res = await page.request.post(path, { data, headers });
    const result = await res.json();
    expect(result.success, result.message).toBe(true);
    return result.data;
  }
  const user = 'badge-' + info.project.name;
  await post('/api/auth/login', { username: user, password: 'e2e-password' });
  const key = '花火插画' + Date.now() + info.workerIndex;
  const dataUrl = 'data:image/webp;base64,' + fs.readFileSync('src/frontend/assets/navigation/gallery-yachiyo.webp').toString('base64');
  const image = await post('/api/assets', { dataUrl, fileName: key + '.webp', collection: 'gallery', storage: 'local' });
  await post('/api/assets', { dataUrl, fileName: key + '续.webp', collection: 'gallery', storage: 'local' });
  const endpoint = '/api/assets/gallery/' + image.id + '/comments';
  await page.goto('/gallery');
  const card = page.locator('.gallery-card').filter({ has: page.getByRole('heading', { name: key, exact: true }) });
  const save = card.locator('.gallery-save');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await card.locator('.photo-count').click();
  const modal = page.locator('.gallery-viewer');
  const input = modal.locator('textarea');
  const submit = modal.locator('.note-form button[type=submit]');
  const rows = modal.locator('.story-note');
  await expect(input).toBeFocused();
  await expect(submit).toBeDisabled();
  await input.fill('喜欢湖面的火光');
  await input.press('ArrowRight');
  await expect(modal.locator('h2')).toHaveText(key);
  await modal.locator('.photo-next').click();
  await expect(input).toHaveValue('');
  await modal.locator('.photo-back').click();
  await expect(input).toHaveValue('喜欢湖面的火光');
  let failOnce = true;
  await page.route('**' + endpoint, async route => {
    if (route.request().method() === 'POST' && failOnce) {
      failOnce = false;
      await route.fetch(); // Simulate a lost acknowledgement after commit.
      return route.fulfill({ status: 503, json: { success: false, message: '请重试' } });
    }
    return route.continue();
  });
  await submit.click();
  await expect(modal.locator('p.note-error')).toHaveText('请重试');
  await expect(input).toHaveValue('喜欢湖面的火光');
  await submit.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('喜欢湖面的火光');
  await rows.first().getByRole('button', { name: '回复' }).click();
  await input.fill('还有远处的灯笼');
  await submit.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('small')).toContainText(user);
  await rows.first().locator('.like-control').click();
  await expect(rows.first().locator('.like-control')).toHaveText(/已赞\s*1/);
  await expect(rows.first().locator('.like-control')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('photo-comments.png') });
  await page.keyboard.press('Escape');
  await expect(card.locator('.photo-count')).toHaveText('2');
  const data = (await (await page.request.get(endpoint)).json()).data;
  expect(data.total).toBe(2);
  const link = '/gallery?image=' + image.id + '&comment=' + data.items[1].id;
  let unread = true;
  let failRead = true;
  await page.route('**/api/user/notifications?*', route => {
    const scope = new URL(route.request().url()).searchParams.get('scope') || 'all';
    const show = ['all', 'works'].includes(scope) || (scope === 'unread' && unread);
    return route.fulfill({ json: {
      success: true, unread: Number(unread),
      data: show ? [{ id: 74, title: '花火 评论了你的图片', content: '打开画廊查看这张图片下的讨论。',
        metadata: { kind: 'gallery' }, type: 'comment', unread, link, created_at: new Date().toISOString() }] : []
    } });
  });
  await page.route('**/api/user/notifications/74/read', route => {
    if (failRead) {
      failRead = false;
      return route.fulfill({ status: 503, json: { success: false } });
    }
    unread = false;
    return route.fulfill({ json: { success: true, unread: 0 } });
  });
  await page.goto('/notifications');
  const filters = page.locator('.inbox-filter');
  const notice = page.locator('.notification-card');
  await expect(notice).toContainText('花火');
  await filters.getByText('系统').click();
  await expect(page.locator('.notifications-empty')).toBeVisible();
  await filters.getByText('未读').click();
  await notice.getByText('标为已读').click();
  await expect(page.locator('.notifications-shell [role=alert]')).toContainText('重试');
  await expect(notice).toHaveClass(/unread/);
  await notice.getByText('标为已读').click();
  await expect(page.locator('.notifications-empty')).toContainText('消息都读完了');
  await filters.getByText('作品').click();
  await expect(notice).not.toHaveClass(/unread/);
  await notice.getByRole('button', { name: '查看', exact: true }).click();
  await expect(page).toHaveURL(new URL(link, baseURL).href);
  await expect(rows).toHaveCount(2);
  await expect(modal.locator('.note-target')).toContainText('喜欢湖面的火光');
  await expect(modal.locator('.gallery-viewer-actions [aria-label="取消收藏"]')).toHaveAttribute('aria-pressed', 'true');
  await modal.locator('.note-target').getByRole('button', { name: '删除' }).click();
  await modal.getByRole('button', { name: '确认删除' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('small')).toHaveCount(0);
  await expect(rows.first()).toContainText('还有远处的灯笼');
  await modal.locator('.gallery-viewer-close').click();
  await expect(card.locator('.photo-count')).toHaveText('1');
  await page.goto('/mine');
  const saved = page.locator('.my-library .artwork-card').filter({ has: page.locator('a[href*="' + image.id + '"]') });
  await expect(saved.locator('.artwork-credits')).toContainText('1');
  await saved.locator('.artwork-title a').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('还有远处的灯笼');
  await page.goto('/gallery/manage');
  await card.locator('.gallery-listing').click();
  await expect(card.locator('.gallery-hidden-label')).toBeVisible();
  await expect(card.locator('.photo-count')).toHaveCount(0);
  expect((await page.request.get(endpoint)).status()).toBe(404);
  const filter = page.locator('.gallery-filter-group');
  await filter.getByText('展示中', { exact: true }).click();
  await expect(page.locator('.gallery-page')).toHaveAttribute('aria-busy', 'false');
  await expect(card).toHaveCount(0);
  await filter.getByText('已隐藏', { exact: true }).click();
  await expect(card.locator('.gallery-hidden-label')).toBeVisible();
  await card.locator('.gallery-open').click();
  await expect(modal.locator('.gallery-hidden-help')).toBeVisible();
  await expect(modal.locator('textarea')).toHaveCount(0);
  await modal.locator('.gallery-listing').click();
  await expect(modal).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await filter.getByText('展示中', { exact: true }).click();
  await expect(card.locator('.photo-count')).toHaveText('1');
  await expect(card.locator('.gallery-save')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('gallery-desk.png') });
  await card.getByRole('button', { name: '编辑', exact: true }).click();
  const form = page.locator('.art-edit-form');
  await form.locator('#workTitle').fill('');
  await expect(form.locator('button[type=submit]')).toBeDisabled();
  await form.locator('#workTitle').fill('夏夜的花火');
  await form.locator('textarea').fill('月亮在海面上升起。');
  await form.locator('.edition-segment').getByText('插画').click();
  await page.screenshot({ path: info.outputPath('edit-image.png') });
  await form.locator('button[type=submit]').click();
  const edited = page.locator('.gallery-card').filter({ has: page.getByRole('heading', { name: '夏夜的花火', exact: true }) });
  await expect(edited.locator('.photo-count')).toHaveText('1');
  await edited.locator('.gallery-open').click();
  await expect(modal.locator('.gallery-caption')).toHaveText('月亮在海面上升起。');
  await expect(rows.first()).toContainText('还有远处的灯笼');
});

test('gallery defers distant thumbnails, preserves original links and respects data saver', async ({ page, baseURL }) => {
  localOnly(baseURL);
  await page.setViewportSize({ width: 390, height: 680 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } }));
  const images = Array.from({ length: 12 }, (_, i) => ({
    id: 'photo-' + i, thumbnail_url: '/test-media/' + i + '/640.webp',
    thumbnail_small_url: '/test-media/' + i + '/320.webp',
    thumbnail_large_url: '/test-media/' + i + '/960.webp',
    access_url: '/test-media/' + i + '/original.webp',
    metadata: { title: '景色 ' + i }
  }));
  const paths = [];
  await page.route('**/test-media/**', route => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill({ path: 'src/frontend/assets/navigation/gallery-yachiyo.webp', contentType: 'image/webp' });
  });
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route => route.fulfill({ json: { success: true, data: { assets: images } } }));
  await page.route(/\/api\/assets\/gallery\/photo-\d+\/comments\?/, route => route.fulfill({ json: { success: true, data: { items: [], total: 0 } } }));
  await page.goto('/gallery');
  const thumbnails = page.locator('.gallery-thumb img');
  await expect(thumbnails.first()).toHaveClass(/artwork-ready/);
  await expect(thumbnails.first()).toHaveAttribute('fetchpriority', 'high');
  await expect(thumbnails.last()).not.toHaveAttribute('src', /./);
  expect(paths.some(path => path.endsWith('original.webp'))).toBe(false);
  expect(paths.length).toBeLessThan(12);
  await page.locator('.gallery-open').first().click();
  await expect(page.locator('.gallery-viewer-image > img')).toHaveClass(/ready/);
  await expect(page.locator('.gallery-viewer a[download]')).toHaveAttribute('href', images[0].access_url);
  await expect(page.locator('.gallery-viewer .note-login')).toBeVisible();
  await expect(page.locator('.gallery-viewer textarea')).toHaveCount(0);
  expect(paths.filter(path => path.endsWith('original.webp'))).toEqual([images[0].access_url]);
  await page.keyboard.press('Escape');
  await thumbnails.last().scrollIntoViewIfNeeded();
  await expect(thumbnails.last()).toHaveClass(/artwork-ready/);
});

test('the photo title and close control stay clear of the discussion after a scroll', async ({ page, baseURL }) => {
  localOnly(baseURL);
  await page.setViewportSize({ width: 320, height: 568 });
  const title = '黄昏的时候，星星和月亮一起落进远方的湖面';
  const url = '/test-media/lightbox.webp';
  const image = { id: 'panel-test', access_url: url, thumbnail_url: url, metadata: { title }, comment_count: 8 };
  const items = Array.from({ length: 8 }, (_, i) => ({
    id: 10 - i, nickname: '纸月', status: 'approved', content: '想把这片晚霞也放进房间。', created_at: '2026-01-01T00:00:00Z'
  }));
  await page.route('**' + url, route => route.fulfill({
    path: 'src/frontend/assets/navigation/gallery-yachiyo.webp', contentType: 'image/webp'
  }));
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, route =>
    route.fulfill({ json: { success: true, data: { assets: [image] } } }));
  await page.route(/\/api\/assets\/gallery\/panel-test\/comments\?/, route =>
    route.fulfill({ json: { success: true, data: { items, total: items.length } } }));
  await page.goto('/gallery');
  for (const size of [{ width: 320, height: 568 }, { width: 1120, height: 700 }]) {
    await page.setViewportSize(size);
    await page.locator('.gallery-open').first().click();
    const viewer = page.locator('.gallery-viewer');
    const heading = viewer.locator('.gallery-viewer-bar');
    const discussion = viewer.locator('.story-note');
    await expect(discussion).toHaveCount(items.length);
    await expect(heading.locator('span')).toHaveCount(0);
    await discussion.last().scrollIntoViewIfNeeded();
    await expect(heading.locator('span')).toHaveText(title);
    await expect(viewer.locator('.gallery-viewer-close')).toBeInViewport({ ratio: .98 });
    const jump = viewer.locator('.gallery-viewer-actions button').last();
    await jump.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect.poll(() => jump.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const header = el.closest('dialog').querySelector('.gallery-viewer-bar').getBoundingClientRect();
      return rect.top >= header.bottom - 1 && el.contains(document.elementFromPoint(rect.right - 6, rect.top + rect.height / 2));
    })).toBe(true);
    await viewer.locator('.gallery-viewer-close').click();
    await expect(viewer).toHaveCount(0);
  }
});

test('a slow first gallery read survives guest confirmation without sending cookies or reloading the list', async ({ page, baseURL }) => {
  localOnly(baseURL);
  await page.context().addCookies([{ name: 'gallery_fixture', value: 'present', url: baseURL }]);
  let reads = 0;
  let release;
  const confirmed = new Promise(resolve => { release = resolve; });
  await page.route(/\/api\/auth\/me(?:[?]|$)/, async route => {
    await route.fulfill({status:401, json:{success:false}});
    release();
  });
  const cookieHeaders = [];
  await page.route(/\/api\/(?:live\/[^/]+\/)?assets\/gallery\?/, async route => {
    reads++;
    cookieHeaders.push(await route.request().headerValue('cookie'));
    await confirmed;
    await route.fulfill({json:{success:true,data:{
      assets:[{id:'starter',metadata:{title:'月读'},url:'/favicon.ico'}],
      pagination:{page:1,limit:12,total:1,totalPages:1}
    }}});
  });
  await page.goto('/gallery');
  await expect(page.locator('.gallery-card-title')).toHaveText('月读');
  expect(reads).toBe(1);
  expect(cookieHeaders).toEqual([null]);
});
