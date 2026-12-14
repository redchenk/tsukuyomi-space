import assert from 'node:assert/strict';
import test from 'node:test';
import { useRoomWorld } from '../src/frontend/composables/room/useRoomWorld.js';
import { publicScene } from '../src/frontend/services/room/shareScene.mjs';
import environment from '../shared/room-environment.cjs';

const locationKey = 'roomWorldLocation:v3';
const cacheKey = 'roomWorldState:v3';
const position = { coords: { latitude: 0, longitude: 0, accuracy: 0 } };
const observation = {
  location: { lat: 0, lon: 0, accuracy: 0, source: 'browser-geolocation' },
  city: '测试岛', address: '测试岛东岸', weather: 'rain', temperature: 0, windSpeed: 0,
  source: 'open-meteo', season: 'summer', timePhase: 'day'
};
const success = data => Response.json({ success: true, data });
const setup = request => useRoomWorld(request, key => key);

function fakeBrowser(t, { locate, denied } = {}) {
  const store = new Map();
  const timers = new Set();
  const globals = {
    window: {
      setInterval: callback => { timers.add(callback); return callback; },
      clearInterval: callback => timers.delete(callback)
    },
    navigator: { geolocation: locate && { getCurrentPosition: locate } },
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value)
    }
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    const descriptor = key === 'localStorage' && denied
      ? { get() { throw new Error('Storage unavailable'); } } : { value };
    Object.defineProperty(globalThis, key, { configurable: true, ...descriptor });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  return { store, timers };
}

test('location denied or unavailable never becomes a cached position at 0,0 or a fake temperature', async t => {
  const { store } = fakeBrowser(t);
  const missing = {
    location: { lat: null, lon: null, accuracy: null, source: 'unavailable' },
    locationSource: 'unavailable', reason: 'client-location-unavailable',
    source: 'local-fallback', temperature: null, windSpeed: null
  };
  const requests = [];
  const world = setup(async url => { requests.push(url); return success(missing); });
  // An older release could persist an "unavailable" reading as a zero.
  store.set(locationKey, JSON.stringify({ source: 'unavailable', lat: 0, lon: 0, savedAt: Date.now() }));
  await world.initRoomWorld();
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0], /(?:lat|lon|accuracy)=/);
  assert.equal(world.world.value.location.lat, null);
  assert.equal(world.world.value.locationAccuracy, null);
  assert.equal(world.weatherCard.value.temperature, '--°C');
  assert.doesNotMatch(environment.roomEnvironmentContext(world.world), /0°C|0 km\/h/);
  assert.equal(store.has(cacheKey), false);
  store.clear();
  await world.initRoomWorld();
  assert.equal(store.size, 0);
});

test('a true 0°C at zero coordinates is kept even when storage access throws', async t => {
  fakeBrowser(t, { locate: resolve => resolve(position), denied: true });
  const requests = [];
  const state = setup(async url => { requests.push(url); return success(observation); });
  await state.initRoomWorld();
  assert.match(requests[0], /lat=0&lon=0&accuracy=0/);
  assert.equal(state.weatherCard.value.temperature, '0°C');
  assert.equal(state.weatherCard.value.label, '雨');
  assert.match(environment.roomEnvironmentContext(state.world), /雨，0°C，风速 0 km\/h/);
});

test('a completed location is reused with its city and the cache expires independently of the timer', async t => {
  const { store, timers } = fakeBrowser(t, { locate: resolve => resolve(position) });
  const requests = [];
  const state = setup(async url => { requests.push(url); return success(observation); });
  await state.initRoomWorld();
  assert.equal(JSON.parse(store.get(locationKey)).address, observation.address);
  await state.initRoomWorld();
  assert.equal(timers.size, 1);
  assert.equal(requests.length, 1);
  assert.equal(state.world.value.temperature, 0);
  const stale = JSON.parse(store.get(cacheKey));
  stale.savedAt -= 21 * 60 * 1000;
  store.set(cacheKey, JSON.stringify(stale));
  await [...timers][0]();
  assert.equal(requests.length, 2);
  assert.match(decodeURIComponent(requests[1]), /city=测试岛/);
  state.destroyRoomWorld();
  assert.equal(timers.size, 0);
});

test('an unresolved position cannot write to storage or send a request after leaving', async t => {
  let receive;
  const { store, timers } = fakeBrowser(t, { locate: resolve => { receive = resolve; } });
  let requests = 0;
  const state = setup(() => { requests++; });
  const pending = state.initRoomWorld();
  state.destroyRoomWorld();
  receive(position);
  await pending;
  assert.equal(requests, 0);
  assert.equal(store.size, 0);
  assert.equal(timers.size, 0);
});

test('a late response body cannot overwrite the pinned shared scene or cache visitor coordinates', async t => {
  const { store, timers } = fakeBrowser(t);
  let receive, signal, started;
  const reading = new Promise(resolve => { started = resolve; });
  const state = setup(async (url, options) => {
    signal = options.signal;
    return { ok: true, json: () => new Promise(resolve => { receive = resolve; started(); }) };
  });
  const pending = state.initRoomWorld();
  await reading;
  state.applySharedWorld({ city: '分享场景', weather: 'snow', temperature: -2 });
  assert.equal(signal.aborted, true);
  receive({ success: true, data: observation });
  await pending;
  assert.equal(state.weatherCard.value.city, '分享场景');
  assert.equal(state.weatherCard.value.temperature, '-2°C');
  assert.equal(state.world.value.weather, 'snow');
  assert.equal(timers.size, 0);
  assert.equal(store.size, 0);
});

test('public links include only the chosen place and omit coordinates, debug data and source', () => {
  const source = { ...observation, debug: { city: 'hidden' }, reason: 'private' };
  const hidden = publicScene(source);
  const place = publicScene(source, 'city');
  const detailed = publicScene(source, 'address');
  assert.deepEqual(hidden, { season: 'summer', timePhase: 'day', weather: 'rain', temperature: 0, windSpeed: 0 });
  assert.deepEqual(place, { ...hidden, city: '测试岛' });
  assert.deepEqual(detailed, { ...place, address: '测试岛东岸' });
  assert.deepEqual(publicScene(detailed, 'other'), hidden);
  const unavailable = publicScene({ city: '月读空间', address: '等待定位授权', temperature: null }, 'address');
  for (const key of ['city', 'address', 'temperature']) assert.equal(Object.hasOwn(unavailable, key), false);
});
