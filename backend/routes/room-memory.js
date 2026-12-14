const crypto = require('crypto');
const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const roomMemory = require('../services/room-memory');
const roomMemoryEvents = require('../services/room-memory-events');
const roomChatRepository = require('../repositories/room-chat-repository');
const { memoryRetrievalScope } = require('../../shared/room-memory-retrieval.cjs');
const { setNoStore } = require('../services/public-cache');
const { normalizeChatContent, normalizeTurnId, MAX_CHAT_CONTENT_LENGTH } = require('../services/room-input');

const router = express.Router();

function captureCompatibleChatTurn(userId, payload = {}) {
    if (typeof payload.userMessage !== 'string' || typeof payload.assistantReply !== 'string') return [];

    try {
        const suppliedTurnId = String(payload.turnId || '').trim();
        const turnId = suppliedTurnId
            ? normalizeTurnId(suppliedTurnId)
            : `memory-${crypto.randomUUID()}`;
        return roomChatRepository.saveTurn(userId, {
            turnId,
            userMessage: normalizeChatContent(payload.userMessage, 'userMessage'),
            assistantMessage: normalizeChatContent(payload.assistantReply, 'assistantReply')
        });
    } catch (_) {
        return [];
    }
}

async function sendMemoryStatus(req, res) {
    setNoStore(res);
    const sync = await roomMemory.syncPendingUserMemories(req.user.id, { limit: 20 }).catch((error) => ({
        enabled: true,
        attempted: 0,
        synced: 0,
        failed: 1,
        error: error.message
    }));
    const stats = roomMemory.memoryStats(req.user.id);
    if (stats.localIntelligence) {
        try {
            stats.localIntelligence.ready = (await require('../services/room-local-client').request('/health', {}, 350)).ready === true;
        } catch { stats.localIntelligence.ready = false; }
    }
    res.json({
        success: true,
        data: {
            mode: 'server-vector',
            scope: 'per-user',
            ...stats,
            sync
        }
    });
}

// Keep chat text and snapshot IDs out of URLs (proxy URI limits and access logs).
// Legacy GET clients still use the same owned retrieval implementation.
function memorySearchParams(req) {
    if (req.method === 'GET') return req.query;
    const params = req.body;
    const invalid = () => { throw Object.assign(new Error('记忆检索参数无效'), { statusCode: 400 }); };
    if (!params || typeof params !== 'object' || Array.isArray(params)) invalid();
    if (params.q !== undefined && (typeof params.q !== 'string' || params.q.length > MAX_CHAT_CONTENT_LENGTH)) invalid();
    for (const key of ['view', 'purpose', 'retrieval', 'type']) {
        if (params[key] !== undefined && (typeof params[key] !== 'string' || params[key].length > 32)) invalid();
    }
    for (const key of ['limit', 'offset']) {
        if (params[key] !== undefined && (!['string', 'number'].includes(typeof params[key]) || !Number.isFinite(Number(params[key])))) invalid();
    }
    memoryRetrievalScope({ excludeTurnIds: params.excludeTurnIds, snapshotIds: params.memoryIds });
    return params;
}

async function sendMemoryList(req, res) {
    setNoStore(res);
    const params = memorySearchParams(req);
    if (params.view === 'manage') {
        return res.json({
            success: true,
            data: roomMemory.listMemoriesForManagement(req.user.id, {
                limit: params.limit,
                offset: params.offset,
                type: params.type,
                q: params.q
            })
        });
    }
    const query = String(params.q || '').trim();
    const limit = params.limit || 50;
    if (query && params.purpose === 'chat') {
        const result = await roomMemory.retrieveChatMemories(req.user.id, query, params.limit,
            { sourceOnly: params.retrieval === 'source', excludeTurnIds: params.excludeTurnIds,
                snapshotIds: params.memoryIds });
        return res.json({ success: true, data: result.memories, continuity: result.continuity, retrieval: result.retrieval });
    }
    const memories = query
        ? await roomMemory.searchMemories(req.user.id, query, limit)
        : await roomMemory.listMemories(req.user.id, { limit, type: params.type });
    res.json({ success: true, data: memories });
}

router.get('/memory/status', authenticateToken, sendMemoryStatus);

router.get('/memory/status/live/:nonce', authenticateToken, sendMemoryStatus);

router.get('/memory', authenticateToken, sendMemoryList);

router.post('/memory/search', authenticateToken, sendMemoryList);

router.get('/memory/live/:nonce', authenticateToken, sendMemoryList);

router.get('/memory/events', authenticateToken, (req, res) => {
    roomMemoryEvents.subscribe(req.user.id, req, res);
});

