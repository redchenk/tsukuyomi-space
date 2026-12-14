import * as endpoints from '../src/frontend/services/room/modelEndpoints.mjs';
import deepseek from '../shared/deepseek-chat.cjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import runtime from '../shared/model-runtime.cjs';
import protocol from '../shared/llm-protocol.cjs';
import * as official from '../src/frontend/services/room/roomOfficialApi.mjs';
import * as localTransport from '../src/frontend/services/room/localOllamaTransport.js';
import { readRoomChatStream } from '../src/frontend/services/room/roomChatStream.mjs';
import * as oneclickTts from '../src/frontend/services/room/oneclickTts.mjs';

const origin = 'https://example.test';
const dashboard = { enabled: true, me: { account_id: 'site-user' }, models: [{ id: 'site-model', provider: 'deepseek', enabled: true, max_output_tokens: 512 }] };
const settings = { apiUrl: official.officialChatUrl(origin), model: 'site-model', apiKey: official.OFFICIAL_SESSION_MARKER, useProxy: true };

test('same-origin site identity marker cannot be reused as a remote API key', () => {
  assert.equal(official.roomChatConfigured(settings, origin), true);
  for (const apiUrl of ['https://evil.test/official-api/v1/chat/completions', origin + official.OFFICIAL_CHAT_PATH + '?key=x', 'https://example.test.evil.test' + official.OFFICIAL_CHAT_PATH]) {
    assert.equal(official.isOfficialRoomApi(apiUrl, origin), false);
    assert.equal(official.roomChatConfigured({ ...settings, apiUrl }, origin), false);
  }
  assert.equal(official.roomChatConfigured({}, origin), false);
  assert.equal(official.roomChatConfigured({ apiUrl: 'https://provider.test/v1/chat/completions', model: 'm' }, origin), false);
  assert.equal(official.roomChatConfigured({ apiUrl: 'http://localhost:11434/api/chat', model: 'm' }, origin), true);
});

test('official settings preserve unrelated model layers and clamp inherited limits to current server cap', () => {
  const scope = runtime.scopes(settings);
  const input = { ...settings, apiKey: 'old-private-key', runtimeConfig: { providers: { [scope.provider]: { parameters: { maxOutputTokens: 8000 } } }, models: { unrelated: { parameters: { temperature: 0.7 } } } } };
  const actual = official.officialRoomSettings(input, dashboard, origin);
  assert.equal(actual.apiKey, official.OFFICIAL_SESSION_MARKER);
  assert.equal(actual.useProxy, false);
  assert.equal(runtime.resolveParameters(actual).maxOutputTokens.value, 512);
  assert.equal(runtime.resolveParameters(actual).maxOutputTokens.field, 'max_tokens');
  assert.equal(runtime.resolveCapabilities(actual).image.value, false);
  assert.equal(actual.runtimeConfig.models.unrelated.parameters.temperature, 0.7);
  assert.equal(input.apiKey, 'old-private-key');
  assert.throws(() => official.officialRoomSettings(input, { ...dashboard, enabled: false }, origin), /暂未开放/);
  assert.throws(() => official.officialRoomSettings({ ...input, model: 'retired' }, dashboard, origin), /暂不可用/);
});

test('model discovery uses only authenticated no-store GET and filters disabled models', async () => {
  const result = await official.fetchOfficialRoomDashboard({ request: async (url, options) => {
    assert.equal(url, '/official-api/api/dashboard');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(options.body, undefined);
    return { ok: true, json: async () => ({ ...dashboard, models: [...dashboard.models, { id: 'disabled', enabled: false, max_output_tokens: 512 }] }) };
  } });
  assert.equal(result.models.length, 1);
  await assert.rejects(official.fetchOfficialRoomDashboard({ request: async () => ({ ok: false, status: 401, json: async () => ({}) }) }), /请先登录/);
});

