// Local diagnostic using the same locked browser and axe-core versions as the tests.
// Save selectors and reasons, never page HTML, cookies or fixture content.
const { chromium } = require('@playwright/test');
const { target, routes, sizes, createContext } = require('./preview.cjs');
const fs = require('node:fs');
const path = require('node:path');
const axe = require('axe-core');
const dest = path.resolve(process.argv[2] || '.codex_tmp/accessibility.json');
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function inspect(browser, device, theme, route) {
    const context = await createContext(browser, device, { reducedMotion: 'reduce' });
    try {
        const page = await context.newPage();
        await page.addInitScript(value => localStorage.setItem('tsukuyomi_theme', value), theme);
        await page.addInitScript({ content: axe.source });
        const response = await page.goto(target.origin + route, { waitUntil: 'domcontentloaded' });
        if (!response?.ok()) throw new Error('Could not open ' + route);
        await page.locator('#boot-splash').waitFor({ state: 'detached', timeout: 10000 });
        await page.locator(routes[route]).first().waitFor({ state: 'visible', timeout: 10000 });
        await page.evaluate(() => document.fonts.ready);
        const result = await page.evaluate(async tags => {
            const audit = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
            return {
                passes: audit.passes.length, incomplete: audit.incomplete.map(group => group.id),
                issues: audit.violations.map(({ id, impact, helpUrl, nodes }) => ({
                    id, impact, helpUrl, nodes: nodes.map(node => ({
                        target: node.target, reason: node.failureSummary
                    }))
                }))
            };
        }, tags);
        console.log(device, theme, route, result.issues.map(rule => rule.id + '=' + rule.nodes.length).join(' ') || 'OK');
        return { device, theme, route, ...result };
    } finally {
        await context.close();
    }
}

async function main() {
    const browser = await chromium.launch();
    const data = { axe: axe.version, chromium: browser.version(), tags, sizes, checks: [] };
    try {
        for (const theme of ['light', 'dark']) {
            for (const route of Object.keys(routes)) {
                for (const device of Object.keys(sizes)) data.checks.push(await inspect(browser, device, theme, route));
            }
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, JSON.stringify(data, null, 2) + '\n');
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
