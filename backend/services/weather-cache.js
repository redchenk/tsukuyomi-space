const crypto = require('crypto');
const config = require('../config');
const store = require('./redis-store');

// v3 stored whole HTTP responses including the first caller's location.
const WORLD_CACHE_SCHEMA = 4;
const pending = new Map();

function keyForLocation({ lat, lon, timezone, city, locationSource }) {
    const hasBrowserCoords = locationSource === 'browser-geolocation' || locationSource === 'cached-geolocation';
    const normalized = {
        schema: WORLD_CACHE_SCHEMA,
        lat: Number.isFinite(Number(lat)) ? Number(lat).toFixed(3) : lat,
        lon: Number.isFinite(Number(lon)) ? Number(lon).toFixed(3) : lon,
        timezone: timezone || ''
    };
    if (!hasBrowserCoords && city) normalized.city = city;
    const hash = crypto.createHash('sha1')
        .update(JSON.stringify(normalized))
        .digest('hex');
    return `weather:room-world:${hash}`;
}

function keyForIp(ip) {
    const hash = crypto.createHash('sha1')
        .update(String(ip || ''))
        .digest('hex');
    return `weather:ip-location:${hash}`;
}

// Share the provider work on a miss, including the cache read itself. Callers
// supply only weather/place data here and attach per-request metadata later.
async function readWorld(location, load) {
    const key = keyForLocation(location);
    if (pending.has(key)) return pending.get(key);
    const reading = (async () => {
        const cached = await store.getJson(key);
        if (cached) return { data: cached, hit: true };
        const { data, cacheable } = await load();
        if (cacheable) await store.setJson(key, data, config.weatherCacheSeconds);
        return { data, hit: false };
    })();
    pending.set(key, reading);
    try {
        return await reading;
    } finally {
        pending.delete(key);
    }
}

async function getIpLocation(ip) {
    return store.getJson(keyForIp(ip));
}

async function setIpLocation(ip, data) {
    return store.setJson(keyForIp(ip), data, config.weatherCacheSeconds * 6);
}

module.exports = {
    readWorld,
    getIpLocation,
    setIpLocation
};
