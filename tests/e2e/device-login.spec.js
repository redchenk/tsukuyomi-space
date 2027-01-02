const { test, expect } = require('../e2e-fixtures.cjs');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const post = async (client, origin, path, data) => {
  const res = await client.post(origin + '/api/auth/' + path, {
    data, headers: { Origin: origin, 'X-Requested-With': 'XMLHttpRequest' }
  });
  const body = await res.json();
  expect(body.success, path + ' ' + body.message).toBe(true);
  return body.data;
};

test('register, sign in, authorize only the initiating app, then revoke the passkey', async ({ page, request, baseURL }) => {
  const origin = baseURL.replace('127.0.0.1', 'localhost');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true
  } });
  const settings = origin + '/user-center?tab=security';
  await post(page.request, origin, 'login', { username: 'e2e-user', password: 'e2e-password' });
  await page.goto(settings);
  await button(page, '添加通行密钥').click();
  await page.locator('#passkeyPassword').fill('e2e-password');
  await button(page, '验证并添加').click();
  await expect(button(page, '移除通行密钥')).toBeVisible();
  await page.context().clearCookies();
  await page.goto(origin + '/login');
  await button(page, '通行密钥').click();
  await expect(page).toHaveURL(/\/hub$/);
  expect((await (await page.request.get(origin + '/api/auth/me')).json()).data.username).toBe('e2e-user');
  const { id, secret, code } = await post(request, origin, 'device/start', { kind: 'app' });
  await page.goto(origin + '/login#app-passkey=' + id);
  await page.getByLabel('App 核对码').fill(code);
  await button(page, '使用通行密钥登录 App').click();
  await expect(page.getByText('已验证通行密钥，请返回 App 继续登录。')).toBeVisible();
  expect((await post(request, origin, 'device/status', { id, secret })).status).toBe('approved');
  expect((await post(request, origin, 'device/consume', { id, secret })).user.username).toBe('e2e-user');
  await page.goto(settings);
  await button(page, '移除通行密钥').click();
  await page.locator('#passkeyPassword').fill('e2e-password');
  await button(page, '确认移除').click();
  await expect(button(page, '添加通行密钥')).toBeVisible();
  await expect(button(page, '移除通行密钥')).toHaveCount(0);
});

test('web QR waits for app approval and web account confirmation', async ({ page, request, baseURL }) => {
  await post(request, baseURL, 'login', { username: 'e2e-user', password: 'e2e-password' });
  await page.goto('/login');
  await page.route('**/api/auth/device/status', route => route.fulfill({ status: 504 }), { times: 1 });
  const ready = page.waitForResponse(r => r.url().endsWith('/device/start'));
  await button(page, '扫码登录').click();
  const { id, code } = (await (await ready).json()).data;
  await expect(page.getByAltText('App 登录二维码')).toHaveJSProperty('complete', true);
  await expect(page.getByText('核对码 ' + code)).toBeVisible();
  const details = await post(request, baseURL, 'device/inspect', { id });
  expect(details).toMatchObject({ code, site: baseURL });
  await post(request, baseURL, 'device/approve', { id, code, allow: true });
  await expect(button(page, '以 e2e-user 登录')).toBeVisible();
  expect((await page.request.get('/api/auth/me')).ok()).toBe(false);
  await button(page, '以 e2e-user 登录').click();
  await expect(page).toHaveURL(/\/hub$/);
});
