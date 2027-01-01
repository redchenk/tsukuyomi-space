// Conservative manual-review aid for text on artwork. axe-core correctly
// leaves many composited surfaces unresolved. Sample the actual background
// over each text rectangle with the text and its shadow temporarily removed.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { target, createContext } = require('./preview.cjs');

const output = path.resolve(process.argv[2] || '.codex_tmp/contrast.json');
const language = process.env.PERF_LANG || 'zh';
if (!['zh', 'en', 'ja'].includes(language)) throw new Error('Unsupported interface language');
const views = [
    [320, 640], [375, 667], [390, 844], [430, 932], [768, 1024],
    [1024, 768], [1280, 800], [1440, 900], [1920, 1080]
];
const surfaces = {
    '/': ['.access-brand', '.access-nav a', '.access-kicker', '.access-title', '.access-subtitle',
        '.access-enter', '.access-room', '.access-skip', '.access-beian'],
    '/hub': ['.hero-eyebrow', '.home-hero h1', '.hero-description',
        '.hero-suggestions button', '.hero-footnote']
};

async function inspect({ png, selectors }) {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    const luminance = channels => {
        const linear = channels.map(value => value / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const result = [];
    for (const selector of selectors) {
        for (const root of document.querySelectorAll(selector)) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
                const node = walker.currentNode;
                if (!node.textContent.trim() || node.parentElement.closest('.sr-only,[aria-hidden="true"],svg')) continue;
                const style = getComputedStyle(node.parentElement);
                if (style.visibility !== 'visible') continue;
                // At narrow widths the brand keeps a clipped, accessible label.
                // Its text range can extend far outside the visible logo.
                const box = node.parentElement.getBoundingClientRect();
                if (box.width <= 1 && box.height <= 1 && style.clipPath !== 'none') continue;
                let opacity = 1;
                for (let element = node.parentElement; element; element = element.parentElement) {
                    opacity *= Number(getComputedStyle(element).opacity);
                }
                if (opacity < 0.01) continue;
                ctx.clearRect(0, 0, 1, 1);
                ctx.fillStyle = style.color;
                ctx.fillRect(0, 0, 1, 1);
                const ink = ctx.getImageData(0, 0, 1, 1).data;
                const alpha = ink[3] / 255 * opacity;
                const size = parseFloat(style.fontSize);
                const threshold = size >= 24 || (size >= 18.667 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
                const range = document.createRange();
                range.selectNodeContents(node);
                let low = 21, count = 0, below = 0;
                for (const rect of range.getClientRects()) {
                    const left = Math.max(0, Math.ceil(rect.left) + 1);
                    const top = Math.max(0, Math.ceil(rect.top) + 1);
                    for (let y = top; y < Math.min(image.height, rect.bottom - 1); y++) {
                        for (let x = left; x < Math.min(image.width, rect.right - 1); x++) {
                            const offset = (y * image.width + x) * 4;
                            const background = [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
                            const fore = luminance(background.map((v, index) => ink[index] * alpha + v * (1 - alpha)));
                            const back = luminance(background);
                            const ratio = (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
                            if (ratio < threshold) below++;
                            count++;
                            low = Math.min(low, ratio);
                        }
                    }
                }
                if (count) result.push({ selector, threshold, count, below, min: Number(low.toFixed(3)) });
            }
        }
    }
    return result;
}

async function run(browser, route, width, height, theme, season) {
    const context = await createContext(browser, width < 900 ? 'mobile' : 'desktop', {
        viewport: { width, height }, reducedMotion: 'reduce'
    });
    try {
        const page = await context.newPage();
        await page.addInitScript(({ theme, season, language }) => {
            localStorage.setItem('lang', language);
            localStorage.setItem('tsukuyomi_theme', theme);
            localStorage.setItem('tsukuyomi_season_theme_v1', JSON.stringify({ mode: season }));
        }, { theme, season, language });
        const response = await page.goto(target.origin + route, { waitUntil: 'domcontentloaded' });
        if (!response.ok()) throw new Error('Unavailable ' + route);
        await page.locator('#boot-splash').waitFor({ state: 'detached', timeout: 10000 });
        const art = page.locator(route === '/' ? '.access-poster' : '.home-hero-art').first();
        await art.waitFor({ state: 'attached', timeout: 10000 });
        await art.evaluate(async img => {
            await img.decode();
            await document.fonts.ready;
        });
        const actual = await page.evaluate(() => {
            const root = document.documentElement;
            return [root.lang.split('-')[0], root.dataset.theme, root.dataset.season].join('/');
        });
        if (actual !== [language, theme, season].join('/')) throw new Error('Unexpected page preferences ' + actual);
        async function sample(selectors) {
            const png = await page.screenshot({
                scale: 'css', animations: 'disabled', type: 'png',
                style: ':is(' + selectors.join(',') + '), :is(' + selectors.join(',') +
                    ') * { -webkit-text-fill-color: transparent !important; text-shadow:none !important }'
            });
            return page.evaluate(inspect, { png: png.toString('base64'), selectors });
        }
        const labels = await sample(surfaces[route]);
        if (route === '/hub') {
            await page.locator('.fushi-pull').click();
            await page.locator('.island-grid').waitFor({ state: 'visible' });
            labels.push(...await sample(['.island-main a', '.header-account', '.island-grid a', '.island-more-trigger']));
        }
        if (!labels.length) throw new Error('No text to inspect');
        return { route, width, height, theme, season, language, labels };
    } finally {
        await context.close();
    }
}

async function main() {
    const browser = await chromium.launch();
    const report = { chromium: browser.version(), samples: [] };
    try {
        for (const route of Object.keys(surfaces)) {
            for (const [width, height] of views) {
                for (const season of route === '/' ? ['spring'] : ['spring', 'summer', 'autumn', 'winter']) {
                    for (const theme of ['light', 'dark']) {
                        const sample = await run(browser, route, width, height, theme, season);
                        report.samples.push(sample);
                        const flags = sample.labels.filter(label => label.below);
                        console.log(route, width, theme, season, sample.labels.length, flags.map(x => x.selector + ':' + x.min).join(' '));
                    }
                }
            }
        }
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    } finally {
        await browser.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
