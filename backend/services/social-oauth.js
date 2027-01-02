const crypto = require('node:crypto');
const config = require('../config');
const { fetchSocialOAuthUrl } = require('./oauth-transport');
const { isEmail, publicEmail } = require('../validators');
const { names, isEnabled, redirectUris } = require('./oauth-clients');

// Only these HTTPS endpoints receive a code, client credentials or bearer token.
// Read identity directly from each provider. Never trust browser-supplied claims.
const definitions = {
    microsoft: {
        authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        user: 'https://graph.microsoft.com/oidc/userinfo',
        scope: 'openid profile', secretInBody: true,
        profile(user) {
            if (typeof user.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(user.sub)) return;
            return { id: user.sub, nickname: user.name };
        }
    },
    linuxdo: {
        authorize: 'https://connect.linux.do/oauth2/authorize',
        token: 'https://connect.linux.do/oauth2/token',
        user: 'https://connect.linux.do/api/user',
        profile(user) {
            const id = user.id;
            if (user.active === false || (typeof id !== 'string' && !Number.isSafeInteger(id))
                || !/^[1-9]\d{0,19}$/.test(id)) return;
            let avatar = '';
            if (typeof user.avatar_template === 'string') {
                try {
                    const url = new URL(user.avatar_template.replace('{size}', '120'), 'https://linux.do');
                    if (url.protocol === 'https:' && /(^|\.)linux\.do$/.test(url.hostname)
                        && !url.username && !url.password && !url.port) avatar = url.href;
                } catch (_) { /* Avatar is optional. */ }
            }
            return { id: String(id), nickname: user.name || user.username, avatar };
        }
    },
    cloudflare: {
        authorize: 'https://dash.cloudflare.com/oauth2/auth',
        token: 'https://dash.cloudflare.com/oauth2/token',
        user: 'https://api.cloudflare.com/client/v4/user',
        scope: 'user-details.read',
        profile({ success, result }) {
            if (success !== true || result?.suspended || typeof result?.id !== 'string'
                || !/^[a-f0-9]{32}$/i.test(result.id)) return;
            return { id: result.id, nickname: [result.first_name, result.last_name].filter(Boolean).join(' ') };
        }
    },
    discord: {
        authorize: 'https://discord.com/oauth2/authorize',
        token: 'https://discord.com/api/oauth2/token',
        user: 'https://discord.com/api/v10/users/@me',
        scope: 'identify email',
        profile(user) {
            // Discord snowflakes exceed JavaScript's safe integer range.
            if (user.bot || user.system || typeof user.id !== 'string' || !/^[1-9]\d{0,19}$/.test(user.id)) return;
            const avatar = /^(a_)?[a-f0-9]{32}$/.test(user.avatar)
                ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : '';
            const email = user.verified === true && typeof user.email === 'string' && isEmail(user.email)
                ? publicEmail(user.email) : '';
            return { id: user.id, nickname: user.global_name || user.username, avatar, email };
        }
    }
};

async function request(url, { headers, ...options } = {}, transport = fetch) {
    const response = await transport(url, {
        ...options, headers: { Accept: 'application/json', ...headers },
        redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('OAuth service unavailable');
    const data = await response.json();
    if (!data || data.error) throw new Error('OAuth authorization failed');
    return data;
}

function createClient(provider, definition) {
    const transport = ['discord', 'linuxdo'].includes(provider) ? fetchSocialOAuthUrl : undefined;

    function settings(redirectUri) {
        if (!isEnabled(provider) || !redirectUris(provider).includes(redirectUri)) throw new Error('Invalid OAuth configuration');
        return config.oauth[provider];
    }

    function authorizationUrl({ state, codeVerifier, redirectUri }) {
        const { clientId } = settings(redirectUri);
        const params = new URLSearchParams({
            client_id: clientId, redirect_uri: redirectUri, response_type: 'code', state,
            code_challenge: crypto.createHash('sha256').update(codeVerifier).digest('base64url'),
            code_challenge_method: 'S256'
        });
        if (definition.scope) params.set('scope', definition.scope);
        if (provider === 'microsoft') params.set('prompt', 'select_account');
        return `${definition.authorize}?${params}`;
    }

    async function getProfileFromCode(code, codeVerifier, redirectUri) {
        const { clientId, clientSecret } = settings(redirectUri);
        const form = new URLSearchParams({
            grant_type: 'authorization_code', redirect_uri: redirectUri, code, code_verifier: codeVerifier
        });
        const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
        if (definition.secretInBody) {
            form.set('client_id', clientId);
            form.set('client_secret', clientSecret);
        } else {
            headers.Authorization = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
        }
        const token = await request(definition.token, { method: 'POST', headers, body: form.toString() }, transport);
        if (typeof token.access_token !== 'string' || !token.access_token.trim()
            || String(token.token_type).toLowerCase() !== 'bearer') throw new Error('Invalid OAuth token');
        const user = await request(definition.user, { headers: { Authorization: `Bearer ${token.access_token}` } }, transport);
        const profile = definition.profile(user);
        if (!profile) throw new Error('Invalid OAuth identity');
        // Never retain upstream bearer tokens, API keys, memberships or raw profiles.
        return {
            provider, providerUserId: profile.id,
            nickname: String(profile.nickname || '').trim().slice(0, 64) || `${names[provider]} 用户`,
            email: profile.email || '', avatar: profile.avatar || ''
        };
    }
    return { authorizationUrl, getProfileFromCode };
}

module.exports = Object.fromEntries(Object.entries(definitions).map(([id, definition]) => [id, createClient(id, definition)]));
