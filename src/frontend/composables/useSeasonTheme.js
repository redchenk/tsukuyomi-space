import { syncThemeColor } from '../utils/browserAppearance';
import { computed, nextTick, readonly, ref, watch } from 'vue';
import { NEW_YEAR, NEW_YEAR_STORAGE_KEY, SEASON_STORAGE_KEY, readSeasonPreference, writeSeasonPreference, normalizeSeasonPreference, resolveSeason, nextSeasonCheckDelay } from '../services/seasonTheme.mjs';
import { createSeasonTransition, decodeSeasonImages } from '../services/seasonTransition.mjs';
import { seasonBackgrounds } from '../data/seasonBackgrounds';
import { newYearArt } from '../data/newYearArt';
import { compactPortrait, largePortrait, portraitSize } from '../utils/portraitSource';

const previewNewYear = import.meta.env.VITE_NEW_YEAR_PREVIEW === '1' && import.meta.env.VITE_DESIGN_PREVIEW === '1';
const transitionSeason = createSeasonTransition({
  document: typeof document === 'undefined' ? null : document,
  reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  prepare: async season => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    if (season === NEW_YEAR) {
      if (document.documentElement.dataset.route !== 'hub') return;
      const size = portraitSize(matchMedia(compactPortrait).matches, matchMedia(largePortrait).matches);
      return decodeSeasonImages([newYearArt[theme][size]]);
    }
    const { seasonalArt } = await import('../data/siteArt.js');
    await decodeSeasonImages([
      seasonBackgrounds[season][theme],
      ...['hero', 'articleCover', 'galleryCover', 'pixelCover'].map(key => seasonalArt(key, season))
    ]);
  },
  flush: nextTick
});

function browserStorage() {
  try { return window.localStorage; } catch (_) { return null; }
}

const campaign = ref(previewNewYear);
export const newYearAvailable = readonly(campaign);
const preference = ref(readSeasonPreference(browserStorage(), campaign.value));

export function applyNewYearSetting(enabled) {
  const next = previewNewYear || enabled === true;
  if (next === campaign.value) return;
  campaign.value = next;
  preference.value = readSeasonPreference(browserStorage(), next);
}
const currentDate = ref(new Date());
const selection = computed(() => resolveSeason(preference.value, currentDate.value));
export const activeArtwork = computed(() => selection.value.artwork);
export const isNewYear = computed(() => activeArtwork.value === NEW_YEAR);
export const activeSeason = computed(() => isNewYear.value ? 'winter' : activeArtwork.value);

export function initializeSeasonTheme() {
  const root = document.documentElement;
  root.dataset.season = selection.value.artwork;
  syncThemeColor();
  root.dataset.calendarSeason = selection.value.calendar;
  const background = seasonBackgrounds[selection.value.artwork];
  root.style.setProperty('--site-background-light', `url("${background.light}")`);
  root.style.setProperty('--site-background-dark', `url("${background.dark}")`);
}

watch(selection, initializeSeasonTheme, { flush: 'sync' });

export function useSeasonTheme() {
  const saved = ref(true);
  function setPreference(value) {
    const next = normalizeSeasonPreference({ ...preference.value, ...value });
    const wasCampaign = campaign.value;
    if (!wasCampaign && next.mode === NEW_YEAR) return;
    return transitionSeason(resolveSeason(next, new Date()).artwork, () => {
      if (wasCampaign !== campaign.value) return;
      preference.value = next;
      currentDate.value = new Date();
      saved.value = writeSeasonPreference(browserStorage(), preference.value, wasCampaign);
    });
  }
  return { preference: readonly(preference), selection, saved: readonly(saved), setPreference };
}

// One timer for the whole app, scheduled at local midnight; no API, worker or
// polling. Refresh when returning to a suspended tab or after OS clock changes.
export function startSeasonTracking() {
  let timer;
  function refresh() {
    window.clearTimeout(timer);
    currentDate.value = new Date();
    initializeSeasonTheme();
    timer = window.setTimeout(refresh, nextSeasonCheckDelay(currentDate.value));
  }
  function resume() { if (document.visibilityState === 'visible') refresh(); }
  function syncStorage(event) {
    if (event.key !== (campaign.value ? NEW_YEAR_STORAGE_KEY : SEASON_STORAGE_KEY) && event.key !== null) return;
    preference.value = readSeasonPreference(browserStorage(), campaign.value);
    refresh();
  }
  window.addEventListener('storage', syncStorage);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', resume);
  refresh();
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('storage', syncStorage);
    window.removeEventListener('pageshow', refresh);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', resume);
  };
}
