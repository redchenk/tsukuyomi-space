const assert = require('node:assert/strict');
const { after, beforeEach, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'room-world-'));
Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: directory, REDIS_URL: '' });
after(() => fs.rmSync(directory, { recursive: true, force: true }));
const { sendWorld } = require('../backend/routes/room-world');
const { fetchOpenMeteoWorld, resolveLocationName } = require('../backend/services/room-weather');
const store = require('../backend/services/redis-store');
const cache = require('../backend/services/weather-cache');

beforeEach(() => {
    for (const key of Object.keys(process.env)) if (key.startsWith('ROOM_WEATHER_')) delete process.env[key];
    process.env.ROOM_WEATHER_IP_LOOKUP = 'false';
});

function photon(t, data) {
    return t.mock.method(https, 'get', (_url, options, onResponse) => {
        const stream = Readable.from([Buffer.from(JSON.stringify(data))]);
        stream.statusCode = 200;
        queueMicrotask(() => onResponse(stream));
        return new EventEmitter();
    });
}

async function world(query, ip = '127.0.0.1') {
    const headers = {};
    const { data } = await sendWorld({ query, ip, headers: { 'x-real-ip': ip } }, {
        set: (key, value) => { headers[key] = value; },
        json: body => body
    });
    assert.match(headers['Cache-Control'], /no-store/);
    return JSON.parse(JSON.stringify(data));
}

test('nearby concurrent callers share one forecast but keep their own coordinates, accuracy, source and debug context', async t => {
    const location = photon(t, { features: [{ properties: { city: '小镇', district: '南岸' } }] });
    const forecast = t.mock.method(globalThis, 'fetch', async () => Response.json({
        current: { temperature_2m: '19', is_day: 1, weather_code: 61, wind_speed_10m: 10, time: '2026-04-10T15:00' }
    }));
    const writes = t.mock.method(store, 'setJson');
    const [a, b] = await Promise.all([
        world({ lat: '22.10122', lon: '114.15413', accuracy: 37, debug: '1' }, '192.0.2.1'),
        world({ lat: '22.10141', lon: '114.15415', accuracy: 7, locationSource: 'cached-geolocation' })
    ]);
    assert.equal(a.debug.clientIp, '192.0.2.1');
    assert.equal(a.location.lat, 22.10122);
    assert.equal(a.location.accuracy, 37);
    assert.equal(a.weather, 'rain');
    assert.equal(a.season, 'spring');
    assert.equal(a.timePhase, 'day');
    assert.equal(a.temperature, 19);
    assert.equal(b.debug, undefined);
    assert.deepEqual(b.location, {
        lat: 22.10141, lon: 114.15415, accuracy: 7, source: 'cached-geolocation',
        timezone: 'Asia/Hong_Kong', city: '小镇', address: '小镇 · 南岸'
    });
    const c = await world({ lat: '22.1011', lon: '114.1543', debug: '1' }, '192.0.2.2');
    assert.equal(c.cache, 'hit');
    assert.equal(c.debug.clientIp, '192.0.2.2');
    assert.equal(c.location.lat, 22.1011);
    assert.equal(c.location.accuracy, null);
    assert.equal(forecast.mock.callCount(), 1);
    assert.equal(location.mock.callCount(), 1);
    assert.equal(writes.mock.callCount(), 1);
    const saved = writes.mock.calls[0].arguments[1];
    for (const key of ['location', 'debug', 'locationSource', 'accuracy', 'lat', 'lon']) {
        assert.equal(Object.hasOwn(saved, key), false, key);
    }
});

test('offline world without a location asks for permission and does not start requests', async t => {
    const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request'); });
    const reverse = photon(t, {});
    const result = await world({});
    assert.equal(result.locationSource, 'unavailable');
    assert.equal(result.location.lat, null);
    assert.equal(result.address, '等待定位授权');
    assert.equal(network.mock.callCount() + reverse.mock.callCount(), 0);
});

