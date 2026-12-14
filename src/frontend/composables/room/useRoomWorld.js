import { computed, ref } from 'vue';
import environment from '../../../../shared/room-environment.cjs';
import { readJson } from '../../services/room/roomStorage.js';
import { writePreference } from '../../services/preferences.mjs';

const { sceneConditions, toFiniteNumber, weatherLabel, seasonLabel } = environment;
const WORLD_CACHE_KEY = 'roomWorldState:v3';
const WORLD_LOCATION_KEY = 'roomWorldLocation:v3';
const WORLD_CACHE_TTL = 20 * 60 * 1000;
const WORLD_LOCATION_TTL = 6 * 60 * 60 * 1000;
const timeLabels = { dawn: '清晨', day: '白昼', dusk: '黄昏', night: '夜晚' };

function hasCoordinates(location) {
  return toFiniteNumber(location?.lat) !== null && toFiniteNumber(location?.lon) !== null;
}

function locationCacheKey(location) {
  return `${Number(location.lat).toFixed(3)},${Number(location.lon).toFixed(3)}`;
}

function normalizeWorld(data = {}) {
  const location = data.location || {};
  const city = String(data.city || location.city || location.timezone || '').trim();
  const address = String(data.address || location.address || '').trim();
  return {
    ...sceneConditions(data),
    temperature: toFiniteNumber(data.temperature),
    windSpeed: toFiniteNumber(data.windSpeed),
    city: city || '月读空间',
    address: address || city || '月读空间',
    source: data.source || 'local',
    reason: data.reason || '',
    locationSource: data.locationSource || location.source || '',
    locationAccuracy: toFiniteNumber(location.accuracy),
    location: {
      lat: toFiniteNumber(location.lat),
      lon: toFiniteNumber(location.lon),
      accuracy: toFiniteNumber(location.accuracy),
      timezone: String(location.timezone || ''),
      city: String(location.city || city || ''),
      address: String(location.address || address || ''),
      source: String(location.source || data.locationSource || '')
    },
    updatedAt: data.updatedAt || new Date().toISOString()
  };
}

// Weather is optional. Refusing local storage must not block the Geolocation
// callback or prevent a live response from reaching the visitor.
function writeCachedLocation(location) {
  if (!hasCoordinates(location)) return;
  writePreference(WORLD_LOCATION_KEY, JSON.stringify({ ...location, savedAt: Date.now() }));
}

function readCachedWorld(location) {
  if (!hasCoordinates(location)) return null;
  const cached = readJson(WORLD_CACHE_KEY, null);
  if (!cached?.savedAt || !cached.data || Date.now() - cached.savedAt > WORLD_CACHE_TTL) return null;
  if (cached.locationKey !== locationCacheKey(location)) return null;
  return normalizeWorld(cached.data);
}

function browserTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
  catch { return ''; }
}

async function locate() {
  const timezone = browserTimezone();
  const cached = readJson(WORLD_LOCATION_KEY, null);
  // Earlier builds could coerce absent coordinates to (0, 0). Discard just
  // the unavailable source, keeping legitimate zero coordinates.
  if (cached?.savedAt && Date.now() - cached.savedAt <= WORLD_LOCATION_TTL
    && cached.source !== 'unavailable' && hasCoordinates(cached)) {
    return { ...cached, timezone: cached.timezone || timezone, source: 'cached-geolocation' };
  }
  try {
    if (!navigator.geolocation) return { timezone, source: 'timezone' };
    const { coords } = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject,
        { enableHighAccuracy: true, maximumAge: 10 * 60 * 1000, timeout: 10000 });
    });
    return {
      lat: coords.latitude, lon: coords.longitude, accuracy: toFiniteNumber(coords.accuracy),
      timezone, source: 'browser-geolocation'
    };
  } catch {
    return { timezone, source: 'browser-geolocation-unavailable' };
  }
}

function weatherUrl(location) {
  const params = new URLSearchParams();
  if (hasCoordinates(location)) {
    params.set('lat', String(location.lat));
    params.set('lon', String(location.lon));
    if (toFiniteNumber(location.accuracy) !== null) params.set('accuracy', String(Math.round(location.accuracy)));
    if (location.city) params.set('city', location.city);
  }
  if (location.timezone) params.set('timezone', location.timezone);
  params.set('locationSource', location.source);
  return `/api/room/world/live/${Date.now()}?${params}`;
}

export function useRoomWorld(apiFetch, translate) {
  const world = ref(normalizeWorld());
  let interval, active;
  const weatherCard = computed(() => {
    const data = world.value;
    const source = data.source === 'open-meteo' ? '用户位置实时同步'
      : data.source === 'shared-conversation' ? '分享时的场景'
        : data.reason === 'client-location-unavailable' ? '等待定位授权' : '本地估计';
    return {
      label: translate(weatherLabel(data.weather)),
      city: data.city === '月读空间' ? translate(data.city) : data.city,
      temperature: data.temperature === null ? '--°C' : `${Math.round(data.temperature)}°C`,
      detail: [seasonLabel(data.season), timeLabels[data.timePhase], source].map(key => translate(key)).join(' · ')
    };
  });

  async function refresh(locationPromise, initial = false) {
    active?.abort();
    const request = new AbortController();
    active = request;
    try {
      const location = await locationPromise;
      if (request.signal.aborted) return;
      if (initial && location.source === 'browser-geolocation') writeCachedLocation(location);
      const cached = readCachedWorld(location);
      if (cached) { world.value = cached; return; }
      const response = await apiFetch(weatherUrl(location), { cache: 'no-store', signal: request.signal });
      const result = await response.json();
      if (request.signal.aborted || !response.ok || !result?.data || result.success === false) return;
      const nextWorld = normalizeWorld(result.data);
      world.value = nextWorld;
      if (hasCoordinates(nextWorld.location) && nextWorld.locationSource !== 'unavailable') {
        writeCachedLocation({ ...nextWorld.location, city: nextWorld.city, address: nextWorld.address });
        if (nextWorld.source === 'open-meteo' && (hasCoordinates(location) || nextWorld.locationSource === 'ip-geolocation')) {
          writePreference(WORLD_CACHE_KEY, JSON.stringify({
            savedAt: Date.now(), locationKey: locationCacheKey(nextWorld.location), data: nextWorld
          }));
        }
      }
    } catch {
      if (!request.signal.aborted) world.value = normalizeWorld();
    } finally {
      if (active === request) active = undefined;
    }
  }

  function destroyRoomWorld() {
    window.clearInterval(interval);
    interval = undefined;
    active?.abort();
    active = undefined;
  }

  function applySharedWorld(scene) {
    destroyRoomWorld();
    world.value = normalizeWorld({ ...scene, source: 'shared-conversation' });
  }

  function initRoomWorld() {
    destroyRoomWorld();
    world.value = normalizeWorld();
    const location = locate();
    interval = window.setInterval(() => refresh(location), WORLD_CACHE_TTL);
    return refresh(location, true);
  }

  return { world, weatherCard, applySharedWorld, initRoomWorld, destroyRoomWorld };
}
