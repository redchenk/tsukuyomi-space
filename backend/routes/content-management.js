const { selection } = require('../content-ai/selection');
const adminRepository = require('../repositories/admin-repository');
const articleRepository = require('../repositories/article-repository');
const articleMedia = require('../services/article-media');
const { reviewMessageContent } = require('../services/message-moderation');
const { messageReviewDigest, digestMatches } = require('../services/message-review');
const { approveAndNotify } = require('../services/approved-reply-notification');
const { ok, fail, asInt } = require('../utils/management-response');
const articleWrite = require('../services/article-write');
const { clearMessageCaches } = require('../services/content-cache');

function readArticle(req, res) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '文章 ID 无效');
        const article = articleRepository.findArticleById(id);
        if (!article) return fail(res, 404, '文章不存在');
        ok(res, article);
    } catch (error) {
        console.error('Management article read error:', error);
        fail(res, 500, '无法读取文章');
    }
}

async function persistArticle(req, res, successMessage, failureMessage) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '文章 ID 无效');
        const { title, excerpt, content, content_format, category, status, read_time, cover_image, cover_image_asset_id } = req.body || {};
        if (!String(title || '').trim()) return fail(res, 400, '标题不能为空');

        const mediaPayload = await articleMedia.normalizeArticleMediaPayload({
            title: String(title).trim(),
            excerpt,
            content,
            contentFormat: content_format,
            ...selection(category),
            status,
            readTime: read_time,
            coverImage: cover_image,
            coverImageAssetId: cover_image_asset_id
        }, { articleId: id, ownerId: req.user.id, allowAnyAsset: true });
        const changes = articleWrite.updateManagedArticle(id, mediaPayload);
        if (!changes) return fail(res, 404, '文章不存在');
        ok(res, null, successMessage);
    } catch (error) {
        console.error('Management article save error:', error);
        fail(res, error.status || 500, error.status ? error.message : failureMessage);
    }
}

function toggleStatus(req, res) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '文章 ID 无效');
        const status = articleWrite.toggleArticleStatus(id);
        if (!status) return fail(res, 404, '文章不存在');
        ok(res, { status }, status === 'published' ? '文章已发布' : '文章已下架');
    } catch (error) {
        console.error('Management article status error:', error);
        fail(res, 500, '无法切换文章状态');
    }
}

function pinArticle(req, res, failureMessage) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '文章 ID 无效');
        const result = articleWrite.toggleArticlePin(id);
        if (!result) return fail(res, 404, '文章不存在');
        ok(res, { pinned_at: result.pinnedAt }, result.pinnedAt ? '文章已置顶' : '文章已取消置顶');
    } catch (error) {
        console.error('Management article pin error:', error);
        fail(res, 500, failureMessage);
    }
}

function deleteArticle(req, res) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '文章 ID 无效');
        if (!articleWrite.deleteArticle(id)) return fail(res, 404, '文章不存在');
        ok(res, null, '文章已删除');
    } catch (error) {
        console.error('Management article delete error:', error);
        fail(res, 500, '无法删除文章');
    }
}

function approveMessage(req, res) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '留言 ID 无效');
        const message = adminRepository.findAdminMessageById(id);
        if (!message) return fail(res, 404, '留言不存在');
        const review = reviewMessageContent(message.content);
        if (!review.accepted) return fail(res, 422, '留言包含禁止发布的危险内容', review.code || 'UNSAFE_MESSAGE');
        if (!digestMatches(messageReviewDigest(message), req.body?.reviewDigest)) {
            return fail(res, 409, '留言内容已变化，请重新审核', 'MESSAGE_REVIEW_STALE');
        }
        if (review.externalHosts?.length && req.body?.confirmExternalLink !== true) {
            return fail(res, 409, '留言包含外部链接，需要明确确认后才能通过', 'EXTERNAL_LINK_CONFIRMATION_REQUIRED');
        }
        if (!approveAndNotify(id)) return fail(res, 404, '留言不存在');
        clearMessageCaches();
        ok(res, null, '留言已通过');
    } catch (error) {
        console.error('Management message approve error:', error);
        fail(res, 500, '无法审核留言');
    }
}

function deleteMessage(req, res) {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '留言 ID 无效');
        if (!adminRepository.deleteMessage(id)) return fail(res, 404, '留言不存在');
        clearMessageCaches();
        ok(res, null, '留言已删除');
    } catch (error) {
        console.error('Management message delete error:', error);
        fail(res, 500, '无法删除留言');
    }
}

// Both routers install their authentication and role guards before these handlers.
// The two clients use different verbs and confirmation text for the same writes.
module.exports = {
    readArticle,
    updateArticle: (req, res) => persistArticle(req, res, '操作成功', '无法更新文章'),
    saveArticle: (req, res) => persistArticle(req, res, '文章已保存', '无法保存文章'),
    toggleStatus,
    toggleAdminPin: (req, res) => pinArticle(req, res, '无法切换文章置顶状态'),
    togglePin: (req, res) => pinArticle(req, res, '无法切换置顶状态'),
    deleteArticle,
    approveMessage,
    deleteMessage
};
