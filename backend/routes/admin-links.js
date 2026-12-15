const express = require('express');
const config = require('../config');
const friendLinkRepository = require('../repositories/friend-link-repository');
const responseCache = require('../services/response-cache');
const { normalizeFriendLinkUrl, validateFriendLinkApplication } = require('../services/friend-links');
const friendLinkAvatarService = require('../services/friend-link-avatar');
const friendLinkMonitorService = require('../services/friend-link-monitor');
const { ok, fail, asInt } = require('../utils/management-response');

const router = express.Router();

function clearPublicFriendLinkCache() {
    responseCache.delPrefix('public:friend-links');
}

router.get('/links', (req, res) => {
    try {
        const links = friendLinkRepository.listAdminLinks().map(link => ({
            ...link,
            url: normalizeFriendLinkUrl(link.url) || '#'
        }));
        ok(res, links);
    } catch (error) {
        console.error('Admin link list error:', error);
        fail(res, 500, '无法读取友链');
    }
});

router.post('/links', async (req, res) => {
    try {
        const review = validateFriendLinkApplication({
            name: req.body?.name,
            url: req.body?.url,
            description: req.body?.description,
            avatar_url: req.body?.avatar_url,
            backlink_url: req.body?.backlink_url,
            note: req.body?.note
        });
        if (review.error) return fail(res, 400, review.error);
        if (friendLinkRepository.findByUrl(review.data.url)) return fail(res, 409, '该站点已有友链记录');
        try {
            review.data.avatarUrl = await friendLinkAvatarService.prepareFriendLinkAvatar({
                avatarUrl: review.data.avatarUrl,
                siteUrl: review.data.url
            });
            if (!review.data.avatarUrl) return fail(res, 400, '未能自动获取站点头像，请填写 HTTPS 头像链接');
        } catch (_) {
            return fail(res, 400, '头像链接不可用或指向非公开地址');
        }
        const link = friendLinkRepository.createActiveLink(review.data);
        clearPublicFriendLinkCache();
        ok(res, link, '友链已添加');
    } catch (error) {
        console.error('Admin link create error:', error);
        fail(res, 500, '无法添加友链');
    }
});

async function updateFriendLinkStatus(req, res) {
    try {
        const id = asInt(req.params.id);
        const status = String(req.body?.status || '').trim();
        if (!id) return fail(res, 400, '友链 ID 无效');
        if (!['pending', 'active', 'rejected'].includes(status)) return fail(res, 400, '审核状态无效');
        let link = friendLinkRepository.findById(id);
        if (!link) return fail(res, 404, '友链不存在');
        if (status === 'active' && !link.avatar_url) {
            const avatarUrl = await friendLinkAvatarService.prepareFriendLinkAvatar({ siteUrl: link.url });
            if (!avatarUrl) return fail(res, 422, '未能自动获取站点头像，请先填写或刷新头像');
            link = friendLinkRepository.updateAvatar(id, avatarUrl) || link;
        }
        link = friendLinkRepository.updateStatus(id, status);
        clearPublicFriendLinkCache();
        ok(res, link, '友链状态已更新');
    } catch (error) {
        console.error('Admin link status update error:', error);
        fail(res, 500, '无法更新友链状态');
    }
}

// Alibaba CDN rejects PATCH before it reaches the origin, so POST is the
// browser-facing route. Keep PATCH for direct API clients and compatibility.
router.post('/links/:id/status', updateFriendLinkStatus);
router.patch('/links/:id/status', updateFriendLinkStatus);

router.post('/links/:id/avatar', async (req, res) => {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '友链 ID 无效');
        const link = friendLinkRepository.findById(id);
        if (!link) return fail(res, 404, '友链不存在');
        const avatarUrl = await friendLinkAvatarService.discoverFriendLinkAvatar(link.url);
        const updated = friendLinkRepository.updateAvatar(id, avatarUrl);
        clearPublicFriendLinkCache();
        ok(res, updated, '站点头像已更新');
    } catch (error) {
        console.warn('Admin friend link avatar discovery failed:', error.message);
        fail(res, 422, error.message || '未能自动获取站点头像');
    }
});

router.post('/links/:id/check', async (req, res) => {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '友链 ID 无效');
        const link = friendLinkRepository.findById(id);
        if (!link) return fail(res, 404, '友链不存在');
        if (link.status !== 'active') return fail(res, 409, '只有已通过的友链可以检测');

        const result = await friendLinkMonitorService.checkFriendLink(link, {
            authorHosts: config.friendLinkAuthorHosts
        });
        const updated = friendLinkRepository.updateMonitorResult(id, result);
        clearPublicFriendLinkCache();
        ok(res, updated, '友链检测完成');
    } catch (error) {
        console.error('Admin friend link check failed:', error);
        fail(res, 500, '友链检测失败');
    }
});

router.delete('/links/:id', (req, res) => {
    try {
        const id = asInt(req.params.id);
        if (!id) return fail(res, 400, '友链 ID 无效');
        if (!friendLinkRepository.deleteLink(id)) return fail(res, 404, '友链不存在');
        clearPublicFriendLinkCache();
        ok(res, null, '友链已删除');
    } catch (error) {
        console.error('Admin link delete error:', error);
        fail(res, 500, '无法删除友链');
    }
});

module.exports = router;
