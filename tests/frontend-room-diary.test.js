const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it, test } = require('node:test');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function source(relativePath) {
    return fs.readFileSync(path.join(rootDir, relativePath), 'utf8');
}

function createStorage() {
    const store = new Map();
    return {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
        clear: () => store.clear()
    };
}

function stripExports(code) {
    return code
        .replace(/^import [\s\S]*?from '[^']*';$/gm, '')
        .replace(/^export const /gm, 'const ')
        .replace(/^export function /gm, 'function ')
        .replace(/^export async function /gm, 'async function ')
        .replace(/^export \{[\s\S]*?\};?$/gm, '');
}

function loadArchive({ user = null, storage = createStorage() } = {}) {
    const context = {
        localStorage: storage,
        console,
        Date,
        JSON,
        Number,
        String,
        Math,
        Object,
        Array,
        Boolean,
        Blob: function Blob() {},
        document: { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } },
        window: { setTimeout: () => 0, location: { origin: 'https://example.test' } },
        crypto: { randomUUID: () => 'uuid-test' },
        getSession: () => (user ? { user } : null),
        URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} }
    };
    const code = `${stripExports(source('src/frontend/services/room/roomStorage.js'))}\n`
        .concat(stripExports(source('src/frontend/services/room/roomDiaryArchive.js')))
        .concat(`
globalThis.__archive = {
    readDiaryArchive, writeDiaryArchive, defaultArchive, normalizeArchive, appendDiaryEntry,
    activePersonaPrompt, personaDisplayName, updatePersonaPrompt, parseDiaryArchive,
    serializeDiaryArchive, importDiaryArchive, clearDiaryArchive, diaryArchiveKey,
    archiveFileName, normalizeDiaryEntry, diaryDateParts, diaryTimestampLabel, nextSlotId,
    latestDiaryEntry, defaultPersonaPrompt, diarySortKey, recentDiaryContext
};
`);
    vm.runInNewContext(code, context, { filename: 'roomDiaryArchive.js' });
    return { archive: context.__archive, storage };
}

function loadGeneration(llmSettings = {}) {
    const storage = createStorage();
    if (Object.keys(llmSettings).length) storage.setItem('roomLLMSettings', JSON.stringify(llmSettings));
    const context = {
        console,
        Date,
        JSON,
        Number,
        String,
        Math,
        Object,
        Array,
        Boolean,
        URL,
        localStorage: storage,
        window: { location: { origin: 'https://example.test' } },
        llmRuntime: require('../shared/model-runtime.cjs'),
        runtime: require('../shared/model-runtime.cjs'),
        ReadableStream, AbortController, setTimeout, clearTimeout,
        llmProtocol: require('../shared/llm-protocol.cjs'),
        getSession: () => null,
        crypto: { randomUUID: () => 'uuid-test' },
        fetch: async () => { throw new Error('network disabled in unit test'); }
    };
    const code = `${stripExports(source('src/frontend/services/room/roomStorage.js'))}\n`
        .concat(stripExports(source('src/frontend/services/room/localOllamaTransport.js')))
        .concat(stripExports(source('src/frontend/services/room/roomDiaryArchive.js')))
        .concat(stripExports(source('src/frontend/services/room/roomOfficialApi.mjs')))
        .concat(stripExports(source('src/frontend/services/room/modelEndpoints.mjs')))
        .concat(stripExports(source('src/frontend/services/room/roomDiaryGeneration.js')))
        .concat(`
globalThis.__generation = {
    cleanDiaryContent, composeDiaryBody, normalizeDiaryConversation, diaryConversationLength,
    buildDiarySystemPrompt, buildDiaryUserPrompt, generateDiaryEntry, isDiaryGenerationConfigured,
    diarySettings, diaryGenerationConstants
};
`);
    vm.runInNewContext(code, context, { filename: 'roomDiaryGeneration.js' });
    return context.__generation;
}

