const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

for (const [width, account] of [[1280, 'nickname-own-desktop'], [390, 'nickname-own-mobile']]) {
    test(`users can change nicknames without changing login or profile links at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto('/login');
        await expect(page.locator('#boot-splash')).toHaveCount(0);
        await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
        await page.locator('#loginAccount').fill(account);
        await page.locator('#loginPassword').fill('mem0-test-password');
        await page.getByRole('button', { name: '登录', exact: true }).click();
        await expect(page).toHaveURL(/\/hub$/);
        await chooseNavigation(page, '.header-account');
        await page.locator('#site-navigation').getByRole('link', { name: '用户中心', exact: true }).click();
        await expect(page).toHaveURL(/\/user-center$/);
        await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
        await expect(page.locator('#ucNickname')).toBeEnabled();
        await page.locator('.uc-account-information summary').click();
        const accountInfo = page.locator('.uc-account-information');
        await expect(accountInfo.locator('dd').nth(0)).toContainText(account);
        await expect(accountInfo.locator('dd').nth(1)).toHaveText(account);
        await expect(accountInfo.locator('input')).toHaveCount(0);

        const nickname = `🌙 月下旅人 ${width}`;
        await page.locator('#ucNickname').fill(`  ${nickname}  `);
        await page.getByRole('button', { name: '保存资料', exact: true }).click();
        await expect(page.locator('.uc-username')).toHaveText(nickname);
        await expect(page.locator('#ucNickname')).toHaveValue(nickname);
        const session = await (await page.request.get('/api/auth/me')).json();
        expect(session.data.username).toBe(account);
        expect(session.data.id).toBe(account);
        expect(session.data.nickname).toBe(nickname);
        await page.reload();
        await expect(page.locator('#ucNickname')).toHaveValue(nickname);
        await page.locator('.uc-account-information summary').click();
        await expect(accountInfo.locator('dd').nth(0)).toContainText(account);

        await chooseNavigation(page, '.header-account');
        await expect(page.locator('#site-navigation .ts-sheet-head h2')).toHaveText(nickname);
        await page.goto(`/users/${account}`);
        await expect(page.locator('h1')).toHaveText(nickname);
        await expect(page).toHaveURL(new RegExp(`/users/${account}$`));
        expect(errors).toEqual([]);
    });
}
