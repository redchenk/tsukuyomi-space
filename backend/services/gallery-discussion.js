const db = require('../db');
const assets = require('../repositories/asset-repository');
const notifications = require('../repositories/notification-repository');
const { reviewMessageContent, messageModerationFeedback, readModerationSettings } = require('./message-moderation');
const { digestMatches, messageReviewDigest, messageModerationView } = require('./message-review');

function reject(status, code, message, moderation) {
    throw Object.assign(new Error(message), { status, code, moderation, publicMessage: true });
}

function image(assetId) {
    if (typeof assetId !== 'string' || !assetId.trim() || assetId.length > 200) {
        reject(400, 'INVALID_IMAGE', '无效的图片编号');
    }
    const asset = assets.findGalleryAssetById(assetId);
    if (!asset) reject(404, 'IMAGE_NOT_FOUND', '图片不存在或未公开');
    return asset;
}

function commentId(value) {
    if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
        reject(400, 'INVALID_COMMENT', '无效的评论编号');
    }
    return Number(value);
}

function total(assetId) {
    return db.prepare("SELECT COUNT(*) AS n FROM gallery_comments WHERE asset_id = ? AND status = 'approved'").get(assetId).n;
}

// No email, user tokens, moderation metadata or avatar data blobs on the public wire.
// A reply keeps its own text if the author of the original deletes their message.
const fields = `SELECT c.id, c.content, c.created_at, c.status, c.reply_to_id, c.user_id,
    u.username, COALESCE(NULLIF(u.nickname, ''), u.username) AS nickname,
    CASE WHEN COALESCE(u.avatar,'') <> '' THEN 1 ELSE 0 END AS has_avatar,
    u.updated_at AS avatar_version,
    COALESCE(NULLIF(target.nickname,''),target.username) AS reply_to_name,
    (SELECT COUNT(*) FROM gallery_comment_likes l WHERE l.comment_id=c.id) AS like_count,
    EXISTS(SELECT 1 FROM gallery_comment_likes l WHERE l.comment_id=c.id AND l.user_id=?) AS viewer_liked
    FROM gallery_comments c JOIN users u ON c.user_id=u.id
    LEFT JOIN gallery_comments parent ON parent.id=c.reply_to_id AND parent.asset_id=c.asset_id AND parent.status='approved'
    LEFT JOIN users target ON target.id=parent.user_id`;
function present(row) {
    return { ...row, viewer_liked: Boolean(row.viewer_liked), has_avatar: Boolean(row.has_avatar) };
}

const list = db.transaction((assetId, viewer, query) => {
    image(assetId);
    const before = query.before === undefined ? null : commentId(query.before);
    const limit = query.limit === undefined ? 20 : Math.min(commentId(query.limit), 40);
    const visibility = viewer ? "(c.status='approved' OR c.user_id=?)" : "c.status='approved'";
    const args = [viewer || '', assetId];
    if (viewer) args.push(viewer);
    const anchor = !before && query.anchor !== undefined ? commentId(query.anchor) : null;
    if (before) args.push(before);
    const rows = db.prepare(`${fields} WHERE c.asset_id=? AND ${visibility}
        ${before ? 'AND c.id < ?' : ''} ORDER BY c.id DESC LIMIT ?`).all(...args, limit + 1);
    const items = rows.slice(0, limit).map(present);
    const result = { items, total: total(assetId), next: rows.length > limit ? items.at(-1).id : null };
    // A notification can point several pages back. Keep the normal cursor and
    // return only the requested row with exactly the same visibility check.
    if (anchor) {
        const match = items.find(item => item.id === anchor)
            || db.prepare(`${fields} WHERE c.asset_id=? AND ${visibility} AND c.id=?`).get(...args, anchor);
        result.anchor = match ? present(match) : null;
    }
    return result;
});

function notify(asset, comment) {
    const parent = comment.reply_to_id ? db.prepare(`SELECT user_id FROM gallery_comments
        WHERE id=? AND asset_id=? AND status='approved'`).get(comment.reply_to_id, asset.id) : null;
    const recipient = parent?.user_id || asset.owner_id;
    if (!recipient || recipient === comment.user_id) return;
    const actorName = comment.nickname || comment.username;
    notifications.createNotification({
        userId: recipient, actorId: comment.user_id,
        type: parent ? 'reply' : 'comment',
        title: actorName + (parent ? ' 回复了你的图片评论' : ' 评论了你的图片'),
        content: '打开画廊查看这张图片下的讨论。',
        link: '/gallery?image=' + encodeURIComponent(asset.id) + '&comment=' + comment.id,
        metadata: { kind: 'gallery', assetId: asset.id, commentId: comment.id, actorName }
    });
}

