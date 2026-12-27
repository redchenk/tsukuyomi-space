const express = require('express');
const { randomUUID } = require('node:crypto');
const { optionalAuth, authenticateToken } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/security');
const discussion = require('../services/gallery-discussion');
const { setPrivateNoStore } = require('../services/public-cache');
const responseCache = require('../services/response-cache');
const { ok, fail } = require('../utils/management-response');

const galleryRouter = express.Router();
const limit = (keyPrefix, max) => createRateLimiter({
    windowMs: 10 * 60 * 1000, max, keyPrefix, keyGenerator: req => req.user.id
});
const write = limit('photo-comment', 15);
const react = limit('photo-reaction', 90);

function deliver(action, invalidate = false) {
    return (req, res) => {
        setPrivateNoStore(res);
        try {
            const data = action(req);
            if (invalidate && data.changed !== false) {
                responseCache.delPrefix('public:gallery');
                responseCache.delPrefix('public:site-feed');
            }
            ok(res, data);
        } catch (error) {
            if (error.publicMessage) {
                return res.status(error.status).json({ success: false, code: error.code, message: error.message, moderation: error.moderation });
            }
            console.error('Gallery discussion request failed', error.code || error.name);
            fail(res, 500, '暂时无法处理画廊请求，请稍后再试');
        }
    };
}

galleryRouter.get('/:id/comments', optionalAuth,
    deliver(req => discussion.list(req.params.id, req.user?.id, req.query)));
galleryRouter.post('/:id/comments', authenticateToken, write,
    deliver(req => discussion.create(req.params.id, req.user, req.body, req.body?.request_id ?? randomUUID()), true));
galleryRouter.delete('/:id/comments/:comment', authenticateToken, react,
    deliver(req => discussion.remove(req.params.id, req.params.comment, req.user), true));

for (const method of ['post', 'delete']) {
    galleryRouter[method]('/:id/comments/:comment/like', authenticateToken, react,
        deliver(req => discussion.toggleLike(req.params.id, req.params.comment, req.user, method === 'post')));
    galleryRouter[method]('/:id/bookmark', authenticateToken, react,
        deliver(req => discussion.bookmark(req.params.id, req.user, method === 'post')));
}

// Mounted only below the existing moderator role check.
function registerReview(router, pageQuery, paginated) {
    router.get('/gallery-comments', deliver(req => {
        const options = pageQuery(req, 10);
        const data = discussion.queue({ ...options, status: req.query.status });
        return paginated(data.items, options, data.total);
    }));
    router.post('/gallery-comments/:id/approve', deliver(req => discussion.approve(req.params.id, req.body), true));
    router.post('/gallery-comments/:id/delete', deliver(req =>
        discussion.remove(req.body?.asset_id, req.params.id, req.user), true));
}
module.exports = { galleryRouter, registerReview };
