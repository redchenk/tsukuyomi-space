const crypto = require('node:crypto');
const { authenticateToken } = require('../middleware/auth');
const users = require('../repositories/auth-repository');
const browser = require('../services/oauth-browser');
const factors = require('../services/two-factor');
const store = require('../services/redis-store');
const keys = require('../services/passkeys');

const ttl = 180;
const error = (status, message) => Object.assign(new Error(message), { status });
const expired = () => error(410, '登录请求已失效，请重新开始');
const sessionKey = id => 'auth:device:' + id;
const approvalKey = id => 'auth:approval:' + id;

async function session(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{48}$/.test(id)) throw expired();
    const item = await store.getJson(sessionKey(id));
    if (!item || Date.now() >= item.until) throw expired();
    return item;
}

// The QR or the App link only contains the public id. The initiating device
// keeps an independent proof that never crosses the screen or enters a URL.
async function start(req, res, origin) {
    const { kind } = req.body;
    if (!['qr', 'app'].includes(kind)) throw error(400, '登录方式无效');
    const id = crypto.randomBytes(24).toString('hex');
    const secret = kind === 'app' ? crypto.randomBytes(32).toString('hex') : undefined;
    const owner = secret ? browser.bindingForToken(secret) : browser.begin(res);
    const code = crypto.randomInt(1000000).toString().padStart(6, '0');
    const until = Date.now() + ttl * 1000;
    await store.setJson(sessionKey(id), { owner, kind, code, until, origin }, ttl);
    await store.setJson(approvalKey(id), { status: 'waiting' }, ttl);
    return { id, code, secret, ttl };
}

async function owned(req, origin) {
    const item = await session(req.body.id);
    const owner = item.kind === 'qr' ? browser.readBinding(req) : browser.bindingForToken(req.body.secret);
    if (origin !== item.origin || !owner || owner !== item.owner) throw expired();
    return item;
}

async function decide(id, item, user, credentialId) {
    // Only one scanner / browser may make the decision, including denial.
    const approval = approvalKey(id);
    if (!await store.deleteIfEqual(approval, JSON.stringify({ status: 'waiting' }))) throw expired();
    const answer = user ? { status: 'approved', userId: user.id, binding: factors.binding(user), credentialId }
        : { status: 'denied' };
    await store.setJson(approval, answer, Math.max(1, Math.ceil((item.until - Date.now()) / 1000)));
    return { status: answer.status };
}

async function checkApp(id, origin, code) {
    const item = await session(id);
    if (item.kind !== 'app' || item.origin !== origin) throw expired();
    if (code !== undefined) {
        const attempts = await store.incrementWithTtl('auth:app-code:' + id, ttl);
        if (attempts.count > 5) throw error(429, '请在 App 重新发起登录');
        if (code !== item.code) throw error(400, '核对码不正确');
    }
    return item;
}

module.exports = function deviceLogin(router, { setUserLoginSession, safeRedirectPath, isUserMissingPublicEmail }) {
    function account(id) {
        const user = users.findUserById(id);
        if (!user || user.role === 'banned') throw error(403, '账号不可用');
        if (isUserMissingPublicEmail(user)) throw error(403, '请先为当前账号绑定邮箱');
        return user;
    }
    async function finish(req, res, user) {
        if (await factors.challenge(res, user, safeRedirectPath(req.body.redirect))) {
            res.status(428).json({ success: false, twoFactorRequired: true, message: '请完成二次验证' });
            return;
        }
        return { user: setUserLoginSession(req, res, user) };
    }
    function post(path, callback, authenticated = false) {
        router.post(path, ...(authenticated ? [authenticateToken] : []), async (req, res) => {
            try {
                const { rpID, origin } = keys.relyingParty(req);
                if (!req.body || typeof req.body !== 'object') throw error(400, '请求无效');
                if (authenticated) account(req.user.id);
                const data = await callback(req, res, rpID, origin);
                if (!res.headersSent) res.json({ success: true, data });
            } catch (err) {
                res.status(err.status || 503).json({ success: false, message: err.status ? err.message : '登录服务暂不可用' });
            }
        });
    }

    post('/passkeys/list', (req, res, rp) => ({ keys: keys.list(req.user.id, rp), factor: factors.status(req.user.id).enabled }), true);
    post('/passkeys/enroll/options', keys.enrollOptions, true);
    post('/passkeys/enroll', (req, res, rp) => keys.enroll(req, rp), true);
    post('/passkeys/remove', (req, res, rp) => keys.remove(req, rp), true);
    post('/passkeys/login/options', async (req, res, rp, origin) => {
        const { deviceId, code } = req.body;
        if (deviceId != null) await checkApp(deviceId, origin, code ?? '');
        return keys.loginOptions(req, res, rp, deviceId);
    });
    post('/passkeys/login', async (req, res, rp, origin) => {
        const { userId, credentialId, deviceId } = await keys.login(req, rp);
        const user = account(userId);
        if (!deviceId) return finish(req, res, user);
        const item = await checkApp(deviceId, origin);
        return decide(deviceId, item, account(userId), credentialId);
    });

    post('/device/start', (req, res, rp, origin) => start(req, res, origin));
    post('/device/inspect', async req => {
        const item = await session(req.body.id);
        const decision = await store.getJson(approvalKey(req.body.id));
        if (item.kind !== 'qr' || decision?.status !== 'waiting') throw expired();
        return { site: item.origin, code: item.code, until: item.until };
    }, true);
    post('/device/approve', async req => {
        const { id, code, allow } = req.body;
        const item = await session(id);
        if (item.kind !== 'qr' || item.code !== code || typeof allow !== 'boolean') throw expired();
        return decide(id, item, allow ? account(req.user.id) : null);
    }, true);
    post('/device/cancel', async (req, res, rp, origin) => {
        const item = await owned(req, origin);
        await store.deleteIfEqual(sessionKey(req.body.id), JSON.stringify(item));
        return {};
    });
    post('/device/status', async (req, res, rp, origin) => {
        const item = await owned(req, origin);
        const approval = await store.getJson(approvalKey(req.body.id));
        const name = approval?.status === 'approved' && item.kind === 'qr' ? account(approval.userId).username : undefined;
        return { status: approval?.status || 'waiting', name };
    });
    post('/device/consume', async (req, res, rp, origin) => {
        const item = await owned(req, origin);
        const approval = await store.getJson(approvalKey(req.body.id));
        if (approval?.status !== 'approved' || !await store.deleteIfEqual(sessionKey(req.body.id), JSON.stringify(item))) throw expired();
        const user = account(approval.userId);
        if (approval.binding !== factors.binding(user)) throw expired();
        if (item.kind === 'app' && keys.credential(approval.credentialId, rp)?.user_id !== user.id) throw expired();
        return finish(req, res, user);
    });
};
