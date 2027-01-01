module.exports = {
    version: '064',
    name: 'afdian_orders',
    up(db) {
        db.exec(`
            CREATE UNIQUE INDEX idx_afdian_account ON user_oauth_accounts(user_id) WHERE provider = 'afdian';
            CREATE TABLE afdian_orders (
                order_id TEXT PRIMARY KEY NOT NULL,
                creator_id TEXT NOT NULL,
                buyer_hash TEXT NOT NULL CHECK(length(buyer_hash) = 64),
                plan_id TEXT NOT NULL,
                sku_id TEXT NOT NULL,
                title TEXT NOT NULL,
                amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
                credit_cents INTEGER NOT NULL CHECK(credit_cents > 0 AND credit_cents <= amount_cents),
                verified_at INTEGER NOT NULL,
                user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
                credited_at INTEGER,
                CHECK(user_id IS NULL OR credited_at IS NOT NULL)
            );
            CREATE INDEX idx_afdian_pending ON afdian_orders(buyer_hash, verified_at) WHERE credited_at IS NULL;
            CREATE INDEX idx_afdian_history ON afdian_orders(user_id, credited_at DESC);
        `);
    }
};
