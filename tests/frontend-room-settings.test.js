const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const strip = s => s.replace(/^import [\s\S]*?from '[^']*';$/gm, '').replace(/^export /gm, '');
const source = path => fs.readFileSync(path, 'utf8');
const knowledgeCode = strip(source('src/frontend/constants/room/knowledgeEntries.js')) + '\n' + strip(source('src/frontend/services/room/roomKnowledge.js'));
const domains = fs.readdirSync('src/frontend/composables/room/settings/').filter(name => /^use\w+Settings\.js$/.test(name))
  .map(name => strip(source('src/frontend/composables/room/settings/' + name))).join('\n');
const displayCode = ['seasonTheme.mjs','room/roomScene.mjs','room/roomDisplay.js']
  .map(name => strip(source('src/frontend/services/' + name))).join('\n');
const pageCode = displayCode + '\n' + domains + '\n' + strip(source('src/frontend/services/room/gptSovitsControl.mjs')) + '\n' + strip(source('src/frontend/services/room/modelEndpoints.mjs')) + '\n' + strip(source('src/frontend/constants/room/settingsNavigation.js')) + '\n' + strip(source('src/frontend/services/room/roomStorage.js')) + '\n' + strip(source('src/frontend/services/room/localOllamaTransport.js')) + '\n' + strip(source('src/frontend/pages/RoomSettingsPage.vue').split('<script setup>')[1].split('</script>')[0]);
const ttsUsesProxy = vm.runInNewContext(strip(source('src/frontend/services/room/ttsTransport.js')) + '\nttsUsesProxy;', { URL });
let validateMcpEndpoint;
let catalog;
let oneclickTts;
let officialApi;
test.before(async () => { ({ validateMcpEndpoint } = await import('../src/frontend/services/room/roomMcp.mjs')); catalog = await import('../src/frontend/services/room/roomModelCatalog.mjs'); oneclickTts = await import('../src/frontend/services/room/oneclickTts.mjs'); officialApi = await import('../src/frontend/services/room/roomOfficialApi.mjs'); });
function setup(options = {}) {
  const store = new Map();
  let failWrites = false;
  let owner = 'guest';
  let imported = false;
  let session = null;
  let memoryWrites = 0;
  let routeGuard;
  const navigation = [];
  const ctx = {
    deepseek: require('../shared/deepseek-chat.cjs'),
    fishAudio: require('../shared/fish-audio.cjs'), URL, console, AbortController, setTimeout: () => 0, clearTimeout() {}, uiText: value => value, translateFeedback: value => value,
    ttsUsesProxy, validateMcpEndpoint, llmRuntime: require('../shared/model-runtime.cjs'), llmProtocol: require('../shared/llm-protocol.cjs'), memoryRetrieval: require('../shared/room-memory-retrieval.cjs'), ...catalog, ...oneclickTts,
    ...officialApi,
    officialChatUrl: () => officialApi.officialChatUrl('https://example.test'),
    isOfficialRoomApi: url => officialApi.isOfficialRoomApi(url, 'https://example.test'),
    officialRoomSettings: (settings, dashboard) => officialApi.officialRoomSettings(settings, dashboard, 'https://example.test'),
    ...(options.officialDashboard ? { fetchOfficialRoomDashboard: options.officialDashboard } : {}),
    ...(options.fetchCatalog ? { fetchModelCatalog: options.fetchCatalog, catalogScope: async () => 'fixture-scope', readCatalogCache: () => null, writeCatalogCache() {} } : {}),
    reactive: x => x, ref: value => ({ value }), computed: get => ({ get value() { return get(); } }),
    defineProps: () => ({}), defineEmits: () => (...args) => navigation.push(args),
    useRoute: () => ({ query: options.query || {} }),
    useUploadPicker: (_input, _accept, receive) => receive,
    useSettingsPanels: () => ({ loadPanel: () => {} }),
    onMounted() {}, onBeforeUnmount() {}, watch() {}, onBeforeRouteLeave: fn => { routeGuard = fn; },
    nextTick: fn => fn?.(), getSession: () => session,
    readMemorySource: id => id ? JSON.parse(store.get(`roomMemorySource:${id}`) || '{"mode":"cloud","fingerprint":""}') : ({ mode: 'local', fingerprint: '' }),
    authFetch: async () => { memoryWrites++; throw new Error('Unexpected memory mutation'); },
    roomLive2DManifest: { expressions: [], motions: [] },
    localStorage: { getItem: k => store.get(k) || null, setItem(k, value) { if (failWrites) throw new Error('QuotaExceededError'); store.set(k, value); } },
    document: { activeElement: null },
    window: { confirm: () => false, location: { origin: 'https://example.test' } },
    readDiaryArchive: () => ({ data: { diary: [], gameData: { characterStats: {} } } }),
    activePersonaPrompt: () => ({ data: { name: '日记作者' } }),
    diaryArchiveKey: () => owner,
    importDiaryArchive: () => { imported = true; return { data: { diary: [] } }; }
  };
  vm.runInNewContext(knowledgeCode + '\n' + pageCode + `
    memorySettings.loadMemoryCount = () => {};
    const { applyPreset } = chatSettings;
    const { chooseSetupLlmMode, modelCatalog, syncModelCatalog, testLLM } = chatSettings.panel;
    const { applyTtsPreset } = voiceSettings;
    const { saveKnowledgeEntry } = knowledgeSettings.panel;
    const { pickDiaryFile } = diarySettings.panel;
    const { storedUser } = memorySettings;
    const { clearMemory } = memorySettings.panel;
    globalThis.api = { updateDisplay, display, displayError, readRoomDisplay, roomDisplayKey, loadSettings, llm, tts, model, mcp, knowledge, diary, memory, activeSection, savingSettings, settingsSearch, filteredSettingsGroups, connectionCheck, testedConnectionStatus, toast, pendingSections, hasUnsavedSettings, storedUser, memorySourceMode, clearMemory,
      saveLLM, saveTTS, saveMCP, saveModel, saveKnowledge, saveKnowledgeEntry, discardSettings, testLLM, selectSettingsSection, saveAllSettings, finishLeave, chooseSetupLlmMode, setupLlmMode, officialSupply,
      pickDiaryFile, normalizeRoomKnowledge, knowledgeContext, applyKnowledgeDraft, defaultKnowledgeEntries, applyPreset, applyTtsPreset, modelCatalog, syncModelCatalog };
  `, ctx);
  ctx.api.loadSettings();
  return { ...ctx.api, store, navigation, read: k => JSON.parse(store.get(k)), set: (k,v) => store.set(k,JSON.stringify(v)), fail: () => { failWrites = true; }, switchAccount: () => { owner = 'user:2'; }, liveAccount: id => { session = { user: { id } }; }, memoryWrites: () => memoryWrites, imported: () => imported, leave: () => routeGuard() };
}

