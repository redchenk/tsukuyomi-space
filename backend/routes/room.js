const { assertPublicText } = require('../services/text-moderation');
const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const { isAllowedOrigin } = require('../middleware/security');
const roomMemory = require('../services/room-memory');
const roomMemoryEvents = require('../services/room-memory-events');
const assetRepository = require('../repositories/asset-repository');
const roomChatRepository = require('../repositories/room-chat-repository');
const roomShareRepository = require('../repositories/room-share-repository');
const roomDiaryRepository = require('../repositories/room-diary-repository');
const userGrowth = require('../services/user-growth');
const roomImages = require('../services/room-chat-images');
const modelCatalog = require('../services/room-model-catalog');
const { setNoStore } = require('../services/public-cache');
const { cleanShareText, normalizeShareScene } = require('../services/room-scene');
const { normalizeChatContent, normalizeOptionalChatContent, normalizeTurnId, normalizeShareKey,
    normalizeDiaryId, normalizeDiarySyncEntry } = require('../services/room-input');
const { sendWorld } = require('./room-world');
const memoryRouter = require('./room-memory');

const router = express.Router();
const ROOM_SHARE_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function publicRoomShare(share) {
    if (!share) return null;
    return {
        shareKey: share.shareKey,
        turnId: share.turnId,
        title: share.title,
        userMessage: share.userMessage,
        assistantMessage: share.assistantMessage,
        scene: share.scene,
        ogImageUrl: share.ogImageUrl,
        author: share.author,
        avatar: share.avatar,
        createdAt: share.createdAt,
        updatedAt: share.updatedAt,
        path: `/room/shared/${encodeURIComponent(share.shareKey)}`
    };
}

router.get('/world', sendWorld);

router.get('/world/live/:nonce', sendWorld);

function catalogError(res, error) {
    const status = error.statusCode || (error.code === 'RATE_LIMIT' ? 429 : ['KEY_REQUIRED', 'INVALID_KEY', 'INVALID_CURSOR', 'INVALID_ENDPOINT', 'UNSUPPORTED', 'WORKSPACE_REQUIRED'].includes(error.code) ? 400 : 502);
    res.status(status).json({ success: false, code: error.code || 'NETWORK_FAILED', message: error.message });
}
router.post('/models/list', async (req, res) => {
    setNoStore(res);
    // Guests also use this read-only route. An arbitrary Bearer header must
    // not exempt it from the browser's trusted context checks.
    const origin = String(req.headers.origin || '');
    if (req.headers['x-requested-with'] !== 'XMLHttpRequest'
        || !(origin ? isAllowedOrigin(origin, req) : req.headers['sec-fetch-site'] === 'same-origin'))
        return res.status(403).json({ success: false, code: 'UNTRUSTED_REQUEST', message: '模型列表请求来源不受信任。' });
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).some(key => !['apiUrl', 'apiKey', 'workspaceId', 'cursor'].includes(key)))
        return res.status(400).json({ success: false, code: 'INVALID_REQUEST', message: '模型列表参数无效。' });
    const controller = new AbortController();
    const closed = () => { if (!res.writableFinished) controller.abort(); };
    res.once('close', closed);
    try { res.json({ success: true, data: await modelCatalog.page(req.body, { signal: controller.signal }) }); }
    catch (error) { if (!res.destroyed) catalogError(res, error); }
    finally { res.removeListener('close', closed); }
});
// Preserve the existing public URL for old clients. Public data alone can be
// shared; account-scoped lists are neither stored nor cached on this server.
router.get('/models/openrouter', async (req, res) => {
    setNoStore(res);
    try {
        const data = await modelCatalog.publicOpenRouter();
        res.json({ success: true, data: { ...data, models: data.models.map(model => ({ ...model, name: model.label, context_length: model.contextLength,
            architecture: { input_modalities: model.inputModalities, output_modalities: model.outputModalities } })) } });
    }
    catch (error) { catalogError(res, error); }
});

