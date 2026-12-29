const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config');
const adminRepository = require('../repositories/admin-repository');
const authState = require('../services/auth-state');
const factors = require('../services/two-factor');
const { queueLoginLocationCheck } = require('../services/login-location-alert');
const { readModerationSettings } = require('../services/message-moderation');
const { messageModerationView } = require('../services/message-review');
const {
    authenticateToken,
    requireAdmin,
    generateToken,
    readAuthToken,
    setAuthCookie,
    clearAuthCookie,
    ADMIN_SESSION_COOKIE,
    USER_SESSION_COOKIE
} = require('../middleware/auth');
const { ok, fail, sanitizeUser } = require('../utils/management-response');
const content = require('./content-management');

const router = express.Router();

function adminTokenPayload(admin) {
    return {
        id: `admin-${admin.id}`,
        adminId: admin.id,
        username: admin.username,
        role: admin.role || 'admin',
        scope: 'admin'
    };
}

router.post('/login', async (req, res) => {
    try {
        const username = String(req.body?.username || '').trim();
        const password = String(req.body?.password || '');
        if (!username || !password) return fail(res, 400, '请输入管理员账号和密码');
        const identity = `admin:${username.toLowerCase()}`;
        if (await authState.loginFailureState(identity) >= config.loginFailureMax) {
            return fail(res, 429, '登录失败次数过多，请稍后再试');
        }

        const admin = adminRepository.findAdminByUsername(username);
        if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
            await authState.recordLoginFailure(identity);
            return fail(res, 401, '管理员账号或密码错误');
        }

        await authState.clearLoginFailures(identity);
        const existing = adminRepository.findUserByUsername(admin.username);
        if (existing) await factors.verify(req, existing.id);
        const siteUser = adminRepository.ensureSiteUserForAdmin(admin);
        const adminToken = generateToken(adminTokenPayload(admin), config.adminJwtExpiresIn, req);
        const userToken = generateToken({
            id: siteUser.id,
            username: siteUser.username,
            role: siteUser.role
        }, '7d', req);
        setAuthCookie(req, res, USER_SESSION_COOKIE, userToken, {
            maxAge: 7 * 24 * 60 * 60 * 1000,
            sameSite: 'lax'
        });
        setAuthCookie(req, res, ADMIN_SESSION_COOKIE, adminToken, {
            maxAge: 24 * 60 * 60 * 1000,
            sameSite: 'strict'
        });
        queueLoginLocationCheck(req, siteUser);
        ok(res, {
            admin: {
                id: admin.id,
                username: admin.username,
                role: admin.role
            },
            user: sanitizeUser(siteUser)
        }, '登录成功');
    } catch (error) {
        if (error.status) return fail(res, error.status, error.message);
        console.error('Admin login error:', error);
        fail(res, 500, '服务器错误');
    }
});

router.post('/logout', async (req, res) => {
    const token = readAuthToken(req, ADMIN_SESSION_COOKIE);
    if (token) await authState.blacklistToken(token);
    clearAuthCookie(req, res, ADMIN_SESSION_COOKIE, 'strict');
    ok(res, null, 'Logged out');
});

router.use(authenticateToken);
router.use(requireAdmin);
router.use('/play-testing', require('./play-testing').adminRouter);
router.use('/mail-campaigns', require('./mail-campaigns'));
router.use('/official-services', require('./official-services-admin'));
router.use('/payments', require('./payments').adminRouter);
router.use('/notification-preferences', require('./moderation-notification-settings'));
router.use('/article-categories', require('./article-categories').managementRouter);
router.use('/content-analysis', require('./content-analysis').managementRouter);

router.get('/me', (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    ok(res, {
        id: req.user.adminId || req.user.id,
        username: req.user.username,
        nickname: req.user.nickname || req.user.username,
        role: req.user.role,
        scope: req.user.scope || 'admin'
    });
});

router.post('/password', (req, res) => {
    try {
        const adminId = req.user.adminId;
        const currentPassword = String(req.body?.currentPassword || '');
        const newPassword = String(req.body?.newPassword || '');
        if (!adminId) return fail(res, 400, '管理员身份无效');
        if (!currentPassword || !newPassword) return fail(res, 400, '请填写当前密码和新密码');
        if (newPassword.length < 8) return fail(res, 400, '新密码至少 8 位');

        const admin = adminRepository.findAdminById(adminId);
        if (!admin || !bcrypt.compareSync(currentPassword, admin.password_hash)) {
            return fail(res, 401, '当前密码错误');
        }

        adminRepository.updateAdminPassword(adminId, bcrypt.hashSync(newPassword, 10));
        ok(res, null, '管理员密码已更新');
    } catch (error) {
        console.error('Admin password update error:', error);
        fail(res, 500, '无法更新管理员密码');
    }
});

router.get('/articles', (req, res) => {
    try {
        ok(res, adminRepository.listAdminArticles());
    } catch (error) {
        console.error('Admin article list error:', error);
        fail(res, 500, '无法读取文章列表');
    }
});

router.post('/articles/summarize', require('./article-summary'));

router.get('/messages', (req, res) => {
    try {
        const settings = readModerationSettings();
        ok(res, adminRepository.listAdminMessages().map(message => messageModerationView(message, settings)));
    } catch (error) {
        console.error('Admin message list error:', error);
        fail(res, 500, '无法读取留言列表');
    }
});

router.get('/articles/:id', content.readArticle);
router.put('/articles/:id', content.updateArticle);
router.post('/articles/:id/toggle-status', content.toggleStatus);
router.post('/articles/:id/toggle-pin', content.toggleAdminPin);
router.delete('/articles/:id', content.deleteArticle);
router.post('/messages/:id/approve', content.approveMessage);
router.delete('/messages/:id', content.deleteMessage);

router.use(require('./admin-analytics'));
router.use(require('./admin-users'));
router.use(require('./admin-links'));
router.use(require('./admin-settings'));

module.exports = router;
