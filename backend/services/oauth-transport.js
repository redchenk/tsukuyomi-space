const { spawn } = require('node:child_process');
const { createSession, readEgressConfig } = require('./fushi-egress');
const { fetchPinnedUrl } = require('./outbound-url-security');

// Each OAuth service group has independent SSH credentials and concurrency.
// Restrict both direct and relayed requests to exact, fixed HTTPS URLs.
function identityTransport(prefix, urls) {
    let active = 0;
    return async function fetchIdentity(url, options = {}) {
        if (!urls.includes(url)) throw new Error('Invalid identity endpoint');
        const env = {};
        for (const suffix of ['MODE', 'SSH_HOST', 'SSH_PORT', 'SSH_USER', 'SSH_IDENTITY', 'SSH_KNOWN_HOSTS']) {
            env[`FUSHI_EGRESS_${suffix}`] = process.env[`${prefix}_OAUTH_EGRESS_${suffix}`];
        }
        const config = readEgressConfig(env);
        options = { ...options, redirect: 'error', signal: options.signal || AbortSignal.timeout(10000) };
        if (config.mode === 'direct') return fetch(url, options);
        if (active >= 2) throw new Error('第三方登录繁忙，请稍后重试');
        active++;
        let session;
        try {
            // Reuse the restricted SSH tunnel transport with a separate concurrency
            // budget. End-to-end TLS, certificate checks and secrets stay at the API.
            session = createSession(config, options.signal, spawn, () => { active--; });
            return await fetchPinnedUrl(url, { ...options, protocols: ['https:'], timeoutMs: 10000,
                lookup: session.lookup, agentFactory: (records, target) => session.agent(records, target) });
        } catch (error) { if (session) session.close(); else active--; throw error; }
    };
}

const fetchGoogleOAuthUrl = identityTransport('GOOGLE', [
    'https://oauth2.googleapis.com/token', 'https://www.googleapis.com/oauth2/v3/certs'
]);
const fetchSocialOAuthUrl = identityTransport('SOCIAL', [
    'https://connect.linux.do/oauth2/token', 'https://connect.linux.do/api/user',
    'https://discord.com/api/oauth2/token', 'https://discord.com/api/v10/users/@me'
]);

module.exports = { fetchGoogleOAuthUrl, fetchSocialOAuthUrl };
