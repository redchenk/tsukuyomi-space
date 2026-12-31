import { computed, onActivated, onDeactivated, ref } from 'vue';
import { useEventListener, useSessionStorage } from '@vueuse/core';
import { tideStops } from '../data/tideStops.mjs';
import { uiText } from '../i18n/runtime';

// The viewer runs only on the domestic site. Serve previews locally on both
// domains because the viewer's images have a same-site resource policy.
const viewer = import.meta.env.VITE_SITE_LANGUAGE === 'en' ? 'https://yachiyo.hk/roam/' : '/roam/';
const covers = import.meta.glob('../assets/tide/tide-stop-*.webp', { eager: true, import: 'default' });

export function useTideRoam(tr) {
  let previous;
  try {
    previous = useSessionStorage('tsukuyomi_hub_tide_stop', -1);
  } catch {
    previous = ref(-1);
  }
  const index = ref(0);

  function choose() {
    // Skip the previous slot without rerolling, even when randomness is deterministic.
    const last = previous.value;
    const count = tideStops.length;
    const skip = Number.isInteger(last) && last >= 0 && last < count && count > 1;
    const next = Math.floor(Math.random() * (skip ? count - 1 : count));
    index.value = skip && next >= last ? next + 1 : next;
    previous.value = index.value;
  }

  choose();
  let away = false;
  onDeactivated(() => { away = true; });
  onActivated(() => {
    if (away) choose();
    away = false;
  });
  useEventListener(window, 'pageshow', event => {
    if (event.persisted && !away) choose();
  });

  return computed(() => {
    const id = index.value + 1;
    return {
      native: true,
      path: viewer + '#' + id,
      image: covers[`../assets/tide/tide-stop-${id}.webp`],
      label: uiText('潮镜漫游') + ' · ' + String(id).padStart(2, '0'),
      title: tr(...tideStops[index.value])
    };
  });
}
