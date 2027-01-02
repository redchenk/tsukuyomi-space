module.exports = {
    version: '065',
    name: 'user_passkeys',
    up(db) {
        db.exec(`
            CREATE TABLE user_passkeys (
                credential_id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                rp_id TEXT NOT NULL,
                public_key TEXT NOT NULL,
                sign_count INTEGER NOT NULL CHECK(sign_count >= 0),
                created_ms INTEGER NOT NULL,
                used_ms INTEGER
            );
            CREATE INDEX idx_passkey_owner ON user_passkeys(user_id, rp_id);
        `);
    }
};
