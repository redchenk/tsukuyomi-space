const { parsePositiveInt, publicEmail } = require('../validators');

function ok(res, data = null, message = '操作成功') {
    res.json({ success: true, message, data });
}

function fail(res, status, message, code = '') {
    res.status(status).json({ success: false, message, ...(code ? { code } : {}) });
}

function asInt(value) {
    return parsePositiveInt(value, null);
}

function sanitizeUser(user) {
    const email = publicEmail(user.email);
    return {
        id: user.id,
        username: user.username,
        nickname: user.nickname || user.username,
        email,
        has_real_email: Boolean(email),
        role: user.role || 'user',
        avatar: user.avatar || '',
        bio: user.bio || '',
        created_at: user.created_at,
        updated_at: user.updated_at
    };
}

module.exports = { ok, fail, asInt, sanitizeUser };
