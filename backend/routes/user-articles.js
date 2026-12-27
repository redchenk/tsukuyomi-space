const express = require('express');
const { selection } = require('../content-ai/selection');
const articleRepository = require('../repositories/article-repository');
const articleMedia = require('../services/article-media');
const { authenticateToken } = require('../middleware/auth');
const articleWrite = require('../services/article-write');
const articleCategories = require('../repositories/article-category-repository');

const router = express.Router();

function sendUserArticles(req, res) {
    try {
        const articles = articleRepository.listUserArticles(req.user.id);

        res.json({ success: true, data: articles });
    } catch (error) {
        console.error('List personal articles failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
}

function requireArticleAccess(req, res, next) {
    try {
        const article = articleRepository.findArticleById(req.params.id);
        if (!article) return res.status(404).json({ success: false, message: '请求处理失败' });
        if (article.author_id !== req.user.id && req.user.role !== 'admin') {
            const reason = { PUT: '无权编辑此文章', DELETE: '无权删除此文章' };
            return res.status(403).json({ success: false, message: reason[req.method] || '无权查看此文章' });
        }
        res.locals.article = article;
    } catch (error) {
        console.error('Read personal article failed:', error);
        return res.status(500).json({ success: false, message: '服务器错误' });
    }
    next();
}

router.get('/articles', authenticateToken, sendUserArticles);
router.get('/articles/live/:nonce', authenticateToken, sendUserArticles);

router.get('/articles/:id', authenticateToken, requireArticleAccess, (req, res) => {
    res.json({ success: true, data: res.locals.article });
});

router.delete('/articles/:id', authenticateToken, requireArticleAccess, (req, res) => {
    try {
        articleWrite.deleteArticle(req.params.id);
        res.json({ success: true, message: '操作成功' });
    } catch (error) {
        console.error('Delete personal article failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.put('/articles/:id', authenticateToken, requireArticleAccess, async (req, res) => {
    try {
        const { article } = res.locals;
        const { title, excerpt, content, content_format, category, read_time, cover_image, cover_image_asset_id } = req.body;
        const articleId = req.params.id;

        const choice = selection(category);
        const mediaPayload = await articleMedia.normalizeArticleMediaPayload({
            title,
            excerpt,
            content,
            contentFormat: content_format,
            category: articleCategories.validateForUser(choice.category, req.user, article.category || '其他'),
            categorySelection: choice.categorySelection,
            readTime: read_time,
            coverImage: cover_image,
            coverImageAssetId: cover_image_asset_id
        }, {
            articleId,
            ownerId: req.user.id,
            allowAnyAsset: req.user.role === 'admin' || req.user.role === 'super_admin'
        });
        const updatedArticle = articleWrite.updateUserArticle(articleId, mediaPayload);
        res.json({ success: true, message: '文章更新成功', data: updatedArticle });
    } catch (error) {
        console.error('Update personal article failed:', error);
        res.status(error.status || 500).json({
            success: false,
            message: error.status ? error.message : '服务器错误'
        });
    }
});

module.exports = router;
