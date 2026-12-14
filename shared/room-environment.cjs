function getSeason(date = new Date()) {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

function getTimePhase(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

const WEATHER_LABELS = {
  clear: '晴朗',
  cloudy: '多云',
  rain: '雨',
  storm: '雷雨',
  snow: '雪',
  fog: '雾'
};

const SEASON_LABELS = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬'
};

/** Location strings that carry no real information and must not be sent. */
const PLACEHOLDER_LOCATIONS = new Set(['', '月读空间', '等待定位授权', '未知']);

/**
 * Converts a reading to a finite number, or null when it is genuinely absent.
 * Guards against Number(null) === 0 turning a missing value into a real one.
 */
function toFiniteNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * The room's weather and location, so the character shares the same conditions
 * as the user. Framed as background only: the model should not announce it.
 */
function roomEnvironmentContext(worldState) {
  // Accepts either the state object or a ref wrapping it.
  const unwrapped = worldState && typeof worldState === 'object' && worldState.value && typeof worldState.value === 'object'
    ? worldState.value
    : worldState;
  const state = unwrapped && typeof unwrapped === 'object' ? unwrapped : {};
  const lines = [];

  const place = String(state.address || state.city || '').trim();
  if (place && !PLACEHOLDER_LOCATIONS.has(place)) lines.push(`地点：${place}`);

  const weather = weatherLabel(state.weather);
  if (weather) {
    const parts = [weather];
    // Number(null) is 0, so absent readings must be rejected before conversion.
    const temp = toFiniteNumber(state.temperature);
    if (temp !== null) parts.push(`${Math.round(temp)}°C`);
    const wind = toFiniteNumber(state.windSpeed);
    if (wind !== null) parts.push(`风速 ${Math.round(wind)} km/h`);
    lines.push(`天气：${parts.join('，')}`);
  }

  const season = seasonLabel(state.season);
  if (season) lines.push(`季节：${season}`);

  if (!lines.length) return '';

  return [
    '【当前环境】',
    ...lines,
    '这只是背景条件，让你自然地贴合当下氛围。不要主动播报天气或地点，也不要反复提起；除非对方先说起，或它确实与当下话题相关。'
  ].join('\n');
}

function label(labels, value) {
  const key = String(value || '').toLowerCase();
  return Object.hasOwn(labels, key) ? labels[key] : '';
}

function weatherLabel(value) { return label(WEATHER_LABELS, value); }
function seasonLabel(value) { return label(SEASON_LABELS, value); }

function sceneConditions(data, now = new Date()) {
  return {
    weather: typeof data.weather === 'string' && Object.hasOwn(WEATHER_LABELS, data.weather) ? data.weather : 'clear',
    season: typeof data.season === 'string' && Object.hasOwn(SEASON_LABELS, data.season) ? data.season : getSeason(now),
    timePhase: ['dawn', 'day', 'dusk', 'night'].includes(data.timePhase) ? data.timePhase : getTimePhase(now)
  };
}

module.exports = {
  getSeason, getTimePhase, weatherLabel, seasonLabel, sceneConditions, toFiniteNumber, roomEnvironmentContext
};
