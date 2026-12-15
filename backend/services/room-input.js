const MAX_CHAT_CONTENT_LENGTH = 200000;
const MAX_DIARY_ENTRY_BYTES = 256 * 1024;

function normalizeDiaryId(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\u0000-\u001f\u007f]/u.test(value)) {
        const error = new Error('日记标识无效');
        error.statusCode = 400;
        throw error;
    }
    return value.trim();
}

function normalizeDiarySyncEntry(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.content !== 'string') {
        const error = new Error('日记内容格式无效');
        error.statusCode = 400;
        throw error;
    }
    const entry = { ...value, diaryId: normalizeDiaryId(value.diaryId) };
    if (Buffer.byteLength(JSON.stringify(entry), 'utf8') > MAX_DIARY_ENTRY_BYTES) {
        const error = new Error('单篇日记超过同步上限，请先导出存档备份');
        error.statusCode = 413;
        throw error;
    }
    return entry;
}

function normalizeChatContent(value, field) {
    if (typeof value !== 'string') {
        const error = new Error(`${field} must be a string`);
        error.statusCode = 400;
        throw error;
    }
    const content = value.trim();
    if (!content) {
        const error = new Error(`${field} cannot be empty`);
        error.statusCode = 422;
        throw error;
    }
    if (content.length > MAX_CHAT_CONTENT_LENGTH) {
        const error = new Error(`${field} is too long`);
        error.statusCode = 413;
        throw error;
    }
    return content;
}

function normalizeOptionalChatContent(value, field) {
    if (value === '') return '';
    return normalizeChatContent(value, field);
}

function normalizeTurnId(value) {
    const turnId = String(value || '').trim();
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(turnId)) {
        const error = new Error('turnId is invalid');
        error.statusCode = 400;
        throw error;
    }
    return turnId;
}

function normalizeShareKey(value) {
    const shareKey = String(value || '').trim();
    return /^[A-Za-z0-9_-]{20,80}$/.test(shareKey) ? shareKey : '';
}

module.exports = {
    MAX_CHAT_CONTENT_LENGTH, normalizeChatContent, normalizeOptionalChatContent,
    normalizeDiaryId, normalizeDiarySyncEntry, normalizeTurnId, normalizeShareKey
};
