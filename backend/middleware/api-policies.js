const express = require('express');
const { createRateLimiter } = require('./security');
const { jsonParseError } = require('./error');
const { rejectDuplicateJsonKeys } = require('../services/json-security');
const { setPrivateNoStore } = require('../services/public-cache');

const emailOAuthProviders = require('../../shared/email-oauth-providers.json');

const AUTH_PATHS = [
    '/api/auth/login',
    '/api/auth/passkeys',
    ...['start', 'inspect', 'approve', 'consume'].map(action => `/api/auth/device/${action}`),
    '/api/auth/two-factor',
    '/api/auth/register-link',
    '/api/auth/register',
    '/api/auth/email-code',
    '/api/auth/password/reset',
    '/api/auth/oauth/afdian',
    '/api/auth/oauth/qq/start',
    '/api/auth/oauth/qq/native',
    '/api/auth/oauth/qq/create',
    '/api/auth/oauth/qq/email',
    '/api/auth/oauth/qq/bind',
    '/api/auth/oauth/qq/unlink',
    ...Object.keys(emailOAuthProviders).flatMap(provider =>
        ['start', 'email', 'unlink'].map(action => `/api/auth/oauth/${provider}/${action}`))
];

function limiter(keyPrefix, minutes, max) {
    return createRateLimiter({ keyPrefix, windowMs: minutes * 60 * 1000, max });
}

function postOnly(limit) {
    return (req, res, next) => req.method === 'POST' ? limit(req, res, next) : next();
}

// One bucket per policy, per app. Upload requests and official TTS have
// independent budgets to avoid charging a second bucket on the same request.
function registerRateLimits(app) {
    app.use('/api/', limiter('api', 15, 600));
    app.use('/api', (req, res, next) => {
        setPrivateNoStore(res, { vary: 'Origin, Cookie, Authorization' });
        next();
    });
    app.use(AUTH_PATHS, limiter('auth', 15, 60));
    app.use('/api/auth/email-code', limiter('email-code', 15, 10));
    app.use('/api/admin/login', limiter('admin-login', 15, 20));
    const assets = limiter('assets', 10, 80);
    const uploads = limiter('asset-chunks', 10, 600);
    app.use('/api/assets', (req, res, next) => (req.path === '/uploads' || req.path.startsWith('/uploads/'))
        ? uploads(req, res, next) : assets(req, res, next));
    app.use('/api/chat', limiter('chat', 10, 60));
    const tts = limiter('tts', 10, 60);
    app.use('/api/tts', (req, res, next) => req.path.startsWith('/official/') ? next() : tts(req, res, next));
    app.use('/api/tts/official', limiter('official-tts', 10, 400));
    app.use('/api/mcp', limiter('mcp', 10, 12));
    app.use('/api/knowledge', limiter('site-knowledge', 1, 30));
    app.use('/api/room/shares', limiter('room-shares', 15, 40));
    app.use('/api/room/models', limiter('room-models', 10, 24));
    app.use('/api/growth', limiter('growth', 15, 120));
    app.use('/api/mail', limiter('mail', 15, 180));
    app.use('/api/messages', postOnly(limiter('message-ip', 10, 30)));
    app.use('/api/friend-links', postOnly(limiter('friend-link-ip', 60, 12)));
}

function strictJson(limit) {
    return express.json({ limit, verify: rejectDuplicateJsonKeys });
}

function registerBodyParsers(app, fushiJsonError) {
    // Express reads a body once. Register narrow scopes before media-aware
    // parents and keep protocol-specific errors ahead of the general handler.
    app.use(['/api/knowledge', '/api/moderation/drift', '/api/play-testing', '/api/room/models'], strictJson('4kb'));
    app.use(['/api/payments', '/api/music', '/api/tts/official'], strictJson('8kb'));
    app.use(['/api/chatroom', '/api/drift', '/api/messages', '/api/friend-links', '/api/assets/uploads'], strictJson('16kb'));
    app.use(['/api/admin/payments', '/api/admin/official-services'], strictJson('32kb'));
    app.use('/api/messages', express.urlencoded({ limit: '16kb', extended: true }));
    app.use('/api/fushi', strictJson('16kb'), fushiJsonError);
    app.use('/fushi/oauth', strictJson('4kb'), express.urlencoded({ limit: '4kb', extended: false }));
    app.use('/api/mail', strictJson('128kb'));
    app.use('/api/room/memory/import', strictJson('1mb'));
    app.use('/api/assets', strictJson('28mb'));
    app.use('/api/mcp', strictJson('6mb'));
    app.use('/api/chat/deepseek', strictJson('12mb'), require('../routes/deepseek'));
    app.use(['/api/chat', '/api/room/diary', '/api/user/avatar'], strictJson('8mb'));
    app.use(['/api/tts', '/api/articles'], strictJson('12mb'));
    app.use(strictJson(process.env.REQUEST_BODY_LIMIT || '1mb'));
    app.use(express.urlencoded({ limit: '128kb', extended: true }));
    app.use(jsonParseError);
}

module.exports = { registerRateLimits, registerBodyParsers };
