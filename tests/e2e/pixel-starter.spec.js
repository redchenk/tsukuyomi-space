const { test, expect } = require('../e2e-fixtures.cjs');

test('the moon house starter leaves no draft and never overwrites a deliberately blank canvas', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 930 });
    await page.addInitScript(() => localStorage.setItem('lang', 'zh'));
    const key = 'tsukuyomi-pixel-draft-v2:guest';
    const read = () => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key);
    await page.goto('/pixel');
    const title = page.locator('.ps-doc-tab .ps-doc-name');
    await expect(title).toHaveText('月光小屋');
    await page.reload();
    await expect(title).toHaveText('月光小屋');
    expect(await read()).toBeNull();
    await page.locator('.ps-bar').getByRole('button', { name: '新建', exact: true }).click();
    await page.getByRole('dialog', { name: '新建画布' }).getByRole('button', { name: '创建' }).click();
    await expect(title).not.toHaveText('月光小屋');
    await expect.poll(async () => (await read())?.snapshot.pixels.every(value => value === -1)).toBe(true);
    await page.reload();
    await expect(page.locator('.ps-doc-tab')).toBeVisible();
    await expect(title).not.toHaveText('月光小屋');
    await expect(page.locator('.ps-history button').first()).toBeDisabled();
});
