import { trackMenuTriggers, menuDetails, floatingMenu } from './runtime/menuMotion';
import MenuTransition from './components/MenuTransition.vue';
import { fieldValidation } from './directives/fieldValidation';
import { createApp } from 'vue';
import App from './App.vue';
import LoadingSkeleton from './components/LoadingSkeleton.vue';
import StatusLoader from './components/StatusLoader.vue';
import { router } from './router';
import { warmGalleryEntry } from './services/galleryEntry';
import './utils/assetUrl';
import { initializePerformanceProfile } from './utils/performance';
import { uiText, prepareInterfaceLanguage } from './i18n/runtime';
import { initializeSeasonTheme } from './composables/useSeasonTheme';
import { firstPortrait } from './data/heroPortraits';
import { compactPortrait, largePortrait, portraitSize } from './utils/portraitSource';
import './styles/global.css';

initializePerformanceProfile();
initializeSeasonTheme();

// Request metadata in parallel with the gallery's lazy JS and CSS.
if (/^\/gallery\/?$/.test(location.pathname) && !new URLSearchParams(location.search).has('image')) {
  warmGalleryEntry();
}

// Load the first portrait alongside the Hub chunk, only on direct Hub visits.
if (/^\/hub\/?$/i.test(window.location.pathname)) {
  const hero = document.createElement('link');
  hero.rel = 'preload';
  hero.as = 'image';
  hero.fetchPriority = 'high';
  hero.href = firstPortrait[portraitSize(matchMedia(compactPortrait).matches, matchMedia(largePortrait).matches)];
  document.head.append(hero);
}

function syncWindowAppearance() {
  const isActive = document.visibilityState === 'visible' && document.hasFocus();
  document.documentElement.dataset.windowActive = isActive ? 'true' : 'false';
}

window.addEventListener('focus', syncWindowAppearance, { passive: true });
window.addEventListener('blur', syncWindowAppearance, { passive: true });
window.addEventListener('pageshow', syncWindowAppearance, { passive: true });
document.addEventListener('visibilitychange', syncWindowAppearance, { passive: true });
syncWindowAppearance();

const app = createApp(App);
app.component('MenuTransition', MenuTransition);
app.directive('menu-details', menuDetails);
app.directive('floating-menu', floatingMenu);
const stopMenuTracking = trackMenuTriggers();
app.directive('field-validation', fieldValidation);
app.config.globalProperties.$ui = uiText;

app.component('LoadingSkeleton', LoadingSkeleton);
app.component('StatusLoader', StatusLoader);

app.config.errorHandler = (err, vm, info) => {
  if (import.meta.env.DEV) console.error('Vue error:', err, info);
};

app.config.warnHandler = (msg, vm, info) => {
  if (import.meta.env.DEV) console.warn('Vue warn:', msg, info);
};

app.use(router);
if (import.meta.hot) import.meta.hot.dispose(stopMenuTracking);
// The entrance, Room doors and chat shell carry their own initial labels.
// Install their guards before the first navigation, even with a slow locale.
if (/^\/(?:(?:access|chatroom|room)\/?)?$/.test(window.location.pathname)) {
  app.mount('#app');
  prepareInterfaceLanguage().catch(() => {});
} else {
  let mounted = false;
  const mount = () => { if (!mounted) { mounted = true; app.mount('#app'); } };
  const fallback = window.setTimeout(mount, 800);
  prepareInterfaceLanguage().catch(() => {}).finally(() => { window.clearTimeout(fallback); mount(); });
}
