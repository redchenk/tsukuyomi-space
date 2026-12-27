module.exports = {
    version: '062',
    name: 'gallery_discussion',
    up(db) {
        db.exec(`
            CREATE TABLE gallery_comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                asset_id TEXT NOT NULL REFERENCES article_assets(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                reply_to_id INTEGER REFERENCES gallery_comments(id) ON DELETE SET NULL,
                content TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('pending','approved')),
                request_id TEXT NOT NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, request_id)
            );
            CREATE INDEX gallery_discussion_page ON gallery_comments(asset_id, status, id DESC);
            CREATE INDEX gallery_discussion_review ON gallery_comments(status, id DESC);
            CREATE INDEX gallery_discussion_parent ON gallery_comments(reply_to_id);
            CREATE TABLE gallery_comment_likes (
                comment_id INTEGER NOT NULL REFERENCES gallery_comments(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                PRIMARY KEY (comment_id, user_id)
            );
            CREATE INDEX gallery_discussion_by_user ON gallery_comment_likes(user_id);
            CREATE TABLE gallery_bookmarks (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                asset_id TEXT NOT NULL REFERENCES article_assets(id) ON DELETE CASCADE,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, asset_id)
            );
            CREATE INDEX gallery_bookmark_asset ON gallery_bookmarks(asset_id);
        `);
    }
};
