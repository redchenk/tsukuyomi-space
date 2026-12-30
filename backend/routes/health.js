const express = require('express');
const { newYear2027Enabled } = require('../services/new-year-edition');
const adminRepository = require('../repositories/admin-repository');
const config = require('../config');

const serviceHealth = require('../services/public-service-health');
const router = express.Router();

function parseSettingValue(value) {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
}

router.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        message: 'Tsukuyomi Space API is running',
        timestamp: new Date().toISOString()
    });
});

router.get('/health/official', async (req, res) => {
    const result = await serviceHealth.snapshot();
    try {
        require('../db').prepare('SELECT id FROM articles LIMIT 1').get();
        result.databaseRead = true;
    } catch { result.databaseRead = false; }
    res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex').vary('Accept');
    if (req.accepts(['json','html']) === 'html') return res.type('html').send(serviceHealth.render(result));
    return res.json(result);
});

router.get('/settings', (req, res) => {
    const settings = Object.fromEntries(
        adminRepository.listSettings().map(row => [row.key, parseSettingValue(row.value)])
    );
    const publicAssetBaseUrl = settings.ossEnabled === true && settings.ossPublicBaseUrl
        ? String(settings.ossPublicBaseUrl).replace(/\/$/, '')
        : '';
    res.json({
        success: true,
        data: {
            newYear2027Enabled: newYear2027Enabled(settings.newYear2027Enabled, config),
            siteTitle: settings.siteTitle || '月读空间',
            siteAnnouncement: settings.siteAnnouncement || '',
            visitPopupEnabled: settings.visitPopupEnabled === true,
            visitPopupTitle: settings.visitPopupTitle || '欢迎来到月读空间',
            visitPopupContent: settings.visitPopupContent || '',
            beianText: settings.beianText || '',
            beianUrl: settings.beianUrl || '',
            mpsBeianText: settings.mpsBeianText || '',
            mpsBeianUrl: settings.mpsBeianUrl || '',
            mpsBeianIcon: settings.mpsBeianIcon || '',
            publicAssetBaseUrl,
            qqOAuthStartUrl: new URL('/api/auth/oauth/qq/start', config.oauth.qq.redirectUri).toString(),
            qqNativeAppId: config.oauth.qq.nativeAppId,
            googleOAuthEnabled: Boolean(config.oauth.google.clientId && config.oauth.google.clientSecret),
            googleOAuthStartUrl: new URL('/api/auth/oauth/google/start', config.oauth.google.redirectUri).toString(),
            googleOAuthStartUrls: require('../services/google-oauth').redirectUris().map(uri => {
                const url = new URL('/api/auth/oauth/google/start', uri);
                url.searchParams.set('site', new URL(uri).origin);
                return url.toString();
            }),
            githubOAuthStartUrl: new URL('/api/auth/oauth/github/start', config.oauth.github.redirectUri).toString(),
            githubOAuthStartUrls: require('../services/github-oauth').redirectUris().map(uri => {
                const url = new URL('/api/auth/oauth/github/start', uri);
                url.searchParams.set('site', new URL(uri).origin);
                return url.toString();
            }),
            visitPopupButton: settings.visitPopupButton || '我知道了'
        }
    });
});

module.exports = router;