test('a failed geocoder falls back in order and a generic browser location remains retryable', async t => {
    const primary = photon(t, { features: [] });
    process.env.ROOM_WEATHER_OFFLINE = 'true';
    const secondary = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
    const query = { lat: '11', lon: '-25', city: '曾经的城市' };
    assert.equal((await world(query)).city, '当前位置');
    secondary.mock.mockImplementation(async () => Response.json({ address: { town: '新城' }, display_name: '北岸新城' }));
    const second = await world(query);
    assert.equal(second.reason, 'offline-mode');
    assert.equal(second.city, '新城');
    assert.equal(second.address, '北岸新城');
    assert.equal(primary.mock.callCount(), 2);
    assert.equal((await world(query)).cache, 'hit');
    assert.equal(secondary.mock.callCount(), 2);
});

test('weather adapters preserve timeout and HTTP error reasons and reject oversized provider responses', async t => {
    const api = t.mock.method(globalThis, 'fetch', async () => { throw new DOMException('timeout', 'TimeoutError'); });
    const location = { lat: 23, lon: 100, city: '测试', timezone: 'auto' };
    assert.equal((await fetchOpenMeteoWorld(location)).reason, 'weather-timeout');
    api.mock.mockImplementation(async () => new Response('', { status: 502 }));
    assert.equal((await fetchOpenMeteoWorld(location)).reason, 'open-meteo-502');
    api.mock.mockImplementation(async () => Response.json({ padding: '水'.repeat(24000), current: { weather_code: 0 } }));
    assert.equal((await fetchOpenMeteoWorld(location)).reason, 'weather-unavailable');
    const slow = t.mock.method(https, 'get', () => {
        const req = new EventEmitter();
        queueMicrotask(() => req.emit('error', new Error('interrupted')));
        return req;
    });
    const name = await resolveLocationName({ ...location, fallback: '默认' });
    assert.deepEqual(name, { city: '默认', address: '默认' });
    assert.equal(slow.mock.callCount(), 1);
});

test('shared requests release their slot on failure so a later attempt can recover', async () => {
    const key = { lat: 35, lon: -106, city: 'fixture' };
    const fail = () => { throw new Error('offline'); };
    await assert.rejects(cache.readWorld(key, fail), /offline/);
    const data = { weather: 'clear' };
    const recovered = await cache.readWorld(key, () => ({ data, cacheable: false }));
    assert.deepEqual(recovered, { data, hit: false });
});

test('absent location fields do not become coordinates or a measured temperature of zero', async t => {
    process.env.ROOM_WEATHER_LAT = '';
    process.env.ROOM_WEATHER_LON = ' ';
    const data = await world({ lat: '', lon: null, accuracy: '' });
    assert.equal(data.reason, 'client-location-unavailable');
    assert.equal(data.location.lat, null);
    assert.equal(data.location.lon, null);
    assert.equal(data.temperature, null);
    const observations = [null, 0];
    t.mock.method(globalThis, 'fetch', async () => {
        const value = observations.shift();
        return Response.json({ current: { temperature_2m: value, wind_speed_10m: value, weather_code: 61 } });
    });
    for (const expected of [null, 0]) {
        const reading = await fetchOpenMeteoWorld({ lat: 0, lon: 0, city: 'fixture', timezone: 'UTC' });
        assert.equal(reading.temperature, expected);
        assert.equal(reading.windSpeed, expected);
    }
});

test('conversation scene sanitizing preserves valid zeroes, omits absent readings and ignores arbitrary keys', () => {
    const { normalizeShareScene } = require('../backend/services/room-scene');
    const missing = normalizeShareScene({ weather: 'constructor', temperature: null, windSpeed: '', lat: 2, lon: 4 });
    assert.equal(missing.weather, 'clear');
    for (const field of ['temperature', 'windSpeed', 'lat', 'lon']) assert.equal(Object.hasOwn(missing, field), false);
    const zero = normalizeShareScene({ weather: 'snow', temperature: '0', windSpeed: 0 });
    assert.equal(zero.temperature, 0);
    assert.equal(zero.windSpeed, 0);
    assert.equal(zero.weather, 'snow');
});
