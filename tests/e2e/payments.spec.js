const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const interfaceCopy = require('../../src/frontend/i18n/interface-catalog.json');
const label = source => process.env.UI_ENGLISH_EDITION === '1' ? interfaceCopy[source].en : source;
const { test, expect } = require('../e2e-fixtures.cjs');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve('.codex_tmp/payment-qa');
const id = `TS${'a'.repeat(32)}`;
const sampleOrder = { id, title: '测试服务', description: '服务内容与交付说明', productId: 'service', amount: '1.23', status: 'pending', expired: false, createdAt: 1792324800000, expiresAt: 1792325700000, paidAt: null, closedAt: null };
const json = data => ({ contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
async function authenticate(page, administrator = false) {
  const response = await page.request.post(administrator ? '/api/admin/login' : '/api/auth/login', {
    headers: { Origin: process.env.E2E_BASE_URL || 'http://127.0.0.1:4174', 'X-Requested-With': 'XMLHttpRequest' },
    data: administrator ? { username: 'admin', password: 'admin-test-password' } : { username: 'e2e-user', password: 'e2e-password' }
  });
  expect(response.status()).toBe(200);
  const result = await response.json();
  await page.addInitScript(data => {
    localStorage.setItem('tsukuyomi_user', JSON.stringify(data.user));
    if (data.admin) localStorage.setItem('admin_user', JSON.stringify(data.admin));
  }, result.data);
  return result.data.user;
}

test('visitors can find payments in the header and return after sign-in', async ({ page }) => {
  await page.goto('/hub');
  await chooseNavigation(page, '.island-more-trigger');
  const entry = page.locator('#site-navigation a[href="/payments"]:visible');
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/payments$/);
  const signIn = page.locator('.payments-notice a[href="/login?redirect=/payments"]');
  await expect(signIn).toBeVisible();
  await signIn.click();
  await expect(page).toHaveURL(/\/login\?redirect=\/payments$/);
});

test('a delayed payment catalogue reserves the visitor notice before identity settles', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/payments/catalog*', async route => {
    await pending;
    await route.fulfill(json({ enabled: false, products: [] }));
  });
  const footer = page.locator('.site-footer');
  let initial;
  try {
    await page.goto('/payments', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.payment-access[role=status]')).toBeVisible();
    await expect(page.locator('.payments-notice a')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    initial = (await footer.boundingBox()).y;
  } finally {
    release();
  }
  await expect(page.locator('.payments-notice a[href="/login?redirect=/payments"]')).toBeVisible();
  expect(Math.abs((await footer.boundingBox()).y - initial)).toBeLessThan(1);
});

for (const width of [1280, 390]) {
  test(`payment return remains pending until verified and checkout uses server order at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    let created;
    await page.route('**/api/payments/**', async route => {
      const url = new URL(route.request().url()), method = route.request().method();
      if (url.pathname.endsWith('/catalog')) return route.fulfill(json({ enabled: true, products: [{ id: 'service', title: '测试服务', description: '服务内容与交付说明', price: '1.23' }] }));
      if (url.pathname.endsWith('/checkout')) return route.fulfill(json({ url: 'https://openapi-sandbox.dl.alipaydev.com/gateway.do?fixture=1' }));
      if (url.pathname.endsWith('/refresh') || url.pathname.endsWith(id)) return route.fulfill(json(sampleOrder));
      if (method === 'POST') { created = route.request().postDataJSON(); return route.fulfill(json(sampleOrder)); }
      return route.fulfill(json({ items: [sampleOrder], page: 1, totalPages: 1, total: 1 }));
    });
    await page.route('https://openapi-sandbox.dl.alipaydev.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Cashier test destination</h1>' }));
    await authenticate(page);
    await page.goto(`/payments?order=${id}&trade_status=TRADE_SUCCESS&total_amount=1.23`);
    await expect(page.locator('.payment-receipt h2')).toHaveText('待支付');
    await expect(page.getByRole('heading', { name: '我的订单', exact: true })).toBeVisible();
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    const mastBottom = await page.locator('.fushi-pull').evaluate(node => node.getBoundingClientRect().bottom);
    expect(await page.locator('.payments-page .account-heading h1').evaluate(node => node.getBoundingClientRect().top)).toBeGreaterThan(mastBottom + 8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, `orders-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: '使用支付宝支付', exact: true }).click();
    await expect(page).toHaveURL(/openapi-sandbox\.dl\.alipaydev\.com\/gateway\.do/);
    expect(created.productId).toBe('service');
    expect(Object.keys(created).sort()).toEqual(['productId', 'requestKey']);
    expect(created.requestKey).toMatch(/^[\w-]{16,80}$/);
    expect(errors).toEqual([]);
  });
}