test('stale settings cannot clear cloud memories after a cross-tab source or account switch', async () => {
  const h = setup();
  h.storedUser.value = { id: 'one' };
  h.memorySourceMode.value = 'cloud';
  h.liveAccount('one');
  h.set('roomMemorySource:one', { mode: 'local' });
  await h.clearMemory();
  assert.equal(h.memoryWrites(), 0);
  assert.match(h.toast.text, /来源已变化/);
  h.liveAccount('two');
  await h.clearMemory();
  assert.equal(h.memoryWrites(), 0);
});

test('site mode loads the authenticated model, saves no supplier secret and preserves cloud drafts on switching', async () => {
  const h = setup({ officialDashboard: async () => ({ enabled: true, me: { account_id: 'one' }, models: [{ id: 'site-model', enabled: true, max_output_tokens: 512 }] }) });
  Object.assign(h.llm, { apiUrl: 'https://api.deepseek.com/chat/completions', model: 'my-model', apiKey: 'private-draft', useProxy: true });
  h.chooseSetupLlmMode('site');
  await h.syncModelCatalog();
  assert.equal(h.llm.model, 'site-model');
  assert.equal(h.saveLLM(false), true);
  const saved = h.read('roomLLMSettings');
  assert.equal(saved.apiUrl, 'https://example.test/official-api/v1/chat/completions');
  assert.equal(saved.apiKey, officialApi.OFFICIAL_SESSION_MARKER);
  assert.equal(saved.useProxy, false);
  assert.equal(require('../shared/model-runtime.cjs').resolveParameters(saved).maxOutputTokens.value, 512);
  h.chooseSetupLlmMode('cloud');
  assert.equal(h.llm.apiKey, 'private-draft');
  assert.equal(h.llm.model, 'my-model');
  assert.equal(h.llm.useProxy, true);
  h.loadSettings();
  assert.equal(h.setupLlmMode.value, 'site');
});