router.post('/chat/images', authenticateToken, async (req, res) => {
    setNoStore(res);
    try {
        const data = await roomImages.upload(req.user.id, normalizeTurnId(req.body?.turnId), req.body);
        res.status(201).json({ success: true, data });
    } catch (error) {
        res.status(error.statusCode || 502).json({ success: false, message: error.statusCode ? error.message : '图片云同步失败，请重试',
            ...(error.code === 'ROOM_IMAGE_STORAGE_UNAVAILABLE' ? { code: error.code, retryable: false } : {}) });
    }
});

router.get('/chat/images/:id', authenticateToken, async (req, res) => {
    setNoStore(res);
    try {
        const image = await roomImages.read(req.user.id, req.params.id);
        res.set({ 'Content-Type': image.type, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
        res.send(image.buffer);
    } catch (error) {
        res.status(error.statusCode || 502).json({ success: false, message: '图片不存在或暂时无法读取' });
    }
});

router.get('/chat', authenticateToken, (req, res) => {
    roomImages.cleanup().catch(() => {});
    setNoStore(res);
    res.json({
        success: true,
        data: roomChatRepository.listMessages(req.user.id, req.query.limit)
    });
});

router.get('/chat/diary', authenticateToken, (req, res) => {
    try {
        const cursor = req.query.cursor || '';
        if (typeof cursor !== 'string' || cursor.length > 128) return res.status(400).json({ success: false, message: '日记分页位置无效' });
        const snapshot = req.query.lastId || req.query.digest ? { lastId: req.query.lastId, digest: req.query.digest } : null;
        setNoStore(res);
        res.json({ success: true, data: roomChatRepository.listDiaryMessages(req.user.id, { cursor, snapshot }) });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '无法读取完整对话' });
    }
});

function finishChat(req, res) {
    try {
        const data = req.body?.snapshot
            ? roomChatRepository.clearDiarySnapshot(req.user.id, req.body.snapshot)
            : { deletedCount: roomChatRepository.clearMessages(req.user.id), remainingCount: 0 };
        if (!req.body?.snapshot) roomImages.clear(req.user.id);
        roomMemoryEvents.publishChat(req.user.id, { action: data.remainingCount ? 'updated' : 'cleared' });
        setNoStore(res);
        res.json({ success: true, data });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '结束会话失败' });
    }
}

// Some CDN hops discard DELETE bodies. A diary must carry its snapshot all
// the way to the server; missing proof must never become a full-chat clear.
router.post('/chat/finish', authenticateToken, (req, res) => {
    if (!req.body?.snapshot || typeof req.body.snapshot !== 'object' || Array.isArray(req.body.snapshot)) {
        return res.status(400).json({ success: false, message: '结束日记会话需要有效的对话快照' });
    }
    return finishChat(req, res);
});
router.delete('/chat', authenticateToken, finishChat);

router.post('/chat/import', authenticateToken, (req, res) => {
    try {
        const source = Array.isArray(req.body?.messages) ? req.body.messages.slice(-24) : [];
        const messages = source.map((message) => ({
            role: ['user', 'assistant'].includes(message?.role) ? message.role : '',
            content: normalizeChatContent(message?.content, 'message.content')
        }));
        if (!messages.length || messages.some((message) => !message.role)) {
            return res.status(400).json({ success: false, message: 'messages is invalid' });
        }
        const messageIds = roomChatRepository.importHistoryIfEmpty(req.user.id, messages);
        if (messageIds.length) {
            roomMemoryEvents.publishChat(req.user.id, { action: 'imported', messageIds });
        }
        setNoStore(res);
        res.status(messageIds.length ? 201 : 200).json({
            success: true,
            data: roomChatRepository.listMessages(req.user.id, 24)
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Chat history import failed' });
    }
});

router.get('/relationship', authenticateToken, (req, res) => {
    try {
        if (req.query.before && (typeof req.query.before !== 'string' || req.query.before.length > 128))
            return res.status(400).json({ success: false, message: '互动分页位置无效' });
        setNoStore(res);
        res.json({ success: true, data: require('../services/room-local-analysis').relationship(req.user.id, req.query.before || '') });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '无法读取互动记录' });
    }
});

