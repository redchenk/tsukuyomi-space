CREATE TABLE user_passkeys (
    credential_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    rp_id TEXT NOT NULL,
    public_key TEXT NOT NULL,
    sign_count BIGINT NOT NULL CHECK(sign_count >= 0),
    created_ms BIGINT NOT NULL,
    used_ms BIGINT
);
CREATE INDEX idx_passkey_owner ON user_passkeys(user_id, rp_id);
-- Apply relations after the snapshot rows are loaded.
ALTER TABLE user_passkeys ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
