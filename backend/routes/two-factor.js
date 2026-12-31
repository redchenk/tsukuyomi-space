const { authenticateToken } = require('../middleware/auth');
const factors = require('../services/two-factor');
const users = require('../repositories/auth-repository');

module.exports = function registerTwoFactor(router, { setUserLoginSession, safeRedirectPath }) {
    function handle(fn) {
        return async (req, res) => {
            try {
                res.json({ success: true, data: await fn(req, res) });
            } catch (error) {
                const status = error.status || 503;
                res.status(status).json({ success: false, message: error.status ? error.message : '验证服务暂不可用，请稍后重试' });
            }
        };
    }

    router.get('/two-factor', authenticateToken, handle(req => factors.status(req.user.id)));
    router.post('/two-factor/setup', authenticateToken, handle(factors.start));
    for (const action of ['enable', 'disable']) {
        router.post('/two-factor/' + action, authenticateToken, handle(async (req, res) => {
            const result = await factors[action](req);
            const user = users.findUserById(req.user.id);
            // A new enrollment version invalidates prior sessions, including this one.
            const session = setUserLoginSession(req, res, user);
            return { ...result, ...factors.status(user.id), user: session };
        }));
    }
    router.post('/two-factor/complete', handle(async (req, res) => {
        const { user, redirect, adminLink } = await factors.finish(req, res);
        return { user: setUserLoginSession(req, res, user, adminLink), redirect: safeRedirectPath(redirect) };
    }));
    router.post('/two-factor/cancel', handle(async (req, res) => {
        await factors.cancel(req, res);
        return {};
    }));
};
