const config = require('../config');
const names = require('../../shared/email-oauth-providers.json');

function redirectUris(provider) {
    const client = config.oauth[provider];
    return [...new Set([client.redirectUri, ...client.additionalRedirectUris])].filter(value => {
        try {
            const url = new URL(value);
            const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
            return (url.protocol === 'https:' || (url.protocol === 'http:' && local))
                && value === `${url.origin}/api/auth/oauth/${provider}/callback`;
        } catch (_) { return false; }
    });
}

function isEnabled(provider) {
    const client = config.oauth[provider];
    return Boolean(client.clientId && client.clientSecret && redirectUris(provider).includes(client.redirectUri));
}

const enabledCallbackOrigins = new Set(Object.keys(names).filter(isEnabled)
    .flatMap(provider => redirectUris(provider).map(uri => new URL(uri).origin)));

function publicOAuthSettings() {
    const settings = {};
    for (const provider of Object.keys(names)) {
        const enabled = isEnabled(provider);
        settings[`${provider}OAuthEnabled`] = enabled;
        // Keep existing entry metadata for clients that always show GitHub.
        if (!enabled && !['github', 'google'].includes(provider)) continue;
        const path = `/api/auth/oauth/${provider}/start`;
        const uris = redirectUris(provider);
        if (!uris.length) continue;
        settings[`${provider}OAuthStartUrl`] = new URL(path, uris[0]).href;
        settings[`${provider}OAuthStartUrls`] = uris.map(uri => {
            const url = new URL(path, uri);
            url.searchParams.set('site', url.origin);
            return url.href;
        });
    }
    return settings;
}

module.exports = { names, redirectUris, isEnabled, enabledCallbackOrigins, publicOAuthSettings };
