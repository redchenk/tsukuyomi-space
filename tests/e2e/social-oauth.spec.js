const { test, expect } = require('../e2e-fixtures.cjs');

const names = { microsoft: 'Microsoft', linuxdo: 'LINUX DO', cloudflare: 'Cloudflare', discord: 'Discord' };

async function settings(page, enabled = Object.keys(names)) {
  await page.route('**/api/settings*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    for (const id of Object.keys(names)) body.data[id + 'OAuthEnabled'] = enabled.includes(id);
    await route.fulfill({ response, json: body });
  });
}

for (const [width, lang, theme] of [[320, 'zh', 'light'], [390, 'ja', 'dark'], [1280, 'en', 'light']]) {
  test(`all enabled entries fit login and registration at ${width}px in ${lang}`, async ({ page }, info) => {
    await settings(page);
    await page.addInitScript(({ lang, theme }) => {
      localStorage.setItem('lang', lang);
      localStorage.setItem('tsukuyomi_theme', theme);
    }, { lang, theme });
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/login', '/register']) {
      await page.goto(path);
      await expect(page.locator('#boot-splash')).toHaveCount(0);
      const row = page.locator('.oauth-login-section');
      const buttons = row.locator('.oauth-icon-btn:visible');
      const more = row.locator('.oauth-more > button');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(buttons).toHaveText(['QQ', 'GitHub', 'Google']);
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(buttons).toHaveCount(7);
      for (const name of Object.values(names)) {
        const label = { zh: name + ' 登录', en: 'Sign in with ' + name, ja: name + ' でログイン' }[lang];
        const button = row.getByRole('button', { name: label, exact: true });
        await expect(button).toBeVisible();
        await button.locator('img').evaluate(img => img.decode());
        expect(await button.evaluate(btn => btn.clientWidth >= btn.scrollWidth && btn.offsetHeight >= 44)).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await row.screenshot({ path: info.outputPath(path.slice(1) + '.png') });
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await more.click();
      await expect(buttons).toHaveCount(3);
    }
  });
}

for (const [id, name] of Object.entries(names)) {
  test(name + ' starts at the correct provider and requires email verification even when the query requests creation', async ({ page }) => {
    await settings(page, [id]);
    await page.goto('/login?redirect=%2Fwiki');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('.oauth-icon-btn:visible')).toHaveCount(3);
    await page.getByRole('button', { name: '更多登录方式' }).click();
    await expect(page.locator('.oauth-icon-btn:visible')).toHaveCount(4);
    await page.route(`**/api/auth/oauth/${id}/start?*`, route => route.fulfill({ contentType: 'text/html', body: 'OAuth' }));
    await page.locator('.oauth-icon-btn.' + id).click();
    await expect(page).toHaveURL(new RegExp('/api/auth/oauth/' + id + '/start[?]'));
    expect(new URL(page.url()).searchParams.get('redirect')).toBe('/wiki');
    await page.route(`**/api/auth/oauth/${id}/pending?*`, route => route.fulfill({ json: {
      success: true, data: { provider: id, nickname: 'Tester', suggestedUsername: 'tester', email: '', hasEmailMatch: false }
    } }));
    await page.goto(`/login?oauth=${id}&ticket=fixture&mode=create`);
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('.oauth-email-form')).toBeVisible();
    await expect(page.locator('.panel-subtitle')).toContainText(name);
    await expect(page.locator('.oauth-panel')).not.toContainText('QQ');
    await expect(page.locator('#qqEmailPassword')).toBeVisible();
    await page.locator('#qqBindEmail').fill('existing@example.test');
    await page.getByRole('button', { name: '邮箱已注册？保留原密码' }).click();
    await expect(page.locator('#qqEmailPassword')).toHaveCount(0);
    const codes = [];
    await page.route('**/api/auth/email-code', route => {
      codes.push(route.request().postDataJSON());
      return route.fulfill({ json: { success: true } });
    });
    await page.getByRole('button', { name: '发送验证码', exact: true }).click();
    await expect.poll(() => codes).toEqual([{ email: 'existing@example.test', purpose: 'oauth_bind' }]);
    await page.locator('#qqEmailBindCode').fill('123456');
    const posts = [];
    await page.route(`**/api/auth/oauth/${id}/email`, route => {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ status: 400, json: { success: false, message: '验证码无效或已过期' } });
    });
    await page.getByRole('button', { name: '绑定邮箱并进入' }).click();
    await expect(page.locator('.form-message')).toContainText('验证码无效或已过期');
    expect(posts).toEqual([{ ticket: 'fixture', email: 'existing@example.test', emailCode: '123456',
      username: 'tester', newPassword: '' }]);
    await page.goto('/login?oauth_error=' + id + '_denied');
    await expect(page.locator('.form-message')).toContainText(name + ' 授权已取消');
  });
}

test('account security supports binding and password-confirmed unlinking even after a provider is disabled', async ({ page }) => {
  const enabled = Object.keys(names);
  await settings(page, enabled);
  await page.goto('/login');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.locator('#loginAccount').fill('e2e-user');
  await page.locator('#loginPassword').fill('e2e-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/\/hub$/);
  await page.goto('/user-center');
  await page.getByRole('button', { name: '管理账号安全', exact: true }).click();
  for (const [id, name] of Object.entries(names)) {
    await expect(page.locator('.uc-' + id + '-status').getByRole('button', { name: '绑定 ' + name })).toBeVisible();
  }
  await page.route('**/api/auth/oauth/linuxdo/start?*', route => route.fulfill({ contentType: 'text/html', body: 'OAuth' }));
  await page.getByRole('button', { name: '绑定 LINUX DO', exact: true }).click();
  await expect(page).toHaveURL(/\/api\/auth\/oauth\/linuxdo\/start\?.*action=bind/);
  enabled.length = 0;
  await page.route('**/api/user/profile*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.oauth_accounts = [{ provider: 'linuxdo', nickname: 'Forum user' }];
    await route.fulfill({ response, json: body });
  });
  await page.goto('/user-center?oauth_linked=linuxdo');
  const card = page.locator('.uc-linuxdo-status');
  await expect(card).toContainText('Forum user');
  await expect(page.locator('.uc-microsoft-status')).toHaveCount(0);
  await card.getByRole('button', { name: '解绑 LINUX DO' }).click();
  const posts = [];
  await page.route('**/api/auth/oauth/linuxdo/unlink', route => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ status: 400, json: { success: false, message: '当前密码错误' } });
  });
  await card.getByLabel('当前密码').fill('bad-password');
  await card.getByRole('button', { name: '确认解绑' }).click();
  await expect(card.getByRole('status')).toContainText('当前密码错误');
  expect(posts).toEqual([{ currentPassword: 'bad-password' }]);
});

test('three or fewer available providers need no disclosure button', async ({ page }) => {
  await settings(page, []);
  await page.goto('/login');
  await expect(page.locator('.oauth-icon-btn')).toHaveText(['QQ', 'GitHub', 'Google']);
  await expect(page.locator('.oauth-more')).toHaveCount(0);
});