test('site discovery failure cannot save an empty configuration or discard the existing key', async () => {
  const h = setup({ officialDashboard: async () => { throw new Error('请先登录'); } });
  Object.assign(h.llm, { apiUrl: 'https://provider.test/v1/chat/completions', model: 'original', apiKey: 'original-private' });
  h.saveLLM(false);
  h.chooseSetupLlmMode('site');
  await h.syncModelCatalog();
  assert.equal(h.saveLLM(false), false);
  assert.match(h.toast.text, /请先登录/);
  assert.equal(h.read('roomLLMSettings').apiKey, 'original-private');
});

test('editing built-in knowledge reaches context, and removed/disabled entries stay removed', () => {
  const h = setup();
  const old = h.knowledge.entries[0];
  h.knowledge.editingId = old.id;
  h.knowledge.draft = { ...old, content: '校验标记：八千代今天喜欢喝桂花乌龙茶。' };
  assert.equal(h.saveKnowledge(), true);
  const saved = h.read('roomKnowledgeSettings');
  const context = h.knowledgeContext('你今天喜欢喝什么茶呢', saved);
  assert.match(context, /校验标记/);
  assert.ok(!context.includes(old.content));
  assert.equal(h.knowledge.editingId, null);
  saved.entries = [{ ...saved.entries[0], enabled: false }];
  assert.equal(h.knowledgeContext('茶', saved), '');
  assert.equal(h.knowledgeContext('八千代', { entries: [] }), '');
  assert.equal(h.normalizeRoomKnowledge({ entries: [] }).entries.length, 0);
  assert.ok(h.normalizeRoomKnowledge(null).entries.length > 0);
});

test('Chinese partial matches retrieve custom entries beyond the default ten', () => {
  const h = setup();
  const content = '海盐蛋糕是每周五的甜点。' + '有详细的制作说明。'.repeat(32) + '最后加入樱花糖。';
  const entries = [...h.defaultKnowledgeEntries(), { id: 'cake', title: '甜点偏好', content, tags: '海盐蛋糕' }];
  const context = h.knowledgeContext('你会做海盐蛋糕吗', { entries });
  assert.match(context, /最后加入樱花糖/);
  assert.equal(h.knowledgeContext('海盐蛋糕', { enabled: false, entries }), '');
});

test('an unrelated greeting does not fill the context with every character subplot', () => {
  const h = setup();
  const context = h.knowledgeContext('hello', null);
  assert.match(context, /基础身份/);
  assert.doesNotMatch(context, /原作后段的身世与重逢|歌曲与 Remember/);
  assert.match(h.knowledgeContext('时间旅行的真相是什么', null), /原作后段的身世与重逢/);
});

