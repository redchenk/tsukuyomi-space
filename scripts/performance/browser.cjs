// Cold-document lab probe. Only use a disposable local build (npm run preview:ui).
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const { target, routes, sizes, createContext } = require('./preview.cjs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const output = path.resolve(process.argv[2] || '.codex_tmp/browser.json');
const runs = Number(process.env.PERF_RUNS || 5);
const constrained = process.env.PERF_PROFILE === 'mobile4g';
const network = { latency: 80, downloadThroughput: 1_000_000, uploadThroughput: 250_000, connectionType: 'cellular4g' };
const profile = constrained ? { ...network, cpuSlowdown: 4, windowMs: 8500 } : { windowMs: 2500 };
const labRoutes = constrained ? Object.fromEntries(['/', '/hub', '/stage', '/gallery', '/articles/3', '/wiki', '/login', '/room/settings']
    .map(route => [route, routes[route]])) : routes;

async function applyMobileProfile(context, page) {
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditionsByRule', {
        offline: false, matchedNetworkConditions: [{ urlPattern: '', ...network }]
    });
    await session.send('Network.overrideNetworkState', { offline: false, ...network });
    await session.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });
}
function observe(selector) {
    performance.setResourceTimingBufferSize(1000);
    const m = window.lab = { ready: 0, lcp: null, cls: 0, longTasks: 0, blocking: 0, shifts: [] };
    let start = -Infinity, last = -Infinity, score = 0;
    for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask']) {
        if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
        new PerformanceObserver(list => {
            for (const e of list.getEntries()) {
                if (type === 'largest-contentful-paint') {
                    m.lcp = e.startTime;
                    // Preserve a small stable label without recording a URL,
                    // query parameters, user text or a complete DOM selector.
                    const path = e.url ? new URL(e.url, document.baseURI).pathname : '';
                    if (e.element?.closest('#boot-splash')) m.lcpMedia = 'splash';
                    else if (/\/sakura-moon-logo-[\w-]+\.webp$/.test(path)) m.lcpMedia = 'logo';
                    else if (path === '/assets/uploads/jingyue-0.webp') m.lcpMedia = 'cover';
                    else if (/\/yachiyo-lake-(?!banner-)[\w-]+\.webp$/.test(path)) m.lcpMedia = 'hero';
                    else m.lcpMedia = path ? 'image' : 'text';
                } else if (type === 'layout-shift' && !e.hadRecentInput) {
                    if (e.startTime - last >= 1000 || e.startTime - start >= 5000) {
                        start = e.startTime;
                        score = 0;
                    }
                    score += e.value;
                    m.shifts.push({ time: Math.round(e.startTime), value: e.value,
                        elements: e.sources.map(s => s.node?.className || s.node?.nodeName || 'removed').map(String) });
                    last = e.startTime;
                    m.cls = Math.max(m.cls, score);
                } else if (type === 'longtask') {
                    m.longTasks++;
                    m.blocking += Math.max(0, e.duration - 50);
                }
            }
        }).observe({ type, buffered: true });
    }
    function probe() {
        const hero = document.querySelector(selector);
        const present = hero?.getClientRects().length && (!hero.matches('img') || hero.naturalWidth > 0);
        if (present && !document.querySelector('#boot-splash, #app[inert]')) m.ready = performance.now();
        else requestAnimationFrame(probe);
    }
    requestAnimationFrame(probe);
}

async function sample(browser, device, route) {
    const context = await createContext(browser, device);
    try {
        const page = await context.newPage();
        if (constrained) await applyMobileProfile(context, page);
        const problems = [];
        page.on('response', res => {
            if (res.status() === 429 || res.status() >= 500) problems.push(res.status() + ' ' + new URL(res.url()).pathname);
        });
        page.on('pageerror', err => problems.push(err.message));
        await page.addInitScript(observe, routes[route]);
        const response = await page.goto(target.origin + route, { waitUntil: 'domcontentloaded' });
        if (!response.ok()) throw new Error(route + ' ' + response.status());
        await page.waitForFunction(() => window.lab.ready, undefined, { timeout: 15000 });
        // Identical observation horizon from navigation start for both versions.
        const elapsed = await page.evaluate(() => performance.now());
        await delay(Math.max(150, profile.windowMs - elapsed));
        const result = await page.evaluate(() => {
            const nav = performance.getEntriesByType('navigation')[0];
            const resources = performance.getEntriesByType('resource')
                .filter(r => r.name.startsWith(location.origin + '/'))
                .map(r => ({ name: new URL(r.name).pathname.replace(/\/live\/[^/]+/g, '/live/:id'),
                    bytes: r.encodedBodySize, decoded: r.decodedBodySize, start: Math.round(r.startTime), end: Math.round(r.responseEnd) }));
            return { ...window.lab, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, ttfb: nav.responseStart,
                html: nav.encodedBodySize, observed: performance.now(), requests: resources.length + 1,
                encoded: resources.reduce((n, r) => n + r.bytes, nav.encodedBodySize),
                js: resources.filter(r => r.name.endsWith('.js')).reduce((n, r) => n + r.bytes, 0),
                css: resources.filter(r => r.name.endsWith('.css')).reduce((n, r) => n + r.bytes, 0),
                overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), resources };
        });
        // Chromium may paint and scroll a chat thread without recording an LCP
        // candidate. Preserve a missing observation instead of recording 0 ms.
        if (!result.fcp || problems.length) throw new Error(JSON.stringify({ route, problems, fcp: result.fcp }));
        return { device, route, ...result };
    } finally {
        await context.close();
    }
}
async function main() {
    if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error('Use 1–20 runs');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    const browser = await chromium.launch();
    const report = { routes: labRoutes, profile, chromium: browser.version(), node: process.version, sizes, runs, samples: [] };
    try {
        for (let n = 1; n <= runs; n++) {
            for (const device of constrained ? ['mobile'] : Object.keys(sizes)) {
                for (const route of Object.keys(labRoutes)) {
                    const data = await sample(browser, device, route);
                    report.samples.push({ run: n, ...data });
                    fs.writeFileSync(output, JSON.stringify(report, null, 2));
                    console.log(n, device, route, 'ready', Math.round(data.ready), 'LCP', data.lcp ?? 'unavailable', 'bytes', data.encoded);
                }
            }
        }
    } finally {
        await browser.close();
    }
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });

module.exports = { observe };
