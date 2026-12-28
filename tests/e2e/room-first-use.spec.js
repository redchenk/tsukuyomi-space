const { test, expect } = require('../e2e-fixtures.cjs');

async function fixtures(page) {
  await page.route('https://api.deepseek.com/**', route => route.request().headers().authorization === 'Bearer first-use-bad-key'
    ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"Invalid API key"}}' }) : route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(route.request().url().endsWith('/models')
      ? { data: [{ id: 'deepseek-v4-flash' }] }
      : { choices: [{ message: { content: '连接成功。' } }] })
  }));
  await page.route('http://localhost:11434/**', route => route.fulfill({ contentType: 'application/json', body: '{"models":[]}' }));
  await page.route('**/*live2d-room-neuro-live*.js', route => route.fulfill({ contentType: 'application/javascript', body: `
    window.initTsukuyomiLive2DRoom = () => {
      window.TSUKUYOMI_LIVE2D_READY = true;
      window.dispatchEvent(new CustomEvent('tsukuyomi:live2d-ready'));
    };
    window.destroyTsukuyomiLive2DRoom = () => {};
  ` }));
}

test('Live2D discovery destination supports direct loads and explains action feedback', async ({ page }) => {
  await fixtures(page);
  const response = await page.goto('/live2d');
  expect(response.status()).toBe(200);
  await expect(page.locator('.live2d-start-help')).toBeVisible();
  const model = page.locator('.live2d-stage');
  await expect(model.getByRole('button', { name: '预览日景' })).toBeVisible();
  await model.getByRole('button', { name: '预览日景' }).click();
  await expect(model.getByRole('button', { name: '预览夜景' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('tsukuyomi_room_display_v1'))).toBeNull();
  await model.getByRole('button', { name: '放大模型' }).click();
  await expect(model.getByRole('button', { name: '复位模型' })).toHaveText('108%');
  const controls = page.locator('.live2d-control-panel');
  await controls.getByText('微笑', { exact: true }).click();
  await controls.getByText('左倾', { exact: true }).click();
  await controls.locator('#studio-intensity').press('ArrowRight');
  await controls.locator('#studio-duration').press('ArrowLeft');
  await page.evaluate(() => window.addEventListener('tsukuyomi:room-act', e => { window.lastPose = e.detail; }));
  await controls.getByRole('button', { name: '试演组合' }).click();
  await expect.poll(() => page.evaluate(() => window.lastPose)).toMatchObject({
    // The actuator consumes normalized behavior actions. Legacy bodyPose is
    // deliberately cleared so the same motion cannot play a second time.
    behaviorActions: expect.arrayContaining([expect.objectContaining({ type: 'lean_left', intensity: 0.71, durationMs: 2200 })]),
    expression: 'smile', intensity: 0.71, durationMs: 2200
  });
  await page.reload();
  await expect(controls.getByText('左倾', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(controls.getByText('微笑', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(controls.locator('#studio-intensity')).toHaveValue('71');
  await expect(controls.locator('#studio-duration')).toHaveValue('2200');
  await expect(model.getByRole('button', { name: '复位模型' })).toHaveText('108%');
  await model.getByRole('button', { name: '复位模型' }).click();
  await expect(model.getByRole('button', { name: '复位模型' })).toHaveText('100%');
  await expect(page.getByRole('button', { name: '试试点头', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '试试点头', exact: true }).click();
  await expect(page.locator('.live2d-start-help')).toContainText('点头指令已发送');
  expect(await page.evaluate(() => localStorage.getItem('roomLLMSettings'))).toBeNull();
});

test('guest site setup keeps an edited provider draft in the original tab during sign-in', async ({ page }) => {
  await fixtures(page);
  await page.goto('/room/settings?setup=1');
  const next = page.getByRole('button', { name: '下一步', exact: true });
  const back = page.getByRole('button', { name: '上一步', exact: true });
  const cloud = page.getByRole('radio', { name: /云端 API/ });
  await cloud.check();
  await next.click();
  await page.locator('#settings-llm-key').fill('private-draft');
  await back.click();
  await page.getByRole('radio', { name: /站内直供/ }).check();
  await next.click();
  const login = page.locator('.settings-savebar').getByRole('link', { name: '登录账号' });
  await expect(login).toHaveAttribute('target', '_blank');
  const popup = page.waitForEvent('popup');
  await login.click();
  const tab = await popup;
  await expect(tab.locator('#loginAccount')).toBeVisible();
  expect(tab.url()).not.toContain('private-draft');
  await tab.close();
  await back.click();
  await cloud.check();
  await next.click();
  await expect(page.locator('#settings-llm-key')).toHaveValue('private-draft');
  await page.locator('.settings-page-heading').getByRole('link', { name: '返回房间' }).click();
  await expect(page.getByRole('dialog', { name: '保存修改后离开？' })).toBeVisible();
});

for (const width of [320, 1280]) {
  test(`guest site setup signs in directly and resumes model selection at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await fixtures(page);
    let dashboards = 0;
    await page.route('**/official-api/api/dashboard', route => {
      dashboards++;
      return route.fulfill({ json: {
        enabled: true, me: { account_id: 'fixture', nickname: '测试用户' }, wallet: { available_atoms: 0 },
        models: [{ id: 'site-fixture', enabled: true, max_output_tokens: 512 }]
      } });
    });
    await page.goto(width === 320 ? '/room/settings?setup=1' : '/room/settings');
    if (width !== 320) await page.locator('.settings-home-help').getByRole('button', { name: '查看配置指引' }).click();
    await page.getByRole('radio', { name: /站内直供/ }).check();
    const next = page.getByRole('button', { name: '下一步', exact: true });
    await next.click();
    const login = page.locator('.settings-savebar').getByRole('link', { name: '登录账号' });
    await expect(login).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#settings-llm-model')).toHaveCount(0);
    expect(dashboards).toBe(0);
    await login.click();
    await expect(page.locator('#loginAccount')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('redirect')).toBe('/room/settings?setup=1&service=site');
    await page.locator('#loginAccount').fill('e2e-user');
    await page.locator('#loginPassword').fill('e2e-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.locator('.settings-flow [aria-current=step]')).toContainText('填写连接信息');
    await expect(page.locator('#settings-llm-model')).toHaveValue('site-fixture');
    await expect(next).toBeEnabled();
    expect(dashboards).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('roomLLMSettings'))).toBeNull();
  });
}

for (const width of [390, 1280]) {
  test(`first-use flow preserves drafts, invalidates tests and saves at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await fixtures(page);
    await page.goto('/room/settings?setup=1');
    const guide = page.getByLabel('首次聊天配置');
    await expect(guide).toBeVisible();
    await expect(guide.locator('[aria-current="step"]')).toBeVisible();
    const panel = page.locator('.settings-guided .settings-main');
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(10);
    expect(box.width).toBeGreaterThan(Math.min(width - 64, 700));
    await expect(page.getByRole('navigation', { name: '设置分类' })).toHaveCount(0);
    await page.getByRole('radio').nth(1).check();
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
    await expect(page.getByRole('button', { name: '下一步', exact: true })).toBeDisabled();
    await page.locator('#settings-llm-key').fill('first-use-bad-key');
    await page.locator('#settings-llm-model').fill('deepseek-v4-flash');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('button', { name: '测试连接', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('连接失败');
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '上一步', exact: true }).click();
    await expect(page.locator('#settings-llm-key')).toHaveValue('first-use-bad-key');
    await page.locator('#settings-llm-key').fill('first-use-fixture-key');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await page.getByRole('button', { name: '测试连接', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('连接成功，模型已返回文本');
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.getByRole('button', { name: '保存，去说第一句话' })).toBeVisible();
    await page.getByRole('button', { name: '上一步', exact: true }).click();
    await expect(page.locator('#settings-llm-key')).toHaveValue('first-use-fixture-key');
    await page.locator('#settings-llm-model').fill('deepseek-chat');
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(page.locator('.settings-connection')).toContainText('尚未测试连接');
    expect(await page.evaluate(() => localStorage.getItem('roomLLMSettings'))).toBeNull();
    await page.screenshot({ path: info.outputPath(`first-use-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: '跳过测试并保存' }).click();
    await expect(page).toHaveURL(/\/room$/);
    await expect(page.locator('.room-entry-splash')).toHaveCount(0);
    await expect(page.locator('.room-setup-dialog')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('roomLLMSettings')).model)).toBe('deepseek-chat');
    await page.getByRole('button', { name: '第一次使用 / 发现功能' }).click();
    await expect(page.getByRole('dialog')).toContainText('接下来发送一句话');
    await expect(page.getByRole('dialog')).not.toContainText('你已完成一轮对话');
    await page.getByRole('button', { name: '去说第一句话' }).click();
    await expect(page.locator('#chatInput')).toBeFocused();
    await page.locator('#chatInput').fill('你好，八千代。');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect(page.locator('.chat-message.assistant').last()).toContainText('连接成功。');
    await expect(page.locator('.chat-message.is-streaming')).toHaveCount(0);
    if (width < 860) await page.locator('summary[aria-label="房间功能"]').click();
    await page.getByRole('button', { name: '开始使用与发现功能', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '开始使用与发现功能' })).toContainText('你已完成一轮对话');
  });

  test(`unconfigured visitors can discover features and archive rules at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await fixtures(page);
    await page.goto('/room');
    await expect(page.locator('.room-entry-splash')).toHaveCount(0);
    await page.getByRole('button', { name: '先看看能做什么' }).click();
    const dialog = page.getByRole('dialog', { name: '开始使用与发现功能' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: /辉夜快跑/ })).toHaveAttribute('href', '/game');
    await dialog.getByText('好感度为什么没有变化？', { exact: true }).click();
    await expect(dialog).toContainText('完成并保存一轮新对话 +1');
    await page.screenshot({ path: info.outputPath(`discovery-${width}.png`) });
    await dialog.getByRole('button', { name: '查看日记与当前存档' }).click();
    await expect(page.locator('.diary-affection-help')).toBeVisible();
    await page.locator('.diary-affection-help summary').click();
    await expect(page.locator('.diary-affection-help')).toContainText('还没有生成日记');
    expect(await page.evaluate(() => localStorage.getItem('roomLLMSettings'))).toBeNull();
  });
}

test('Live2D shows a still and retries the model without leaving the studio', async ({ page }) => {
  await fixtures(page);
  let unavailable = true;
  await page.route('**/*live2d-room-neuro-live*.js', route => unavailable ? route.abort() : route.fallback());
  await page.goto('/live2d');
  const stage = page.locator('.live2d-stage');
  await expect(stage.getByRole('alert')).toContainText('静态预览');
  await expect.poll(() => stage.locator('.studio-portrait').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  const play = page.getByRole('button', { name: '试演组合' });
  await expect(play).toBeDisabled();
  unavailable = false;
  await stage.getByRole('button', { name: '重试' }).click();
  await expect(play).toBeEnabled();
  await expect(stage.locator('.studio-portrait')).toHaveCount(0);
  await expect(stage.getByRole('alert')).toHaveCount(0);
});