router.post('/memory/vector-sync', authenticateToken, async (req, res) => {
    try {
        const sync = await roomMemory.syncPendingUserMemories(req.user.id, {
            limit: req.body?.limit || 200,
            force: req.body?.force === true
        });
        roomMemoryEvents.publish(req.user.id, { action: 'vector-synced' });
        res.json({
            success: true,
            data: { ...roomMemory.memoryStats(req.user.id), sync },
            message: sync.failed ? '向量同步部分失败，将在下次检索时继续重试' : '当前账号的向量记忆已同步'
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.message || '向量同步失败' });
    }
});

router.post('/memory/import', authenticateToken, (req, res) => {
    try {
        const result = roomMemory.importMemories(req.user.id, req.body || {});
        if (result.imported) roomMemoryEvents.publish(req.user.id, { action: 'imported', memoryIds: result.memoryIds });
        setNoStore(res);
        res.status(result.imported ? 201 : 200).json({
            success: true,
            data: { imported: result.imported, skipped: result.skipped, count: result.count }
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({
            success: false, message: error.statusCode ? error.message : '无法导入记忆'
        });
    }
});

router.get('/memory/:id', authenticateToken, (req, res) => {
    setNoStore(res);
    const memory = roomMemory.getMemory(req.user.id, String(req.params.id || ''));
    if (!memory) return res.status(404).json({ success: false, message: '记忆不存在' });
    res.json({ success: true, data: memory });
});

router.post('/memory', authenticateToken, async (req, res) => {
    try {
        const chatMessageIds = req.body?.captureChat === false
            ? []
            : captureCompatibleChatTurn(req.user.id, req.body || {});
        if (chatMessageIds.length) {
            roomMemoryEvents.publishChat(req.user.id, { action: 'turn-saved', messageIds: chatMessageIds });
        }
        const result = await roomMemory.recordMemory(req.user.id, req.body || {});
        if (!result) {
            return res.status(202).json({ success: true, data: null, message: '本轮对话没有需要长期保存的记忆' });
        }
        roomMemoryEvents.publish(req.user.id, {
            action: result.action,
            memoryIds: (Array.isArray(result.memory) ? result.memory : [result.memory]).map((item) => item?.id).filter(Boolean)
        });
        res.status(result.action === 'created' ? 201 : 200).json({
            success: true,
            data: result.memory,
            message: result.action === 'merged' ? '记忆已合并更新' : '记忆已保存'
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : '无法保存记忆'
        });
    }
});

// The public CDN rejects PATCH before it reaches the origin. Accept PUT for
// the settings editor while retaining PATCH for existing direct API clients.
router.route('/memory/:id').put(authenticateToken, updateMemory).patch(authenticateToken, updateMemory);

async function updateMemory(req, res) {
    try {
        const memory = await roomMemory.updateMemory(req.user.id, String(req.params.id || ''), req.body || {});
        if (memory) roomMemoryEvents.publish(req.user.id, { action: 'updated', memoryIds: [memory.id] });
        if (!memory) return res.status(404).json({ success: false, message: '记忆不存在' });
        res.json({ success: true, data: memory, message: '记忆已更新' });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '无法更新记忆' });
    }
}

router.delete('/memory/:id', authenticateToken, async (req, res) => {
    const count = await roomMemory.deleteMemory(req.user.id, String(req.params.id || ''));
    if (count) roomMemoryEvents.publish(req.user.id, { action: 'deleted', memoryIds: [req.params.id] });
    if (!count) return res.status(404).json({ success: false, message: '记忆不存在' });
    res.json({ success: true, data: { count }, message: '记忆已删除' });
});

router.delete('/memory', authenticateToken, async (req, res) => {
    if (req.query.expectedUserId !== undefined && req.query.expectedUserId !== req.user.id) {
        return res.status(409).json({ success: false, message: '登录账号已变更，请重新确认要清空的记忆' });
    }
    const count = await roomMemory.clearMemories(req.user.id);
    roomMemoryEvents.publish(req.user.id, { action: 'cleared' });
    res.json({ success: true, data: { count }, message: '记忆已清空' });
});

async function sendPersonaMemories(req, res) {
    setNoStore(res);
    const params = memorySearchParams(req);
    try {
        const query = String(params.q || '').trim();
        const limit = params.limit || 5;
        const memories = await roomMemory.searchPersonaMemories(query, limit);
        res.json({ success: true, data: memories });
    } catch (error) {
        res.json({ success: true, data: [] });
    }
}

router.get('/persona-memory', sendPersonaMemories);
router.get('/persona-memory/live/:nonce', sendPersonaMemories);
router.post('/persona-memory/search', sendPersonaMemories);

module.exports = router;
