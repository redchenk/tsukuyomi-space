import { computed, onActivated, onDeactivated, ref } from 'vue';
import { useEventListener, useSessionStorage } from '@vueuse/core';
import { tideStops } from '../data/tideStops.mjs';
import { uiText } from '../i18n/runtime';

export function useTideRoam(tr) {
  let index;
  try {
    index = useSessionStorage('tsukuyomi_hub_tide_stop', -1);
  } catch {
    index = ref(-1);
  }

  function choose() {
    // Skip the previous slot without rerolling, even when randomness is deterministic.
    const last = index.value;
    const count = tideStops.length;
    const skip = Number.isInteger(last) && last >= 0 && last < count && count > 1;
    const next = Math.floor(Math.random() * (skip ? count - 1 : count));
    index.value = skip && next >= last ? next + 1 : next;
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
      path: '/roam/#' + id,
      image: '/roam/tide-82c548658182/thumb' + id + '.webp',
      label: uiText('潮镜漫游') + ' · ' + String(id).padStart(2, '0'),
      title: tr(...tideStops[index.value])
    };
  });
}
