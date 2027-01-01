const crypto = require('node:crypto');
const { keyValue, paymentLimits } = require('./payment-config');
const { assertNoDuplicateJsonKeys } = require('./json-security');

const origin = 'https://afdian.com';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validOrderId = value => typeof value === 'string' && /^\d{10,64}$/.test(value);

function buyerHash(value) {
    if (typeof value !== 'string' || !value || value.length > 256 || /[\s\x00-\x1f]/.test(value)) return '';
    return crypto.createHash('sha256').update(value).digest('hex');
}

// A bad or partial configuration must not open a channel or break Alipay.
function configuration() {
    if (process.env.AFDIAN_ENABLED !== 'true') return null;
    try {
        const missing = [];
        const { baseUrl, maxAmountCents } = paymentLimits(missing);
        const clientId = process.env.AFDIAN_CLIENT_ID, creatorId = process.env.AFDIAN_USER_ID;
        const secret = keyValue('AFDIAN_CLIENT_SECRET'), token = keyValue('AFDIAN_API_TOKEN');
        if (missing.length || !identifier(clientId) || !identifier(creatorId) || !secret || !token) return null;
        const origins = [baseUrl];
        for (const entry of (process.env.AFDIAN_ADDITIONAL_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)) {
            const url = new URL(entry);
            if (url.protocol !== 'https:' || url.origin !== entry) return null;
            origins.push(url.origin);
        }
        const json = process.env.AFDIAN_PRODUCTS_JSON;
        assertNoDuplicateJsonKeys(json);
        const products = JSON.parse(json);
        if (!Array.isArray(products) || !products.length || products.length > 20) return null;
        const ids = new Set();
        for (const item of products) {
            const { planId, skuId, priceCents, creditCents, url, title, selling } = item;
            if (!identifier(planId) || !identifier(skuId) || ids.has(skuId)
                || typeof url !== 'string' || url.length > 2048
                || typeof title !== 'string' || !title.trim() || title.length > 60
                || !Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > maxAmountCents
                || !Number.isSafeInteger(creditCents) || creditCents < 1 || creditCents > priceCents
                || (selling !== undefined && typeof selling !== 'boolean')
                || Object.keys(item).some(k => !['planId', 'skuId', 'priceCents', 'creditCents', 'url', 'title', 'selling'].includes(k))) return null;
            const link = new URL(url);
            if (link.origin !== origin || link.username || link.password || link.pathname === '/' || link.pathname.startsWith('//')) return null;
            item.url = link.href;
            ids.add(skuId);
        }
        return { clientId, creatorId, token, secret, products, origins };
    } catch { return null; }
}

// Explicit connection test mode. Never fall back to this on a broken live configuration.
function webhookConfiguration() {
    if (process.env.AFDIAN_ENABLED !== 'false' || process.env.AFDIAN_WEBHOOK_ENABLED !== 'true') return configuration();
    try {
        const creatorId = process.env.AFDIAN_USER_ID, token = keyValue('AFDIAN_API_TOKEN');
        return identifier(creatorId) && token ? { creatorId, token, products: [], connectionOnly: true } : null;
    } catch { return null; }
}

function authorizationUrl(config, redirectUri, state) {
    const url = new URL('/oauth2/authorize', origin);
    url.search = new URLSearchParams({ response_type: 'code', scope: 'basic', client_id: config.clientId,
        redirect_uri: redirectUri, state }).toString();
    return url.href;
}

async function post(path, body) {
    const response = await fetch(origin + path, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
        headers: { 'Content-Type': body instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' },
        body
    });
    if (!response.ok) throw new Error('Afdian request failed');
    const text = await response.text();
    assertNoDuplicateJsonKeys(text);
    const result = JSON.parse(text);
    if (result?.ec !== 200 || (path !== '/api/open/ping' && !result.data)) throw new Error('Afdian rejected request');
    return result.data;
}

async function exchange(config, redirectUri, code) {
    const data = await post('/api/oauth2/access_token', new URLSearchParams({
        grant_type: 'authorization_code', client_id: config.clientId, client_secret: config.secret,
        redirect_uri: redirectUri, code
    }));
    const hash = buyerHash(data.user_private_id);
    if (!hash) throw new Error('Missing Afdian buyer ID');
    return hash;
}

function signedBody(config, values) {
    const params = JSON.stringify(values);
    const ts = Math.floor(Date.now() / 1000);
    const sign = crypto.createHash('md5').update(`${config.token}params${params}ts${ts}user_id${config.creatorId}`).digest('hex');
    return JSON.stringify({ user_id: config.creatorId, params, ts, sign });
}

async function ping(config) {
    // Afdian rejects an empty params object with 400003, even on ping.
    await post('/api/open/ping', signedBody(config, { page: 1 }));
}

async function query(config, ids = []) {
    const body = signedBody(config, ids.length ? { out_trade_no: ids.join(',') } : { page: 1 });
    const data = await post('/api/open/query-order', body);
    if (!Array.isArray(data.list) || data.list.length > 50) throw new Error('Invalid Afdian list');
    const seen = new Set();
    for (const order of data.list) {
        const id = order?.out_trade_no;
        if (!validOrderId(id) || seen.has(id) || (ids.length && !ids.includes(id))) throw new Error('Invalid Afdian result');
        seen.add(id);
    }
    return data.list;
}

module.exports = { configuration, webhookConfiguration, authorizationUrl, exchange, query, ping, buyerHash, validOrderId };
