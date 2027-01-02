const { defineConfig, devices } = require('@playwright/test');

// Keep the mobile baseline in one place. WebKit additionally exercises
// provider integrations and the navigation/keyboard behavior specific to iOS.
const mobile = [
    /(?:site-theme|restricted-browser|ui-primitives|like-burst|notification-badge|account-suite|friend-directory|community-chat|vendor-browser-compat)\.spec\.js/,
    /(?:room-mobile-(?:keyboard|scene)|room-deepseek|room-dialogue-architecture|room-affection|room-entry|room-feedback|room-scenery)\.spec\.js/,
    /(?:terminal-site-messages|terminal-official-(?:usage|services)|drift-keyboard|drift-themes|drift-daily|drift-send-film|mobile-jingyue|scroll-motion)\.spec\.js/,
    /(?:auth-verification|access-transition|hub-feedback|stage-pagination|article-loading|site-knowledge|article-sharing|pixel-mobile-canvas)\.spec\.js/,
    /(?:game-center|kaguya-ride|upload-ui|attachment-library|attachment-upload)\.spec\.js/
];

module.exports = defineConfig({
    testDir: './tests/e2e',
    // Shared CI runners need time for browser setup and multi-page journeys.
    // Individual UI assertions keep their independent 8-second deadline.
    timeout: (process.env.CI ? 90 : 30) * 1000,
    expect: { timeout: 8 * 1000 },
    // Preserve the first failure trace, then retry once in a fresh worker on
    // shared CI runners. Persistent failures still block deployment.
    retries: process.env.CI ? 1 : 0,
    fullyParallel: false,
    reporter: [['list']],
    use: {
        baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:4174',
        trace: 'on-first-retry'
    },
    projects: [
        {
            name: 'webkit-iphone11',
            testMatch: /(?:room-memory-414|official-tts|room-official-images)\.spec\.js/,
            use: { ...devices['iPhone 11'] }
        },
        {
            name: 'chromium',
            // PW_CHANNEL lets local runs borrow a system browser (e.g. msedge)
            // when the Playwright browser download is unavailable; CI leaves it unset.
            use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined, launchOptions: process.env.PW_EXECUTABLE_PATH ? { executablePath: process.env.PW_EXECUTABLE_PATH } : undefined }
        },
        {
            name: 'chromium-mobile',
            testMatch: mobile,
            use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL || undefined, launchOptions: process.env.PW_EXECUTABLE_PATH ? { executablePath: process.env.PW_EXECUTABLE_PATH } : undefined }
        },
        {
            name: 'webkit-mobile',
            testMatch: [
                ...mobile,
                /(?:design-system|growth-report|github-oauth|google-oauth|social-oauth|qq-binding|partner-oauth|route-return|access-i18n|gallery-liked-feedback|gallery-comments|plaza-cards)\.spec\.js/,
                /(?:room-oneclick-tts|room-gpt-sovits-remote|room-season-scene|room-settings-(?:redesign|hub)|room-model-catalog|room-model-runtime)\.spec\.js/,
                /(?:room-reading-recording|room-images-article-replies|article-jump|unified-navigation|directed-replies)\.spec\.js/,
                /(?:content-translation-drafts|user-nickname|search-password-forms|netease-music)\.spec\.js/
            ],
            use: { ...devices['iPhone 13'] }
        }
    ],
    webServer: process.env.E2E_BASE_URL ? undefined : {
        command: 'node tests/e2e-server.cjs',
        url: 'http://127.0.0.1:4174/api/health',
        reuseExistingServer: false,
        timeout: 30 * 1000
    }
});
