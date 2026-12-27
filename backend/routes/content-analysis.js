'use strict';

const router = require('express').Router();
const managementRouter = require('express').Router();
const { createRateLimiter } = require('../middleware/security');
const { setNoStore } = require('../services/public-cache');
const analysis = require('../services/content-analysis');

router.use((_req, res, next) => { setNoStore(res); next(); });

function send(read) {
    return (req, res) => {
        try {
            const data = read(req);
            if (!data) return res.status(404).json({ success: false, message: '暂无公开分析' });
            return res.json({ success: true, data });
        } catch {
            return res.status(503).json({ success: false, message: '分类服务暂时不可用' });
        }
    };
}
router.get('/status', send(analysis.status));
router.get('/topics/:kind', send(req => ['plaza', 'gallery'].includes(req.params.kind)
    ? require('../services/content-topics').facets(req.params.kind) : null));
router.get('/items/plaza/:id', send(req => require('../services/content-topics').post(req.params.id)));
router.get('/items/:kind/:id', send(req => analysis.item(req.params.kind, req.params.id)));
// Mounted only below the existing authenticated admin and moderation gates.
managementRouter.get('/overview', send(analysis.overview));
managementRouter.post('/retry', createRateLimiter({
    keyPrefix: 'content-ai-retry', windowMs: 60000, max: 3, keyGenerator: req => req.user.id
}), send(() => ({ count: analysis.retryFailed() })));

module.exports = { router, managementRouter };
