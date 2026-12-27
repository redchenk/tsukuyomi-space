const express = require('express');
const db = require('../db');
const userGrowth = require('../services/user-growth');
const articleRepository = require('../repositories/article-repository');
const notificationRepository = require('../repositories/notification-repository');
const { queueNotificationEmail } = require('../services/notification-email');
const { library, TABS } = require('../repositories/library-repository');
const socialRepository = require('../repositories/social-repository');
const responseCache = require('../services/response-cache');
const { articlePath } = require('../seo/render-article');
const { authenticateToken } = require('../middleware/auth');

const { setPrivateNoStore } = require('../services/public-cache');

const router = express.Router();

// One private, bounded read per set of visible stories. Public article pages
// and translated copies must never be cached with account-specific state.
router.get('/article-reactions', authenticateToken, (req, res) => {
    setPrivateNoStore(res);
    const raw = req.query.ids;
    const ids = typeof raw === 'string' && raw.length <= 900 ? [...new Set(raw.split(','))] : [];
    if (!ids.length || ids.length > 48 || ids.some(id => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
        return res.status(400).json({ success: false, message: '无效的文章编号' });
    }
    try {
        res.json({ success: true, data: socialRepository.articleReactions(req.user.id, ids.map(Number)) });
    } catch (error) {
        console.error('Article reactions unavailable', error.code || error.name);
        res.status(500).json({ success: false, message: '点赞状态读取失败' });
    }
});

router.get('/library', authenticateToken, (req, res) => {
    setPrivateNoStore(res);
    const tab = req.query.tab || 'saved';
    if (!TABS.includes(tab)) return res.status(400).json({ success: false, message: '无效的栏目' });
    try {
        const page = Number.parseInt(req.query.page, 10) || 1;
        res.json({ success: true, data: library(req.user.id, tab, page) });
    } catch (error) {
        console.error('Read personal library failed:', error);
        res.status(500).json({ success: false, message: '暂时无法读取个人作品' });
    }
});

router.get('/bookmarks', authenticateToken, (req, res) => {
    try {
        res.json({
            success: true,
            data: socialRepository.listBookmarkedArticles(req.user.id, {
                limit: req.query.limit,
                offset: req.query.offset
            })
        });
    } catch (error) {
        console.error('List bookmarks failed:', error);
        res.status(500).json({ success: false, message: '收藏列表读取失败' });
    }
});

router.get('/article-likes/:articleId/status', authenticateToken, (req, res) => {
    try {
        const article = articleRepository.findPublishedArticleById(req.params.articleId);
        if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
        res.json({ success: true, data: socialRepository.articleLikeStatus(req.user.id, article.id) });
    } catch (error) {
        console.error('Article like status failed:', error);
        res.status(500).json({ success: false, message: '点赞状态读取失败' });
    }
});

for (const method of ['post', 'delete']) {
    router[method]('/article-likes/:articleId', authenticateToken, (req, res) => {
        try {
            const article = articleRepository.findPublishedArticleById(req.params.articleId);
            if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
            const { wasLiked, data, growth } = db.transaction(() => {
                const wasLiked = socialRepository.articleLikeStatus(req.user.id, article.id).liked;
                const data = socialRepository.setArticleLike(req.user.id, article.id, method === 'post');
                const growth = method === 'post' && !wasLiked
                    ? userGrowth.recordDailyActivity(req.user.id, 'article_like', article.id) : null;
                return { wasLiked, data, growth };
            })();
            responseCache.delPrefix('public:articles:');
            if (method === 'post' && !wasLiked && article.author_id && article.author_id !== req.user.id) {
                const title = `${req.user.nickname || req.user.username || '访客'} 点赞了你的文章`;
                const link = articlePath(article);
                const notification = notificationRepository.createNotification({
                    userId: article.author_id,
                    actorId: req.user.id,
                    type: 'like',
                    title,
                    content: article.title,
                    link,
                    relatedArticleId: article.id,
                    metadata: { actorName: req.user.nickname || req.user.username || '', articleId: article.id }
                });
                if (notification) queueNotificationEmail({
                    userId: article.author_id,
                    actorId: req.user.id,
                    type: 'like',
                    title,
                    content: article.title,
                    link,
                    actorName: req.user.nickname || req.user.username || '访客'
                });
            }
            res.json({ success: true, data, growth, changed: wasLiked !== data.liked });
        } catch (error) {
            console.error('Article like failed:', error);
            res.status(500).json({ success: false, message: '点赞操作失败' });
        }
    });
}

router.get('/bookmarks/:articleId/status', authenticateToken, (req, res) => {
    try {
        const article = articleRepository.findPublishedArticleById(req.params.articleId);
        if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
        res.json({
            success: true,
            data: {
                bookmarked: socialRepository.isArticleBookmarked(req.user.id, article.id),
                count: socialRepository.articleBookmarkCount(article.id)
            }
        });
    } catch (error) {
        console.error('Bookmark status failed:', error);
        res.status(500).json({ success: false, message: '收藏状态读取失败' });
    }
});

router.post('/bookmarks/:articleId', authenticateToken, (req, res) => {
    try {
        const article = articleRepository.findPublishedArticleById(req.params.articleId);
        if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
        const { created, growth } = db.transaction(() => {
            const created = socialRepository.bookmarkArticle(req.user.id, article.id);
            const growth = created ? userGrowth.recordDailyActivity(req.user.id, 'article_bookmark', article.id) : null;
            return { created, growth };
        })();
        responseCache.delPrefix('public:articles:');
        if (created && article.author_id && article.author_id !== req.user.id) {
            notificationRepository.createNotification({
                userId: article.author_id,
                actorId: req.user.id,
                type: 'bookmark',
                title: `${req.user.nickname || req.user.username || '访客'} 收藏了你的文章`,
                content: article.title,
                link: articlePath(article),
                relatedArticleId: article.id,
                metadata: { actorName: req.user.nickname || req.user.username || '', articleId: article.id }
            });
        }
        res.json({
            success: true,
            data: {
                bookmarked: true,
                count: socialRepository.articleBookmarkCount(article.id)
            },
            growth,
            message: '已收藏'
        });
    } catch (error) {
        console.error('Bookmark article failed:', error);
        res.status(500).json({ success: false, message: '收藏失败' });
    }
});

router.delete('/bookmarks/:articleId', authenticateToken, (req, res) => {
    try {
        const article = articleRepository.findPublishedArticleById(req.params.articleId);
        if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
        socialRepository.unbookmarkArticle(req.user.id, article.id);
        responseCache.delPrefix('public:articles:');
        res.json({
            success: true,
            data: {
                bookmarked: false,
                count: socialRepository.articleBookmarkCount(article.id)
            },
            message: '已取消收藏'
        });
    } catch (error) {
        console.error('Unbookmark article failed:', error);
        res.status(500).json({ success: false, message: '取消收藏失败' });
    }
});

module.exports = router;
