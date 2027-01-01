const db = require('../db');
const auth = require('../repositories/auth-repository');
const client = require('./afdian-client');
const site = require('./site-wallet');
const { amount, cents } = require('./payments');

function binding(userId) {
    return auth.listOAuthAccountsByUser(userId).find(row => row.provider === 'afdian')?.provider_user_id;
}

function status(userId, config) {
    const orders = db.prepare(`SELECT order_id, title, amount_cents, credit_cents, credited_at FROM afdian_orders
        WHERE user_id = ? AND credited_at IS NOT NULL ORDER BY credited_at DESC, order_id DESC LIMIT 10`).all(userId);
    return {
        userId, enabled: Boolean(config), bindingOrigins: config?.origins || [],
        linked: Boolean(binding(userId)),
        products: (config?.products || []).filter(p => p.selling !== false).map(p => ({
            title: p.title, url: p.url, price: amount(p.priceCents), credit: amount(p.creditCents)
        })),
        orders: orders.map(o => ({ id: o.order_id, title: o.title, amount: amount(o.amount_cents),
            credit: amount(o.credit_cents), creditedAt: o.credited_at }))
    };
}

// Only a single unit of a dedicated sale SKU qualifies. Regular support,
// custom amounts, multi-item baskets and redeem codes never enter the wallet.
function productFor(config, order) {
    if (order.status !== 2 || order.product_type !== 1 || (order.redeem_id != null && order.redeem_id !== '')
        || !Array.isArray(order.sku_detail) || order.sku_detail.length !== 1 || order.sku_detail[0]?.count !== 1) return;
    const product = config.products.find(p => p.planId === order.plan_id && p.skuId === order.sku_detail[0].sku_id);
    if (!product) return;
    try {
        if (cents(order.total_amount) === product.priceCents) return product;
    } catch { /* Never round invalid upstream amounts. */ }
}

// Only called with rows from the authenticated server-to-server query. Do not
// hold a database transaction open across an OAuth exchange or order lookup.
function apply(config, order, expectedUser = null) {
    const product = productFor(config, order);
    if (!product) return false;
    const buyer = client.buyerHash(order.user_private_id);
    if (!buyer) throw new Error('Afdian order has no buyer');
    const id = order.out_trade_no;
    return site.ledger.atomic(() => {
        const owner = auth.findOAuthAccount('afdian', buyer)?.user_id;
        if (expectedUser && expectedUser !== owner) return false;
        const saved = db.prepare('SELECT * FROM afdian_orders WHERE order_id = ?').get(id);
        if (saved) {
            if (saved.creator_id !== config.creatorId || saved.buyer_hash !== buyer || saved.plan_id !== product.planId
                || saved.sku_id !== product.skuId || saved.amount_cents !== product.priceCents) {
                throw new Error('Afdian order identity conflict');
            }
            // A deleted site account leaves user_id NULL. Never reassign its payments.
            if (saved.credited_at !== null) return false;
        } else {
            db.prepare(`INSERT INTO afdian_orders (order_id, creator_id, buyer_hash, plan_id, sku_id, title,
                amount_cents, credit_cents, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(id, config.creatorId, buyer, product.planId, product.skuId, product.title,
                    product.priceCents, product.creditCents, Date.now());
        }
        if (!owner) return false;
        site.wallet(owner);
        const result = site.ledger.creditVerifiedEvent({ verified: true, source_id: 'site-afdian-production',
            event_id: id, order_id: id, user_id: owner, currency: 'CNY',
            money_atoms: (BigInt(saved?.credit_cents ?? product.creditCents) * 10000000n).toString() });
        const updated = db.prepare('UPDATE afdian_orders SET user_id = ?, credited_at = ? WHERE order_id = ? AND credited_at IS NULL')
            .run(owner, Date.now(), id);
        if (updated.changes !== 1) throw new Error('Afdian order state conflict');
        return result.credited;
    });
}

async function notify(config, id) {
    const [order] = await client.query(config, [id]);
    if (!order || order.status !== 2) throw new Error('Afdian order not confirmed');
    apply(config, order);
}

// query-order supports a comma-separated list of order numbers, but has no
// buyer filter. Neither the recent page nor other buyers' results leave here.
async function sync(config, userId, id) {
    const buyer = binding(userId);
    if (!buyer) return null;
    const pending = id ? [] : db.prepare(`SELECT order_id FROM afdian_orders
        WHERE buyer_hash = ? AND creator_id = ? AND credited_at IS NULL ORDER BY verified_at LIMIT 50`)
        .all(buyer, config.creatorId).map(row => row.order_id);
    const rows = await client.query(config, id ? [id] : []);
    const missing = pending.filter(no => !rows.some(row => row.out_trade_no === no));
    if (missing.length) rows.push(...await client.query(config, missing));
    let credited = 0;
    for (const row of rows) {
        if (client.buyerHash(row.user_private_id) === buyer && apply(config, row, userId)) credited++;
    }
    return { credited };
}

module.exports = { status, notify, sync };
