const express = require('express');
const cors = require('cors');
const config = require('./config');
const { initDatabase } = require('./db/migrations/init');
const { securityHeaders, createRateLimiter, isAllowedOrigin, requireTrustedWrite } = require('./middleware/security');
const { serveStaticFiles } = require('./middleware/static');
const { errorHandler } = require('./middleware/error');
const { registerRateLimits, registerBodyParsers } = require('./middleware/api-policies');
const { forwardAsyncErrors } = require('./middleware/async-errors');

const healthRoutes = require('./routes/health');
const authRoutes = require('./routes/auth');
const articleRoutes = require('./routes/articles');
const messageRoutes = require('./routes/messages');
const statsRoutes = require('./routes/stats');
const chatRoutes = require('./routes/chat');
const ttsRoutes = require('./routes/tts');
const assetRoutes = require('./routes/assets');
const roomRoutes = require('./routes/room');
const growthRoutes = require('./routes/growth');
const mcpRoutes = require('./routes/mcp');
const pixelArtRoutes = require('./routes/pixel-art');
const hubPreviewRoutes = require('./routes/hub-preview');
const friendLinkRoutes = require('./routes/friend-links');
const friendLinkPreviewRoutes = require('./routes/friend-link-previews');
const siteFeedRoutes = require('./routes/site-feed');
const adminRoutes = require('./routes/admin');
const moderationRoutes = require('./routes/moderation');
const mailRoutes = require('./routes/mail');
const userRoutes = require('./routes/user');
const fushiRoutes = require('./routes/fushi');

function createApp() {
    initDatabase();
    require('./services/article-engagement').backfillHistorical();
    require('./services/fushi-config').validateConfig();
    require('./services/partner-oauth').issuer();

    const app = express();
    app.disable('x-powered-by');
    if (config.trustProxy) app.set('trust proxy', 1);

    // Correlate even requests rejected by CORS, Origin, auth, rate limits or JSON parsing.
    app.use(require('./services/fushi-diagnostics').middleware);
    app.use(securityHeaders);
    app.use(require('./routes/official-wallet').router());
    app.use('/api/payments', require('./routes/payments').notifyRouter);
    app.use('/api/payments', require('./routes/afdian').webhook);
    // Isolated protocol routers own parsing, authentication, origin checks and
    // OAuth errors. Keep them outside the site's cookie/AJAX write guard/CORS.
    const partnerOAuth = require('./routes/partner-oauth').createRouters();
    app.use('/oauth', partnerOAuth.browser);
    app.use('/api/partner/oauth', partnerOAuth.api);
    app.use('/fushi/astrbot/callback', (req, res, next) => {
        res.set('Cache-Control', 'private, no-store');
        res.set('Surrogate-Control', 'no-store');
        res.set('Referrer-Policy', 'no-referrer');
        res.set('X-Robots-Tag', 'noindex, nofollow');
        next();
    });
    app.use(cors((req, resolve) => resolve(null, {
        origin: isAllowedOrigin(req.headers.origin, req),
        credentials: true
    })));
    // Reject unauthenticated MCP calls with an OAuth discovery challenge before
    // the general write guard. Authorized calls still pass the unchanged guard.
    app.use('/api/fushi/mcp', fushiRoutes.mcpAuthorization);
    app.use('/api', requireTrustedWrite);

    registerRateLimits(app);
    registerBodyParsers(app, fushiRoutes.jsonError);

    const siteFeedLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 300, keyPrefix: 'site-feed' });
    app.get(['/rss.xml', '/feed.xml'], siteFeedLimiter, siteFeedRoutes.sendRss);
    app.use(
        '/friend-link-previews',
        createRateLimiter({ windowMs: 15 * 60 * 1000, max: 600, keyPrefix: 'friend-link-preview' }),
        friendLinkPreviewRoutes
    );

    app.use('/api/chatroom', require('./routes/community-chat'));
    serveStaticFiles(app);

    const liveContentRoutes = express.Router();
    liveContentRoutes.use((req, res, next) => {
        if (['GET', 'HEAD'].includes(String(req.method || '').toUpperCase())) return next();
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    });
    liveContentRoutes.use((req, res, next) => {
        const allowedPath = /^\/(?:articles|messages|assets\/gallery|pixel-art|friend-links)(?:\/|$)/;
        if (allowedPath.test(req.path)) return next();
        return res.status(404).json({ success: false, message: 'Not found' });
    });
    liveContentRoutes.use('/articles', articleRoutes);
    liveContentRoutes.use('/messages', messageRoutes);
    liveContentRoutes.use('/assets', assetRoutes);
    liveContentRoutes.use('/pixel-art', pixelArtRoutes);
    liveContentRoutes.use('/friend-links', friendLinkRoutes);
    app.use('/api/live/:nonce', liveContentRoutes);

    app.use('/api', healthRoutes);
    app.use('/api/app', require('./routes/app-releases').createAppReleaseRouter());
    app.use('/api/auth', authRoutes);
    app.use('/api/articles', articleRoutes);
    app.use('/api/article-categories', require('./routes/article-categories').publicRouter);
    app.use('/api/messages', messageRoutes);
    app.use('/api/drift', require('./routes/drift').router);
    app.use('/api/moderation/drift', require('./routes/drift').adminRouter);
    app.use('/api/stats', statsRoutes);
    app.use('/api/chat', chatRoutes);
    app.use('/api/tts', ttsRoutes);
    app.use('/api/music', require('./routes/music').createMusicRouter());
    app.use('/api/assets', assetRoutes);
    app.use('/api/content-analysis', require('./routes/content-analysis').router);
    app.use('/api/room', roomRoutes);
    app.use('/api/growth', growthRoutes);
    app.use('/api/play-testing', require('./routes/play-testing').router);
    app.use('/api/account-deletion', require('./routes/account-deletion').router);
    app.use('/api/admin/account-deletions', require('./routes/account-deletion').adminRouter);
    app.use('/api/payments', require('./routes/payments').router);
    app.use('/api/mcp', mcpRoutes);
    app.use('/api/pixel-art', pixelArtRoutes);
    app.use('/api/hub-preview', hubPreviewRoutes);
    app.use('/api/friend-links', friendLinkRoutes);
    app.use('/api/site-feed', siteFeedRoutes.router);
    app.use('/api/knowledge', require('./routes/site-knowledge'));
    app.use('/api/admin', adminRoutes);
    app.use('/api/moderation', moderationRoutes);
    app.use('/api/mail', mailRoutes);
    app.use('/api/user', userRoutes);
    app.use('/api/fushi', fushiRoutes.apiRouter);
    app.use('/fushi/oauth', fushiRoutes.oauthRouter);
    app.use('/.well-known', fushiRoutes.metadataRouter);

    app.use(errorHandler);
    forwardAsyncErrors(app);
    return app;
}

module.exports = {
    createApp,
    isAllowedOrigin
};
