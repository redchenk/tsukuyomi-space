const { randomUUID } = require('node:crypto');
const store = require('./redis-store');
const notifications = require('../repositories/notification-repository');

const PAGE_SIZE = 8;
const MAX_RECIPIENTS = 10000;
const PREVIEW_SECONDS = 600;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

function filters({ search = '', role = 'all' }) {
    if (typeof search !== 'string' || search.length > 120 || !['all', 'user', 'admin'].includes(role)) {
        fail('筛选条件无效');
    }
    return { search: search.trim(), role };
}

function listRecipients(query) {
    const page = Number(query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail('分页参数无效');
    const result = notifications.siteMessageRecipients({
        ...filters(query), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE
    });
    return { ...result, page, totalPages: Math.max(1, Math.ceil(result.total / PAGE_SIZE)) };
}

function resolveAudience(audience) {
    if (audience?.mode === 'selected') {
        const ids = audience.userIds;
        if (!Array.isArray(ids) || !ids.length || ids.length > MAX_RECIPIENTS ||
            ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 128)) fail('请选择有效的收件用户');
        return { ids: [...new Set(ids)] };
    }
    // An incomplete filter must not silently turn into a site-wide send.
    if (audience?.mode !== 'filtered' || typeof audience.search !== 'string' || !audience.role) fail('请选择收件人');
    return filters(audience);
}

async function preview(creator, input) {
    const subject = typeof input?.subject === 'string' ? input.subject.trim() : '';
    const body = typeof input?.body === 'string' ? input.body.replace(/\r\n?/g, '\n').trim() : '';
    if (!subject || subject.length > 120 || /[\u0000-\u001f\u007f]/.test(subject)) fail('主题需为 1–120 个字符，不能包含换行');
    if (!body || body.length > 5000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) fail('正文需为 1–5000 个有效字符');
    const actionUrl = typeof input.actionUrl === 'string' ? input.actionUrl.trim() : '';
    if (actionUrl && (actionUrl.length > 1000 || !/^\/(?!\/)/.test(actionUrl) || /[\\\u0000-\u001f\u007f]/.test(actionUrl)
        || new URL(actionUrl, 'https://site.invalid').pathname.startsWith('//'))) {
        fail('请填写以 / 开头的站内路径');
    }
    const audience = resolveAudience(input.audience);
    const { items, total } = notifications.siteMessageRecipients({ ...audience, limit: MAX_RECIPIENTS });
    if (total > MAX_RECIPIENTS) fail('单次最多发送给 10000 人，请缩小筛选范围。');
    if (!total || (audience.ids && total !== audience.ids.length) || items.length !== total) {
        fail('收件人状态已变化，请重新预览。', 409);
    }

    const id = randomUUID();
    const message = { subject, body, actionUrl };
    await store.setJson(`site-message:${creator}:${id}`, { ...message, userIds: items.map(user => user.id) }, PREVIEW_SECONDS);
    const selection = audience.ids ? { mode: 'selected' } : { mode: 'filtered', ...audience };
    return { campaign: { id, ...message, total, audience: selection }, recipients: items.slice(0, 20) };
}

async function send(creator, id) {
    if (!/^[a-f0-9-]{36}$/.test(id)) fail('请求标识无效，请重新预览');
    const key = `site-message:${creator}:${id}`;
    const draft = await store.getJson(key);
    if (draft?.sent) return { total: draft.total };
    // One confirmation consumes the exact preview, even across concurrent requests.
    if (!draft || !await store.deleteIfEqual(key, JSON.stringify(draft))) {
        fail('预览已失效或正在发送，请核对发送结果。', 409);
    }
    const result = notifications.deliverSiteMessage(draft);
    await store.setJson(key, { sent: true, total: result.total }, PREVIEW_SECONDS);
    return result;
}

module.exports = { listRecipients, preview, send };
