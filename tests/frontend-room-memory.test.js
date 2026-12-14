const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');

function source(relativePath) {
    return fs.readFileSync(path.join(rootDir, relativePath), 'utf8');
}

function assertNoRawRoomMemoryFetch(relativePath) {
    const code = source(relativePath);
    assert.doesNotMatch(
        code,
        /fetch\(\s*(?:`|'|")\/api\/room\/(?:memory|persona-memory)/,
        `${relativePath} must use the shared API client for room memory endpoints`
    );
}

function createStorage() {
    const store = new Map();
    return {
        getItem(key) {
            return store.has(key) ? store.get(key) : null;
        },
        setItem(key, value) {
            store.set(key, String(value));
        },
        removeItem(key) {
            store.delete(key);
        },
        clear() {
            store.clear();
        }
    };
}

function jsonResponse(status, body) {
    return {
        status,
        text: async () => JSON.stringify(body)
    };
}

function loadApiClient(fetchImpl) {
    const localStorage = createStorage();
    const sessionStorage = createStorage();
    const context = {
        localStorage,
        sessionStorage,
        navigator: {},
        fetch: fetchImpl,
        Date,
        JSON,
        Number,
        String,
        URL,
        isEnglishSite: () => false,
        translateFeedback: value => value,
        uiText: (value, parameters = []) => value.replace(/\{(\d+)\}/g, (_, index) => parameters[index])
    };
    const code = (source('src/frontend/services/preferences.mjs') + '\n' + source('src/frontend/api/client.js'))
        .replace(/^import[^\n]*;\r?\n/gm, '')
        .replace(/export async function /g, 'async function ')
        .replace(/export function /g, 'function ')
        .concat('\nglobalThis.__client = { getSession, saveUserSession, clearSession, loadCurrentSession };\n');

    vm.runInNewContext(code, context, { filename: 'src/frontend/api/client.js' });

    return {
        client: context.__client,
        localStorage,
        setFetch(nextFetch) {
            context.fetch = nextFetch;
        }
    };
}

function loadLocalOllamaTransport() {
    const context = { URL, Set, String, TypeError };
    const code = source('src/frontend/services/room/localOllamaTransport.js')
        .replace(/export const /g, 'const ')
        .replace(/export async function /g, 'async function ')
        .replace(/export function /g, 'function ')
        .concat('\nglobalThis.__transport = { normalizeLocalOllamaBaseUrl, isLocalOllamaUrl, localOllamaFetchOptions, localOllamaAllowedOrigins, localOllamaWindowsCommand, fetchWithLocalOllamaGuidance };\n');
    vm.runInNewContext(code, context, { filename: 'src/frontend/services/room/localOllamaTransport.js' });
    return context.__transport;
}

describe('frontend room memory API client usage', () => {
    it('routes chat memory requests through the shared API client', () => {
        const code = source('src/frontend/composables/room/useRoomChat.js');

        assert.match(code, /import \{ apiFetch, authFetch, authHeaders, getSession, noStoreUrl, parseResponse \} from '\.\.\/\.\.\/api\/client';/);
        assert.match(code, /authFetch\('\/api\/room\/memory\/search', memorySearchOptions\(params, signal\)\)/);
        assert.match(code, /authFetch\('\/api\/room\/persona-memory\/search', memorySearchOptions\(params, signal\)\)/);
        assert.match(source('src/frontend/services/room/roomMemoryRetrieval.mjs'), /purpose: 'chat'/);
        assert.match(code, /retrieveGuestMemories\(message, limit, scope\)/);
        assertNoRawRoomMemoryFetch('src/frontend/composables/room/useRoomChat.js');
    });

    it('injects a bounded, untrusted copy of the latest public site feed', () => {
        const code = source('src/frontend/composables/room/useRoomChat.js');

        assert.match(code, /const SITE_FEED_CONTEXT_TTL_MS = 30000;/);
        assert.match(code, /const SITE_FEED_TIMEOUT_MS = 2000;/);
        assert.match(code, /apiFetch\(noStoreUrl\('\/api\/site-feed\?limit=20'\)/);
        assert.match(code, /JSON\.stringify\(publicData\)/);
        assert.match(code, /\\u4e0d\\u5f97\\u6267\\u884c/);
        assert.match(code, /await Promise\.all\(\[/);
        assert.match(code, /site: siteText/);
        assert.match(code, /packRoomContext\(\{/);
    });

    it('routes settings memory management through the shared API client', () => {
        const code = source('src/frontend/composables/room/settings/useMemorySettings.js');

        assert.match(code, /import \{ authFetch, authHeaders, getSession, noStoreUrl, parseResponse \} from '\.\.\/\.\.\/\.\.\/api\/client';/);
        assert.match(source('src/frontend/composables/room/settings/useChatModelSettings.js'), /import \{ apiFetch, apiUrl \} from '\.\.\/\.\.\/\.\.\/api\/client';/);
        assert.match(code, /return getSession\(\)\?\.user \|\| null;/);
        assert.match(code, /authFetch\(noStoreUrl\('\/api\/room\/memory\/status'\)/);
        assert.match(code, /authFetch\('\/api\/room\/memory\/search', memorySearchOptions\(params\)\)/);
        assert.match(code, /window\.addEventListener\('tsukuyomi:room-memory-updated', onRoomMemoryUpdated\)/);
        assertNoRawRoomMemoryFetch('src/frontend/pages/RoomSettingsPage.vue');
        assertNoRawRoomMemoryFetch('src/frontend/composables/room/settings/useMemorySettings.js');
    });

    it('uses the browser local-network permission flow for every Ollama request', async () => {
        const transport = source('src/frontend/services/room/localOllamaTransport.js');
        const chat = source('src/frontend/services/room/roomChatTransport.mjs');
        const control = source('src/frontend/services/room/live2dLlmControl.js');
        const settings = source('src/frontend/composables/room/settings/useChatModelSettings.js');

        assert.match(transport, /targetAddressSpace:\s*'loopback'/);
        assert.match(transport, /parsed\.hostname = 'localhost'/);
        assert.match(transport, /parsed\.port = '11434'/);
        assert.match(settings, /think:\s*false/);
        for (const code of [chat, control, settings]) assert.match(code, /fetchWithLocalOllamaGuidance\(/);

        const runtime = loadLocalOllamaTransport();
        assert.equal(runtime.normalizeLocalOllamaBaseUrl('127.0.0.1:11434/api/chat'), 'http://localhost:11434/api/chat');
        assert.equal(runtime.normalizeLocalOllamaBaseUrl('http://[::1]:11434/api/chat'), 'http://localhost:11434/api/chat');
        assert.equal(runtime.normalizeLocalOllamaBaseUrl('http://localhost/api/chat'), 'http://localhost:11434/api/chat');
        assert.equal(runtime.isLocalOllamaUrl('http://localhost:11434/api/chat'), true);
        assert.equal(runtime.localOllamaFetchOptions('http://localhost:11434/api/chat', {}).targetAddressSpace, 'loopback');
        assert.equal(runtime.localOllamaFetchOptions('https://api.deepseek.com/chat/completions', {}).targetAddressSpace, undefined);
        assert.deepEqual(
            Array.from(runtime.localOllamaAllowedOrigins('https://malicious.example')),
            ['https://yachiyo.hk', 'https://yachiyo.com.cn', 'https://cho-kaguyahime.cn', 'https://tsukuyomi-space.com']
        );
        assert.match(runtime.localOllamaWindowsCommand(), /OLLAMA_ORIGINS/);
        assert.match(runtime.localOllamaWindowsCommand(), /https:\/\/yachiyo\.hk/);
        assert.match(runtime.localOllamaWindowsCommand(), /https:\/\/tsukuyomi-space\.com/);
        assert.doesNotMatch(runtime.localOllamaWindowsCommand('https://malicious.example'), /malicious/);
        await assert.rejects(
            runtime.fetchWithLocalOllamaGuidance(
                'http://localhost:11434/api/chat',
                {},
                async () => { throw new TypeError('Failed to fetch'); }
            ),
            /OLLAMA_ORIGINS.*\/room\/settings/
        );
    });

    it('keeps one authenticated realtime stream and invalidates memory views without exposing account ids', () => {
        const sync = source('src/frontend/services/room/roomMemorySync.js');
        const chat = source('src/frontend/composables/room/useRoomChat.js');
        const settings = source('src/frontend/pages/RoomSettingsPage.vue') + source('src/frontend/composables/room/settings/useMemorySettings.js');

        assert.match(sync, /new EventSource\(apiUrl\('\/api\/room\/memory\/events'\)/);
        assert.match(sync, /getSession\(\)\?\.user\?\.id/);
        assert.match(sync, /tsukuyomi:room-memory-updated/);
        assert.doesNotMatch(sync, /[?&]userId=/);
        assert.match(chat, /startRoomMemorySync\(\)/);
        assert.match(chat, /stopRoomMemorySync\(\)/);
        assert.match(settings, /startRoomMemorySync\(\)/);
        assert.match(settings, /refreshRoomMemorySync\(\)/);
        assert.match(settings, /stopRoomMemorySync\(\)/);
    });

    it('syncs account-scoped room conversations through the existing realtime stream', () => {
        const sync = source('src/frontend/services/room/roomMemorySync.js');
        const conversation = source('src/frontend/services/room/roomConversationSync.js');
        const chat = source('src/frontend/composables/room/useRoomChat.js');
        const panel = source('src/frontend/components/room/RoomChatPanel.vue');

        assert.match(sync, /stream\.addEventListener\('chat', handleServerChatEvent\)/);
        assert.match(sync, /tsukuyomi:room-chat-updated/);
        assert.match(conversation, /`roomChatHistory:\$\{userId\}`/);
        assert.match(conversation, /authFetch\(noStoreUrl\('\/api\/room\/chat\?limit=24'\)/);
        assert.match(conversation, /authFetch\('\/api\/room\/chat\/turn'/);
        assert.match(conversation, /authFetch\('\/api\/room\/chat\/import'/);
        assert.match(conversation, /localStorage\.removeItem\(historyKey\(\)\)/);
        assert.match(conversation, /localStorage\.removeItem\(pendingKey\(\)\)/);
        assert.match(conversation, /`roomChatReset:\$\{userId\}`/);
        assert.match(conversation, /pending\.controller\.abort\(\)/);
        assert.match(conversation, /await Promise\.allSettled\(\[\.\.\.pendingRequests, saveQueues\.get\(userId\)\]\)/);
        assert.match(conversation, /const inFlightTurns = new Map\(\)/);
        assert.match(chat, /readRoomConversation\(\)\.filter\(\(item\) => item\.turnId !== turnId\)/);
        assert.doesNotMatch(chat, /readRoomConversation\(\).*slice\(-12\)/);
        assert.match(chat, /saveRoomConversationTurn\(/);
        assert.match(chat, /startNewSession/);
        assert.match(chat, /requestConversationRevision !== conversationRevision/);
        assert.match(chat, /detail\.action === 'cleared'/);
        assert.match(chat, /memoryEnabled: !refusal && readJson\('roomMemorySettings'/);
        assert.match(chat, /startRoomConversationUpdates\(/);
        assert.doesNotMatch(chat, /readJson\('roomChatHistory'/);
        assert.match(panel, /chat-session-new-btn/);
        assert.match(panel, /chat\.startNewSession/);
        assert.match(panel, /chat\.resetting\.value/);
    });

    it('keeps the resolved city attached to cached browser coordinates', () => {
        const world = source('src/frontend/composables/room/useRoomWorld.js');
        const route = source('backend/routes/room-world.js') + source('backend/services/room-weather.js');

        assert.match(world, /writeCachedLocation\(\{ \.\.\.nextWorld\.location, city: nextWorld\.city, address: nextWorld\.address \}\)/);
        assert.match(world, /city: String\(location\.city \|\| city \|\| ''\)/);
        assert.doesNotMatch(world, /const \{ city: _city,/);
        assert.match(route, /zoom: '10'/);
        assert.match(route, /requestedCity \|\| genericLocationName\(\)/);
        assert.match(route, /https:\/\/photon\.komoot\.io\/reverse/);
        assert.doesNotMatch(route, /reverse-geocode-client/);
    });
});

describe('frontend session refresh resilience', () => {
    it('keeps a cached user when the session refresh is interrupted', async () => {
        const env = loadApiClient(async () => {
            throw new Error('navigation aborted');
        });
        env.localStorage.setItem('tsukuyomi_user', JSON.stringify({ username: 'mobile-user' }));

        const session = await env.client.loadCurrentSession();

        assert.equal(session.user.username, 'mobile-user');
        assert.ok(env.localStorage.getItem('tsukuyomi_user'));
    });

    it('clears a cached user only for explicit auth failures', async () => {
        const env = loadApiClient(async () => jsonResponse(401, {
            success: false,
            code: 'TOKEN_EXPIRED'
        }));
        env.localStorage.setItem('tsukuyomi_user', JSON.stringify({ username: 'expired-user' }));

        const session = await env.client.loadCurrentSession();

        assert.equal(session, null);
        assert.equal(env.localStorage.getItem('tsukuyomi_user'), null);
    });

    it('lets a non-clearing concurrent refresh protect the shared request', async () => {
        let release;
        const response = new Promise((resolve) => {
            release = () => resolve(jsonResponse(401, {
                success: false,
                code: 'TOKEN_EXPIRED'
            }));
        });
        const env = loadApiClient(async () => response);
        env.localStorage.setItem('tsukuyomi_user', JSON.stringify({ username: 'route-user' }));

        const clearingRefresh = env.client.loadCurrentSession({ allowClear: true });
        const protectedRefresh = env.client.loadCurrentSession({ allowClear: false });
        release();

        const [clearingSession, protectedSession] = await Promise.all([clearingRefresh, protectedRefresh]);

        assert.equal(clearingSession.user.username, 'route-user');
        assert.equal(protectedSession.user.username, 'route-user');
        assert.ok(env.localStorage.getItem('tsukuyomi_user'));
    });

    it('ignores stale successes after logout and keeps the newer request coalesced', async () => {
        const releases = [];
        const env = loadApiClient(() => new Promise(resolve => releases.push(resolve)));
        const first = env.client.loadCurrentSession();
        env.client.clearSession();
        const second = env.client.loadCurrentSession();
        releases[0](jsonResponse(200, { success: true, data: { username: 'previous' } }));
        assert.equal(await first, null);
        assert.equal(env.client.getSession(), null);
        const third = env.client.loadCurrentSession();
        assert.equal(releases.length, 2);
        releases[1](jsonResponse(200, { success: true, data: { username: 'current' } }));
        assert.equal((await second).user.username, 'current');
        assert.equal((await third).user.username, 'current');
    });

    it('supports cookie sessions when the browser refuses persistent storage', async () => {
        const env = loadApiClient(async () => jsonResponse(200, { success: true, data: { username: 'current' } }));
        for (const name of ['getItem', 'setItem', 'removeItem']) {
            env.localStorage[name] = () => { throw new Error('Storage denied'); };
        }
        assert.equal((await env.client.loadCurrentSession()).user.username, 'current');
        assert.doesNotThrow(() => env.client.clearSession());
    });

    it('trusts a just-saved session through a transient auth mismatch', async () => {
        const env = loadApiClient(async () => jsonResponse(401, {
            success: false,
            code: 'UNAUTHORIZED'
        }));
        env.client.saveUserSession('', { username: 'fresh-user' });

        const session = await env.client.loadCurrentSession();

        assert.equal(session.user.username, 'fresh-user');
        assert.ok(env.localStorage.getItem('tsukuyomi_user'));
    });
});

describe('room Live2D mobile quality parity', () => {
    it('keeps the full model, textures and motion while budgeting mobile rendering separately', () => {
        const bridge = source('src/frontend/services/room/live2dBridge.js');
        const roomRuntime = source('src/live2d/main-room.ts');
        const framePacing = source('src/live2d/room-frame-pacing.mjs');
        const subdelegate = source('src/live2d/lappsubdelegate.ts');
        const manager = source('src/live2d/lapplive2dmanager.ts');
        const glManager = source('src/live2d/lappglmanager.ts');
        const define = source('src/live2d/lappdefine.ts');
        const textures = source('src/live2d/lapptexturemanager.ts');
        const model = source('src/live2d/lappmodel.ts');

        assert.match(bridge, /export function live2DPerformanceMode\(\) \{\s*return 'standard';\s*\}/);
        assert.doesNotMatch(bridge, /isConstrainedMobileLive2DDevice|lowQualityModel|tsukimi-yachiyo-(?:mobile|lite)\.model3\.json/);
        assert.match(roomRuntime, /computeRoomFrameInterval\(/);
        assert.match(roomRuntime, /roomFramePacingSnapshot\(/);
        assert.match(framePacing, /balanced:[\s\S]*activeIntervalMs: FRAME_INTERVAL_60_FPS/);
        assert.match(framePacing, /reduced:[\s\S]*activeIntervalMs: FRAME_INTERVAL_60_FPS/);
        assert.match(subdelegate, /roomRenderPixelRatio\(/);
        assert.match(subdelegate, /devicePixelRatio: window\.devicePixelRatio \|\| 1/);
        assert.match(manager, /function live2dModelJsonName\(index: number\): string \{\s*return `\$\{LAppDefine\.ModelDir\[index\]\}\.model3\.json`;/);
        assert.doesNotMatch(manager, /-mobile\.model3\.json|-lite\.model3\.json|live2dModelVariant/);
        assert.match(define, /ResourcesPath = '\/models-v4\/'/);
        assert.match(textures, /function shouldUseMipmaps\(\): boolean \{\s*return true;\s*\}/);
        assert.match(model, /function shouldReduceIdleEffects\(\): boolean \{\s*return false;\s*\}/);
    });

    it('removes high-frequency Room work without reducing Live2D quality', () => {
        const roomRuntime = source('src/live2d/main-room.ts');
        const behaviorBridge = source('src/frontend/services/room/live2dCubismBehaviorBridge.js');
        const localBridge = source('src/frontend/services/room/live2dLocalCubismBridge.js');
        const bodyActuator = source('src/frontend/services/room/live2dBodyActuator.js');
        const panels = source('src/frontend/composables/room/useRoomPanels.js');
        const manager = source('src/live2d/lapplive2dmanager.ts');
        const glManager = source('src/live2d/lappglmanager.ts');

        assert.match(roomRuntime, /pointerFrameId: number/);
        assert.match(roomRuntime, /if \(isPointerControlDisabled\(\) \|\| !pointerActive\) return;/);
        assert.match(behaviorBridge, /LOCAL_CUBISM_FRAME_INTERVAL_MS = 1000 \/ 60/);
        assert.match(localBridge, /queueLocalCubismFrame\(parameters\);\s*flushLocalCubismFrame\(\);/);
        assert.doesNotMatch(localBridge, /requestAnimationFrame\(flushLocalCubismFrame\)/);
        assert.match(bodyActuator, /const stageSettings = readModelStageSettings\(\);/);
        assert.match(bodyActuator, /lastContainer\?\.isConnected/);
        // Utility panels are tabs now. Retired drag listeners must not run on every pointer movement.
        assert.doesNotMatch(panels, /pointermove|requestAnimationFrame|roomPanelPositions/);
        assert.match(source('src/frontend/pages/RoomPage.vue'), /<TabsRoot[^>]*:unmount-on-hide="false"/);
        assert.match(manager, /this\._models\.at\(i\)\?\.release\(\)/);
        assert.match(manager, /CubismRenderer\.staticRelease\(\)/);
        assert.match(glManager, /WEBGL_lose_context/);
    });

    it('keeps Room startup work behind the Live2D critical path', () => {
        const app = source('src/frontend/App.vue');
        const music = source('src/frontend/composables/room/useRoomMusic.js');
        const router = source('src/frontend/router/index.js');
        const bridge = source('src/frontend/services/room/live2dBridge.js');
        const platform = source('src/live2d/lapppal.ts');
        const textureManager = source('src/live2d/lapptexturemanager.ts');
        const nginx = source('deploy/nginx.conf');

        assert.match(app, /showSitePet = computed\(\(\) => route\.name === 'gomoku' \|\| \(guideRequested\.value && route\.name !== 'chatroom'\)\)/);
        assert.doesNotMatch(app, /onMounted\(\(\) => \{\s*refreshUser\(\);/);
        assert.match(app, /function handlePageShow\(event\) \{\s*if \(!event\?\.persisted\) return;/);
        assert.match(app, /router\.isReady\(\)\.then\(\(\) => \{[\s\S]*initialRouteReady = true;[\s\S]*refreshUser\(\);/);
        assert.doesNotMatch(app, /watch\(\(\) => route\.fullPath,[\s\S]{0,100}\{ immediate: true \}/);
        assert.match(music, /function ensureTrackLoaded\(/);
        assert.match(music, /return `\$\{MUSIC_BASE_PATH\}\//);
        assert.match(music, /function startPlayback\([^)]*\)/);
        assert.doesNotMatch(music, /assetUrl/);
        assert.doesNotMatch(music, /audio\.play\(\)\.catch\(\(\) => \{\}\)/);
        assert.doesNotMatch(music, /\n\s*loadTrack\(trackIndex\.value\);\s*\n\s*onBeforeUnmount/);
        assert.match(router, /if \(!loaders\.length \|\| to\.name === 'room'\) return;/);
        assert.match(router, /scheduleIdleTask/);
        assert.doesNotMatch(router, /room: \[[^\]]+(?:HubPage|RoomSettingsPage)/);
        assert.match(bridge, /LIVE2D_READY_TIMEOUT = 210000/);
        assert.match(bridge, /LIVE2D_ERROR_EVENT = 'tsukuyomi:live2d-error'/);
        assert.match(bridge, /import ROOM_SCRIPT from '[^']+20260925-mobile-r11\.iife\.js\?url'/);
        assert.match(bridge, /return '\/models-v4\/tsukimi-yachiyo\/tsukimi-yachiyo\.model3\.json';/);
        assert.doesNotMatch(bridge, /assetUrl\('\/models\/tsukimi-yachiyo/);
        assert.doesNotMatch(bridge, /assetUrl\('[^']+\.moc3'\)/);
        assert.match(textureManager, /textureLoadMaxAttempts = 3/);
        assert.match(textureManager, /textureLoadTimeoutMs = 35000/);
        assert.match(textureManager, /_live2d_texture_retry/);
        assert.match(textureManager, /img\.addEventListener\('error', retryOrFail/);
        assert.match(platform, /live2dAssetMaxAttempts = 3/);
        assert.match(platform, /_live2d_asset_retry/);
        assert.match(platform, /AbortController/);
        assert.match(platform, /DecompressionStream\('gzip'\)/);
        assert.match(platform, /compressedMocSuffix = '\.gzip-r1'/);
        assert.match(platform, /candidate\.compressed && !response\.ok/);
        assert.match(platform, /tsukuyomi:live2d-error/);
        assert.match(nginx, /location = \/lib\/bundled\/live2d-room-neuro-live\.iife\.js \{[\s\S]*max-age=300, must-revalidate/);
        assert.match(nginx, /location = \/lib\/bundled\/live2d-room-neuro-live\.20260727-adaptive-perf-r9\.iife\.js \{[\s\S]*immutable/);
    });

    it('shares peripheral animation timing and avoids redundant frame writes', () => {
        const live2d = source('src/frontend/composables/room/useLive2D.js');
        const behaviorBridge = source('src/frontend/services/room/live2dCubismBehaviorBridge.js');
        const live2dDebug = source('src/frontend/services/room/live2dDebug.js');
        const localBridge = source('src/frontend/services/room/live2dLocalCubismBridge.js');
        const bodyActuator = source('src/frontend/services/room/live2dBodyActuator.js');

        assert.match(live2d, /externallyDriven:\s*true/);
        assert.match(live2d, /onPerformanceFrame:\s*destroyStageBodyActuator\.renderFrame/);
        assert.match(behaviorBridge, /onPerformanceFrame\?\.\(performanceFrame, now\)/);
        assert.match(live2dDebug, /if \(now - lastPerformanceDebugAt < PERFORMANCE_DEBUG_INTERVAL_MS\) return;/);
        assert.match(localBridge, /lastDebugSummaryAt/);
        assert.match(localBridge, /if \(now - lastDebugSummaryAt >= 250\)[\s\S]*summarizeDebugParameters/);
        assert.match(bodyActuator, /if \(containerTransform !== lastContainerTransform\)/);
        assert.match(bodyActuator, /cleanup\.renderFrame = renderExternalFrame/);
    });

    it('avoids mobile Room filters that force full-screen recompositing', () => {
        const responsive = source('src/frontend/styles/routes/room.css');

        assert.doesNotMatch(responsive, /\.room-shell \.room-live2d-container \{[^}]*drop-shadow/s);
        assert.doesNotMatch(responsive, /\.room-shell \.room-weather-card \{[^}]*backdrop-filter/s);
        assert.doesNotMatch(responsive, /\.room-shell \.room-chat-panel \.chat-body \{[^}]*backdrop-filter/s);
        assert.doesNotMatch(responsive, /\.room-shell \.room-chat-panel \.chat-input-row \{[^}]*backdrop-filter/s);
    });
});

describe('room model and voice defaults', () => {
    it('keeps the DeepSeek and GPT-SoVITS defaults aligned across every request path', () => {
        const settings = source('src/frontend/composables/room/settings/useChatModelSettings.js') + source('src/frontend/composables/room/settings/useVoiceSettings.js');
        const roomChat = source('src/frontend/services/room/roomSpeechSource.mjs');
        const live2dSpeech = source('src/frontend/services/room/live2dSpeech.js');
        const backendTts = source('backend/services/tts.js');
        const defaults = source('src/frontend/services/room/oneclickTts.mjs');

        assert.match(settings, /model: 'deepseek-flash'/);
        for (const content of [settings, roomChat, live2dSpeech]) {
            assert.match(content, /ensureGptSovitsWeights\(/);
            assert.match(content, /buildGptSovitsAudioUrl\(/);
            assert.match(content, /from '[^']*gptSovitsControl\.mjs'/);
        }
        assert.match(settings, /ONECLICK_TTS_DEFAULTS\.gptWeightPath/);
        assert.match(settings, /ONECLICK_TTS_DEFAULTS\.sovitsWeightPath/);
        for (const content of [defaults, backendTts]) {
            assert.match(content, /GPT_weights_v2ProPlus\/yachiyo-new-e20\.ckpt/);
            assert.match(content, /SoVITS_weights_v2ProPlus\/yachiyo-new_e12_s684\.pth/);
            assert.doesNotMatch(content, /yachiyo-v2pro-e15\.ckpt|yachiyo-v2pro_e8_s456\.pth/);
        }
    });

    it('does not cap the visible Room LLM reply', () => {
        const roomChat = source('src/frontend/services/room/roomChatTransport.mjs');
        const providers = source('src/frontend/services/room/modelEndpoints.mjs');
        const llmService = source('backend/services/llm.js');

        assert.doesNotMatch(roomChat, /max_output_tokens:\s*360/);
        assert.doesNotMatch(roomChat, /max_tokens:\s*240/);
        assert.match(providers, /if \(Array\.isArray\(data\?\.content\)\)/);
        assert.match(roomChat, /max_tokens:\s*16384/);
        assert.doesNotMatch(llmService, /max_output_tokens:\s*360|max_tokens:\s*240/);
        assert.doesNotMatch(llmService, /每次回复不超过\s*\d+\s*字/);
    });
});

describe('bounded memory retrieval and fallback', () => {
    async function setup(overrides = {}) {
        const { createRoomMemoryRetriever } = await import('../src/frontend/services/room/roomMemoryRetrieval.mjs');
        const calls = [], warnings = [];
        let account = 'user-a', enabled = true;
        const run = createRoomMemoryRetriever({ getAccountId: () => account, isEnabled: () => enabled,
            retrieveGuest: async () => [], timeoutMs: 25, fallbackTimeoutMs: 25,
            request: async (params, signal) => { calls.push(params); return overrides.request(params, signal); },
            warn: (...args) => warnings.push(args), ...overrides
        });
        return { run, calls, warnings, account: value => { account = value; }, enable: value => { enabled = value; } };
    }
    const fact = { id: 'fact', context: '我的猫叫雪团' };
    const good = { success: true, data: [fact], retrieval: { backend: 'mem0' } };

    it('uses the configured limit beyond six in normal, fallback and local retrieval', async () => {
        const rows = Array.from({ length: 35 }, (_, i) => ({ id: `fact-${i}`, context: `记录 ${i}` }));
        for (const limit of [undefined, 3, 20, 99]) {
            const expected = limit === undefined ? 12 : Math.min(30, limit);
            const calls = [];
            const h = await setup({ getLimit: () => limit, request: async params => {
                calls.push(params);
                if (!params.has('retrieval')) throw new Error('temporary failure');
                return { success: true, data: rows };
            } });
            assert.equal((await h.run('记录')).data.length, expected);
            assert.deepEqual(calls.map(params => params.get('limit')), [String(expected), String(expected)]);
            const normal = await setup({ getLimit: () => limit, request: async () => ({ success: true, data: rows }) });
            assert.equal((await normal.run('记录')).data.length, expected);
            let localLimit;
            const local = await setup({ getAccountId: () => '', getLimit: () => limit,
                retrieveGuest: async (_message, _scope, requested) => { localLimit = requested; return rows; } });
            assert.equal((await local.run('记录')).data.length, expected);
            assert.equal(localLimit, expected);
        }
    });

    it('revalidates more than twelve selected IDs without adding unrequested records', async () => {
        const snapshotIds = Array.from({ length: 20 }, (_, i) => `chosen-${i}`);
        const h = await setup({ getLimit: () => 20, request: async () => ({ success: true,
            data: [...snapshotIds.map(id => ({ id })), { id: 'unrequested' }] }) });
        assert.deepEqual((await h.run('记录', null, { snapshotIds })).data.map(row => row.id), snapshotIds);
        await assert.rejects(h.run('记录', null, { snapshotIds: Array.from({ length: 31 }, (_, i) => String(i)) }), /参数无效/);
    });

    it('excludes target and recent automatic turns on both requests, preserving manual edits', async () => {
        const auto = (id, turnId) => ({ id, metadata: { sourceKind: 'chat-turn-auto', sourceTurnId: turnId } });
        const rows = [auto('target', 'target-turn'), auto('recent', 'recent-turn'), auto('older', 'old-turn'),
            { id: 'manual', metadata: { source: 'manual-edit' } }];
        const calls = [];
        const h = await setup({ request: async params => {
            calls.push(params);
            if (!params.has('retrieval')) throw Object.assign(new Error('network'), { status: 503 });
            return { success: true, data: rows };
        } });
        const result = await h.run('问题', null, { excludeTurnIds: ['target-turn', 'recent-turn'] });
        assert.deepEqual(result.data.map(row => row.id), ['older', 'manual']);
        for (const params of calls) assert.deepEqual(JSON.parse(params.get('excludeTurnIds')), ['target-turn', 'recent-turn']);
        const legacy = await setup({ request: async () => ({ success: true, data: rows, retrieval: { selection: 'recent' } }) });
        assert.deepEqual((await legacy.run('unmatched')).data, []);
    });

    it('snapshot revalidation stays narrowed after a failure and treats an empty snapshot as empty', async () => {
        const calls = [];
        const h = await setup({ request: async params => {
            calls.push(params);
            if (!params.has('retrieval')) throw new Error('offline index');
            return { success: true, data: [{ id: 'chosen' }, { id: 'unrequested' }] };
        } });
        assert.deepEqual((await h.run('问题', null, { snapshotIds: ['chosen'] })).data, [{ id: 'chosen' }]);
        for (const params of calls) assert.deepEqual(JSON.parse(params.get('memoryIds')), ['chosen']);
        assert.deepEqual((await h.run('问题', null, { snapshotIds: [] })).data, []);
    });

    it('retries transport errors through the source endpoint and injects the returned full excerpt', async () => {
        const calls = [];
        const h = await setup({ request: async params => {
            calls.push(params);
            if (!params.has('retrieval')) throw Object.assign(new Error('private provider text'), { status: 503 });
            return good;
        } });
        const result = await h.run('我的猫叫什么');
        assert.equal(calls.length, 2);
        assert.equal(calls[1].get('retrieval'), 'source');
        assert.equal(result.retrieval.reason, 'http_503');
        assert.equal(result.retrieval.fallback, true);
        const { packRoomContext } = await import('../src/frontend/services/room/roomContext.mjs');
        assert.match(packRoomContext({ memories: result.data.map(item => ({ ...item, content: item.context })) }).text, /雪团/);
        assert.doesNotMatch(JSON.stringify(h.warnings), /private provider|我的猫|雪团|user-a/);
    });
    it('times out a stalled request and uses the independent bounded fallback', async () => {
        let firstSignal;
        const h = await setup({ request: async (params, signal) => {
            if (params.has('retrieval')) return good;
            firstSignal = signal;
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
        } });
        const result = await h.run('猫');
        assert.equal(firstSignal.aborted, true);
        assert.equal(result.retrieval.reason, 'timeout');
        assert.equal(result.data[0].id, 'fact');
    });
    it('bounds both attempts and reports the final failure without claiming recall', async () => {
        const h = await setup({ request: () => new Promise(() => {}) });
        const result = await h.run('猫');
        assert.deepEqual(result.data, []);
        assert.equal(result.retrieval.backend, 'unavailable');
        assert.equal(result.retrieval.fallbackReason, 'timeout');
    });
    it('does not retry authentication failures or successful empty results', async () => {
        for (const status of [401, 403, 200]) {
            let calls = 0;
            const h = await setup({ request: async () => {
                calls++;
                if (status !== 200) throw Object.assign(new Error('denied'), { status });
                return { success: true, data: [], retrieval: { backend: 'mem0' } };
            } });
            const result = await h.run('猫');
            assert.equal(calls, 1);
            assert.equal(result.retrieval.backend, status === 200 ? 'mem0' : 'unavailable');
        }
    });
    it('falls back for malformed or success:false responses', async () => {
        for (const response of [{ success: false }, { success: true, data: {} }]) {
            const h = await setup({ request: async params => params.has('retrieval') ? good : response });
            assert.equal((await h.run('猫')).retrieval.fallback, true);
        }
    });
    it('cancellation stops retrieval without starting a fallback', async () => {
        const controller = new AbortController(); let calls = 0;
        const h = await setup({ request: async () => { calls++; controller.abort(); return good; } });
        await assert.rejects(h.run('猫', controller.signal), { name: 'AbortError' });
        assert.equal(calls, 1);
    });
    it('account switches discard both primary and fallback results', async () => {
        for (const onFallback of [false, true]) {
            const h = await setup({ request: async params => {
                if (onFallback && !params.has('retrieval')) throw new TypeError('network');
                h.account('user-b'); return good;
            } });
            await assert.rejects(h.run('猫'), { reason: 'account_changed' });
        }
    });
    it('disabled memory and guests never read authenticated or cached memories', async () => {
        const h = await setup({ request: async () => { throw new Error('must not request'); }, retrieveGuest: async () => [fact] });
        h.enable(false); assert.equal((await h.run('猫')).retrieval.backend, 'disabled');
        h.enable(true); h.account(''); assert.equal((await h.run('猫')).retrieval.backend, 'indexeddb');
        const pending = await setup({ request: async () => { pending.enable(false); return good; } });
        assert.deepEqual((await pending.run('猫')).data, []);
    });
    it('labels actual packed counts, fallback and unavailable reasons separately', async () => {
        const { memoryRetrievalNotice: label } = await import('../src/frontend/services/room/roomMemoryRetrieval.mjs');
        assert.equal(label({ backend: 'mem0', count: 0 }), '');
        assert.match(label({ count: 2, fallback: true }), /已参考 2 条.*备用检索/);
        assert.match(label({ backend: 'unavailable', reason: 'timeout' }), /请求超时/);
        assert.match(label({ backend: 'unavailable', reason: 'http_401' }), /重新登录/);
    });
});


describe('memory reads avoid URI length limits', () => {
    it('carries full Chinese text, replay scopes and management filters in JSON with cancellation', async () => {
        const { memorySearchOptions } = await import('../src/frontend/services/room/roomMemoryRequest.mjs');
        const params = new URLSearchParams({ q: '长篇中文回忆。'.repeat(1000), purpose: 'chat',
            memoryIds: JSON.stringify(Array.from({ length: 30 }, (_, i) => `memory-${i}`)),
            excludeTurnIds: JSON.stringify(Array.from({ length: 40 }, (_, i) => `turn-${i}`)),
            retrieval: 'source', view: 'manage', type: 'episodic', offset: '80', limit: '20' });
        assert.ok(params.toString().length > 8192);
        const controller = new AbortController();
        const options = memorySearchOptions(params, controller.signal);
        assert.equal(options.method, 'POST');
        assert.equal(options.headers['Content-Type'], 'application/json');
        assert.equal(options.cache, 'no-store');
        assert.equal(options.signal, controller.signal);
        assert.deepEqual(JSON.parse(options.body), Object.fromEntries(params));
        controller.abort();
        assert.equal(options.signal.aborted, true);
        const settings = source('src/frontend/composables/room/settings/useMemorySettings.js');
        assert.match(settings, /authFetch\('\/api\/room\/memory\/search', memorySearchOptions\(params\)\)/);
        for (const file of ['src/frontend/pages/RoomSettingsPage.vue', 'src/frontend/composables/room/settings/useMemorySettings.js', 'src/frontend/composables/room/useRoomChat.js']) {
            assert.doesNotMatch(source(file), /(?:memory|persona-memory)\?\$\{params\}/);
        }
    });
});
