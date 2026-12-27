const express = require('express');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const adminRepository = require('../repositories/admin-repository');
const assetRepository = require('../repositories/asset-repository');
const { readModerationSettings } = require('../services/message-moderation');
const { messageModerationView } = require('../services/message-review');
const { parsePositiveInt } = require('../validators');
const { ok, fail } = require('../utils/management-response');
const content = require('./content-management');

const router = express.Router();

router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    next();
});

function pageQuery(req, defaultLimit = 12) {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, defaultLimit), 40);
    return {
        page,
        limit,
        offset: (page - 1) * limit,
        search: String(req.query.search || '').trim().slice(0, 80)
    };
}

function paginated(items, { page, limit }, total) {
    return {
        items,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit))
        }
    };
}

router.use(authenticateToken, requireAdmin);
require('./gallery-comments').registerReview(router, pageQuery, paginated);
router.use('/notification-preferences', require('./moderation-notification-settings'));
router.use('/article-categories', require('./article-categories').managementRouter);
router.use('/content-analysis', require('./content-analysis').managementRouter);

router.get('/me', (req, res) => {
    ok(res, {
        id: req.user.id,
        username: req.user.username,
        role: req.user.role
    });
});

router.get('/summary', (req, res) => {
    try {
        ok(res, {
            articles: adminRepository.countAdminArticles(),
            messages: {
                all: adminRepository.countAdminMessages({ status: 'all' }),
                pending: adminRepository.countAdminMessages({ status: 'pending' }),
                approved: adminRepository.countAdminMessages({ status: 'approved' })
            },
            gallery: assetRepository.countGalleryAssets(),
            galleryComments: require('../services/gallery-discussion').stats(),
            attachments: assetRepository.countAssetsByOwner(req.user.id, { includeAll: true, excludeGallery: true })
        });
    } catch (error) {
        console.error('Moderation summary error:', error);
        fail(res, 500, '无法读取管理统计');
    }
});

router.get('/articles', (req, res) => {
    try {
        const options = pageQuery(req, 10);
        const status = ['published', 'draft'].includes(req.query.status) ? req.query.status : '';
        const items = adminRepository.listAdminArticles({ ...options, status });
        const total = adminRepository.countAdminArticles({ search: options.search, status });
        ok(res, paginated(items, options, total));
    } catch (error) {
        console.error('Moderation article list error:', error);
        fail(res, 500, '无法读取文章列表');
    }
});

router.get('/messages', (req, res) => {
    try {
        const options = pageQuery(req, 10);
        const status = ['pending', 'approved'].includes(req.query.status) ? req.query.status : 'all';
        const settings = readModerationSettings();
        const items = adminRepository.listAdminMessages({ ...options, status })
            .map(message => messageModerationView(message, settings));
        const total = adminRepository.countAdminMessages({ search: options.search, status });
        ok(res, paginated(items, options, total));
    } catch (error) {
        console.error('Moderation message list error:', error);
        fail(res, 500, '无法读取留言列表');
    }
});

router.get('/articles/:id', content.readArticle);
router.post('/articles/:id/save', content.saveArticle);
router.post('/articles/:id/toggle-status', content.toggleStatus);
router.post('/articles/:id/toggle-pin', content.togglePin);
router.post('/articles/:id/delete', content.deleteArticle);
router.post('/messages/:id/approve', content.approveMessage);
router.post('/messages/:id/delete', content.deleteMessage);

module.exports = router;
