import { computed, onScopeDispose, readonly, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import { readPreference, writePreference } from '../services/preferences.mjs';
import { syncThemeColor } from '../utils/browserAppearance';

const key = 'tsukuyomi_theme';
const normalize = value => value === 'light' || value === 'dark' ? value : 'system';

export function useSiteTheme() {
  const mode = ref(normalize(readPreference(key)));
  const saved = ref(true);
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const systemDark = ref(Boolean(media?.matches));
  const theme = computed(() => mode.value === 'system' ? (systemDark.value ? 'dark' : 'light') : mode.value);
  const root = document.documentElement;

  function refreshSystem() {
    systemDark.value = Boolean(media?.matches);
  }
  if (media?.addEventListener) {
    useEventListener(media, 'change', refreshSystem);
  } else if (media?.addListener) {
    media.addListener(refreshSystem);
    onScopeDispose(() => media.removeListener(refreshSystem));
  }

  // Safari can suspend both media-query and storage events while a tab is cached.
  function resume() {
    if (document.hidden) return;
    refreshSystem();
    if (saved.value) mode.value = normalize(readPreference(key));
  }
  useEventListener(window, 'pageshow', resume);
  useEventListener(document, 'visibilitychange', resume);
  useEventListener(window, 'storage', event => {
    if (event.key !== key && event.key !== null) return;
    mode.value = normalize(readPreference(key));
    saved.value = true;
  });
  watch(theme, value => {
    root.dataset.theme = value;
    syncThemeColor();
  }, { immediate: true, flush: 'sync' });

  function setMode(value) {
    if (!value || value === mode.value) return;
    mode.value = normalize(value);
    saved.value = writePreference(key, mode.value);
  }

  function toggleTheme(event) {
    const next = theme.value === 'dark' ? 'light' : 'dark';
    if (!document.startViewTransition || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setMode(next);
      return;
    }
    const hasPointer = Number.isFinite(event?.clientX) && (event.clientX || event.clientY);
    root.style.setProperty('--tt-x', hasPointer ? `${event.clientX}px` : '50%');
    root.style.setProperty('--tt-y', hasPointer ? `${event.clientY}px` : '8%');
    root.classList.add('ts-theme-transition');
    const transition = document.startViewTransition(() => setMode(next));
    transition.finished.finally(() => root.classList.remove('ts-theme-transition'));
  }

  return { theme, mode: readonly(mode), saved: readonly(saved), setMode, toggleTheme };
}