describe('room diary archive', () => {
    it('starts from a persona + diary mixed document matching the desktop backup shape', () => {
        const { archive } = loadArchive();
        const fresh = archive.defaultArchive();

        assert.equal(fresh.version, '1.0.0');
        assert.equal(fresh.slotId, 1);
        assert.equal(typeof fresh.timestamp, 'number');
        assert.match(fresh.exportDate, /^\d{4}-\d{2}-\d{2}T/);
        assert.deepEqual(Object.keys(fresh.data).sort(), ['diary', 'gameData', 'other', 'prompts', 'settings']);
        assert.ok(Array.isArray(fresh.data.diary));
        assert.ok(Object.keys(fresh.data.prompts).length >= 1);
        assert.equal(typeof fresh.data.gameData.characterStats.affection, 'number');
        assert.equal(typeof fresh.data.gameData.characterSystemData.character.name, 'string');
    });

    it('formats diary timestamps the way the reference backups do', () => {
        const { archive } = loadArchive();
        const parts = archive.diaryDateParts(new Date(2026, 8, 3, 20, 51, 19));

        assert.equal(parts.date, '2026/9/3');
        assert.equal(parts.time, '20:51:19');
        assert.equal(parts.localDate, '2026-09-03');
        assert.equal(parts.localTime, '20:51');
        assert.equal(archive.diaryTimestampLabel(new Date(2026, 8, 3, 20, 0, 0)), '2026年9月3日20点');
        assert.equal(archive.diaryTimestampLabel(new Date(2026, 8, 3, 20, 51, 0)), '2026年9月3日20点51分');
    });

    it('appends entries with the expected field set and keeps affection mirrored', () => {
        const { archive } = loadArchive();
        const { archive: saved, entry } = archive.appendDiaryEntry(
            { content: '【日记】\n\n今天的月亮很好看。\n\n\n\n【日记书写时间为2026年9月3日20点】', affection: 42, mode: 'Deepseek' },
            { now: new Date(2026, 8, 3, 20, 51, 19) }
        );

        assert.equal(saved.data.diary.length, 1);
        assert.equal(entry.date, '2026/9/3');
        assert.equal(entry.time, '20:51:19');
        assert.equal(entry.localDate, '2026-09-03');
        assert.equal(entry.localTime, '20:51');
        assert.equal(entry.affection, 42);
        assert.equal(entry.mode, 'Deepseek');
        assert.equal(typeof entry.diaryId, 'string');
        assert.ok(entry.diaryId.length > 0);
        assert.equal(saved.data.gameData.characterStats.affection, 42);
        assert.equal(saved.data.gameData.characterSystemData.stats.affection, 42);
    });

    it('orders entries by their date header when timestamps are unusable', () => {
        const { archive } = loadArchive();
        const sameStamp = 1789128693115;

        // Mirrors real desktop backups: entries share one timestamp while their
        // visible date/time headers still carry the true sequence.
        assert.ok(
            archive.diarySortKey({ date: '2026/8/30', time: '13:19:59', timestamp: sameStamp })
            < archive.diarySortKey({ date: '2026/9/2', time: '08:38:56', timestamp: sameStamp })
        );
        assert.ok(
            archive.diarySortKey({ date: '2026/9/3', time: '08:59:35' })
            < archive.diarySortKey({ date: '2026/9/3', time: '20:51:19' })
        );
        // Without a date header it still yields a usable key from the timestamp.
        assert.equal(archive.diarySortKey({ timestamp: sameStamp }), sameStamp);
        assert.ok(archive.diarySortKey({ date: '2026/9/3' }) > 0);

        const saved = archive.writeDiaryArchive({
            ...archive.defaultArchive(),
            data: {
                ...archive.defaultArchive().data,
                diary: [
                    { date: '2026/9/2', time: '08:38:56', timestamp: sameStamp, content: 'b' },
                    { date: '2026/8/30', time: '13:19:59', timestamp: sameStamp, content: 'a' },
                    { date: '2026/9/3', time: '20:51:19', timestamp: sameStamp, content: 'c' }
                ]
            }
        });

        assert.deepEqual(
            Array.from(saved.data.diary, (item) => item.content),
            ['a', 'b', 'c']
        );
    });

    it('scopes storage per account and keeps guest archives separate', () => {        const { archive, storage } = loadArchive({ user: { id: 'u-1' } });
        assert.equal(archive.diaryArchiveKey(), 'roomDiaryArchive:u-1');

        const guest = loadArchive();
        assert.equal(guest.archive.diaryArchiveKey(), 'roomDiaryArchive:guest');

        archive.appendDiaryEntry({ content: 'x' });
        assert.ok(storage.getItem('roomDiaryArchive:u-1'));
        assert.equal(storage.getItem('roomDiaryArchive:guest'), null);
    });

    it('round-trips a desktop-style backup through import and export', () => {
        const { archive } = loadArchive();
        const imported = {
            version: '1.0.0',
            timestamp: 1788439947505,
            exportDate: '2026-09-03T12:52:27.505Z',
            slotId: 3,
            data: {
                gameData: {
                    characterStats: { affection: 1000, trust: 100 },
                    characterSystemData: {
                        stats: { affection: 1000, trust: 100 },
                        character: { name: 'Aoi', personality: 'quiet', favoriteGifts: [], specialEvents: [], currentMood: 'neutral' }
                    },
                    extraKeyKept: true
                },
                diary: [
                    { timestamp: 1788439879642, date: '2026/9/3', time: '20:51:19', affection: 1000, content: '【日记】\n\n示例日记正文。', conversationLength: 0, mode: 'test', diaryId: 'abc' }
                ],
                settings: { bgmVolume: 0 },
                prompts: { 'sample-persona': { spec: 'chara_card_v2', spec_version: '2.0', data: { name: 'Aoi', description: '22岁', personality: '安静', scenario: '书店', tags: ['示例'] } } },
                other: { ai_chat_mode: 'TEST' }
            }
        };

        const normalized = archive.parseDiaryArchive(JSON.stringify(imported));
        assert.equal(normalized.slotId, 3);
        assert.equal(normalized.data.diary.length, 1);
        assert.equal(normalized.data.diary[0].diaryId, 'abc');
        assert.equal(normalized.data.gameData.characterStats.affection, 1000);
        assert.equal(normalized.data.gameData.extraKeyKept, true);
        assert.equal(archive.personaDisplayName(normalized), 'Aoi');
        assert.equal(normalized.data.prompts['sample-persona'].data.tags.length, 1);

        const saved = archive.writeDiaryArchive(normalized);
        const again = archive.parseDiaryArchive(archive.serializeDiaryArchive(saved));
        assert.equal(again.data.diary.length, 1);
        assert.equal(again.data.diary[0].content, imported.data.diary[0].content);
        assert.equal(archive.personaDisplayName(again), 'Aoi');
    });

    it('rejects files that carry neither persona nor diary data', () => {
        const { archive } = loadArchive();
        assert.throws(() => archive.parseDiaryArchive('{"hello":"world"}'), /没有可识别的角色或日记数据/);
    });

    it('updates persona fields and exports a slot-and-date file name', () => {
        const { archive } = loadArchive();
        archive.appendDiaryEntry({ content: 'x' });
        const updated = archive.updatePersonaPrompt({ data: { name: '八千代', description: '管理员' } });
        assert.equal(archive.personaDisplayName(updated), '八千代');
        assert.equal(
            archive.archiveFileName(updated, new Date(2026, 8, 3, 12, 52, 27)),
            '八千代_槽位1_备份_2026-09-03T12-52-27.json'
        );
    });

    it('clears the archive back to a fresh document', () => {
        const { archive } = loadArchive();
        archive.appendDiaryEntry({ content: 'x' });
        assert.equal(archive.readDiaryArchive().data.diary.length, 1);
        const cleared = archive.clearDiaryArchive();
        assert.equal(cleared.data.diary.length, 0);
    });

    it('exports every symbol the room UI imports', () => {        const archiveCode = source('src/frontend/services/room/roomDiaryArchive.js');
        const generationCode = source('src/frontend/services/room/roomDiaryGeneration.js');
        const archiveExports = new Set(
            [...archiveCode.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((match) => match[1])
        );
        const generationExports = new Set(
            [...generationCode.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((match) => match[1])
        );

        // Every named import used by the diary consumers must exist in the module.
        for (const consumer of [
            'src/frontend/pages/RoomSettingsPage.vue',
            'src/frontend/composables/room/settings/useDiarySettings.js',
            'src/frontend/composables/room/useRoomDiary.js',
            'src/frontend/composables/room/useRoomChat.js'
        ]) {
            const code = source(consumer);
            const importBlock = code.match(/import \{([^}]*?)\} from '[^']*services\/room\/roomDiaryArchive'/);
            if (importBlock) {
                for (const raw of importBlock[1].split(',')) {
                    const name = raw.trim().split(/\s+as\s+/)[0].trim();
                    if (!name) continue;
                    assert.ok(archiveExports.has(name), `${consumer} imports missing export "${name}" from roomDiaryArchive.js`);
                }
            }
        }

        for (const name of ['generateDiaryEntry', 'normalizeDiaryConversation', 'diaryConversationLength']) {
            assert.ok(generationExports.has(name), `roomDiaryGeneration.js must export ${name}`);
        }
        for (const name of ['readDiaryArchive', 'writeDiaryArchive', 'appendDiaryEntry', 'clearDiaryArchive', 'downloadDiaryArchive', 'importDiaryArchive', 'updatePersonaPrompt', 'activePersonaPrompt']) {
            assert.ok(archiveExports.has(name), `roomDiaryArchive.js must export ${name}`);
        }
    });
});

describe('room diary generation', () => {
    it('normalizes the finished conversation, dropping non-dialogue turns', () => {
        const generation = loadGeneration();
        const turns = generation.normalizeDiaryConversation([
            { role: 'system', content: 'Live2D 已就绪' },
            { role: 'user', content: '今天好累' },
            { role: 'assistant', content: '那先坐下吧', pending: false },
            { role: 'assistant', content: '正在回应...', pending: true },
            { role: 'assistant', content: '那先坐下吧', pending: false },
            { role: 'user', content: '   ' }
        ]);

        assert.deepEqual(Array.from(turns, (turn) => turn.role), ['user', 'assistant']);
        assert.equal(generation.diaryConversationLength(turns), 2);
    });

    it('builds a first-person diary prompt grounded in the persona', () => {
        const generation = loadGeneration();
        const system = generation.buildDiarySystemPrompt({
            id: 'p', data: { name: 'Aoi', description: '22岁书店店员', personality: '安静', scenario: '书店', creator_notes: '喜欢看书' }
        });
        assert.match(system, /你是「Aoi」/);
        assert.match(system, /第一人称/);
        assert.match(system, /只输出日记正文/);
        assert.match(system, /不要编造/);

        const user = generation.buildDiaryUserPrompt(
            [{ role: 'user', content: '我今天画完啦' }, { role: 'assistant', content: '真厉害' }],
            { timestampLabel: '2026年9月3日20点', personaName: 'Aoi' }
        );
        assert.match(user, /<对话开始>/);
        assert.match(user, /对方：我今天画完啦/);
        assert.match(user, /Aoi：真厉害/);
        assert.match(user, /2026年9月3日20点/);
    });

    it('cleans model noise and composes the reference body layout', () => {
        const generation = loadGeneration();
        const cleaned = generation.cleanDiaryContent('```\n<think>hidden</think>【日记】\n\n今天很开心。\n\n\n\n【日记书写时间为2026年9月3日20点】\n```');
        assert.equal(cleaned, '今天很开心。');

        const body = generation.composeDiaryBody(cleaned, '2026年9月3日20点');
        assert.match(body, /^【日记】\n\n今天很开心。/);
        assert.match(body, /【日记书写时间为2026年9月3日20点】$/);
    });

    it('unwraps a JSON envelope some models return anyway', () => {
        const generation = loadGeneration();
        assert.equal(generation.cleanDiaryContent('{"diary":"今天写了很多东西。"}'), '今天写了很多东西。');
    });

    it('refuses to generate without a configured LLM or without conversation', async () => {
        const generation = loadGeneration();

        await assert.rejects(
            generation.generateDiaryEntry([], { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }),
            /没有可记录的对话内容/
        );
        await assert.rejects(
            generation.generateDiaryEntry([{ role: 'user', content: 'hi' }], { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }),
            /配置 LLM/
        );
    });

    it('surfaces a short-reply failure instead of saving an empty diary', async () => {
        const generation = loadGeneration({
            apiUrl: 'https://api.deepseek.com/chat/completions',
            apiKey: 'test-key',
            model: 'deepseek-v4-flash'
        });

        await assert.rejects(
            generation.generateDiaryEntry(
                [{ role: 'user', content: 'hi' }],
                { fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '嗯' } }] }) }) }
            ),
            /过短/
        );
    });

    it('generates a cleaned diary entry when an LLM reply is available', async () => {
        const generation = loadGeneration({
            apiUrl: 'https://api.deepseek.com/chat/completions',
            apiKey: 'test-key',
            model: 'deepseek-v4-flash'
        });

        let seenBody = null;
        const result = await generation.generateDiaryEntry(
            [{ role: 'user', content: '今天去看了画展' }, { role: 'assistant', content: '听起来很棒' }],
            {
                persona: { id: 'p', data: { name: 'Aoi', description: '书店店员', personality: '安静', scenario: '', creator_notes: '' } },
                now: new Date(2026, 8, 3, 20, 51, 0),
                fetchImpl: async (url, options) => {
                    seenBody = JSON.parse(options.body);
                    return { ok: true, json: async () => ({ choices: [{ message: { content: '【日记】\n\n今天去看了画展，心里亮堂堂的，连回家的路都觉得比平时短。' } }] }) };
                }
            }
        );

        assert.equal(seenBody.model, 'deepseek-v4-flash');
        assert.match(seenBody.messages[0].content, /你是「Aoi」/);
        assert.equal(result.content, '今天去看了画展，心里亮堂堂的，连回家的路都觉得比平时短。');
        assert.match(result.body, /^【日记】\n\n今天去看了画展/);
        assert.match(result.body, /【日记书写时间为2026年9月3日20点51分】$/);
        assert.equal(result.conversationLength, 2);
        assert.equal(result.personaName, 'Aoi');
    });

    it('never saves a refused or length-cut Claude diary in direct mode', async () => {
        const generation = loadGeneration({
            apiUrl: 'https://api.anthropic.com/v1/messages',
            apiKey: 'test-key',
            model: 'claude-opus-5-5',
            catalogWorkspaceId: 'wrkspc_01Fixture'
        });
        const partial = '今天和你聊了很久，我们说到了月亮和那座城市的夜晚，然后';
        let seen;
        for (const [stopReason, code] of [['refusal', 'LLM_REFUSED'], ['max_tokens', 'LLM_INCOMPLETE']]) {
            await assert.rejects(generation.generateDiaryEntry([{ role: 'user', content: '今天去看了画展' }], {
                fetchImpl: async (url, options) => {
                    seen = { url, headers: options.headers, body: JSON.parse(options.body) };
                    return { ok: true, json: async () => ({ content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: partial }], stop_reason: stopReason }) };
                }
            }), { code });
        }
        assert.equal(seen.body.temperature, undefined); assert.equal(seen.body.fallbacks, 'default');
        assert.ok(seen.body.max_tokens >= 16000);
        assert.equal(seen.headers['anthropic-dangerous-direct-browser-access'], 'true');
        assert.equal(seen.headers['anthropic-workspace-id'], 'wrkspc_01Fixture');
    });
});