test('save all persists an active knowledge draft, switch and memory together', async () => {
  const h = setup();
  h.knowledge.draft = { title: '测试知识', content: '测试内容', enabled: true };
  h.knowledge.enabled = false;
  h.memory.enabled = false;
  assert.equal(h.hasUnsavedSettings.value, true);
  assert.equal(await h.saveAllSettings(), true);
  assert.equal(h.read('roomKnowledgeSettings').entries[0].title, '测试知识');
  assert.equal(h.read('roomKnowledgeSettings').enabled, false);
  assert.equal(h.read('roomMemorySettings').enabled, false);
  assert.equal(h.hasUnsavedSettings.value, false);
});

test('independent memory settings save both switches and empty knowledge survives reload', async () => {
  const h = setup();
  h.knowledge.enabled = false;
  h.knowledge.entries = [];
  h.memory.enabled = false;
  assert.equal(await h.saveAllSettings(), true);
  h.loadSettings();
  assert.equal(h.knowledge.enabled, false);
  assert.equal(h.knowledge.entries.length, 0);
  assert.equal(h.memory.enabled, false);
});

test('memory reference settings preserve legacy opt-out, track drafts and bound saved limits', async () => {
  const h = setup();
  h.set('roomMemorySettings', { enabled: false });
  h.loadSettings();
  assert.equal(h.memory.enabled, false);
  assert.equal(h.memory.retrievalLimit, 12);
  h.memory.retrievalLimit = 20;
  assert.equal(h.hasUnsavedSettings.value, true);
  assert.equal(await h.saveAllSettings(), true);
  assert.deepEqual(h.read('roomMemorySettings'), { enabled: false, retrievalLimit: 20 });
  h.loadSettings();
  assert.equal(h.memory.retrievalLimit, 20);
  h.memory.retrievalLimit = 99;
  assert.equal(await h.saveAllSettings(), true);
  assert.equal(h.read('roomMemorySettings').retrievalLimit, 30);
  h.set('roomMemorySettings', { enabled: false, retrievalLimit: 'invalid' });
  h.loadSettings();
  assert.equal(h.memory.retrievalLimit, 12);
  assert.equal(h.memory.enabled, false);
});

async function expectSaveToBlockNavigation(h) {
  const leaving = h.leave();
  await h.finishLeave('save');
  assert.equal(await leaving, false);
  assert.equal(h.navigation.length, 0);
}

test('invalid or failed saves retain drafts and prevent return navigation', async () => {
  const h = setup();
  h.knowledge.draft = { title: '不能丢失', content: '' };
  await expectSaveToBlockNavigation(h);
  assert.equal(h.knowledge.draft.title, '不能丢失');
  assert.match(h.toast.text, /标题和内容/);
  h.knowledge.draft.content = '完整内容';
  h.fail();
  await expectSaveToBlockNavigation(h);
  assert.equal(h.knowledge.draft.content, '完整内容');
  assert.match(h.toast.text, /保存失败/);
  assert.equal(h.hasUnsavedSettings.value, true);
  const leaving = h.leave();
  await h.finishLeave('stay');
  assert.equal(await leaving, false);
});

test('LLM and model saves preserve existing instructions and extra runtime settings', async () => {
  const h = setup();
  h.set('roomLLMSettings', { apiUrl: 'https://example.test/v1/chat/completions', model: 'model-a', systemPrompt: '仅聊天指令', custom: 1 });
  h.set('roomModelSettings', { scale: 1.2, stageFloatEnabled: false, stageMotionScale: 0.8 });
  h.loadSettings();
  h.llm.model = 'model-b';
  h.model.xOffset = 20;
  assert.equal(await h.saveAllSettings(), true);
  assert.equal(h.read('roomLLMSettings').systemPrompt, '仅聊天指令');
  assert.equal(h.read('roomLLMSettings').custom, 1);
  assert.equal(h.read('roomModelSettings').stageFloatEnabled, false);
  assert.equal(h.read('roomModelSettings').xOffset, 20);
  assert.equal(h.read('roomModelSettings').scale, 1.2);
});

