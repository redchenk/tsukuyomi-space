import test from 'node:test';
import assert from 'node:assert/strict';
import { useRoomSpeech } from '../src/frontend/composables/room/useRoomSpeech.js';

function fixture(t, prepareSpeech) {
  const audios = [], actions = [], errors = [], released = [];
  const voice = { emotion: 'happy' };
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.readyState = 4;
      this.currentTime = 0;
      this.duration = 2;
      audios.push(this);
    }
    setAttribute() {}
    removeAttribute(key) { if (key === 'src') this.src = ''; }
    pause() { this.paused = true; this.onpause?.(); }
    async play() { this.paused = false; this.onplay?.(); this.onplaying?.(); }
  }
  for (const [key, value] of Object.entries({
    Audio: FakeAudio, HTMLMediaElement: { HAVE_CURRENT_DATA: 2 },
    localStorage: { getItem: () => JSON.stringify({ enabled: true, provider: 'custom' }) }
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else delete globalThis[key];
    });
  }
  const revoke = URL.revokeObjectURL.bind(URL);
  t.mock.method(URL, 'revokeObjectURL', url => { released.push(url); revoke(url); });
  const player = useRoomSpeech({
    messages: { value: [{ id: 'first', live2d: voice }] },
    addMessage: (...args) => errors.push(args),
    live2d: { speak: event => actions.push(event) }
  }, prepareSpeech);
  t.after(player.stopTTS);
  return { ...player, audios, actions, errors, released, voice };
}

const recording = text => ({ text, blob: new Blob(['audio'], { type: 'audio/wav' }) });

test('mouth and expression wait for actual playback, and the audio URL is released on end', async t => {
  const h = fixture(t, recording);
  await h.playTTS('first line', 'first');
  const [audio] = h.audios;
  const url = audio.src;
  assert.match(url, /^blob:/);
  audio.ontimeupdate();
  assert.equal(h.ttsState.value.status, 'loading');
  assert.equal(h.actions.length, 0);
  audio.currentTime = 0.2;
  audio.ontimeupdate(); audio.ontimeupdate();
  assert.equal(h.ttsState.value.status, 'playing');
  assert.equal(h.actions.length, 1);
  assert.equal(h.actions[0].text, 'first line');
  assert.equal(h.actions[0].live2d, h.voice);
  assert.equal(h.actions[0].audioDuration, 2);
  audio.onended();
  assert.equal(h.ttsState.value.status, 'idle');
  assert.equal(audio.ontimeupdate, null);
  assert.equal(audio.src, '');
  h.stopTTS();
  assert.deepEqual(h.released, [url]);
});

test('a slow earlier request cannot start after a second click, and stale events cannot stop the new voice', async t => {
  let resume, previous;
  const h = fixture(t, (text, _, __, signal) => {
    if (text !== 'old') return recording(text);
    previous = signal;
    return new Promise(resolve => { resume = () => resolve(recording(text)); });
  });
  const old = h.playTTS('old');
  await h.playTTS('current', 'second');
  assert.ok(previous.aborted);
  resume();
  await old;
  assert.equal(h.audios[0].src, '');
  const audio = h.audios[1];
  const firstUrl = audio.src, lateError = audio.onerror, lateEnd = audio.onended;
  assert.equal(h.ttsState.value.messageId, 'second');
  await h.playTTS('latest', 'third');
  lateError(); lateEnd();
  assert.equal(h.ttsState.value.messageId, 'third');
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.released, [firstUrl]);
  const otherUrl = h.audios[2].src;
  h.stopTTS();
  assert.deepEqual(h.released, [firstUrl, otherUrl]);
});

test('a stopped voice request does not report a late provider error or play after leaving', async t => {
  let reject;
  const h = fixture(t, () => new Promise((_, fail) => { reject = fail; }));
  const pending = h.playTTS('late');
  h.stopTTS();
  reject(new Error('offline'));
  await pending;
  assert.equal(h.ttsState.value.status, 'idle');
  assert.deepEqual(h.errors, []);
  assert.equal(h.audios[0].src, '');
});

test('an audio error cannot include launcher parameters in the conversation', async t => {
  const localEndpoint = 'http://localhost:9880/tts?oneclick_token=example';
  const h = fixture(t, () => ({ text: 'line', url: localEndpoint, localEndpoint }));
  await h.playTTS('line');
  h.audios[0].onerror();
  assert.equal(h.errors.length, 1);
  assert.equal(h.errors[0][0], 'system');
  assert.match(h.errors[0][1], /localhost:9880/);
  assert.doesNotMatch(h.errors[0][1], /oneclick|example/);
  assert.equal(h.ttsState.value.status, 'idle');
});
