export const SEASON_STORAGE_KEY = 'tsukuyomi_season_theme_v1';
export const AVAILABLE_SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
// Campaign selections never overwrite a visitor's ordinary season or hemisphere.
export const NEW_YEAR_STORAGE_KEY = 'tsukuyomi_new_year_2027_v1';
export const NEW_YEAR = 'new-year';

export function normalizeSeasonPreference(value) {
  return {
    version: 1,
    // Sakura is the site's default identity; calendar changes are opt-in.
    mode: ['auto', NEW_YEAR, ...AVAILABLE_SEASONS].includes(value?.mode) ? value.mode : 'spring',
    hemisphere: value?.hemisphere === 'south' ? 'south' : 'north'
  };
}

export function readSeasonPreference(storage, campaign = false) {
  const fallback = campaign
    ? { ...readSeasonPreference(storage), mode: NEW_YEAR }
    : normalizeSeasonPreference(null);
  try {
    const stored = JSON.parse(storage?.getItem(campaign ? NEW_YEAR_STORAGE_KEY : SEASON_STORAGE_KEY) || 'null');
    if (!stored || (!campaign && stored.mode === NEW_YEAR)) return fallback;
    return normalizeSeasonPreference(stored);
  } catch (_) {
    return fallback;
  }
}

export function writeSeasonPreference(storage, value, campaign = false) {
  if (!campaign && value?.mode === NEW_YEAR) return false;
  try {
    storage?.setItem(campaign ? NEW_YEAR_STORAGE_KEY : SEASON_STORAGE_KEY, JSON.stringify(normalizeSeasonPreference(value)));
    return Boolean(storage);
  } catch (_) {
    return false;
  }
}

// Device-local calendar, meteorological seasons. Do not infer location from IP
// or request geolocation; visitors can explicitly choose their hemisphere.
export function calendarSeason(date = new Date(), hemisphere = 'north') {
  const month = date.getMonth();
  if (!Number.isInteger(month)) return 'spring';
  const north = month >= 2 && month <= 4 ? 'spring'
    : month >= 5 && month <= 7 ? 'summer'
      : month >= 8 && month <= 10 ? 'autumn' : 'winter';
  return hemisphere === 'south'
    ? ({ spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' })[north]
    : north;
}

export function resolveSeason(preference, date = new Date()) {
  const normalized = normalizeSeasonPreference(preference);
  const calendar = calendarSeason(date, normalized.hemisphere);
  const requested = normalized.mode === 'auto' ? calendar : normalized.mode;
  return { calendar, requested, artwork: requested };
}

export function nextSeasonCheckDelay(date = new Date()) {
  const next = new Date(date);
  next.setHours(24, 0, 0, 0);
  // The cap also handles a clock/timezone change while the page stays open.
  return Math.max(1000, Math.min(24 * 60 * 60 * 1000, next.getTime() - date.getTime()));
}