test('invalid endpoints cannot be presented as saved enabled services', () => {
  const h = setup();
  h.llm.apiUrl = 'bad endpoint'; h.llm.model = 'x';
  assert.equal(h.saveLLM(false), false);
  h.tts.enabled = true; h.tts.apiUrl = 'bad endpoint';
  assert.equal(h.saveTTS(false), false);
  h.mcp.enabled = true;
  assert.equal(h.saveMCP(false), false);
  h.mcp.endpoint = '/api/mcp/token-plan';
  assert.equal(h.saveMCP(false), true);
});

test('a delayed archive import cannot write into a different account', async () => {
  const h = setup();
  let finish;
  const read = new Promise(resolve => { finish = resolve; });
  const pending = h.pickDiaryFile({ text: () => read });
  h.switchAccount(); finish('{}'); await pending;
  assert.equal(h.imported(), false);
  assert.match(h.toast.text, /账号已切换/);
});

test('chat context reads the saved knowledge switch on every turn, never diary archives', async () => {
  let enabled = true;
  let corpusCalls = 0;
  const ctx = { URL, console, ...oneclickTts, getSession: () => null,
    roomEnvironment: require('../shared/room-environment.cjs'),
    fetchSiteKnowledge: async () => ({ sources: [], mode: 'skipped' }), apiFetch: async () => {},
    isEnglishSite: () => false,
    readJson: (key, fallback) => key === 'roomKnowledgeSettings' ? { enabled, entries: [{ title: '当前小说知识', content: '已保存的修改' }] } : fallback,
    readDiaryArchive: () => { throw new Error('Live chat must not read diary content'); },
    loadGrowth: async () => null, growthContext: () => '', corpus: async () => { corpusCalls++; return []; }
  };
  vm.runInNewContext(knowledgeCode + '\n' + strip(source('src/frontend/services/room/localOllamaTransport.js')) + '\n' + strip(source('src/frontend/services/room/roomContext.mjs')) + '\n' + strip(source('src/frontend/composables/room/useRoomChat.js')) + `
    fetchSiteFeedContext = async () => '';
    fetchPersonaMemories = corpus;
    fetchRelevantMemories = async () => ({ data: [], retrieval: {} });
    globalThis.build = buildRoomContext;
  `, ctx);
  await ctx.build('你好', null, {}, '环境');
  assert.equal(corpusCalls, 0);
  assert.match((await ctx.build('小说知识', null, {}, '环境')).text, /已保存的修改/);
  enabled = false;
  assert.doesNotMatch((await ctx.build('小说知识', null, {}, '环境')).text, /已保存的修改/);
  assert.equal(corpusCalls, 1);
});

test('fresh Live2D views apply saved scale and offsets once, including after re-entry', async () => {
  const calls = [];
  const ctx = {
    navigator: { userAgent: 'iPhone', maxTouchPoints: 1 },
    readJson: () => ({ scale: 1.25, xOffset: 45, yOffset: -30 }),
    window: { initTsukuyomiLive2DRoom() {}, destroyTsukuyomiLive2DRoom() {},
      setLive2DModelSettings: (...args) => calls.push(args) }
  };
  vm.runInNewContext(strip(source('src/frontend/services/room/live2dBridge.js')) + `
    ensureLive2DScripts = async () => {};
    waitForLive2DReady = async () => {};
    globalThis.api = { initLive2DRoom, destroyLive2DRoom };
  `, ctx);
  await Promise.all([ctx.api.initLive2DRoom(), ctx.api.initLive2DRoom()]);
  assert.deepEqual(calls, [[1.25, 45, -30]]);
  ctx.api.destroyLive2DRoom();
  ctx.readJson = () => ({ scale: 'invalid', xOffset: 900, yOffset: -999 });
  await ctx.api.initLive2DRoom();
  assert.deepEqual(calls[1], [1, 240, -180]);
});

