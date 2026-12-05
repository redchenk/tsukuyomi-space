import { trackMenuTriggers, menuDetails, floatingMenu } from './runtime/menuMotion';
import MenuTransition from './components/MenuTransition.vue';
import { fieldValidation } from './directives/fieldValidation';
import { segmented } from './directives/segmented';
import { createApp } from 'vue';
import App from './App.vue';
import LoadingSkeleton from './components/LoadingSkeleton.vue';
import StatusLoader from './components/StatusLoader.vue';
import { router } from './router';
import { configureAssetCssVars } from './utils/assetUrl';
import { initializePerformanceProfile } from './utils/performance';
import { uiText, prepareInterfaceLanguage } from './i18n/runtime';
import { initializeSeasonTheme } from './composables/useSeasonTheme';
import { installControlMotion } from './runtime/controlMotion';
import './styles/global.css';

if (import.meta.env.DEV || import.meta.env.VITE_DESIGN_PREVIEW === '1') {
  import('./styles/jingyue/reading-preview.css');
}

initializePerformanceProfile();
configureAssetCssVars();
initializeSeasonTheme();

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
app.directive('segmented', segmented);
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
const controlMotion = installControlMotion();
const removeMotionHook = router.afterEach(controlMotion.clear);
if (import.meta.hot) import.meta.hot.dispose(() => {
  stopMenuTracking();
  removeMotionHook();
  controlMotion.dispose();
});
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