describe('room chat end-chat wiring', () => {
    const chatSource = () => source('src/frontend/composables/room/useRoomChat.js');

    it('persists the generated entry through the archive and refreshes the diary panel', () => {
        const code = chatSource();

        assert.match(code, /await syncDiaryArchive\(\);/);
        assert.match(code, /await generateDiaryEntry\(turns, \{ persona: currentPersona, now \}\)/);
        assert.match(code, /existingEntry \|\| appendDiaryEntry\(\{/);
        assert.match(code, /content: generated\.body/);
        assert.match(code, /conversationLength: generated\.conversationLength/);
        assert.match(code, /diary\?\.refresh\?\.\(\);/);
        assert.match(code, /await syncDiaryArchive\(\{ ensureDiaryId: entry\.diaryId \}\);[\s\S]*?await finishDiarySession\(conversation\.snapshot\);/);
        assert.match(code, /pendingDiaryEntry = \{ entry, revision, archiveKey, snapshot: conversation\.snapshot \}/);
        assert.match(code, /status: 'done'/);
    });

    it('surfaces generation failures without writing a partial diary', () => {
        const code = chatSource();

        assert.match(code, /status: 'error'/);
        assert.match(code, /function endChatErrorMessage\(error\)/);
        // \u65e5\u8bb0\u751f\u6210\u5931\u8d25 === 日记生成失败
        assert.match(code, /\\u65e5\\u8bb0\\u751f\\u6210\\u5931\\u8d25/);
        // The failure path must not append anything to the archive.
        const catchBlock = code.slice(code.indexOf('} catch (error) {', code.indexOf('async function confirmEndChat')));
        assert.doesNotMatch(catchBlock.slice(0, 400), /appendDiaryEntry/);
    });

    it('exposes the end-chat surface the chat panel renders', () => {
        const chat = chatSource();
        const panel = source('src/frontend/components/room/RoomChatPanel.vue');

        for (const name of ['openEndChatDialog', 'closeEndChatDialog', 'confirmEndChat', 'endChatState', 'sessionTurnCount']) {
            assert.match(chat, new RegExp(`\\b${name}\\b`), `useRoomChat must expose ${name}`);
        }
        assert.match(panel, /id="endChatBtn"/);
        assert.match(panel, /chat\.openEndChatDialog\(\)/);
        assert.match(panel, /chat\.confirmEndChat\(\)/);
        assert.match(panel, /chat\.closeEndChatDialog\(\)/);
        // All states remain visible in the centred overlay on short phone screens.
        assert.match(panel, /<DialogRoot :open="endChat\.visible"/);
        assert.match(panel, /v-if="!diaryPreviewOpen"/);
        assert.match(panel, /<DialogContent/);
        assert.match(panel, /<DialogTitle/);
    });

    it('registers the diary panel with the room panel system', () => {
        const panels = source('src/frontend/composables/room/useRoomPanels.js');
        const page = source('src/frontend/pages/RoomPage.vue');
        const state = source('src/frontend/composables/room/useRoomState.js');

        // \u65e5\u8bb0 === 日记
        assert.match(panels, /\{ id: 'diaryPanel', label: '\\u65e5\\u8bb0', icon: 'book' \}/);
        assert.match(page, /<TabsTrigger[^>]*in room\.panels\.panelButtons/);
        assert.match(panels, /mobileTool: null,/);
        assert.match(panels, /desktopPanel: 'chatPanel'/);
        assert.match(page, /import RoomDiaryPanel from '\.\.\/components\/room\/RoomDiaryPanel\.vue';/);
        assert.match(page, /<RoomDiaryPanel[\s\S]*:diary="room\.diary"/);
        assert.match(state, /const diary = useRoomDiary\(\);/);
        assert.match(state, /useRoomChat\(\{ live2d, world, diary \}\)/);
    });
});


it('uses only the ten most recent diaries with bounded context', () => {
    const { archive } = loadArchive();
    const value = archive.defaultArchive();
    value.data.diary = [12, 1, 3, 2, 4, 10, 8, 7, 6, 9, 5, 11].map((day) => ({
        date: `2026/9/${day}`, time: '12:00:00', content: `entry-${day} ` + 'x'.repeat(2000)
    }));
    const context = archive.recentDiaryContext(value);
    assert.doesNotMatch(context, /entry-[12] /);
    assert.ok(context.indexOf('entry-3') < context.indexOf('entry-12'));
    assert.ok(context.length < 6500);
});

it('generates diaries through the existing server proxy without a client key', async () => {
    const generation = loadGeneration({ useProxy: true });
    const result = await generation.generateDiaryEntry([{ role: 'user', content: 'hello' }], {
        fetchProxy: async (url, options) => {
            assert.equal(url, '/api/chat/stream');
            assert.equal(options.headers['Content-Type'], 'application/json');
            const body = JSON.parse(options.body);
            assert.match(body.message, /hello/);
            assert.match(body.systemPrompt, /第一人称/);
            return diaryStream([': keepalive\n\n', 'event: delta\ndata: {"text":"今天我们聊了许多有趣的事，我会把这段温暖的时光记在心里。"}\n\n', 'event: done\ndata: {"reply":"今天我们聊了许多有趣的事，我会把这段温暖的时光记在心里。"}\n\n']);
        }
    });
    assert.match(result.body, /温暖的时光/);
});

it('diary generation uses saved model mappings and refuses an unsupported text declaration before fetch', async () => {
    const runtime = require('../shared/model-runtime.cjs');
    const settings = { apiUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', apiKey: 'fixture-key' };
    const id = runtime.scopes(settings).model;
    settings.runtimeConfig = { models: { [id]: { parameters: { maxOutputTokens: 1024 }, mappings: { maxOutputTokens: 'max_completion_tokens' } } } };
    let calls = 0;
    const fetchImpl = async (_, options) => {
        calls++;
        const body = JSON.parse(options.body);
        assert.equal(body.max_completion_tokens, 1024);
        assert.equal(body.max_tokens, undefined);
        return { ok: true, json: async () => ({ choices: [{ message: { content: '今天我们聊了许多有趣的事，我会把这段温暖的时光记在心里。' } }] }) };
    };
    await loadGeneration(settings).generateDiaryEntry([{ role: 'user', content: 'hello' }], { fetchImpl });
    settings.runtimeConfig.models[id].capabilities = { text: false };
    await assert.rejects(loadGeneration(settings).generateDiaryEntry([{ role: 'user', content: 'hello' }], { fetchImpl }), { code: 'MODEL_CAPABILITY_UNSUPPORTED' });
    assert.equal(calls, 1);
});


it('preserves extension fields when a persona archive is imported and exported', () => {
    const { archive } = loadArchive();
    const value = archive.defaultArchive();
    const persona = Object.values(value.data.prompts)[0];
    persona.extensions = { source: 'test' };
    persona.data.first_mes = 'Hello from the imported persona';
    const restored = archive.parseDiaryArchive(archive.serializeDiaryArchive(value));
    const imported = Object.values(restored.data.prompts)[0];
    assert.equal(imported.extensions.source, 'test');
    assert.equal(imported.data.first_mes, persona.data.first_mes);
});


test('all-day diary prompts retain morning and evening instead of only the last 60 exchanges', () => {
    const generation = loadGeneration();
    const turns = Array.from({ length: 240 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `moment-${i} ` + '今天的细节'.repeat(300) }));
    const result = generation.normalizeDiaryConversation(turns);
    assert.equal(result.length, 240);
    assert.match(result[0].content, /^moment-0 /);
    assert.match(result.at(-1).content, /^moment-239 /);
    assert.ok(result.reduce((sum, turn) => sum + turn.content.length, 0) <= 180240);
});

function diaryStream(chunks, contentType = 'text/event-stream') {
    const encoder = new TextEncoder();
    return new Response(new ReadableStream({ start(controller) {
        // Split at arbitrary byte boundaries, including inside Chinese UTF-8.
        const bytes = encoder.encode(chunks.join(''));
        for (let offset = 0; offset < bytes.length; offset += 7) controller.enqueue(bytes.slice(offset, offset + 7));
        controller.close();
    } }), { headers: { 'Content-Type': contentType } });
}
const completeDiary = '今天和你一起走过回家的路，聊起月亮和明天的小事。这些平常的片刻，我想好好记住。';
const diaryTurns = [{ role: 'user', content: '今天一起走回家' }];
const diaryDelta = text => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\n`;
const officialSettings = { apiUrl: 'https://example.test/official-api/v1/chat/completions', model: 'site-model', apiKey: 'obsolete-key', useProxy: true };
const diaryDashboard = { enabled: true, me: { account_id: 'u-fixture' }, models: [{ id: 'site-model', provider: 'deepseek', enabled: true, max_output_tokens: 1024 }] };

test('official diary refreshes model limits, uses site authentication and waits for settlement DONE', async () => {
    const generation = loadGeneration(officialSettings);
    let calls = 0;
    const result = await generation.generateDiaryEntry(diaryTurns, { fetchImpl: async (url, options) => {
        calls++;
        assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store');
        if (url === '/official-api/api/dashboard') return Response.json(diaryDashboard);
        assert.equal(url, officialSettings.apiUrl);
        assert.equal(options.headers.Authorization, 'Bearer tsukuyomi-site-session');
        assert.equal(options.headers.Accept, 'text/event-stream');
        assert.doesNotMatch(options.body, /obsolete-key/);
        const body = JSON.parse(options.body);
        assert.equal(body.stream, true); assert.equal(body.max_tokens, 1024);
        assert.equal(body.thinking.type, 'disabled'); assert.equal(body.stream_options.include_usage, true);
        assert.match(body.messages[0].content, /265 到 409 字/);
        return diaryStream([': keepalive\n\n', diaryDelta(completeDiary), 'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":40}}\n\n', 'data: [DONE]\n\n']);
    }, fetchProxy: async () => { throw new Error('official requests must not use the custom-key proxy'); } });
    assert.equal(calls, 2); assert.equal(result.content, completeDiary);
});

test('official diary refuses a disabled model before making a paid request', async () => {
    let calls = 0;
    await assert.rejects(loadGeneration(officialSettings).generateDiaryEntry(diaryTurns, { fetchImpl: async () => {
        calls++;
        return Response.json({ ...diaryDashboard, enabled: false });
    } }), /暂未开放/);
    assert.equal(calls, 1);
});

test('official diary never accepts a stream lost after text finish but before settlement', async () => {
    let modelCalls = 0;
    await assert.rejects(loadGeneration(officialSettings).generateDiaryEntry(diaryTurns, { fetchImpl: async url => {
        if (url === '/official-api/api/dashboard') return Response.json(diaryDashboard);
        modelCalls++;
        return diaryStream([diaryDelta(completeDiary)]);
    } }), { code: 'LLM_STREAM_INCOMPLETE' });
    assert.equal(modelCalls, 1, 'do not automatically repeat a potentially billed request');
});

test('custom API diaries stream directly across supported protocols', async () => {
    for (const [apiUrl, model, chunks, type] of [
        ['https://api.deepseek.com/chat/completions', 'deepseek-chat', [diaryDelta(completeDiary), 'data: [DONE]\n\n']],
        ['https://api.openai.com/v1/responses', 'gpt-4o-mini', [`event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: completeDiary })}\n\n`, 'event: response.completed\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n']],
        ['https://api.anthropic.com/v1/messages', 'claude-sonnet-4-6', [`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: completeDiary } })}\n\n`, 'event: message_stop\ndata: {"type":"message_stop"}\n\n']],
        ['http://localhost:11434/api/chat', 'qwen2.5:7b', [JSON.stringify({ message: { content: completeDiary }, done: true }) + '\n'], 'application/x-ndjson']
    ]) {
        const result = await loadGeneration({ apiUrl, model, apiKey: 'fixture-key' }).generateDiaryEntry(diaryTurns, { fetchImpl: async (_, options) => {
            assert.equal(JSON.parse(options.body).stream, true);
            return diaryStream(chunks, type);
        } });
        assert.equal(result.content, completeDiary, apiUrl);
    }
});

test('proxy diary never saves partial text when the stream fails or is cut off', async () => {
    for (const tail of ['', 'event: error\ndata: {"message":"模型响应超时","statusCode":504}\n\n']) {
        let calls = 0;
        await assert.rejects(loadGeneration({ useProxy: true }).generateDiaryEntry(diaryTurns, { fetchProxy: async () => {
            calls++;
            return diaryStream([`event: delta\ndata: ${JSON.stringify({ text: completeDiary })}\n\n`, tail]);
        } }));
        assert.equal(calls, 1);
    }
});

test('custom API HTTP 504 never retries or parses a gateway HTML error as a diary', async () => {
    let calls = 0;
    await assert.rejects(loadGeneration({ apiUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', apiKey: 'fixture-key' }).generateDiaryEntry(diaryTurns, { fetchImpl: async () => {
        calls++;
        return new Response('<html>504 Gateway Timeout</html>', { status: 504 });
    } }), { statusCode: 504, message: '模型响应超时，原对话已保留，请稍后重试。' });
    assert.equal(calls, 1);
});

test('custom API retries only an explicit stream rejection and preserves user parameter mappings', async () => {
    let calls = 0;
    const settings = { apiUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', apiKey: 'fixture-key' };
    settings.runtimeConfig = { models: { [require('../shared/model-runtime.cjs').scopes(settings).model]: { parameters: { maxOutputTokens: 2048 }, mappings: { maxOutputTokens: 'max_completion_tokens' } } } };
    const result = await loadGeneration(settings).generateDiaryEntry(diaryTurns, { fetchImpl: async (_, options) => {
        const body = JSON.parse(options.body);
        assert.equal(body.max_completion_tokens, 2048);
        assert.equal(body.stream, ++calls === 1);
        return calls === 1 ? new Response('{"error":"stream is not supported"}', { status: 400 }) : Response.json({ choices: [{ message: { content: completeDiary }, finish_reason: 'stop' }] });
    } });
    assert.equal(calls, 2); assert.equal(result.content, completeDiary);
});

test('a manually disabled streaming capability retains the legacy proxy JSON path', async () => {
    const settings = { useProxy: true, apiUrl: 'https://api.deepseek.com/chat/completions', model: 'server-model' };
    settings.runtimeConfig = { models: { [require('../shared/model-runtime.cjs').scopes(settings).model]: { capabilities: { streaming: false } } } };
    const result = await loadGeneration(settings).generateDiaryEntry(diaryTurns, { fetchProxy: async (url, options) => {
        assert.equal(url, '/api/chat');
        assert.equal(options.headers.Accept, 'application/json');
        return Response.json({ success: true, data: { reply: completeDiary } });
    } });
    assert.equal(result.content, completeDiary);
});

test('an OpenAI JSON length cut is rejected just like a streaming cut', async () => {
    await assert.rejects(loadGeneration({ apiUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', apiKey: 'fixture-key' }).generateDiaryEntry(diaryTurns, { fetchImpl: async () => Response.json({ choices: [{ message: { content: completeDiary }, finish_reason: 'length' }] }) }), { code: 'LLM_INCOMPLETE' });
});
