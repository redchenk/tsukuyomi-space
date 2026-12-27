const express = require('express');
const userRepository = require('../repositories/user-repository');
const notificationRepository = require('../repositories/notification-repository');
const socialRepository = require('../repositories/social-repository');
const { parsePositiveInt } = require('../validators');
const { validateAvatar } = require('../utils/avatar');
const { authenticateToken, optionalAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/notifications', authenticateToken, (req, res) => {
    try {
        const limit = Math.min(parsePositiveInt(req.query.limit, 20), 50);
        const { scope } = req.query;
        const counts = notificationRepository.notificationCounts(req.user.id, scope);
        const totalPages = Math.max(1, Math.ceil(counts.total / limit));
        const legacyOffset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
        const requestedPage = req.query.page === undefined
            ? Math.floor(legacyOffset / limit) + 1
            : parsePositiveInt(req.query.page, 1);
        const page = Math.min(requestedPage, totalPages);
        const offset = (page - 1) * limit;
        const notifications = notificationRepository.listNotifications(req.user.id, { limit, offset, scope });
        res.json({
            success: true,
            data: notifications,
            unread: counts.unread,
            pagination: {
                page,
                limit,
                total: counts.total,
                totalPages,
                hasPrevious: page > 1,
                hasNext: page < totalPages
            }
        });
    } catch (error) {
        console.error('List notifications failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.get('/notifications/unread-count', authenticateToken, (req, res) => {
    try {
        res.json({ success: true, data: notificationRepository.unreadSummary(req.user.id) });
    } catch (error) {
        console.error('Unread notifications failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.post('/notifications/read-all', authenticateToken, (req, res) => {
    try {
        const changed = notificationRepository.markAllRead(req.user.id);
        res.json({ success: true, data: { changed, count: notificationRepository.unreadCount(req.user.id) } });
    } catch (error) {
        console.error('Mark notifications read failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.post('/notifications/:id/read', authenticateToken, (req, res) => {
    try {
        const notification = notificationRepository.markNotificationRead(req.params.id, req.user.id);
        if (!notification) {
            return res.status(404).json({ success: false, message: '通知不存在' });
        }
        res.json({ success: true, data: notification, unread: notificationRepository.unreadCount(req.user.id) });
    } catch (error) {
        console.error('Mark notification read failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.get('/public/:username/avatar', (req, res) => {
    try {
        const user = userRepository.findPublicAvatarByUsername(req.params.username);
        const avatar = String(user?.avatar || '');
        if (!avatar.startsWith('data:')) {
            res.set('Cache-Control', 'private, no-store');
            return res.status(404).end();
        }

        let safeAvatar;
        try {
            safeAvatar = validateAvatar(avatar);
        } catch (_) {
            res.set('Cache-Control', 'private, no-store');
            return res.status(404).end();
        }

        const match = safeAvatar.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/);
        if (!match) {
            res.set('Cache-Control', 'private, no-store');
            return res.status(404).end();
        }

        const avatarVersion = String(user.updated_at || user.created_at || '');
        const requestedVersion = String(req.query.v || '');
        res.set('Cache-Control', requestedVersion && requestedVersion === avatarVersion
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=0, must-revalidate');
        res.type(match[1]);
        return res.send(Buffer.from(match[2], 'base64'));
    } catch (error) {
        console.error('Public avatar failed:', error);
        res.set('Cache-Control', 'private, no-store');
        return res.status(500).end();
    }
});

router.get('/public/:username', optionalAuth, (req, res) => {
    try {
        const profile = socialRepository.publicProfile(req.params.username, req.user?.id || '');
        if (!profile) return res.status(404).json({ success: false, message: '用户不存在' });
        res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate, proxy-revalidate');
        res.json({ success: true, data: profile });
    } catch (error) {
        console.error('Public profile failed:', error);
        res.status(500).json({ success: false, message: '用户主页读取失败' });
    }
});

router.post('/follow/:id', authenticateToken, (req, res) => {
    try {
        const target = userRepository.findProfileById(req.params.id);
        if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
        if (target.id === req.user.id) return res.status(400).json({ success: false, message: '不能关注自己' });
        const created = socialRepository.followUser(req.user.id, target.id);
        if (created) {
            notificationRepository.createNotification({
                userId: target.id,
                actorId: req.user.id,
                type: 'follow',
                title: `${req.user.nickname || req.user.username || '访客'} 关注了你`,
                content: '新的访客正在关注你的创作动态。',
                link: `/users/${encodeURIComponent(req.user.username || '')}`,
                metadata: { actorName: req.user.nickname || req.user.username || '' }
            });
        }
        res.json({
            success: true,
            data: {
                isFollowing: true,
                ...socialRepository.followStats(target.id)
            },
            message: '已关注'
        });
    } catch (error) {
        console.error('Follow user failed:', error);
        res.status(500).json({ success: false, message: '关注失败' });
    }
});

router.delete('/follow/:id', authenticateToken, (req, res) => {
    try {
        const target = userRepository.findProfileById(req.params.id);
        if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
        socialRepository.unfollowUser(req.user.id, target.id);
        res.json({
            success: true,
            data: {
                isFollowing: false,
                ...socialRepository.followStats(target.id)
            },
            message: '已取消关注'
        });
    } catch (error) {
        console.error('Unfollow user failed:', error);
        res.status(500).json({ success: false, message: '取消关注失败' });
    }
});

module.exports = router;