function transport(request, modelDashboard = dashboard) {
  const code = fs.readFileSync('src/frontend/services/room/roomChatTransport.mjs', 'utf8').replace(/^import [\s\S]*?from '[^']*';$/gm, '').replace(/^export /gm, '');
  const context = { ...endpoints, crypto: globalThis.crypto, getSession: () => ({ user: { id: 'fixture' } }), URL, AbortController, ReadableStream, isEnglishSite: () => false, llmProtocol: protocol, deepseek, ...localTransport, ...official, ...oneclickTts,
    roomChatConfigured: value => official.roomChatConfigured(value, origin),
    isOfficialRoomApi: value => official.isOfficialRoomApi(value, origin),
    officialRoomSettings: (value, data) => official.officialRoomSettings(value, data, origin),
    fetchOfficialRoomDashboard: async () => modelDashboard,
    agentProtocol: { wireOptions: () => ({ tools: [], turns: [] }) },
    fetchWithLocalOllamaGuidance: request, readRoomChatStream };
  vm.runInNewContext(code + '\nglobalThis.request = requestRoomReply;', context);
  return context.request;
}
test('missing configuration produces no provider request, delta or fake reply', async () => {
  const request = transport(() => { throw new Error('must not call upstream'); });
  let delta = '';
  await assert.rejects(request({ settings: {}, message: 'hi', onDelta: text => { delta += text; } }), { code: 'ROOM_MODEL_NOT_CONFIGURED' });
  assert.equal(delta, '');
});

test('official image capability follows server metadata and preserves a manual opt-out', () => {
  const vision = { ...dashboard, models: [{ ...dashboard.models[0], capabilities: { vision: true } }] };
  const actual = official.officialRoomSettings(settings, vision, origin);
  assert.equal(runtime.resolveCapabilities(actual).image.value, true);
  assert.equal(runtime.resolveCapabilities(actual).image.source, 'provider');
  const scope = runtime.scopes(actual).model;
  actual.runtimeConfig.models[scope].capabilities.image = false;
  assert.equal(runtime.resolveCapabilities(official.officialRoomSettings(actual, vision, origin)).image.value, false);
  assert.equal(runtime.resolveCapabilities(official.officialRoomSettings(settings, dashboard, origin)).image.value, false);
});

test('Room sends image content to a capable official model and keeps site authentication', async () => {
  const vision = { ...dashboard, models: [{ ...dashboard.models[0], capabilities: { vision: true } }] };
  const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jE1sAAAAASUVORK5CYII=';
  let calls = 0;
  const request = transport(async (url, options) => {
    calls++;
    assert.equal(url, settings.apiUrl);
    assert.equal(options.credentials ?? 'same-origin', 'same-origin');
    assert.equal(options.headers.Authorization, `Bearer ${official.OFFICIAL_SESSION_MARKER}`);
    assert.equal(options.headers['X-Official-Expected-Account'], dashboard.me.account_id);
    assert.match(options.headers['Idempotency-Key'], /^[\w-]{36}$/);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.messages.at(-1).content, [{ type: 'text', text: '看到了什么？' }, { type: 'image_url', image_url: { url: dataUrl } }]);
    assert.equal(body.thinking.type, 'disabled');
    return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '测试图片回复' } }] }) };
  }, vision);
  assert.equal((await request({ settings, message: '看到了什么？', image: { dataUrl }, stream: false, systemPrompt: '' })).reply, '测试图片回复');
  assert.equal(calls, 1);
  await assert.rejects(transport(() => { throw new Error('must not send'); })({ settings, message: '看图', image: { dataUrl } }), /当前站内模型不支持图片/);
});
test('real Room transport handles an imported legacy site config and surfaces insufficient funds without retry', async () => {
  let count = 0;
  const request = transport(async (url, options) => {
    count++;
    assert.equal(url, settings.apiUrl);
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 512);
    assert.equal(body.thinking.type, 'disabled');
    assert.equal(body.stream_options.include_usage, true);
    assert.equal(options.headers.Authorization, `Bearer ${official.OFFICIAL_SESSION_MARKER}`);
    assert.equal(options.headers['X-Official-Expected-Account'], dashboard.me.account_id);
    assert.match(options.headers['Idempotency-Key'], /^[\w-]{36}$/);
    return { ok: false, status: 402, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ error: { message: 'insufficient' } }) };
  });
  await assert.rejects(request({ settings, message: 'hi', systemPrompt: 'test' }), /余额不足/);
  assert.equal(count, 1);
});

test('expired logins survive a non-JSON gateway response and still offer sign-in', async () => {
  const request = async () => new Response('<html>signed out</html>', { status: 401 });
  await assert.rejects(official.fetchOfficialRoomDashboard({ request }), { statusCode: 401 });
});
