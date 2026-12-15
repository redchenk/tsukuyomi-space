import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildGptSovitsControlUrl, buildGptSovitsAudioUrl, ensureGptSovitsWeights, normalizeGptSovitsLang
} from '../src/frontend/services/room/gptSovitsControl.mjs';
import {
  ONECLICK_TTS_DEFAULTS, makeOneclickTtsSettings, isOneclickApiUrl,
  importOneclickTts, initializeOneclickTts
} from '../src/frontend/services/room/oneclickTts.mjs';

const token = 'A'.repeat(43);
const prefix = '#tsukuyomi-tts=v1.';
function fakeWindow(href = 'https://yachiyo.hk/room' + prefix + token) {
  const values = new Map([['login-session', 'keep-login'], ['roomLLMSettings', '{"apiKey":"keep-llm"}'],
    ['roomTTSSettings', '{"provider":"mimo"}']]);
  const location = new URL(href);
  const listeners = new Map();
  const context = {
    location, values, listeners,
    localStorage: { setItem: (key, value) => values.set(key, value) },
    history: { state: { keep: true }, replaceState: (state, _, url) => {
      assert.deepEqual(state, { keep: true });
      location.href = new URL(url, location).href;
    } },
    addEventListener: (name, fn) => listeners.set(name, fn),
    alert: () => { context.alerted = true; }
  };
  location.reload = () => { context.reloaded = true; };
  return context;
}

test('imports before room mount; removes credential; preserves non-TTS data and query', () => {
  const context = fakeWindow('https://yachiyo.hk/room?lang=ja' + prefix + token);
  assert.equal(importOneclickTts(context), 'imported');
  assert.deepEqual(JSON.parse(context.values.get('roomTTSSettings')), makeOneclickTtsSettings(token));
  assert.equal(context.values.get('login-session'), 'keep-login');
  assert.equal(context.values.get('roomLLMSettings'), '{"apiKey":"keep-llm"}');
  assert.equal(context.location.href, 'https://yachiyo.hk/room?lang=ja');
  assert.equal(importOneclickTts(context), 'ignored');
});

test('each launch replaces expired credentials without copying other settings', () => {
  const context = fakeWindow();
  initializeOneclickTts(context);
  context.location.hash = prefix + 'B'.repeat(43);
  context.listeners.get('hashchange')();
  assert.equal(context.reloaded, true);
  assert.equal(context.location.hash, '');
  assert.equal(JSON.parse(context.values.get('roomTTSSettings')).apiUrl,
    'http://localhost:9880/tts?oneclick_token=' + 'B'.repeat(43));
});

test('rejects wrong origins, paths, malformed credentials and unrelated anchors', () => {
  for (const href of [
    'https://example.invalid/room' + prefix + token,
    'http://yachiyo.hk/room' + prefix + token,
    'https://yachiyo.hk/room-evil' + prefix + token,
    'https://yachiyo.hk/hub' + prefix + token,
    'https://yachiyo.hk/room' + prefix + token + '&apiUrl=https://example.invalid',
    'https://yachiyo.hk/room' + prefix + token.slice(1),
    'https://yachiyo.hk/room#chapter-1'
  ]) {
    const context = fakeWindow(href);
    assert.notEqual(importOneclickTts(context), 'imported');
    assert.equal(context.values.get('roomTTSSettings'), '{"provider":"mimo"}');
  }
  assert.throws(() => makeOneclickTtsSettings('bad'));
  assert.throws(() => makeOneclickTtsSettings(token + '\n'));
});

test('storage failure retains the connection URL and reports a useful message', () => {
  const context = fakeWindow();
  context.localStorage.setItem = () => { throw new Error('Blocked storage'); };
  assert.equal(initializeOneclickTts(context), 'storage-error');
  assert.equal(context.alerted, true);
  assert.equal(context.location.hash, prefix + token);
  assert.equal(context.values.get('roomTTSSettings'), '{"provider":"mimo"}');
});

