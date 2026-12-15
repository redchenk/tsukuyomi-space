// Isolated local lab. No real sessions or upstream analytic/media requests.
const { randomBytes } = require('node:crypto');

const target = new URL(process.env.PERF_URL || 'http://127.0.0.1:4173');
if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || target.username || target.password) {
    throw new Error('Use a local HTTP preview on 127.0.0.1');
}
const routes = {
    '/': '.access-enter',
    '/hub': '.home-hero-art',
    '/stage': '.journal-title',
    '/gallery': '.gallery-workspace[aria-busy="false"]',
    '/plaza': '.plaza-page',
    '/wiki': '.wiki-page',
    '/articles/3': '.article-content',
    '/login': '#loginAccount',
    '/register': '.auth-page-register input',
    '/room/settings': '.settings-main',
    '/chatroom': '.moon-chat',
    '/payments': '.payments-page',
    '/download': '.download-page',
    '/game': '.game-center-page',
    '/room': '.room-conversation-surface'
};
const sizes = {
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 }
};
function contextOptions(device, options = {}) {
    const mobile = device === 'mobile';
    return {
        viewport: sizes[device], isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
        // Match the repository's e2e fixture. Independent test identity per context.
        extraHTTPHeaders: { 'X-Real-IP': '2001:db8:' + randomBytes(2).toString('hex') + ':' + randomBytes(2).toString('hex') + '::1' },
        locale: 'zh-CN', timezoneId: 'Asia/Shanghai', reducedMotion: 'no-preference', serviceWorkers: 'block', ...options
    };
}
async function createContext(browser, device, options = {}) {
    const context = await browser.newContext(contextOptions(device, options));
    // Routing disables the browser HTTP cache. This is intentional for cold visits.
    await context.route('**/*', handler => {
        const url = new URL(handler.request().url());
        return url.origin === target.origin || ['blob:', 'data:'].includes(url.protocol)
            ? handler.continue() : handler.abort('blockedbyclient');
    });
    return context;
}
module.exports = { target, routes, sizes, createContext, contextOptions };
