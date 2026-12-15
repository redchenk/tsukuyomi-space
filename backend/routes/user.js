const { assertPublicText } = require('../services/text-moderation');
const express = require('express');
const bcrypt = require('bcryptjs');
const userRepository = require('../repositories/user-repository');
const adminRepository = require('../repositories/admin-repository');
const authRepository = require('../repositories/auth-repository');
const responseCache = require('../services/response-cache');
const { publicEmail, validateNickname } = require('../validators');
const { validateAvatar } = require('../utils/avatar');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.use(require('./user-social'));
router.use(require('./user-engagement'));
router.use(require('./user-articles'));

router.get('/profile', authenticateToken, (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.set('Pragma', 'no-cache');
        const user = userRepository.findProfileById(req.user.id);

        if (!user) {
            return res.status(404).json({ success: false, message: '请求处理失败' });
        }

        const email = publicEmail(user.email);
        const oauthAccounts = authRepository.listOAuthAccountsByUser(user.id).map(account => ({
            provider: account.provider,
            provider_email: publicEmail(account.provider_email),
            nickname: account.nickname || '',
            avatar: account.avatar || '',
            created_at: account.created_at,
            updated_at: account.updated_at
        }));
        res.json({
            success: true,
            data: {
                id: user.id,
                username: user.username,
                nickname: user.nickname || user.username,
                email,
                has_real_email: Boolean(email),
                avatar: user.avatar || '',
                bio: user.bio || '',
                role: user.role,
                created_at: user.created_at,
                oauth_accounts: oauthAccounts
            }
        });
    } catch (error) {
        console.error('Read profile failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.put('/profile', authenticateToken, (req, res) => {
    try {
        const user = userRepository.findProfileById(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: '用户不存在' });
        if ((req.body?.id !== undefined && req.body.id !== user.id)
            || (req.body?.username !== undefined && req.body.username !== user.username)) {
            return res.status(400).json({ success: false, message: '用户 ID 和登录用户名不可修改' });
        }
        const nickname = req.body?.nickname === undefined ? user.nickname : validateNickname(req.body.nickname);
        const bio = req.body?.bio === undefined ? user.bio || '' : String(req.body.bio || '').trim().slice(0, 500);
        assertPublicText({ nickname, bio });
        userRepository.updateProfile(req.user.id, { nickname, bio });
        responseCache.delPrefix('public:');
        res.json({ success: true, data: { id: user.id, username: user.username, nickname, bio }, message: '个人资料已保存' });
    } catch (error) {
        if (error.status === 400 || error.status === 422) return res.status(error.status).json({ success: false, message: error.message });
        console.error('Save profile failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

router.post('/avatar', authenticateToken, (req, res) => {
    try {
        const { avatar } = req.body;

        if (!avatar) {
            return res.status(400).json({ success: false, message: '请求处理失败' });
        }

        const safeAvatar = validateAvatar(avatar);
        userRepository.updateAvatar(req.user.id, safeAvatar);
        responseCache.delPrefix('public:gallery');

        res.json({
            success: true,
            message: '操作成功',
            data: { avatar: safeAvatar }
        });
    } catch (error) {
        if (!error.status || error.status >= 500) console.error('Update avatar failed:', error);
        res.status(error.status || 500).json({ success: false, message: error.status ? error.message : '服务器错误' });
    }
});

router.put('/password', authenticateToken, (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ success: false, message: '请求处理失败' });
        }

        // 获取当前用户
        const user = userRepository.findUserById(req.user.id);

        if (!user) {
            return res.status(404).json({ success: false, message: '请求处理失败' });
        }

        // 验证当前密码
        const validPassword = bcrypt.compareSync(currentPassword, user.password_hash);
        if (!validPassword) {
            return res.status(400).json({ success: false, message: '当前密码错误' });
        }

        // 加密新密码
        if (String(newPassword).length < 8) {
            return res.status(400).json({ success: false, message: '新密码至少 8 位' });
        }
        const passwordHash = bcrypt.hashSync(newPassword, 10);
        adminRepository.resetUserPassword(req.user.id, passwordHash);
        res.json({ success: true, message: '操作成功' });
    } catch (error) {
        console.error('Change password failed:', error);
        res.status(500).json({ success: false, message: '服务器错误' });
    }
});

module.exports = router;