router.post('/memory/local/retry', authenticateToken, (req, res) => {
    setNoStore(res);
    if (!require('../services/room-local-client').enabled) return res.status(409).json({ success: false, message: '本地语义服务未启用' });
    const db = require('../db');
    const result = db.transaction(() => {
        const indexed = db.prepare("UPDATE room_memory_jobs SET state='pending',attempts=0,available_at=0,lease_until=0,error_code='' WHERE id IN (SELECT id FROM room_memory_jobs WHERE user_id=? AND state='failed' LIMIT 100)").run(req.user.id).changes;
        const analyzed = db.prepare("UPDATE room_turn_analysis SET state='pending',attempts=0,available_at=0,lease_until=0,error_code='' WHERE rowid IN (SELECT rowid FROM room_turn_analysis WHERE user_id=? AND state='failed' LIMIT 20)").run(req.user.id).changes;
        return { indexed, analyzed };
    })();
    res.json({ success: true, data: result });
});

router.post('/chat/turn', authenticateToken, (req, res) => {
    try {
        const turnId = normalizeTurnId(req.body?.turnId);
        const opener = req.body?.opener === true;
        if (opener && req.body?.imageId) return res.status(400).json({ success: false, message: '开场白不能包含图片' });
        roomImages.validateReference(req.user.id, turnId, req.body?.imageId);
        const userMessage = opener && !req.body?.userMessage ? '' : normalizeChatContent(req.body?.userMessage, 'userMessage');
        if (opener && userMessage) return res.status(400).json({ success: false, message: 'An opener cannot include a user message' });
        const assistantMessage = normalizeChatContent(req.body?.assistantMessage, 'assistantMessage');
        const turn = { turnId, userMessage, assistantMessage, opener, deepseek: req.body?.deepseek,
            memoryEnabled: req.body?.memorySource !== 'local' && req.body?.memoryEnabled === true };
        let memoryIds = [];
        let relationshipChange = null;
        const messageIds = roomChatRepository.saveTurn(req.user.id, turn, () => {
            relationshipChange = require('../services/room-local-analysis').recordConversation(req.user.id, turn);
            memoryIds = roomMemory.captureChatTurn(req.user.id, turn);
        });
        if (messageIds.length) {
            roomMemoryEvents.publishChat(req.user.id, { action: 'turn-saved', messageIds });
        }
        if (memoryIds.length) roomMemoryEvents.publish(req.user.id, { action: 'created', memoryIds });
        if (!opener && messageIds.length) require('../services/growth-measurement').observe(req,'room_reply',turnId);
        const growth = opener || !messageIds.length ? null : userGrowth.recordRoomChat(req.user.id);
        setNoStore(res);
        res.status(messageIds.length ? 201 : 200).json({
            success: true,
            data: roomChatRepository.listMessages(req.user.id, 24),
            growth,
            relationship: require('../services/room-local-analysis').relationship(req.user.id),
            relationshipChange: relationshipChange || (!opener ? { turnId, delta: 0, reason: '本轮已记录，不重复加分' } : null)
        });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Chat turn sync failed' });
    }
});

