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

            CREATE TABLE plaza_cards (
                message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
                category TEXT NOT NULL CHECK(category IN ('creative','chat')),
                has_title INTEGER NOT NULL CHECK(has_title IN (0,1)),
                asset_id TEXT REFERENCES article_assets(id) ON DELETE SET NULL
            );
            CREATE INDEX plaza_cards_category ON plaza_cards(category, message_id);
            CREATE INDEX plaza_cards_asset ON plaza_cards(asset_id);
            CREATE TABLE plaza_bookmarks (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(user_id, message_id)
            );
            CREATE INDEX plaza_bookmarks_message ON plaza_bookmarks(message_id);

            CREATE TABLE drift_bookmarks (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                bottle_id INTEGER NOT NULL REFERENCES drift_bottles(id) ON DELETE CASCADE,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(user_id, bottle_id)
            );
            CREATE INDEX drift_bookmarks_bottle ON drift_bookmarks(bottle_id);
        `);
    }
};