test('Terminal configures the toggle and products without accepting credentials', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const readiness = { configured: true, environment: 'sandbox', missing: [], maxAmountCents: 5000, notifyUrl: 'https://payments.example.test/api/payments/alipay/notify' };
  let saved;
  await page.route('**/api/admin/payments/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/orders')) return route.fulfill(json({ items: [], page: 1, totalPages: 1, total: 0 }));
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON();
    return route.fulfill(json({ enabled: false, products: [], ...saved, readiness }));
  });
  await authenticate(page, true);
  await page.goto('/terminal');
  await page.getByRole('button', { name: label('支付与订单'), exact: true }).click();
  await expect(page.getByRole('heading', { name:label('支付订单'), exact:true })).toBeVisible();
  await page.getByRole('button', { name:label('商品与收款') }).click();
  await expect(page.getByText(label('服务器支付配置已就绪'), { exact: false })).toBeVisible();
  await expect(page.getByLabel(label('开启在线收款'), { exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: label('添加商品'), exact: true }).click();
  await page.getByLabel(label('商品编号'), { exact: true }).fill('service');
  await page.getByLabel(label('商品名称'), { exact: true }).fill('测试服务');
  await page.getByLabel(label('价格（元）'), { exact: true }).fill('1.23');
  await page.getByLabel(label('商品说明'), { exact: true }).fill('服务内容与交付说明');
  await page.getByLabel(label('上架此商品'), { exact: true }).check();
  await page.getByLabel(label('开启在线收款'), { exact: true }).check();
  await page.getByRole('button', { name: label('保存支付配置'), exact: true }).click();
  await expect(page.getByText(label('支付配置已保存'), { exact: true })).toBeVisible();
  expect(saved).toEqual({ enabled: true, products: [{ id: 'service', title: '测试服务', price: '1.23', description: '服务内容与交付说明', enabled: true, walletCredit: false }] });
  fs.mkdirSync(output, { recursive: true });
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(output, 'terminal-1280.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
  await page.screenshot({ path: path.join(output, 'terminal-390.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('normal users retain access to history with purchase disabled and see no purchase control', async ({ page }) => {
  await authenticate(page);
  await page.goto('/payments');
  await expect(page.getByText(label('在线收款暂未开放，已有订单仍可在下方查看。'), { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: label('我的订单'), exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: label('使用支付宝支付'), exact: true })).toHaveCount(0);
});

for (const width of [1280, 320]) {
  test(`Afdian binding, verified wallet refresh and order recovery at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const user = await authenticate(page);
    const products = [5, 10, 30].map((n, i) => ({ title: ['小份额度包', '标准额度包', '大份额度包'][i], price: n.toFixed(2), credit: n.toFixed(2), url: `https://afdian.com/item/fixture${n}` }));
    const order = { id: '20270101000000001111111', title: products[0].title, amount: '5.00', credit: '5.00', creditedAt: 1798768800000 };
    let linked = false, credited = false;
    const restored = [];
    await context.route('https://afdian.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Afdian fixture' }));
    await page.route('**/api/payments/afdian', route => route.fulfill(json({
      enabled: true, bindingOrigins: [new URL(page.url()).origin], userId: user.id, linked, products, orders: credited ? [order] : []
    })));
    await page.route('**/api/payments/wallet', route => route.fulfill(json({
      user_id: user.id, balance_atoms: credited ? '5000000000' : '0', available_atoms: credited ? '5000000000' : '0', held_atoms: '0'
    })));
    await page.route('**/api/payments/afdian/sync', route => {
      expect(route.request().method()).toBe('POST');
      restored.push(route.request().postDataJSON());
      return route.fulfill(json({ credited: 0 }));
    });
    await page.goto('/payments?afdian=linked');
    const panel = page.locator('.afdian-topup');
    await expect(panel.getByRole('link')).toHaveAttribute('href', '/api/auth/oauth/afdian/start?site=' + encodeURIComponent(new URL(page.url()).origin));
    await expect(panel.getByText('已绑定', { exact: true })).toHaveCount(0);
    await expect(page.locator('.payment-balance')).toHaveText('¥0.00');
    linked = true;
    await page.reload();
    await expect(panel.getByText('已绑定', { exact: true })).toBeVisible();
    await expect(page.getByText('在线收款暂未开放', { exact: false })).toHaveCount(0);
    const link = panel.locator('a').first();
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const popup = page.waitForEvent('popup');
    await link.click();
    const tab = await popup;
    await expect(tab).toHaveURL(products[0].url);
    await expect(page.locator('.payment-balance')).toHaveText('¥0.00');
    credited = true;
    await tab.close();
    await expect(page.locator('.payment-balance')).toHaveText('¥5.00');
    await expect(page.locator('#orders')).toContainText(order.id);
    await expect(panel.getByRole('status')).toContainText('已到账');
    fs.mkdirSync(output, { recursive: true });
    await panel.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await panel.screenshot({ path: path.join(output, `afdian-${width}.png`) });
    await panel.getByRole('button', { name: '我已付款，恢复订单' }).click();
    await expect(panel.getByRole('status')).toContainText('没有新增');
    await panel.locator('summary').click();
    await panel.locator('input').fill(order.id);
    await panel.getByRole('button', { name: '核对订单', exact: true }).click();
    await expect.poll(() => restored).toEqual([{}, { orderId: order.id }]);
    await expect(panel.getByRole('status')).toContainText('没有新增');
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    expect(await panel.evaluate(node => node.scrollWidth > node.clientWidth + 1)).toBe(false);
    expect(errors).toEqual([]);
  });
}
