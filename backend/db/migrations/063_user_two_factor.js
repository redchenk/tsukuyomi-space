module.exports = {
    version: '063',
    name: 'user_two_factor',
    up(db) {
        db.exec(`
            CREATE TABLE user_two_factor (
                user_id TEXT PRIMARY KEY,
                version TEXT NOT NULL,
                secret TEXT,
                recovery TEXT NOT NULL,
                last_step INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
        `);
    }
};
