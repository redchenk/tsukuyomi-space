// Click-to-visible and Room readiness in a local lab. These tasks are not field INP.
const { chromium } = require('@playwright/test');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const { target, sizes, createContext } = require('./preview.cjs');
const { configureRoomFixture } = require('../../tests/e2e-room-helpers.cjs');

const output = path.resolve(process.argv[2] || '.codex_tmp/interaction.json');
const runs = Number(process.env.PERF_RUNS || 5);
const dwellMs = Number(process.env.PERF_DWELL_MS || 0);
if (!Number.isInteger(dwellMs) || dwellMs < 0 || dwellMs > 10000) throw new Error('Use 0–10000ms of dwell');
const tasks = {
    search: ['/hub', '.header-search', '#site-search input[type="search"]'],
    read: ['/hub', '.island-main a[href="/stage"]', '.stage-page .journal-title'],
    settings: ['/room/settings', '.settings-category-card[aria-label="聊天模型"]', '#room-llm-settings']
};
if (!dwellMs) {
    tasks.room = ['/room'];
    if (process.env.PERF_DIRECT_ENTRY === '1') tasks.direct = ['/room'];
}

function observeRoom() {
    const room = window.roomSample = {};
    window.addEventListener('tsukuyomi:live2d-ready', () => { room.renderer = performance.now(); }, { once: true });
    window.addEventListener('tsukuyomi:live2d-error', () => { room.failed = true; }, { once: true });
    const frame = () => {
        const input = document.querySelector('#chatInput');
        if (input && !input.disabled && !input.closest('[inert]') && input.getClientRects().length &&
            !document.querySelector('#boot-splash, .room-entry-splash, .room-setup-dialog')) {
            room.input = performance.now();
        } else if (!room.failed) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
}

async function measure(browser, device, task) {
    const [url, control, goal] = tasks[task];
    const room = task === 'room' || task === 'direct';
    const context = await createContext(browser, device);
    try {
        const page = await context.newPage();
        const problems = [];
        page.on('pageerror', err => problems.push(err.message));
        page.on('response', res => {
            if (res.status() === 429 || res.status() >= 500) problems.push(res.status() + ' ' + new URL(res.url()).pathname);
        });
        if (room) {
            await configureRoomFixture(page);
            if (task === 'direct') await page.addInitScript(() => {
                localStorage.setItem('roomModelSettings', JSON.stringify({ skipIntro: true }));
            });
            await page.addInitScript(observeRoom);
        }
        const response = await page.goto(target.origin + url, { waitUntil: 'domcontentloaded' });
        if (!response.ok()) throw new Error(url + ' returned ' + response.status());
        await page.locator('#boot-splash').waitFor({ state: 'detached', timeout: 15000 });
        let result;
        if (room) {
            await page.waitForFunction(() => window.roomSample.failed || window.roomSample.input, null, { timeout: 30000 });
            result = await page.evaluate(() => window.roomSample);
            if (!result.renderer || !result.input) throw new Error('Renderer unavailable: ' + JSON.stringify(result));
            await page.locator('#chatInput').fill('本地输入验证');
            await page.locator('#sendChatBtn:enabled').waitFor({ timeout: 3000 });
        } else {
            if (task === 'search' || task === 'read') {
                const menu = page.locator('.fushi-pull');
                if (device === 'mobile') await menu.tap();
                else await menu.click();
            }
            const button = page.locator(control).first();
            await button.waitFor({ state: 'visible', timeout: 10000 });
            if (dwellMs) await delay(dwellMs);
            await page.evaluate(selector => {
                window.addEventListener('click', event => {
                    if (!event.isTrusted) return;
                    const frame = () => {
                        const destination = document.querySelector(selector);
                        if (destination?.getClientRects().length && !destination.closest('[inert]')) {
                            const elapsed = performance.now();
                            window.clickSample = { visible: elapsed - event.timeStamp, fromNavigation: elapsed };
                        } else requestAnimationFrame(frame);
                    };
                    requestAnimationFrame(frame);
                }, { capture: true, once: true });
            }, goal);
            if (device === 'mobile') await button.tap({ timeout: 5000 });
            else await button.click({ timeout: 5000 });
            await page.waitForFunction(() => !!window.clickSample, null, { timeout: 10000 });
            result = await page.evaluate(() => window.clickSample);
        }
        if (problems.length) throw new Error(problems.join(', '));
        return result;
    } finally {
        await context.close();
    }
}

async function main() {
    if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error('Use 1–20 runs');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    const browser = await chromium.launch();
    const report = { chromium: browser.version(), node: process.version, sizes, runs, dwellMs, tasks, samples: [] };
    try {
        for (let run = 1; run <= runs; run++) {
            for (const device of Object.keys(sizes)) {
                for (const task of Object.keys(tasks)) {
                    const result = await measure(browser, device, task);
                    report.samples.push({ run, device, task, ...result });
                    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
                    console.log(run, device, task, result);
                }
            }
        }
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
