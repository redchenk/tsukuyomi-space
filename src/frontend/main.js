import { trackMenuTriggers, menuDetails, floatingMenu } from './runtime/menuMotion';
import MenuTransition from './components/MenuTransition.vue';
import { fieldValidation } from './directives/fieldValidation';
import { createApp } from 'vue';
import App from './App.vue';
import LoadingSkeleton from './components/LoadingSkeleton.vue';
import StatusLoader from './components/StatusLoader.vue';
import { router } from './router';
import './utils/assetUrl';
import { initializePerformanceProfile } from './utils/performance';
import { uiText, prepareInterfaceLanguage } from './i18n/runtime';
import { activeSeason, initializeSeasonTheme } from './composables/useSeasonTheme';
import { seasonBackgrounds } from './data/seasonBackgrounds';
import './styles/global.css';

initializePerformanceProfile();
initializeSeasonTheme();

// Start the selected artwork alongside the route chunk, after resolving the
// visitor's season. Other direct links must not fetch a speculative hero.
if (/^\/hub\/?$/i.test(window.location.pathname)) {
  const hero = document.createElement('link');
  hero.rel = 'preload';
  hero.as = 'image';
  hero.fetchPriority = 'high';
  hero.href = seasonBackgrounds[activeSeason.value].hero;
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
// The immersive entry has no catalog-dependent labels. Never wait for a
// secondary locale download before exposing its navigation controls.
if (/^\/(?:(?:access|chatroom)\/?)?$/.test(window.location.pathname)) {
  app.mount('#app');
  prepareInterfaceLanguage().catch(() => {});
} else {
  let mounted = false;
  const mount = () => { if (!mounted) { mounted = true; app.mount('#app'); } };
  const fallback = window.setTimeout(mount, 800);
  prepareInterfaceLanguage().catch(() => {}).finally(() => { window.clearTimeout(fallback); mount(); });
}
