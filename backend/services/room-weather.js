const https = require('node:https');
const weatherCache = require('./weather-cache');
const { getSeason, getTimePhase, toFiniteNumber } = require('../../shared/room-environment.cjs');

const DEFAULT_WEATHER = {
    lat: 22.3193,
    lon: 114.1694,
    timezone: 'Asia/Hong_Kong',
    city: '香港'
};

const WEATHER_CODE_MAP = [
    { codes: [0, 1], weather: 'clear' },
    { codes: [2, 3], weather: 'cloudy' },
    { codes: [45, 48], weather: 'fog' },
    { codes: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], weather: 'rain' },
    { codes: [71, 73, 75, 77, 85, 86], weather: 'snow' },
    { codes: [95, 96, 99], weather: 'storm' }
];

function hasCoordinate(value) {
    return toFiniteNumber(value) !== null;
}

function weatherFromCode(code) {
    const numericCode = toFiniteNumber(code);
    const match = WEATHER_CODE_MAP.find((item) => item.codes.includes(numericCode));
    return match ? match.weather : 'cloudy';
}

function genericLocationName() {
    return '当前位置';
}

function pickReadableLocation(address = {}, payload = {}) {
    const city = address.city
        || address.town
        || address.village
        || address.municipality
        || address.county
        || address.district
        || address.state
        || payload.name
        || '';
    const detail = [
        address.country,
        address.state,
        address.city || address.town || address.village || address.municipality,
        address.county,
        address.suburb || address.neighbourhood || address.road
    ].filter(Boolean);
    return {
        city,
        address: payload.display_name || detail.join(' · ') || city
    };
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'tsukuyomi-space/2.1 room-weather' };
const MAX_RESPONSE_BYTES = 64 * 1024;

// Works with both node:https (Photon needs IPv4) and the fetch body stream.
// Stop on excess input even if a provider omits the content length.
async function readJson(stream) {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of stream) {
        bytes += chunk.byteLength;
        if (bytes > MAX_RESPONSE_BYTES) throw new RangeError('Weather response too large');
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
}

async function requestJson(url, timeout) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: HEADERS });
    if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return { status: response.status, payload: null };
    }
    return { status: response.status, payload: await readJson(response.body) };
}

async function reverseLocationByPhoton({ lat, lon }) {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    try {
        const response = await new Promise((resolve, reject) => {
            https.get(`https://photon.komoot.io/reverse?${params}`, {
                family: 4, headers: HEADERS, signal: AbortSignal.timeout(4500)
            }, resolve).once('error', reject);
        });
        if (response.statusCode < 200 || response.statusCode >= 300) {
            response.destroy();
            return null;
        }
        const payload = await readJson(response);
        const place = payload.features?.[0]?.properties || {};
        const rawCity = place.city || place.locality || place.district || place.county || place.state || place.country || '';
        const city = String(rawCity).split(/\s+(?=[A-Za-z])/)[0].trim();
        const address = [...new Set([place.country, place.state, place.city, place.district,
            place.locality, place.name].filter(Boolean))].join(' · ');
        return city ? { city, address: address || city } : null;
    } catch {
        return null;
    }
}

async function resolveLocationName({ lat, lon, fallback, allowFallback = true }) {
    const fallbackName = allowFallback ? fallback : genericLocationName();
    if (process.env.ROOM_WEATHER_REVERSE_OFFLINE === 'true' || typeof fetch !== 'function') {
        return { city: fallbackName, address: fallbackName };
    }

    const photonLocation = await reverseLocationByPhoton({ lat, lon });
    if (photonLocation?.city) return photonLocation;

    const params = new URLSearchParams({
        format: 'jsonv2',
        lat: String(lat),
        lon: String(lon),
        zoom: '10',
        addressdetails: '1',
        'accept-language': 'zh-CN'
    });
    try {
        const { payload } = await requestJson(`https://nominatim.openstreetmap.org/reverse?${params}`, 2500);
        if (payload) {
            const readable = pickReadableLocation(payload.address || {}, payload);
            if (readable.city) return readable;
        }
    } catch {
        // Both reverse-geocoding providers are optional.
    }
    return { city: fallbackName, address: fallbackName };
}

async function resolveIpLocation(clientIp) {
    if (!clientIp || process.env.ROOM_WEATHER_IP_LOOKUP === 'false' || typeof fetch !== 'function') {
        return null;
    }

    const cached = await weatherCache.getIpLocation(clientIp);
    if (cached?.lat != null && cached?.lon != null) return cached;

    try {
        const fields = 'status,message,country,regionName,city,lat,lon,timezone,query';
        const { payload } = await requestJson(
            `http://ip-api.com/json/${encodeURIComponent(clientIp)}?fields=${fields}&lang=zh-CN`, 2600);
        if (payload?.status !== 'success' || !hasCoordinate(payload.lat) || !hasCoordinate(payload.lon)) return null;
        const location = {
            lat: Number(payload.lat),
            lon: Number(payload.lon),
            timezone: payload.timezone || '',
            city: payload.city || payload.regionName || payload.country || '',
            address: [payload.country, payload.regionName, payload.city].filter(Boolean).join(' · '),
            source: 'ip-geolocation'
        };
        await weatherCache.setIpLocation(clientIp, location);
        return location;
    } catch (_) {
        return null;
    }
}

function fallbackWorld(reason, city = process.env.ROOM_WEATHER_CITY || DEFAULT_WEATHER.city) {
    const now = new Date();
    return {
        weather: 'clear',
        weatherCode: null,
        temperature: null,
        windSpeed: null,
        isDay: getTimePhase(now) !== 'night',
        timePhase: getTimePhase(now),
        season: getSeason(now),
        source: 'local-fallback',
        reason,
        city,
        updatedAt: now.toISOString()
    };
}

async function fetchOpenMeteoWorld({ lat, lon, timezone, city }) {
    if (process.env.ROOM_WEATHER_OFFLINE === 'true') {
        return fallbackWorld('offline-mode', city);
    }
    if (typeof fetch !== 'function') {
        return fallbackWorld('fetch-unavailable', city);
    }

    const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        current: 'temperature_2m,weather_code,is_day,wind_speed_10m',
        timezone
    });
    try {
        const { status, payload } = await requestJson(`https://api.open-meteo.com/v1/forecast?${params}`, 6000);
        if (!payload) return fallbackWorld(`open-meteo-${status}`, city);
        const current = payload.current || {};
        const now = new Date(current.time || Date.now());
        const weatherCode = current.weather_code;
        return {
            weather: weatherFromCode(weatherCode),
            weatherCode,
            temperature: toFiniteNumber(current.temperature_2m),
            windSpeed: toFiniteNumber(current.wind_speed_10m),
            isDay: current.is_day === 1,
            timePhase: getTimePhase(now),
            season: getSeason(now),
            source: 'open-meteo',
            city,
            updatedAt: new Date().toISOString()
        };
    } catch (error) {
        const timeout = ['AbortError', 'TimeoutError'].includes(error.name);
        return fallbackWorld(timeout ? 'weather-timeout' : 'weather-unavailable', city);
    }
}

module.exports = {
    DEFAULT_WEATHER, hasCoordinate, genericLocationName, fallbackWorld,
    resolveIpLocation, resolveLocationName, fetchOpenMeteoWorld
};