test('connected endpoint recognizer rejects remote hosts, alternate ports and extra fields', () => {
  const connected = makeOneclickTtsSettings(token).apiUrl;
  assert.equal(isOneclickApiUrl(connected), true);
  for (const invalid of [ONECLICK_TTS_DEFAULTS.apiUrl, connected.replace('9880', '9881'),
    connected.replace('localhost', 'example.invalid'), connected + '&other=1', connected + '#fragment']) {
    assert.equal(isOneclickApiUrl(invalid), false);
  }
});

test('official room pages accept a launch without affecting ordinary saved settings', () => {
  for (const origin of ['https://yachiyo.hk', 'https://yachiyo.com.cn', 'https://cho-kaguyahime.cn', 'https://tsukuyomi-space.com']) {
    const context = fakeWindow(origin + '/room/settings' + prefix + token);
    assert.equal(importOneclickTts(context), 'imported');
    assert.equal(context.location.hash, '');
  }
  const ordinary = fakeWindow('https://yachiyo.hk/room');
  assert.equal(importOneclickTts(ordinary), 'ignored');
  assert.equal(ordinary.values.get('roomTTSSettings'), '{"provider":"mimo"}');
});

test('weight controls retain launch authentication without forwarding it to remote paths', () => {
  const settings = makeOneclickTtsSettings(token);
  for (const [path, weights_path] of [
    ['/set_gpt_weights', ONECLICK_TTS_DEFAULTS.gptWeightPath],
    ['/set_sovits_weights', ONECLICK_TTS_DEFAULTS.sovitsWeightPath]
  ]) {
    const request = new URL(buildGptSovitsControlUrl(settings, path, { weights_path }));
    assert.equal(request.origin, 'http://localhost:9880');
    assert.equal(request.pathname, path);
    assert.equal(request.searchParams.get('oneclick_token'), token);
    assert.equal(request.searchParams.get('weights_path'), weights_path);
    assert.ok(request.searchParams.has('_'));
  }
  const remote = new URL(buildGptSovitsControlUrl({ apiUrl: 'https://speech.example.test/tts?oneclick_token=' + token }, '/set_gpt_weights', {}));
  assert.equal(remote.searchParams.has('oneclick_token'), false);
});

test('settings, Live2D and room voice share language aliases, local URL and split options', () => {
  const settings = makeOneclickTtsSettings(token);
  assert.equal(normalizeGptSovitsLang('日文'), 'ja');
  assert.equal(normalizeGptSovitsLang('Cantonese'), 'yue');
  assert.equal(normalizeGptSovitsLang('all-ja'), 'all_ja');
  for (const [line, language] of [['你好', 'zh'], ['こんばんは', 'ja'], ['안녕하세요', 'ko'], ['Hello', 'en']]) {
    const params = new URL(buildGptSovitsAudioUrl(line, settings)).searchParams;
    assert.equal(params.get('text'), line);
    assert.equal(params.get('text_lang'), language);
    assert.equal(params.get('text_split_method'), 'cut5');
    assert.equal(params.get('oneclick_token'), token);
    assert.equal(params.get('ref_audio_path'), settings.refAudioPath);
  }
  const repeated = new URL(buildGptSovitsAudioUrl('hi', settings, { splitMethod: 'cut0', refresh: true }));
  assert.equal(repeated.searchParams.get('text_split_method'), 'cut0');
  assert.ok(repeated.searchParams.has('_'));
});

test('cancelling a local weight update drops the pending request and skips the next weight', async t => {
  const requests = [];
  const prior = globalThis.Image;
  globalThis.Image = class {
    set src(url) { this.url = url; requests.push(this); }
    removeAttribute(key) { if (key === 'src') this.url = null; }
  };
  t.after(() => { if (prior) globalThis.Image = prior; else delete globalThis.Image; });
  const controller = new AbortController();
  const active = ensureGptSovitsWeights(makeOneclickTtsSettings(token), controller.signal);
  controller.abort();
  await assert.rejects(active, { name: 'AbortError' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, null);
  assert.equal(requests[0].onerror, null);
});

test('default settings match the one-click package field reference', () => {
  const reference = JSON.parse(fs.readFileSync(new URL('./fixtures/oneclick-tts-defaults.json', import.meta.url), 'utf8'));
  assert.deepEqual(ONECLICK_TTS_DEFAULTS, reference);
});