router.put('/chat/turn/:turnId', authenticateToken, (req, res) => {
    try {
        const turnId = normalizeTurnId(req.params.turnId);
        const expectedUserMessage = normalizeOptionalChatContent(req.body?.expectedUserMessage, 'expectedUserMessage');
        const expectedAssistantMessage = normalizeChatContent(req.body?.expectedAssistantMessage, 'expectedAssistantMessage');
        const userMessage = normalizeOptionalChatContent(req.body?.userMessage, 'userMessage');
        const assistantMessage = normalizeChatContent(req.body?.assistantMessage, 'assistantMessage');
        let relationshipChange = null;
        const result = roomChatRepository.replaceLatestTurn(req.user.id, {
            turnId, expectedUserMessage, expectedAssistantMessage, userMessage, assistantMessage, deepseek: req.body?.deepseek
        }, () => {
            relationshipChange = require('../services/room-local-analysis').recordConversation(req.user.id,
                { turnId, userMessage, assistantMessage }, { replace: true });
            // Local memory mode still synchronizes chat text, while preserving
            // the account's cloud memories until cloud mode is chosen again.
            if (req.body?.memorySource === 'local') return [];
            const retired = roomMemory.invalidateAutoTurnMemories(req.user.id, turnId);
            roomMemory.captureChatTurn(req.user.id, { turnId, userMessage, assistantMessage,
                memoryEnabled: req.body?.memoryEnabled === true });
            return retired;
        });
        if (result.changed) {
            roomMemoryEvents.publishChat(req.user.id, { action: 'turn-replaced', messageIds: result.messageIds });
            if (result.invalidatedMemoryIds?.length) {
                roomMemoryEvents.publish(req.user.id, { action: 'deleted', memoryIds: result.invalidatedMemoryIds });
                roomMemory.syncPendingUserMemories(req.user.id, { limit: 20 }).catch(() => {});
            }
        }
        setNoStore(res);
        res.json({ success: true, data: roomChatRepository.listMessages(req.user.id, 24), growth: null,
            relationship: require('../services/room-local-analysis').relationship(req.user.id), relationshipChange });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Chat turn replace failed' });
    }
});

router.get('/diary/metadata', authenticateToken, (req, res) => {
    setNoStore(res);
    res.json({ success: true, data: { userId: req.user.id, ...roomDiaryRepository.getMetadata(req.user.id) } });
});

router.put('/diary/metadata', authenticateToken, (req, res) => {
    try {
        if (req.body?.expectedUserId !== req.user.id) {
            return res.status(409).json({ success: false, message: '登录账号已切换，请重新载入日记' });
        }
        const metadata = req.body?.metadata;
        const revision = req.body?.expectedRevision;
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
            || !metadata.prompts || typeof metadata.prompts !== 'object' || Array.isArray(metadata.prompts)
            || !Number.isSafeInteger(revision) || revision < 0) {
            return res.status(400).json({ success: false, message: '日记人设数据格式无效' });
        }
        if (Buffer.byteLength(JSON.stringify(metadata), 'utf8') > 1024 * 1024) {
            return res.status(413).json({ success: false, message: '日记人设数据超过同步上限，请先导出存档备份' });
        }
        const nextRevision = roomDiaryRepository.putMetadata(req.user.id, metadata, revision);
        if (!nextRevision) return res.status(409).json({ success: false, message: '另一设备修改了日记人设，请重新同步' });
        setNoStore(res);
        return res.json({ success: true, data: { revision: nextRevision } });
    } catch (_) {
        return res.status(500).json({ success: false, message: '日记人设同步失败' });
    }
});

router.get('/diary', authenticateToken, (req, res) => {
    try {
        const cursor = req.query.cursor ? normalizeDiaryId(req.query.cursor) : '';
        setNoStore(res);
        res.json({ success: true, data: { userId: req.user.id, ...roomDiaryRepository.listEntries(req.user.id, cursor) } });
    } catch (error) {
        res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '无法读取日记' });
    }
});

