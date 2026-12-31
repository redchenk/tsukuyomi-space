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
// Announcements remain in System even when linking to the gallery.
const aboutWork = "(n.related_article_id IS NOT NULL OR n.type = 'pixel_art_like' OR (n.type <> 'site_message' AND COALESCE(n.link, '') LIKE '/gallery%'))";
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

const activeUser = "role IN ('user', 'admin', 'super_admin')";
function siteMessageRecipients({ search = '', role = 'all', ids, limit, offset = 0 }) {
    const conditions = [activeUser];
    const params = [];
    if (role === 'user') conditions.push("role = 'user'");
    if (role === 'admin') conditions.push("role IN ('admin', 'super_admin')");
    if (search) {
        conditions.push("instr(lower(id || ' ' || username || ' ' || coalesce(nickname, '') || ' ' || coalesce(email, '')), lower(?)) > 0");
        params.push(search);
    }
    if (ids) {
        conditions.push(`id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
    }
    const where = conditions.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE ${where}`).get(...params).count;
    const items = db.prepare(`
        SELECT id, username, nickname, role FROM users WHERE ${where}
        ORDER BY created_at DESC, id LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    return { items, total };
}

function deliverSiteMessage({ subject, body, actionUrl, userIds }) {
    return db.transaction(() => {
        // Re-check eligibility in the write, without expanding the reviewed list.
        let total = 0;
        for (let start = 0; start < userIds.length; start += 500) {
            const ids = userIds.slice(start, start + 500);
            total += db.prepare(`
                INSERT INTO notifications (user_id, type, title, content, link)
                SELECT id, 'site_message', ?, ?, ? FROM users
                WHERE ${activeUser} AND id IN (${ids.map(() => '?').join(',')})
            `).run(subject, body, actionUrl, ...ids).changes;
        }
        if (total !== userIds.length) {
            throw Object.assign(new Error('收件人状态已变化，请重新预览。'), { status: 409 });
        }
        return { total };
    })();
}

module.exports = {
    siteMessageRecipients,
    deliverSiteMessage,
    createNotification,
    listNotifications,
    notificationCounts,
    unreadCount,
    unreadSummary,
    findNotificationById,
    markNotificationRead,
    markAllRead
};
