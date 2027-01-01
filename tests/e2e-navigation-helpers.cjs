// Enter through the same top edge on desktop and mobile.
async function chooseNavigation(page, selector) {
  await page.locator('.fushi-pull').click();
  await page.locator('#site-navigation').locator(selector).click();
}

async function toggleSiteTheme(page) {
  await chooseNavigation(page, '.header-theme');
  await page.keyboard.press('Escape');
  await page.locator('#site-navigation').waitFor({ state: 'hidden' });
}

module.exports = { chooseNavigation, toggleSiteTheme };
