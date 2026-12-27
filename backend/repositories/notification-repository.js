const db = require('../db');
const { safeJsonParse } = require('../validators');

function normalizeNotification(row) {
    if (!row) return null;
    return {
        ...row,
        metadata: safeJsonParse(row.metadata, {}),
        unread: !row.read_at
    };
}

function createNotification({
    userId,
    actorId = null,
    type,
    title,
    content = '',
    link = '',
    relatedMessageId = null,
    relatedArticleId = null,
    metadata = {}
}) {
    if (!userId || !type || !title) return null;
    if (actorId && actorId === userId) return null;

    return db.transaction(() => {
        // A change of heart should not send the same author a second inbox item or email.
        if (actorId && (type === 'like' || type === 'pixel_art_like') && db.prepare(`
            SELECT 1 FROM notifications WHERE user_id = ? AND actor_id = ? AND type = ?
                AND link = ? AND related_message_id IS ? LIMIT 1
        `).get(userId, actorId, type, link, relatedMessageId)) return null;
        const result = db.prepare(`
            INSERT INTO notifications (
                user_id, actor_id, type, title, content, link,
                related_message_id, related_article_id, metadata
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            userId,
            actorId,
            type,
            title,
            content || '',
            link || '',
            relatedMessageId,
            relatedArticleId,
            JSON.stringify(metadata || {})
        );

        const notification = findNotificationById(result.lastInsertRowid, userId);
        require('../services/fushi-events').enqueueNotification(notification);
        return notification;
    })();
}

// Reuse the same fixed predicates for page totals and rows. The header badge
// always represents the whole inbox, even when a filter is active.
const aboutWork = "(n.related_article_id IS NOT NULL OR n.type = 'pixel_art_like' OR COALESCE(n.link, '') LIKE '/gallery%')";
const inboxFilters = Object.freeze({
    all: '1 = 1',
    unread: 'n.read_at IS NULL',
    works: aboutWork,
    social: 'n.actor_id IS NOT NULL AND NOT ' + aboutWork,
    system: 'n.actor_id IS NULL AND NOT ' + aboutWork
});
function inboxCondition(scope) {
    return typeof scope === 'string' && Object.hasOwn(inboxFilters, scope) ? inboxFilters[scope] : inboxFilters.all;
}

function listNotifications(userId, { limit = 50, offset = 0, scope = 'all' } = {}) {
    return db.prepare(`
        SELECT n.*, u.username AS actor_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS actor_nickname, u.avatar AS actor_avatar
        FROM notifications n
        LEFT JOIN users u ON n.actor_id = u.id
        WHERE n.user_id = ? AND (${inboxCondition(scope)})
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ? OFFSET ?
    `).all(userId, limit, offset).map(normalizeNotification);
}

function notificationCounts(userId, scope = 'all') {
    const row = db.prepare(`
        SELECT
            SUM(CASE WHEN (${inboxCondition(scope)}) THEN 1 ELSE 0 END) AS total,
            SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread
        FROM notifications n
        WHERE n.user_id = ?
    `).get(userId);
    return {
        total: Number(row?.total || 0),
        unread: Number(row?.unread || 0)
    };
}

function unreadSummary(userId) {
    return db.prepare(`
        SELECT COUNT(*) AS count, COALESCE(MAX(id), 0) AS latestUnreadId
        FROM notifications
        WHERE user_id = ? AND read_at IS NULL
    `).get(userId);
}

function unreadCount(userId) {
    return unreadSummary(userId).count;
}

function findNotificationById(id, userId) {
    return normalizeNotification(db.prepare(`
        SELECT n.*, u.username AS actor_username, COALESCE(NULLIF(u.nickname, ''), u.username) AS actor_nickname, u.avatar AS actor_avatar
        FROM notifications n
        LEFT JOIN users u ON n.actor_id = u.id
        WHERE n.id = ? AND n.user_id = ?
    `).get(id, userId));
}

function markNotificationRead(id, userId) {
    db.prepare(`
        UPDATE notifications
        SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
        WHERE id = ? AND user_id = ?
    `).run(id, userId);
    return findNotificationById(id, userId);
}

function markAllRead(userId) {
    return db.prepare(`
        UPDATE notifications
        SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
        WHERE user_id = ? AND read_at IS NULL
    `).run(userId).changes;
}

module.exports = {
    createNotification,
    listNotifications,
    notificationCounts,
    unreadCount,
    unreadSummary,
    findNotificationById,
    markNotificationRead,
    markAllRead
};
