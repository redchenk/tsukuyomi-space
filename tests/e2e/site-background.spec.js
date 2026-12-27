const { test, expect } = require('../e2e-fixtures.cjs');
const background = page => page.locator('.site-background-shell').evaluate(el => {
  const s = getComputedStyle(el, '::before');
  return { content:s.content, image:s.backgroundImage, canvas:getComputedStyle(el).backgroundColor };
});
for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`the editorial canvas avoids a second scenic background while scrolling at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport); await page.goto('/hub');
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-season', 'spring');
    const before = await background(page);
    expect(before.content).toBe('none');
    expect(before.canvas).not.toBe('rgba(0, 0, 0, 0)');
    await page.mouse.move(viewport.width / 2, viewport.height / 2); await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    expect(await background(page)).toEqual(before);
    expect(await page.locator('.site-header').evaluate(el => el.getBoundingClientRect().top)).toBe(0);
  });
}
test('authentication keeps its own art and Access and Room stay immersive', async ({ page }) => {
  for (const path of ['/login', '/register', '/stage', '/wiki', '/room/settings']) {
    await page.goto(path); await expect(page.locator('.site-background-shell')).toBeVisible();
    if (!['/login','/register'].includes(path)) expect((await background(page)).content).toBe('none');
    else await expect(page.locator('.auth-visual')).toHaveAttribute('data-person', /.+/);
  }
  await page.goto('/'); await expect(page.locator('.site-background-shell')).toHaveCount(0);
  await expect(page.locator('.access-poster')).toBeVisible();
  await page.locator('.access-enter').click(); await expect(page).toHaveURL(/\/hub$/);
  await page.goto('/room'); await expect(page.locator('.room-shell')).toBeVisible();
  await expect(page.locator('.site-background-shell')).toHaveCount(0);
  await page.goto('/hub'); expect((await background(page)).content).toBe('none');
});
