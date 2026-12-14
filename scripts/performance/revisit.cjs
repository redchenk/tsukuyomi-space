// Normal browser cache, isolated per pair. A new tab exercises a full document
// navigation, without a history restore, explicit reload or shared JS state.
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { target, contextOptions, routes, sizes } = require('./preview.cjs');
const { observe } = require('./browser.cjs');

const output = path.resolve(process.argv[2] || '.codex_tmp/revisit.json');
const runs = Number(process.env.PERF_RUNS || 3);
const windowMs = 2500;
const pages = ['/hub', '/stage', '/gallery', '/articles/3', '/wiki', '/room/settings', '/room'];

function transfer() {
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource').filter(r => r.name.startsWith(location.origin + '/'));
    return {
        ready: window.lab.ready,
        bytes: resources.reduce((sum, r) => sum + r.transferSize, nav.transferSize),
        cached: resources.filter(r => r.transferSize === 0 && r.decodedBodySize > 0).length,
        resources: resources.length
    };
}

async function visit(context, route) {
    const page = await context.newPage();
    try {
        const problems = [];
        page.on('pageerror', err => problems.push(err.message));
        page.on('response', res => {
            if (!res.url().startsWith(target.origin + '/')) return;
            if (res.status() === 429 || res.status() >= 500) problems.push(String(res.status()));
        });
        await page.addInitScript(observe, routes[route]);
        const result = await page.goto(target.origin + route, { waitUntil: 'domcontentloaded' });
        if (!result.ok()) throw new Error(route + ' unavailable');
        await page.waitForFunction(() => window.lab.ready, undefined, { timeout: 15000 });
        await delay(Math.max(150, windowMs - await page.evaluate(() => performance.now())));
        const sample = await page.evaluate(transfer);
        if (problems.length) throw new Error(route + ' ' + problems.join(', '));
        return sample;
    } finally {
        await page.close();
    }
}

async function main() {
    if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error('Use 1–20 pairs');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    // Playwright request routing turns off the browser cache. Reject outbound
    // HTTP and CONNECT locally instead. This server never forwards a request.
    const sink = http.createServer((req, res) => res.writeHead(403).end());
    sink.on('connect', (req, socket) => socket.destroy());
    sink.listen(0, '127.0.0.1');
    await once(sink, 'listening');
    let browser;
    try {
        browser = await chromium.launch({
            proxy: { server: 'http://127.0.0.1:' + sink.address().port, bypass: '127.0.0.1' }
        });
        const report = {
            chromium: browser.version(), node: process.version, viewport: sizes.mobile,
            pages, runs, windowMs, samples: []
        };
        for (let run = 1; run <= runs; run++) {
            for (const route of pages) {
                const context = await browser.newContext(contextOptions('mobile'));
                try {
                    const first = await visit(context, route);
                    const repeat = await visit(context, route);
                    if (!repeat.cached) throw new Error('No cached resources during follow-up visit to ' + route);
                    report.samples.push({ run, route, first, repeat });
                    console.log(run, route, first.bytes, repeat.bytes, 'cached', repeat.cached);
                    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
                } finally {
                    await context.close();
                }
            }
        }
    } finally {
        await browser?.close();
        sink.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
