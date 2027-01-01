const crypto = require('node:crypto');
const express = require('express');
const client = require('../services/afdian-client');
const afdian = require('../services/afdian');
const auth = require('../repositories/auth-repository');
const authState = require('../services/auth-state');
const browser = require('../services/oauth-browser');
const { authenticateToken } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/security');
const { rejectDuplicateJsonKeys } = require('../services/json-security');
const { setNoStore } = require('../services/public-cache');

const oauth = express.Router();
oauth.use(authenticateToken, (req, res, next) => {
    res.set('Referrer-Policy', 'no-referrer');
    next();
});
const callback = origin => origin + '/api/auth/oauth/afdian/callback';
const back = (res, result) => res.redirect('/payments?afdian=' + result + '#topup');

oauth.get('/start', async (req, res) => {
    const config = client.configuration();
    if (!config) return back(res, 'unavailable');
    try {
        const site = req.query.site ?? config.origins[0];
        if (!config.origins.includes(site)) return back(res, 'failed');
        const redirectUri = callback(site);
        const state = crypto.randomBytes(32).toString('hex');
        await authState.createOAuthState({ state, provider: 'afdian', browserBinding: browser.begin(res),
            userId: req.user.id, action: 'bind', redirectUri, redirectPath: '/payments' });
        res.redirect(client.authorizationUrl(config, redirectUri, state));
    } catch { back(res, 'failed'); }
});

oauth.get('/callback', async (req, res) => {
    const config = client.configuration();
    if (!config) return back(res, 'unavailable');
    try {
        const { state, code } = req.query;
        if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)) return back(res, 'failed');
        const flow = await authState.consumeOAuthState(state, 'afdian', browser.readBinding(req), req.user.id);
        if (!flow || flow.action !== 'bind' || !config.origins.some(site => callback(site) === flow.redirectUri)) return back(res, 'failed');
        browser.clear(res);
        if (req.query.error || typeof code !== 'string' || !code.trim() || code.length > 2048) return back(res, 'failed');
        const providerUserId = await client.exchange(config, flow.redirectUri, code);
        auth.linkOAuthAccount({ userId: req.user.id, provider: 'afdian', providerUserId });
    } catch (error) {
        return back(res, error.status === 409 || error.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'conflict' : 'failed');
    }
    // Linking is already committed. A provider outage must not undo it.
    try {
        await afdian.sync(config, req.user.id);
        return back(res, 'linked');
    } catch { return back(res, 'retry'); }
});

// Mounted after authenticateToken and the standard browser write guard.
const payments = express.Router();
payments.get('/', (req, res) => {
    res.json({ success: true, data: afdian.status(req.user.id, client.configuration()) });
});
payments.post('/sync', createRateLimiter({ keyPrefix: 'afdian-sync', windowMs: 60000, max: 5, keyGenerator: req => req.user.id }),
    async (req, res) => {
        const config = client.configuration();
        if (!config) return res.status(503).json({ success: false, message: '爱发电充值暂未开放' });
        const input = req.body ?? {};
        if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'orderId')
            || (input.orderId !== undefined && !client.validOrderId(input.orderId))) {
            return res.status(400).json({ success: false, message: '请检查爱发电订单号' });
        }
        try {
            const result = await afdian.sync(config, req.user.id, input.orderId);
            if (!result) return res.status(409).json({ success: false, message: '请先绑定爱发电账号' });
            res.json({ success: true, data: result });
        } catch { res.status(503).json({ success: false, message: '暂时无法核对爱发电订单，请稍后重试' }); }
    });

// The dashboard sample is a connection check, never a payment.
function dashboardSample(order) {
    return order.out_trade_no === '202106232138371083454010626'
        && order.user_id === 'adf397fe8374811eaacee52540025c377'
        && order.plan_id === 'a45353328af911eb973052540025c377'
        && order.status === 2 && order.product_type === 0 && order.total_amount === '5.00';
}

// The callback is unsigned. Only the trade number is used for order lookup.
const webhook = express.Router({ strict: true, caseSensitive: true });
const reject = (res, status) => res.status(status).json({ ec: status, em: 'failed' });
webhook.post('/afdian/webhook', (req, res, next) => {
    setNoStore(res, { 'X-Robots-Tag': 'noindex' });
    if (!req.is('application/json')) return reject(res, 415);
    next();
}, createRateLimiter({ keyPrefix: 'afdian-notify', windowMs: 60000, max: 60 }),
createRateLimiter({ keyPrefix: 'afdian-global', windowMs: 60000, max: 180, keyGenerator: () => 'all' }),
express.json({ limit: '16kb', verify: rejectDuplicateJsonKeys }), async (req, res) => {
    const config = client.webhookConfiguration();
    if (!config) return reject(res, 503);
    const data = req.body?.data, id = data?.order?.out_trade_no;
    if (data?.type !== 'order' || !client.validOrderId(id)) return reject(res, 400);
    try {
        if (dashboardSample(data.order)) {
            await client.ping(config);
            console.info('Afdian dashboard test passed (signed ping, no credit)');
        } else {
            await afdian.notify(config, id);
        }
        res.json({ ec: 200, em: '' });
    } catch { reject(res, 503); }
}, (error, req, res, next) => reject(res, error.type === 'entity.too.large' ? 413 : 400));

module.exports = { oauth, payments, webhook };
