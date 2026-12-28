import { readJson, writeJson } from './roomStorage';
import { SEASON_STORAGE_KEY, AVAILABLE_SEASONS } from '../seasonTheme.mjs';
import { roomDayPart } from './roomScene.mjs';

const key = 'tsukuyomi_room_display_v1';
export const roomScenes = ['classic', ...AVAILABLE_SEASONS];
export const umbrellaArt = '/assets/images/wiki/entries/characters/yachiyo-tsukuyomi.webp';

// Existing visitors who picked a site season retain their clock-driven room.
// Browsing the settings preview alone must never pin a selection.
export function readRoomDisplay({ defaultSky = 'theme' } = {}) {
  const saved = readJson(key, {});
  const linked = !!readJson(SEASON_STORAGE_KEY, null);
  return {
    scene: [...roomScenes, 'site'].includes(saved.scene) ? saved.scene : linked ? 'site' : 'classic',
    sky: ['day', 'night', 'auto', 'theme'].includes(saved.sky) ? saved.sky : linked ? 'auto' : defaultSky,
    character: ['live', 'art', 'off'].includes(saved.character) ? saved.character : 'live',
    quick: saved.quick !== false,
    layout: saved.layout === 'right' ? 'right' : 'left',
    bubble: Number.isInteger(saved.bubble) && saved.bubble >= 14 && saved.bubble <= 22 ? saved.bubble : 16,
    glass: Number.isInteger(saved.glass) && saved.glass >= 72 && saved.glass <= 100 ? saved.glass : 82
  };
}

export function saveRoomDisplay(value) {
  const { scene, sky, character, quick, layout, bubble, glass } = value;
  writeJson(key, { scene, sky, character, quick, layout, bubble, glass });
}
export function roomDisplayKey(settings, season, date, theme = 'light') {
  const sky = settings.sky === 'theme' ? (theme === 'dark' ? 'night' : 'day')
    : settings.sky === 'auto' ? roomDayPart(date) : settings.sky;
  return (settings.scene === 'site' ? season : settings.scene) + '-' + sky;
}
