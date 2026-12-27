const express = require('express');
const { selection } = require('../content-ai/selection');
const { authenticateToken, requireAdmin, optionalAuth } = require('../middleware/auth');
const articleRepository = require('../repositories/article-repository');
const articleCategories = require('../repositories/article-category-repository');
const messageRepository = require('../repositories/message-repository');
const articleMedia = require('../services/article-media');
const responseCache = require('../services/response-cache');
const { readArticlePage, withParsedTags } = require('../services/article-list');
const { setPublicReadCache } = require('../services/public-cache');
const { parsePositiveInt } = require('../validators');

const { articleSearch } = require('../seo/article-search');
const engagement = require('../services/article-engagement');
const { createRateLimiter } = require('../middleware/security');
const router = express.Router();
const discoveryMetrics = require('../services/article-discovery-metrics');
const articleWrite = require('../services/article-write');

router.post('/summarize', authenticateToken, require('./article-summary'));

function sendArticleList(req, res) {
    try {
        setPublicReadCache(res, { maxAge: 15, stale: 30 });
        res.json(readArticlePage(req.query));
    } catch (error) {
        console.error('List articles failed:', error);
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Server error' });
    }
}

function canPublishAnnouncement(user) {
    return user?.role === 'admin' || user?.role === 'super_admin';
}

function findPublicArticle(id) {
    return articleRepository.findPublishedArticleById(id);
}

