const weatherCache = require('../services/weather-cache');
const { toFiniteNumber } = require('../../shared/room-environment.cjs');
const {
    DEFAULT_WEATHER, hasCoordinate, genericLocationName, fallbackWorld,
    resolveIpLocation, resolveLocationName, fetchOpenMeteoWorld
} = require('../services/room-weather');

function normalizeCoordinate(value, fallback, min, max) {
    const number = toFiniteNumber(value);
    if (number === null) return fallback;
    return Math.max(min, Math.min(max, number));
}

function normalizeIp(value = '') {
    const raw = String(value || '').split(',')[0].trim();
    return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function isPublicIp(ip = '') {
    const value = normalizeIp(ip);
    if (!value || value === '::1' || value === '127.0.0.1' || value === 'localhost') return false;
    if (/^(10|127)\./.test(value)) return false;
    if (/^192\.168\./.test(value)) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(value)) return false;
    if (/^(169\.254|0\.|255\.)/.test(value)) return false;
    if (/^(fc|fd|fe80):/i.test(value)) return false;
    return true;
}

function getClientIp(req) {
    const candidates = [
        req.headers['cf-connecting-ip'],
        req.headers['ali-cdn-real-ip'],
        req.headers['cdn-src-ip'],
        req.headers['x-client-ip'],
        req.headers['x-true-ip'],
        req.headers['x-forwarded-for'],
        req.headers['x-real-ip'],
        req.ip,
        req.socket?.remoteAddress
    ].flatMap((value) => String(value || '').split(',').map(item => normalizeIp(item)).filter(Boolean));
    return candidates.find(isPublicIp) || candidates[0] || '';
}

function shouldDebugWeather(req) {
    return process.env.ROOM_WEATHER_DEBUG === 'true' || req.query.debug === '1';
}

function weatherDebug(req, extra = {}) {
    if (!shouldDebugWeather(req)) return undefined;
    return {
        clientIp: getClientIp(req),
        ip: req.ip,
        remoteAddress: req.socket?.remoteAddress || '',
        headers: {
            cfConnectingIp: req.headers['cf-connecting-ip'] || '',
            xRealIp: req.headers['x-real-ip'] || '',
            xForwardedFor: req.headers['x-forwarded-for'] || '',
            xForwardedProto: req.headers['x-forwarded-proto'] || '',
            host: req.headers.host || ''
        },
        ...extra
    };
}

async function sendWorld(req, res) {
    const hasClientCoords = hasCoordinate(req.query.lat) && hasCoordinate(req.query.lon);
    const hasEnvCoords = hasCoordinate(process.env.ROOM_WEATHER_LAT) && hasCoordinate(process.env.ROOM_WEATHER_LON);
    const clientIp = !hasClientCoords && getClientIp(req);
    const ipLocation = clientIp && isPublicIp(clientIp) ? await resolveIpLocation(clientIp) : null;
    const hasIpCoords = hasCoordinate(ipLocation?.lat) && hasCoordinate(ipLocation?.lon);
    const rawLat = hasClientCoords ? req.query.lat : (hasIpCoords ? ipLocation.lat : (hasEnvCoords ? process.env.ROOM_WEATHER_LAT : null));
    const rawLon = hasClientCoords ? req.query.lon : (hasIpCoords ? ipLocation.lon : (hasEnvCoords ? process.env.ROOM_WEATHER_LON : null));
    const timezone = String(req.query.timezone || ipLocation?.timezone || process.env.ROOM_WEATHER_TIMEZONE || DEFAULT_WEATHER.timezone);
    const requestedCity = String(req.query.city || '').trim();
    const requestedLocationSource = String(req.query.locationSource || '').trim();
    const locationSource = hasClientCoords
        ? (requestedLocationSource || 'browser-geolocation')
        : (hasIpCoords ? 'ip-geolocation' : (hasEnvCoords ? 'env-default' : 'unavailable'));
    const cityFallback = hasClientCoords
        ? (requestedCity || genericLocationName())
        : (String(requestedCity || ipLocation?.city || process.env.ROOM_WEATHER_CITY || DEFAULT_WEATHER.city).trim() || DEFAULT_WEATHER.city);
    if (!hasClientCoords && !hasIpCoords && !hasEnvCoords) {
        const world = {
            ...fallbackWorld('client-location-unavailable', '月读空间'),
            address: '等待定位授权',
            locationSource,
            location: { lat: null, lon: null, timezone, city: '月读空间', address: '等待定位授权', source: locationSource },
            debug: weatherDebug(req, { hasClientCoords, hasIpCoords, hasEnvCoords, ipLocation })
        };
        res.set('Cache-Control', 'no-store');
        return res.json({ success: true, data: world });
    }

    const lat = normalizeCoordinate(rawLat, DEFAULT_WEATHER.lat, -90, 90);
    const lon = normalizeCoordinate(rawLon, DEFAULT_WEATHER.lon, -180, 180);
    const accuracy = toFiniteNumber(req.query.accuracy);
    const cacheLocation = { lat, lon, timezone, city: cityFallback, locationSource };
    const { data, hit } = await weatherCache.readWorld(cacheLocation, async () => {
        const [weather, place] = await Promise.all([
            fetchOpenMeteoWorld(cacheLocation),
            resolveLocationName({ lat, lon, fallback: cityFallback, allowFallback: !hasClientCoords })
        ]);
        return {
            data: { ...weather, city: place.city, address: place.address },
            cacheable: !hasClientCoords || place.city !== genericLocationName()
        };
    });

    const cache = hit ? { cache: 'hit' } : {};
    const world = {
        ...data,
        ...cache,
        locationSource,
        location: { lat, lon, accuracy, timezone, city: data.city, address: data.address, source: locationSource },
        debug: weatherDebug(req, { hasClientCoords, hasIpCoords, hasEnvCoords, ipLocation, ...cache })
    };
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res.json({ success: true, data: world });
}

module.exports = { sendWorld };
