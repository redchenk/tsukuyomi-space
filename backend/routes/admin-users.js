const express = require('express');
const bcrypt = require('bcryptjs');
const adminRepository = require('../repositories/admin-repository');
const responseCache = require('../services/response-cache');
const { validateNickname } = require('../validators');
const { ok, fail, sanitizeUser } = require('../utils/management-response');

const router = express.Router();

function requireSuperAdminUser(req, res) {
    if (req.user.role !== 'super_admin') {
        fail(res, 403, '需要超级管理员权限');
        return false;
    }
    return true;
}

router.get('/users', (req, res) => {
    try {
        const paginated = ['page', 'limit', 'search'].some(key => Object.hasOwn(req.query, key));
        if (!paginated) return ok(res, adminRepository.listUsers().map(sanitizeUser));
        const { page: pageValue = '1', limit: limitValue = '8', search: searchValue = '' } = req.query;
        const requestedPage = Number(pageValue);
        const limit = Number(limitValue);
        if (typeof pageValue !== 'string' || !Number.isSafeInteger(requestedPage) || requestedPage < 1
            || typeof limitValue !== 'string' || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
            || typeof searchValue !== 'string' || searchValue.length > 200) return fail(res, 400, '用户分页或搜索参数无效');
        const search = searchValue.trim();
        const total = adminRepository.countUsers(search);
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const page = Math.min(requestedPage, totalPages);
        const items = adminRepository.listUsers({ search, limit, offset: (page - 1) * limit }).map(sanitizeUser);
        ok(res, { items, pagination: { page, limit, total, totalPages } });
    } catch (error) {
        console.error('Admin user list error:', error);
        fail(res, 500, '无法读取用户列表');
    }
});

function updateUserRole(req, res) {
    try {
        if (!requireSuperAdminUser(req, res)) return;
        const userId = String(req.params.id || '').trim();
        const role = String(req.body?.role || '').trim();
        if (!userId) return fail(res, 400, '用户 ID 无效');
        if (!['user', 'admin', 'banned'].includes(role)) return fail(res, 400, '用户角色无效');

        const user = adminRepository.findUserForAdmin(userId);
        if (!user) return fail(res, 404, '用户不存在');
        if (adminRepository.findAdminByUsername(user.username)) return fail(res, 403, '不能修改管理员角色');

        adminRepository.updateUserRole(userId, role);
        ok(res, { role }, '用户角色已更新');
    } catch (error) {
        console.error('Admin user role update error:', error);
        fail(res, 500, '无法更新用户角色');
    }
}

router.patch('/users/:id/role', updateUserRole);
router.post('/users/:id/role', updateUserRole);

function updateUserNickname(req, res) {
    try {
        if (!requireSuperAdminUser(req, res)) return;
        const userId = String(req.params.id || '').trim();
        if (!userId) return fail(res, 400, '用户 ID 无效');
        const nickname = validateNickname(req.body?.nickname);

        const user = adminRepository.findUserForAdmin(userId);
        if (!user) return fail(res, 404, '用户不存在');
        if ((req.body?.id !== undefined && req.body.id !== user.id)
            || (req.body?.username !== undefined && req.body.username !== user.username)) {
            return fail(res, 400, '用户 ID 和登录用户名不可修改');
        }
        adminRepository.updateUserNickname(userId, nickname);
        responseCache.delPrefix('public:');
        ok(res, { id: userId, username: user.username, nickname }, '用户昵称已更新');
    } catch (error) {
        if (error.status === 400) return fail(res, 400, error.message);
        console.error('Admin user nickname update error:', error);
        fail(res, 500, '无法更新用户昵称');
    }
}

// Use POST through the public CDN; retain PATCH for existing API clients.
router.post('/users/:id/nickname', updateUserNickname);
router.patch('/users/:id/nickname', updateUserNickname);

// Old clients must not accidentally rename login accounts while editing a nickname.
router.post('/users/:id/username', (_req, res) => fail(res, 403, '登录用户名不可修改，请使用昵称'));
router.patch('/users/:id/username', (_req, res) => fail(res, 403, '登录用户名不可修改，请使用昵称'));

router.post('/users/:id/password', (req, res) => {
    try {
        if (!requireSuperAdminUser(req, res)) return;
        const userId = String(req.params.id || '').trim();
        const password = String(req.body?.password || '');
        if (!userId) return fail(res, 400, '用户 ID 无效');
        if (password.length < 8) return fail(res, 400, '新密码至少 8 位');

        const changed = adminRepository.resetUserPassword(userId, bcrypt.hashSync(password, 10));
        if (!changed) return fail(res, 404, '用户不存在');
        ok(res, null, '用户密码已重置');
    } catch (error) {
        console.error('Admin user password reset error:', error);
        fail(res, 500, '无法重置用户密码');
    }
});

router.delete('/users/:id', (req, res) => {
    try {
        if (!requireSuperAdminUser(req, res)) return;
        const userId = String(req.params.id || '').trim();
        if (!userId) return fail(res, 400, '用户 ID 无效');
        const user = adminRepository.findUserForAdmin(userId);
        if (!user) return fail(res, 404, '用户不存在');
        if (user.role === 'admin' || adminRepository.findAdminByUsername(user.username)) {
            return fail(res, 403, '不能删除管理员账号');
        }

        adminRepository.deleteUser(userId);
        ok(res, null, '用户已删除');
    } catch (error) {
        console.error('Admin user delete error:', error);
        fail(res, 500, '无法删除用户');
    }
});

module.exports = router;
