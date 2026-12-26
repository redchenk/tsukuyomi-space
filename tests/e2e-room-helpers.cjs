// A returning visitor with a complete, synthetic model configuration. Individual
// chat tests intercept the transport; first-use tests keep their empty storage.
async function configureRoomFixture(page) {
    await page.addInitScript(() => {
        if (!localStorage.getItem('roomLLMSettings')) {
            localStorage.setItem('roomLLMSettings', JSON.stringify({
                apiUrl: 'https://api.deepseek.com/chat/completions',
                apiKey: 'fixture-room-key', model: 'deepseek-chat', useProxy: true
            }));
        }
    });
}

// Wait for the input to become interactive. Playwright's fill() can otherwise
// set an inert textarea without dispatching the input event to Vue.
async function waitForRoom(page) {
    const { expect } = require('./e2e-fixtures.cjs');
    await expect(page.locator('.room-page')).toBeVisible();
    await expect(page.locator('#boot-splash')).toHaveCount(0);
    await expect.poll(async () => page.evaluate(() => document.querySelector('.room-entry-splash')?.dataset.phase || 'idle'),
        { timeout: 45000 }).not.toMatch(/^(loading|revealing)$/);
    const fallback = page.locator('.room-entry-splash').getByRole('button', { name: /^(先进入房间|Enter room|部屋に入る)$/ });
    if (await fallback.isVisible()) await fallback.click();
    await expect(page.locator('.room-entry-splash')).toHaveCount(0);
    await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
}

// These journeys require actual rendering. Never dismiss the slow/error
// fallback here. The product shows the slow-load control after 20 seconds.
async function waitForLive2D(page) {
    const { expect } = require('./e2e-fixtures.cjs');
    // The conversation can stay interactive while the GPU canvas is being
    // rebuilt. Check the same frame's readiness, layout and actual context.
    await expect.poll(() => page.evaluate(() => {
        const canvas = document.querySelector('#live2d-container canvas');
        if (!canvas || !window.TSUKUYOMI_LIVE2D_READY ||
            !document.querySelector('.room-page[aria-busy="false"] .room-companion-identity.is-ready')) return false;
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        return !!gl && !gl.isContextLost() && canvas.clientWidth > 0 && canvas.clientHeight > 0;
    }), { timeout: 20000, message: 'Room needs a live canvas and a rendered character' }).toBe(true);
    await expect(page.locator('#live2d-container canvas')).toBeVisible();
}

// Time-of-day tests freeze the scene clock and only exercise the canvas.
// Interactive tests also require the full reveal and an enabled shell.
async function waitForRenderedRoom(page) {
    const { expect } = require('./e2e-fixtures.cjs');
    await waitForLive2D(page);
    await expect(page.locator('.room-entry-splash, #loadingOverlay')).toHaveCount(0);
    await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');
}

// The text can be visible to the DOM while closed doors still cover it.
async function expectRoomWelcome(scene) {
    const { expect } = require('./e2e-fixtures.cjs');
    await expect(scene.locator('.moon-entry-slogan')).toHaveCSS('opacity', '1');
    const view = await scene.locator('.moon-entry-set').evaluate(stage => {
        const bounds = stage.getBoundingClientRect();
        const [left, right] = [...stage.querySelectorAll('.moon-entry-door')].map(door => door.getBoundingClientRect());
        const portrait = stage.querySelector('.moon-entry-portrait');
        return {
            doorsOpen: left.right <= bounds.left + 1 && right.left >= bounds.right - 1,
            portraitVisible: getComputedStyle(portrait).opacity === '1' && portrait.querySelector('img').naturalWidth > 0,
            dialogueVisible: getComputedStyle(stage.querySelector('.moon-entry-slogan')).opacity === '1'
        };
    });
    expect(view).toEqual({ doorsOpen: true, portraitVisible: true, dialogueVisible: true });
}

module.exports = { expectRoomWelcome, configureRoomFixture, waitForRoom, waitForLive2D, waitForRenderedRoom };
