const { test, expect } = require('../e2e-fixtures.cjs');

const panel = '/terminal?panel=site-messages';
const sender = page => page.getByRole('heading', { name: '发送站内信', exact: true });

test.beforeEach(async ({ page, baseURL }) => {
    test.skip(!['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local fixture accounts only.');
    await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('site login, empty storage, Terminal renewal, delivery and unified logout', async ({ page, baseURL }, info) => {
    test.setTimeout(60000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const reader = 'site-inbox-' + info.project.name;
    const subject = '本周新文章 · ' + info.project.name;
    const body = '欢迎阅读本周更新。\n\n<请保留原文>';
    await page.goto('/login');
    await page.locator('#loginAccount').fill('admin');
    await page.locator('#loginPassword').fill('admin-test-password');
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/\/hub$/);
    await page.evaluate(() => localStorage.clear());
    await page.goto(panel);
    await expect(sender(page)).toBeVisible();
    await page.context().clearCookies({ name: 'tsukuyomi_admin_session' });
    await page.reload();
    await expect(sender(page)).toBeVisible();
    await expect(page.locator('.terminal-nav-btn[aria-current="page"]')).toBeInViewport({ ratio: 0.95 });
    await expect(page.locator('.terminal-login-card')).toHaveCount(0);
    await page.getByRole('searchbox', { name: '搜索用户' }).fill(reader);
    await page.getByRole('checkbox', { name: '选择 @' + reader, exact: true }).check();
    await page.getByLabel('站内信标题').fill(subject);
    await page.getByLabel('站内信正文').fill(body);
    await page.getByLabel('站内链接（选填）').fill('/stage');
    await expect(page.locator('.terminal-mail-history')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('compose.png'), fullPage: true, scale: 'css', animations: 'disabled' });
    await page.getByRole('button', { name: '预览并确认收件人' }).click();
    const dialog = page.getByRole('dialog', { name: '确认站内信与收件人' });
    await expect(dialog).toContainText(subject);
    await expect(dialog.locator('article p')).toHaveText(body);
    await dialog.getByText('查看收件人').click();
    await expect(dialog.getByText('@' + reader, { exact: false })).toBeVisible();
    await page.screenshot({ path: info.outputPath('confirm.png'), scale: 'css', animations: 'disabled' });
    await dialog.getByRole('button', { name: '确认发送给 1 人' }).click();
    await expect(page.getByText('已向 1 人发送站内信。')).toBeVisible();
    await expect(page.getByLabel('站内信标题')).toHaveValue('');
    await page.locator('.terminal-session').getByRole('button', { name: '退出' }).click();
    await expect(page).toHaveURL(baseURL + '/');
    for (const url of ['/api/auth/me', '/api/admin/me']) expect((await page.request.get(url)).status()).toBe(401);

    const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' };
    const signedIn = await page.request.post('/api/auth/login', { headers, data: { username: reader, password: 'e2e-password' } });
    expect(signedIn.ok()).toBe(true);
    await page.goto('/hub');
    await expect(page.locator('.header-account .notification-dot')).toBeVisible();
    await page.goto('/notifications');
    await page.locator('.inbox-filter').getByText('系统').click();
    const note = page.locator('.notification-card').filter({ hasText: subject }).first();
    await expect(note).toHaveClass(/unread/);
    await expect(note.locator('p')).toHaveText(body);
    await expect(note.locator('p')).toHaveCSS('white-space', 'pre-wrap');
    await page.screenshot({ path: info.outputPath('received.png'), fullPage: true, scale: 'css', animations: 'disabled' });
    await note.getByRole('button', { name: '查看' }).click();
    await expect(page).toHaveURL(/\/stage$/);
    expect((await (await page.request.get('/api/user/notifications')).json()).data[0].unread).toBe(false);
    expect(errors).toEqual([]);
});

test('denied storage and a temporary session error allow retry without a password prompt', async ({ page, baseURL }) => {
    const login = await page.request.post('/api/auth/login', {
        headers: { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' },
        data: { username: 'admin', password: 'admin-test-password' }
    });
    expect(login.ok()).toBe(true);
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage unavailable', 'SecurityError'); }
    }));
    await page.route('**/api/auth/terminal-session', route => route.fulfill({ status: 503, body: '' }), { times: 1 });
    await page.goto(panel);
    await expect(page.locator('.terminal-login-card')).toHaveCount(0);
    await page.locator('.terminal-auth').getByRole('button', { name: '重试' }).click();
    await expect(sender(page)).toBeVisible();
    await page.getByRole('searchbox', { name: '搜索用户' }).fill('campaign-e2e-');
    await expect(page.locator('.terminal-mail-recipient-summary')).toContainText('匹配 12 名用户');
    await page.getByRole('radio', { name: '群发给全部匹配用户' }).check();
    await page.getByLabel('站内信标题').fill('收件人范围核对');
    await page.getByLabel('站内信正文').fill('预览后取消');
    await page.getByRole('button', { name: '预览并确认收件人' }).click();
    const dialog = page.getByRole('dialog', { name: '确认站内信与收件人' });
    await expect(dialog).toContainText('本次将发送给 12 人');
    await dialog.getByRole('button', { name: '返回编辑' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('站内信标题')).toHaveValue('收件人范围核对');
});

test('the user list targets one account and switching panels resets the selection', async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const reader = 'site-inbox-' + info.project.name;
    const headers = { Origin: baseURL, 'X-Requested-With': 'XMLHttpRequest' };
    const login = await page.request.post('/api/auth/login', { headers, data: { username: 'admin', password: 'admin-test-password' } });
    expect(login.ok()).toBe(true);
    await page.goto('/terminal?panel=users');
    await page.getByPlaceholder('搜索用户名、邮箱、角色或 ID').fill(reader);
    await page.getByRole('button', { name: '给 ' + reader + ' 发站内信', exact: true }).click();
    await expect(sender(page)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: '选择 @' + reader, exact: true })).toBeChecked();
    await expect(page.locator('.terminal-mail-recipient-summary')).toContainText('已勾选 1 人');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.terminal-sidebar').getByText('发送邮件', { exact: true }).click();
    await expect(page.getByLabel('邮件主题', { exact: true })).toBeVisible();
    await page.locator('.terminal-sidebar').getByText('发送站内信', { exact: true }).click();
    await expect(page.locator('.terminal-mail-recipient-summary')).toContainText('已勾选 0 人');
});