router.post('/diary/sync', authenticateToken, (req, res) => {
    try {
        if (req.body?.expectedUserId !== req.user.id) {
            return res.status(409).json({ success: false, message: '登录账号已切换，请重新载入日记' });
        }
        const entries = req.body?.entries;
        const deletedIds = req.body?.deletedIds;
        if (!Array.isArray(entries) || entries.length > 25 || !Array.isArray(deletedIds) || deletedIds.length > 100) {
            return res.status(400).json({ success: false, message: '日记同步批次格式无效' });
        }
        const normalized = entries.map(normalizeDiarySyncEntry);
        const deletes = deletedIds.map(normalizeDiaryId);
        const result = roomDiaryRepository.applyChanges(req.user.id, normalized, deletes);
        setNoStore(res);
        return res.json({ success: true, data: result });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : '日记同步失败' });
    }
});

router.delete('/diary', authenticateToken, (req, res) => {
    try {
        if (req.body?.expectedUserId !== req.user.id) {
            return res.status(409).json({ success: false, message: '登录账号已切换，请重新载入日记' });
        }
        const count = roomDiaryRepository.clearEntries(req.user.id);
        setNoStore(res);
        res.json({ success: true, data: { count } });
    } catch (_) {
        res.status(500).json({ success: false, message: '清空云端日记失败' });
    }
});

router.get('/shares/:shareKey', (req, res) => {
    setNoStore(res);
    const shareKey = normalizeShareKey(req.params.shareKey);
    const share = shareKey ? roomShareRepository.findActiveShare(shareKey) : null;
    if (!share) return res.status(404).json({ success: false, message: '分享内容不存在或已撤销' });
    return res.json({ success: true, data: publicRoomShare(share) });
});

router.post('/shares', authenticateToken, (req, res) => {
    try {
        const turnId = normalizeTurnId(req.body?.turnId);
        const turn = roomChatRepository.findOwnedTurn(req.user.id, turnId);
        if (!turn) return res.status(404).json({ success: false, message: '只能分享当前账号中完整的一轮对话' });

        const ogImageAssetId = String(req.body?.ogImageAssetId || '').trim().slice(0, 160);
        const asset = ogImageAssetId ? assetRepository.findAssetForOwner(ogImageAssetId, req.user.id) : null;
        if (!asset || !ROOM_SHARE_IMAGE_MIME_TYPES.has(String(asset.mime_type || '').toLowerCase())) {
            return res.status(400).json({ success: false, message: '分享卡图片无效' });
        }

        const title = cleanShareText(req.body?.title, 80) || '与八千代的一次对话';
        const scene = normalizeShareScene(req.body?.scene);
        assertPublicText({ title, userMessage: turn.userMessage, assistantMessage: turn.assistantMessage, city: scene.city, address: scene.address, musicTitle: scene.musicTitle });
        const share = roomShareRepository.createOrReplaceShare({
            userId: req.user.id,
            turnId,
            title,
            userMessage: turn.userMessage,
            assistantMessage: turn.assistantMessage,
            scene,
            ogImageAssetId
        });
        const growth = userGrowth.recordShare(req.user.id, 'room-card');
        setNoStore(res);
        return res.status(201).json({ success: true, data: publicRoomShare(share), growth, message: '分享卡已生成' });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : '无法生成对话分享卡'
        });
    }
});

router.delete('/shares/:shareKey', authenticateToken, (req, res) => {
    const shareKey = normalizeShareKey(req.params.shareKey);
    if (!shareKey || !roomShareRepository.revokeShare(shareKey, req.user.id)) {
        return res.status(404).json({ success: false, message: '分享内容不存在' });
    }
    setNoStore(res);
    return res.json({ success: true, data: null, message: '分享链接已撤销' });
});

router.use(memoryRouter);

router.post('/chat', async (req, res) => {
    res.status(410).json({
        success: false,
        message: 'Room LLM requests are sent directly from the browser. Server proxying is disabled.'
    });
});

router.post('/tts', async (req, res) => {
    res.status(410).json({
        success: false,
        message: 'Room TTS requests are sent directly from the browser. Server proxying is disabled.'
    });
});

module.exports = router;