test('TTS save and reload preserve custom local endpoints and Unicode reference paths', () => {
  const h = setup();
  const endpoint = 'http://127.0.0.1:9988/tts';
  const refPath = '/Users/test/超时空辉夜姬/月见八千代.wav';
  h.set('roomTTSSettings', { enabled: true, provider: 'gpt-sovits', apiUrl: endpoint, refAudioPath: refPath });
  h.loadSettings();
  assert.equal(h.tts.apiUrl, endpoint);
  assert.equal(h.saveTTS(false), true);
  h.loadSettings();
  assert.equal(h.tts.refAudioPath, refPath);
  assert.equal(h.tts.apiUrl, endpoint);
});

test('one-click defaults work without manual fields and a preset keeps the current launch token', () => {
  const h = setup();
  assert.equal(h.tts.enabled, false);
  assert.deepEqual(JSON.parse(JSON.stringify(h.tts)), oneclickTts.ONECLICK_TTS_DEFAULTS);
  const connected = oneclickTts.makeOneclickTtsSettings('B'.repeat(43));
  h.set('roomTTSSettings', connected);
  h.loadSettings();
  h.applyTtsPreset('gptSovitsLocal');
  assert.equal(h.tts.enabled, true);
  assert.equal(h.tts.apiUrl, connected.apiUrl);
  assert.equal(h.tts.refAudioPath, 'reference/cankao.wav');
  assert.equal(h.tts.promptText, connected.promptText);
  assert.equal(h.saveTTS(false), true);
  assert.deepEqual(h.read('roomTTSSettings'), connected);
});

test('normal reload preserves an existing non-GPT voice service', () => {
  const h = setup();
  const saved = { enabled: true, provider: 'mimo', apiUrl: 'https://api.example.test/tts', apiKey: 'saved-key', model: 'saved-model', voice: 'saved-voice' };
  h.set('roomTTSSettings', saved);
  h.loadSettings();
  for (const [key, value] of Object.entries(saved)) assert.equal(h.tts[key], value);
  assert.deepEqual(h.read('roomTTSSettings'), saved);
});

test('saved remote GPT-SoVITS endpoints select the proxy after reload without changing device paths', () => {
  const h = setup();
  const endpoint = 'http://39.105.82.185:9880/tts';
  const refPath = 'E:\\声音\\月见八千代.wav';
  h.set('roomTTSSettings', { enabled: true, provider: 'gpt-sovits', apiUrl: endpoint, refAudioPath: refPath, useProxy: false });
  h.loadSettings();
  assert.equal(h.tts.useProxy, true);
  assert.equal(h.saveTTS(false), true);
  h.loadSettings();
  assert.equal(h.tts.useProxy, true);
  assert.equal(h.tts.refAudioPath, refPath);
  assert.equal(h.tts.apiUrl, endpoint);
});


test('saving an invalid hidden section reveals it without navigating or dropping the draft', async () => {
  const h = setup();
  h.activeSection.value = 'memory';
  h.llm.apiUrl = 'invalid'; h.llm.model = 'keep-this-draft';
  await expectSaveToBlockNavigation(h);
  assert.equal(h.activeSection.value, 'llm');
  assert.equal(h.savingSettings.value, false);
  assert.equal(h.llm.model, 'keep-this-draft');
  assert.equal(h.navigation.length, 0);
});

test('connection status expires when model settings change, and invalid tests never save', async () => {
  const h = setup();
  h.connectionCheck.status = 'success';
  h.connectionCheck.snapshot = JSON.stringify(h.llm);
  assert.equal(h.testedConnectionStatus.value, 'success');
  h.llm.model = 'changed';
  assert.equal(h.testedConnectionStatus.value, 'idle');
  await h.testLLM();
  assert.equal(h.store.has('roomLLMSettings'), false);
  assert.equal(h.hasUnsavedSettings.value, true);
});