const create = db.transaction((assetId, actor, body, requestId) => {
    const asset = image(assetId);
    if (typeof requestId !== 'string' || !/^[\w-]{12,80}$/.test(requestId)) {
        reject(400, 'INVALID_REQUEST', '无效的请求编号');
    }
    if (typeof body?.content === 'string' && Array.from(body.content.trim()).length > 500) {
        reject(422, 'CONTENT_TOO_LONG', '图片评论最多 500 字');
    }
    const review = reviewMessageContent(body?.content);
    if (!review.accepted) {
        const info = messageModerationFeedback(review);
        reject(422, review.code, info.reasons[0].message, info);
    }
    const reply = body.reply_to_id == null ? null : commentId(body.reply_to_id);
    if (reply && !db.prepare(`SELECT 1 FROM gallery_comments WHERE id=? AND asset_id=? AND status='approved'`).get(reply, assetId)) {
        reject(404, 'PARENT_NOT_FOUND', '原评论已删除或暂未公开');
    }
    const inserted = db.prepare(`INSERT INTO gallery_comments (asset_id,user_id,reply_to_id,content,status,request_id)
        VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,request_id) DO NOTHING`)
        .run(assetId, actor.id, reply, review.content, review.status, requestId).changes;
    const row = db.prepare(`${fields} WHERE c.user_id=? AND c.request_id=? AND c.asset_id=?`)
        .get(actor.id, actor.id, requestId, assetId);
    if (!row || row.content !== review.content || row.reply_to_id !== reply) {
        reject(409, 'REQUEST_REUSED', '此请求编号已用于其他评论');
    }
    if (inserted && row.status === 'approved') notify(asset, row);
    return { item: present(row), total: total(assetId), changed: Boolean(inserted) };
});

const remove = db.transaction((assetId, id, actor) => {
    image(assetId);
    const row = db.prepare('SELECT user_id FROM gallery_comments WHERE asset_id=? AND id=?').get(assetId, commentId(id));
    if (!row) reject(404, 'COMMENT_NOT_FOUND', '评论不存在');
    if (actor.id !== row.user_id && !['admin', 'super_admin'].includes(actor.role)) {
        reject(403, 'FORBIDDEN', '只能删除自己的评论');
    }
    db.prepare('DELETE FROM gallery_comments WHERE asset_id=? AND id=?').run(assetId, id);
    return { id: Number(id), total: total(assetId) };
});

const toggleLike = db.transaction((assetId, rawId, actor, active) => {
    image(assetId);
    const id = commentId(rawId);
    if (!db.prepare("SELECT 1 FROM gallery_comments WHERE asset_id=? AND id=? AND status='approved'").get(assetId, id)) {
        reject(404, 'COMMENT_NOT_FOUND', '评论不存在或未公开');
    }
    db.prepare(active
        ? 'INSERT INTO gallery_comment_likes (comment_id,user_id) VALUES(?,?) ON CONFLICT(comment_id,user_id) DO NOTHING'
        : 'DELETE FROM gallery_comment_likes WHERE comment_id=? AND user_id=?').run(id, actor.id);
    const count = db.prepare('SELECT COUNT(*) AS n FROM gallery_comment_likes WHERE comment_id=?').get(id).n;
    return { id, viewer_liked: active, like_count: count };
});

const bookmark = db.transaction((assetId, actor, active) => {
    image(assetId);
    db.prepare(active
        ? 'INSERT INTO gallery_bookmarks (user_id,asset_id) VALUES(?,?) ON CONFLICT(user_id,asset_id) DO NOTHING'
        : 'DELETE FROM gallery_bookmarks WHERE user_id=? AND asset_id=?').run(actor.id, assetId);
    return { id: assetId, viewer_bookmarked: active };
});

const reviewFrom = `FROM gallery_comments c JOIN users u ON u.id=c.user_id
    JOIN article_assets assets ON assets.id=c.asset_id WHERE ${assets.buildGalleryWhere().where}`;
function stats() {
    const counts = { all: 0, approved: 0, pending: 0 };
    for (const {status, n} of db.prepare(`SELECT c.status, COUNT(*) AS n ${reviewFrom} GROUP BY c.status`).all()) {
        counts[status] = n;
        counts.all += n;
    }
    return counts;
}

function queue({ search, status, offset, limit }) {
    const params = [];
    let from = reviewFrom;
    if (status === 'pending' || status === 'approved') {
        from += ' AND c.status=?';
        params.push(status);
    }
    if (search) {
        from += ' AND (u.username LIKE ? OR u.nickname LIKE ? OR c.content LIKE ?)';
        params.push(...Array(3).fill('%' + search + '%'));
    }
    const settings = readModerationSettings();
    const rows = db.prepare(`SELECT c.id,c.asset_id,c.content,c.status,c.created_at,u.username,u.nickname
        ${from} ORDER BY c.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    return {
        items: rows.map(row => messageModerationView(row, settings)),
        total: db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n
    };
}

const approve = db.transaction((rawId, body) => {
    const id = commentId(rawId);
    const row = db.prepare(`SELECT c.id,c.asset_id,c.content,c.status,c.created_at,c.reply_to_id,c.user_id,u.username,u.nickname
        ${reviewFrom} AND c.id=?`).get(id);
    if (!row) reject(404, 'COMMENT_NOT_FOUND', '评论不存在或图片已隐藏');
    if (!digestMatches(messageReviewDigest(row), body?.reviewDigest)) {
        reject(409, 'MESSAGE_REVIEW_STALE', '评论已变化，请重新审核');
    }
    const review = reviewMessageContent(row.content);
    if (!review.accepted) reject(422, review.code, '评论未通过内容检查');
    if (review.externalHosts?.length && body?.confirmExternalLink !== true) {
        reject(409, 'EXTERNAL_LINK_CONFIRMATION_REQUIRED', '请先确认评论中的外部链接');
    }
    const changed = db.prepare("UPDATE gallery_comments SET status='approved' WHERE id=? AND status='pending'").run(id).changes;
    if (changed) notify(image(row.asset_id), row);
    return { id, changed: Boolean(changed) };
});

module.exports = { create, list, remove, bookmark, toggleLike, stats, queue, approve };