function sendArticleMessages(req, res) {
    try {
        const article = findPublicArticle(req.params.id);
        if (!article) {
            return res.status(404).json({ success: false, message: 'Article not found' });
        }

        setPublicReadCache(res, { maxAge: 5, stale: 20 });
        res.json(responseCache.remember(`public:article-messages:${req.params.id}`, 5000, () => ({
            success: true,
            data: messageRepository.listMessages({ articleId: req.params.id })
        })));
    } catch (error) {
        console.error('List article messages failed:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
}

router.get('/discovery/report', authenticateToken, requireAdmin, (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    res.json({success:true,data:require('../services/article-discovery-report').report(req.query.days)});
});

// Personal measurement receipts are issued separately from public cacheable lists.
router.post('/discovery/session', optionalAuth, createRateLimiter({ windowMs: 60000, max: 40, keyPrefix: 'article-discovery-session' }), (req,res)=>{
    try {
        const body=req.body||{}, sort=['featured','daily','latest'].includes(body.sort)?body.sort:'featured';
        const query={sort,page:Math.min(10000,Math.max(1,parsePositiveInt(body.page,1))),limit:Math.min(24,parsePositiveInt(body.limit,6)),
            snapshot:typeof body.snapshot==='string'?body.snapshot:'',category:typeof body.category==='string'?body.category.slice(0,48):'',q:typeof body.search==='string'?body.search.slice(0,120):''};
        if (query.category==='all')query.category='';
        const list = readArticlePage(query, { fresh: true });
        const items=list.data.map((a,index)=>({id:a.id,position:(query.page-1)*query.limit+index}));
        res.setHeader('Cache-Control','private, no-store');
        res.json({success:true,data:discoveryMetrics.issueSession(req,res,items,`stage-${sort}`)});
    } catch(error) {res.status(error.statusCode||500).json({success:false,message:error.statusCode?error.message:'推荐记录暂不可用'});}
});
router.post('/discovery/impressions', optionalAuth, createRateLimiter({ windowMs: 60000, max: 60, keyPrefix: 'article-discovery-impressions' }), (req,res)=>{
    try {res.setHeader('Cache-Control','private, no-store');res.json({success:true,data:discoveryMetrics.recordImpressions(req)});}
    catch(error) {res.status(error.statusCode||500).json({success:false,message:error.statusCode?error.message:'曝光记录暂不可用'});}
});

router.get('/', sendArticleList);

// 创建文章：普通用户可发普通分类，公告类仅管理员可发。
router.get('/live/:nonce', sendArticleList);

router.post('/', authenticateToken, async (req, res) => {
    try {
        const { title, excerpt, content, content_format, category, tags, read_time, cover_image, cover_image_asset_id } = req.body;
        if (!title) {
            return res.status(400).json({ success: false, message: '请求处理失败' });
        }

        if (category === '公告' && !canPublishAnnouncement(req.user)) {
            return res.status(403).json({ success: false, message: '操作失败' });
        }

        const choice = selection(category, true);
        const finalCategory = articleCategories.validateForUser(choice.category, req.user);
        const publishedAt = new Date().toISOString();
        const publishDate = publishedAt.slice(0, 10);
        const mediaPayload = await articleMedia.normalizeArticleMediaPayload({
            title,
            excerpt,
            content,
            contentFormat: content_format,
            category: finalCategory,
            categorySelection: choice.categorySelection,
            tags,
            authorId: req.user.scope === 'admin' ? null : req.user.id,
            publishDate,
            publishedAt,
            readTime: read_time,
            coverImage: cover_image,
            coverImageAssetId: cover_image_asset_id
        }, {
            ownerId: req.user.scope === 'admin' ? null : req.user.id,
            allowAnyAsset: canPublishAnnouncement(req.user)
        });
        const newArticle = articleWrite.createArticle(mediaPayload);
        require('../services/growth-measurement').observe(req, 'article_publish', newArticle.id);
        const growth = null;
        res.status(201).json({ success: true, message: '操作成功', data: newArticle, growth });
    } catch (error) {
        console.error('Create article failed:', error);
        res.status(error.status || 500).json({
            success: false,
            message: error.status ? error.message : '服务器错误'
        });
    }
});

router.get('/:id/messages', sendArticleMessages);
router.get('/:id/messages/live/:nonce', sendArticleMessages);

function sendArticle(req, res) {
    try {
        const article = findPublicArticle(req.params.id);
        if (!article) return res.status(404).json({ success: false, message: '文章不存在或未公开' });
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({ success: true, data: { ...withParsedTags(article), search: articleSearch(article) }, reading: engagement.beginRead(req, res, article.id) });
    } catch (error) {
        console.error('Get article failed:', error);
        res.status(500).json({ success: false, message: '文章加载失败' });
    }
}
router.get('/:id/live/:nonce', optionalAuth, sendArticle);
router.get('/:id', optionalAuth, sendArticle);
router.post('/:id/open', optionalAuth, createRateLimiter({windowMs:60000,max:90,keyPrefix:'article-open'}), (req,res) => {
    engagement.recordOpen.immediate(req);
    res.sendStatus(204);
});
router.post('/:id/read', optionalAuth, createRateLimiter({ windowMs: 60000, max: 30, keyPrefix: 'article-read' }), (req, res) => {
    try {
        const result = engagement.completeRead(req);
        if (result.counted) responseCache.delPrefix('public:articles:');
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('Record article read failed:', error);
        res.status(500).json({ success: false, message: '阅读记录暂未保存' });
    }
});

router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { title, excerpt, content, content_format, category, tags, read_time, cover_image, cover_image_asset_id } = req.body;
        const mediaPayload = await articleMedia.normalizeArticleMediaPayload({
            title: title || req.body.title,
            excerpt,
            content,
            contentFormat: content_format,
            ...selection(category),
            tags,
            readTime: read_time,
            coverImage: cover_image,
            coverImageAssetId: cover_image_asset_id
        }, {
            articleId: req.params.id,
            ownerId: req.user.scope === 'admin' ? null : req.user.id,
            allowAnyAsset: true
        });
        const updatedArticle = articleWrite.updateArticle(req.params.id, mediaPayload);
        res.json({ success: true, message: '文章更新成功', data: updatedArticle });
    } catch (error) {
        console.error('Update article failed:', error);
        res.status(error.status || 500).json({
            success: false,
            message: error.status ? error.message : '服务器错误'
        });
    }
});

router.delete('/:id', authenticateToken, requireAdmin, (req, res) => {
    try {
        articleWrite.deleteArticle(req.params.id);
        res.json({ success: true, message: '操作成功' });
    } catch (error) {
        console.error('Delete article failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

module.exports = router;