test('settings search finds fields inside their category and supports no results', () => {
  const h = setup();
  h.settingsSearch.value = 'API';
  assert.equal(h.filteredSettingsGroups.value[0].items[0].id, 'llm');
  h.settingsSearch.value = '权重';
  assert.equal(h.filteredSettingsGroups.value[0].items[0].id, 'tts');
  h.settingsSearch.value = 'no-such-settings';
  assert.equal(h.filteredSettingsGroups.value.length, 0);
});

test('native refresh preserves selected model and an old request cannot overwrite a newer catalogue', async () => {
  let finish, calls = 0;
  const entry = id => ({ id, nativeId: id, source: 'provider', created: 1 });
  const h = setup({ fetchCatalog: async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { finish = resolve; });
    return { models: [entry('vendor/newest')], updatedAt: new Date().toISOString() };
  } });
  Object.assign(h.llm, { apiUrl: 'https://api.siliconflow.cn/v1/chat/completions', apiKey: 'fixture-account-key', model: 'vendor/my-selection' });
  const old = h.syncModelCatalog(false);
  await new Promise(resolve => setImmediate(resolve));
  await h.syncModelCatalog(true);
  finish({ models: [entry('vendor/old')], updatedAt: new Date().toISOString() });
  await old;
  assert.equal(h.llm.model, 'vendor/my-selection');
  assert.equal(h.modelCatalog.models[0].id, 'vendor/newest');
});

test('provider presets keep same-provider keys but cannot send an old provider key to another host', () => {
  const h = setup();
  h.llm.apiUrl = 'https://api.openai.com/v1/chat/completions';
  h.llm.apiKey = 'fixture-openai-key';
  h.applyPreset('openai');
  assert.equal(h.llm.apiKey, 'fixture-openai-key');
  h.applyPreset('deepseek');
  assert.equal(h.llm.apiKey, '');
  assert.equal(h.llm.model, 'deepseek-flash');
});

test('changing only public retrieval is tracked, saved, restored and discardable', async () => {
  const h = setup();
  h.knowledge.siteEnabled = false;
  assert.equal(h.hasUnsavedSettings.value, true);
  assert.ok(h.pendingSections.value.includes('knowledge'));
  assert.equal(await h.saveAllSettings(), true);
  assert.equal(h.read('roomKnowledgeSettings').siteEnabled, false);
  assert.equal(h.hasUnsavedSettings.value, false);
  h.knowledge.siteEnabled = true; h.loadSettings();
  assert.equal(h.knowledge.siteEnabled, false);
});

test('room appearance choices are device-local and independent of unsaved model settings', () => {
  const a = setup();
  assert.equal(a.display.scene, 'classic');
  assert.equal(a.display.sky, 'theme');
  assert.equal(a.readRoomDisplay({ defaultSky: 'night' }).sky, 'night');
  assert.equal(a.roomDisplayKey(a.display, 'autumn', new Date(), 'light'), 'classic-day');
  assert.equal(a.roomDisplayKey(a.display, 'autumn', new Date(), 'dark'), 'classic-night');
  a.set('tsukuyomi_season_theme_v1', { version: 1, mode: 'autumn', hemisphere: 'north' });
  assert.equal(a.readRoomDisplay().scene, 'site');
  a.updateDisplay({ scene: 'winter', sky: 'day', character: 'off', quick: false, glass: 87 });
  assert.equal(a.hasUnsavedSettings.value, false);
  assert.equal(a.readRoomDisplay().character, 'off');
  assert.equal(a.readRoomDisplay({ defaultSky: 'night' }).sky, 'day');
  assert.equal(a.readRoomDisplay().quick, false);
  assert.equal(a.roomDisplayKey(a.readRoomDisplay(), 'autumn', new Date()), 'winter-day');
  a.fail();
  a.updateDisplay({ sky: 'night' });
  assert.equal(a.displayError.value, true);
  assert.equal(a.display.sky, 'day');
  assert.equal(a.readRoomDisplay().sky, 'day');
});
