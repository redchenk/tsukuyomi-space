import { uiText } from '../../i18n/runtime';
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { activeSeason, useSeasonTheme } from '../useSeasonTheme';
import { readRoomDisplay, roomDisplayKey } from '../../services/room/roomDisplay';
import classicDay from '../../assets/room/classic-day.webp';
import classicNight from '../../assets/room/classic-night.webp';
import { trackRoomLighting } from '../../services/room/roomScene.mjs';
import springDay from '../../assets/room/lakeside-v1/spring-day.webp';
import springNight from '../../assets/room/lakeside-v1/spring-night.webp';
import summerDay from '../../assets/room/lakeside-v1/summer-day.webp';
import summerNight from '../../assets/room/lakeside-v1/summer-night.webp';
import autumnDay from '../../assets/room/lakeside-v1/autumn-day.webp';
import autumnNight from '../../assets/room/lakeside-v1/autumn-night.webp';
import winterDay from '../../assets/room/lakeside-v1/winter-day.webp';
import winterNight from '../../assets/room/lakeside-v1/winter-night.webp';

export const artwork = {
  'classic-day': classicDay, 'classic-night': classicNight,
  'spring-day': springDay, 'spring-night': springNight,
  'summer-day': summerDay, 'summer-night': summerNight,
  'autumn-day': autumnDay, 'autumn-night': autumnNight,
  'winter-day': winterDay, 'winter-night': winterNight
};
const names = { classic: '和室', spring: '樱花', summer: '夏日', autumn: '红叶', winter: '冬雪' };

export function useRoomBackdrop(preferences, defaults) {
  const { theme } = inject('siteTheme', {});
  const clock = ref(new Date());
  const { preference } = useSeasonTheme();
  const display = ref(preferences || readRoomDisplay(defaults));
  if (!preferences) watch(preference, () => { display.value = readRoomDisplay(defaults); });
  const requestedKey = computed(() => roomDisplayKey(display.value, activeSeason.value, clock.value, theme?.value));
  const displayedKey = ref(requestedKey.value);
  const ready = ref(false);
  const failed = ref(false);
  let stopTracking;

  // URL imports are just strings. Decode only the selected replacement, then
  // swap the CSS image. The previous image remains visible on failure or while
  // downloading; rapid selections cannot install an older, late response.
  watch(requestedKey, (key, _previous, onCleanup) => {
    const retry = failed.value;
    failed.value = false;
    if (key === displayedKey.value && ready.value && !retry) return;
    const image = new Image();
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
      image.onload = image.onerror = null;
      image.src = '';
    });
    image.onload = async () => {
      try {
        await image.decode();
        if (!cancelled && image.naturalWidth > 0) displayedKey.value = key;
      } catch (_) { if (!cancelled) failed.value = true; }
      if (!cancelled) ready.value = true;
    };
    image.onerror = () => {
      if (!cancelled) { ready.value = true; failed.value = true; }
    };
    image.fetchPriority = 'high';
    image.src = artwork[key];
  }, { immediate: true });
  const scene = computed(() => {
    const [season, time] = displayedKey.value.split('-');
    return {
      key: displayedKey.value, season, time,
      label: uiText(season === 'classic' ? names[season] : names[season] + '小屋'),
      title: uiText(names[season]) + ' · ' + uiText(time === 'day' ? '白昼' : '月夜'),
      icon: time === 'day' ? 'sun' : 'moon',
      image: artwork[displayedKey.value]
    };
  });
  const style = computed(() => ({ '--ts-room-bg-image': 'url("' + scene.value.image + '")' }));
  onMounted(() => { stopTracking = trackRoomLighting(date => { clock.value = date; }); });
  onBeforeUnmount(() => { stopTracking?.(); });
  return { scene, style, ready, display, failed };
}
