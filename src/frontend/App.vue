<script setup>
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import { reportSignal } from './services/growthSignals';
import { RouterView, useRoute, useRouter } from 'vue-router';
import { authFetch, getSession, loadCurrentSession, loadPublicSettings, logoutSession, parseResponse, setPublicStatsCache } from './api/client';
import { documentLanguage, i18n, normalizeLanguage } from './i18n';
import { setInterfaceLanguage, uiText } from './i18n/runtime';
import { syncThemeColor } from './utils/browserAppearance';
import AppShell from './layouts/AppShell.vue';
import RouteViewFrame from './components/RouteViewFrame.vue';
import { createRouteHistory, ROUTE_CACHE_LIMIT, shouldCacheRoute } from './utils/routeHistory';
import { startSeasonTracking } from './composables/useSeasonTheme';
import { useRoomMusic } from './composables/room/useRoomMusic';
import { setPublicAssetBaseUrl } from './utils/assetUrl';
import { isAuthPath, withAuthRedirect } from './utils/authRedirect';
import { animateRouteEnter, cancelRouteMotion } from './utils/motion';
import { focusRouteHeading, installRouteLinks, routeViewKey } from './utils/routeNavigation';
import { loadAccessPage, warmRoutePath } from './router';
import { useAccessTransition } from './composables/useAccessTransition';
import { useRoomEntryTransition } from './composables/useRoomEntryTransition';
import RoomEntrySplash from './components/RoomEntrySplash.vue';
import './styles/access-transition.css';
import { forcedSiteLanguage } from './utils/siteVariant';
import {
  getPerformanceProfile,
  PERFORMANCE_PROFILE_EVENT
} from './utils/performance';

const AccessPage = defineAsyncComponent(loadAccessPage);
const SitePet = defineAsyncComponent(() => import('./components/SitePet.vue'));
const NoticeMarkdown = defineAsyncComponent(() => import('./components/NoticeMarkdown.vue'));

const route = useRoute();
const router = useRouter();
const routeHistory = createRouteHistory(router);
const CachedRouteFrame = { ...RouteViewFrame, name: 'CachedRouteFrame' };
const frameForRoute = viewRoute => shouldCacheRoute(viewRoute) ? CachedRouteFrame : RouteViewFrame;
const forcedLanguage = forcedSiteLanguage();
const readPreference = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };
const lang = ref(forcedLanguage || normalizeLanguage(readPreference('lang')));
const theme = ref(readPreference('tsukuyomi_theme') === 'dark' ? 'dark' : 'light');
let stopSeasonTracking;
const user = ref(null);
const routeCacheIdentity = computed(() => `${user.value?.scope || 'user'}:${user.value?.id || 'guest'}:${user.value?.role || ''}`);
const routeCacheInclude = ref(['CachedRouteFrame']);
let routeCacheRevision = 0;
watch(routeCacheIdentity, async () => {
  const revision = ++routeCacheRevision;
  // Prune cached account views without destroying a login/callback in progress.
  routeCacheInclude.value = [];
  await nextTick();
  if (revision === routeCacheRevision) routeCacheInclude.value = ['CachedRouteFrame'];
});
const componentCacheKey = viewRoute => shouldCacheRoute(viewRoute)
  ? `${routeCacheIdentity.value}:${routeViewKey(viewRoute)}` : routeViewKey(viewRoute);
const t = computed(() => i18n[lang.value] || i18n.zh);
const routeLoadingLabel = computed(() => lang.value === 'ja'
  ? 'ページを読み込み中'
  : lang.value === 'en' ? 'Loading page' : '页面加载中');
const isAccessRoute = computed(() => route.name === 'access' || route.name === 'accessAlias');
const { gate: accessGate, phase: entryPhase, failed: entryFailed, skipping: skippingEntry, enter: enterSpace, skip: skipEntry } = useAccessTransition({
  route, router, onEntered: () => {
    try { sessionStorage.setItem(VISIT_POPUP_PENDING_KEY, '1'); } catch (_) { /* Optional notice. */ }
    // WebKit needs a layout frame after the overlaid entrance releases inert.
    requestAnimationFrame(() => {
      if (route.name === 'hub' && document.activeElement === document.body) {
        focusRouteHeading(document.querySelector('[data-route-name="hub"]'));
      }
    });
    loadVisitPopup();
  }
});
const {
  splash: roomSplash, phase: roomEntryPhase, active: roomEntryActive, cinematic: roomEntryCinematic,
  loaded: roomEntryLoaded, waiting: roomEntryWaiting, roomReady,
  reveal: revealRoom, retry: retryRoom, leave: leaveRoom, skip: skipRoomEntry
} = useRoomEntryTransition({ route, router });
const entryActive = computed(() => entryPhase.value !== 'idle');
const isAuthRoute = computed(() => route.name === 'login' || route.name === 'register');
const isLive2DRoute = computed(() => route.name === 'live2d');
const isRoomRoute = computed(() => route.name === 'room' || (route.name === 'roomShared' && route.query.continue === '1'));
const isImmersiveRoute = computed(() => isAccessRoute.value || isAuthRoute.value || isLive2DRoute.value || isRoomRoute.value || route.name === 'chatroom');
const guideRequested = ref(false);
const showSitePet = computed(() => route.name === 'gomoku' || (guideRequested.value && route.name !== 'chatroom'));
const performanceProfile = ref(getPerformanceProfile());
const petReduced = computed(() => performanceProfile.value === 'reduced');
const isAuthed = computed(() => Boolean(user.value));
const music = useRoomMusic();
const routeProgressVisible = ref(false);
const routeProgressCompleting = ref(false);
const ROUTE_PROGRESS_DELAY_MS = 96;
const ROUTE_PROGRESS_SETTLE_MS = 140;
const VIEW_RECORDED_KEY = 'tsukuyomi_site_view_recorded';
const STATS_UPDATED_EVENT = 'tsukuyomi:stats-updated';
const VISIT_POPUP_SEEN_KEY = 'tsukuyomi_visit_popup_seen';
const VISIT_POPUP_PENDING_KEY = 'tsukuyomi_visit_popup_after_access';
const visitPopup = ref({
  visible: false,
  title: '',
  content: '',
  button: '我知道了',
  signature: ''
});

let lastTrustedAuthAt = 0;
let routeProgressTimer = 0;
let refreshUserRun = 0;
let initialRouteReady = false;
let removeRouteProgressGuard = null;
let removeRouteProgressHook = null;
let removeRouteErrorHook = null;
let removeRouteLinks = null;
let routeMotionImmediate = false;
let routeViewEntered = false;
const viewRecordRequests = new Map();

function hydrateCachedUser() {
  const cachedSession = getSession();
  if (!cachedSession?.user) return false;
  user.value = cachedSession.user;
  return true;
}

function hongKongDay() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function dailyViewMarker() {
  const currentUser = user.value || getSession()?.user || null;
  const scope = currentUser?.scope === 'admin' ? 'admin' : 'user';
  const identity = currentUser?.id ? `${scope}:${currentUser.id}` : 'visitor';
  return `${hongKongDay()}:${identity}`;
}

function recordDailyView() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (route.path === '/fushi/astrbot/callback') return Promise.resolve(null);
  const marker = dailyViewMarker();
  if (localStorage.getItem(VIEW_RECORDED_KEY) === marker) return Promise.resolve(null);
  if (viewRecordRequests.has(marker)) return viewRecordRequests.get(marker);

  const request = authFetch('/api/stats/view', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: route.path || '/' }),
    keepalive: true
  })
    .then(async (response) => {
      const result = await parseResponse(response);
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      localStorage.setItem(VIEW_RECORDED_KEY, marker);
      if (result.data && typeof result.data === 'object') {
        setPublicStatsCache(result.data);
        window.dispatchEvent(new CustomEvent(STATS_UPDATED_EVENT, { detail: result.data }));
      }
      return result;
    })
    .catch(() => null)
    .finally(() => viewRecordRequests.delete(marker));

  viewRecordRequests.set(marker, request);
  return request;
}

async function refreshUser(trustedUser = null) {
  const refreshRun = ++refreshUserRun;
  if (trustedUser) {
    user.value = trustedUser;
    lastTrustedAuthAt = Date.now();
  } else if (!user.value) {
    hydrateCachedUser();
  }

  const allowClear = !user.value || Date.now() - lastTrustedAuthAt > 8000;
  const session = await loadCurrentSession({ allowClear });
  if (refreshRun !== refreshUserRun) return;

  if (session?.user) {
    user.value = session.user;
    recordDailyView();
    return;
  }
  if (allowClear) user.value = getSession()?.user || null;
  recordDailyView();
}

async function setLang(nextLang) {
  const next = forcedLanguage || normalizeLanguage(nextLang);
  try { lang.value = await setInterfaceLanguage(next); } catch (_) { return; }
  try { if (!forcedLanguage) localStorage.setItem('lang', lang.value); } catch (_) { /* Preferences are optional. */ }
  document.documentElement.lang = documentLanguage(lang.value);
}

function setTheme(nextTheme) {
  theme.value = nextTheme === 'dark' ? 'dark' : 'light';
  try { localStorage.setItem('tsukuyomi_theme', theme.value); } catch (_) { /* Keep the in-memory choice. */ }
  document.documentElement.dataset.theme = theme.value;
  syncThemeColor();
}

function toggleTheme(event) {
  const next = theme.value === 'dark' ? 'light' : 'dark';
  const root = document.documentElement;
  const reduceMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (typeof document.startViewTransition !== 'function' || reduceMotion) {
    setTheme(next);
    return;
  }

  const hasPointer = Number.isFinite(event?.clientX) && (event.clientX || event.clientY);
  root.style.setProperty('--tt-x', hasPointer ? `${event.clientX}px` : '50%');
  root.style.setProperty('--tt-y', hasPointer ? `${event.clientY}px` : '8%');
  root.classList.add('ts-theme-transition');
  const transition = document.startViewTransition(() => setTheme(next));
  transition.finished.finally(() => root.classList.remove('ts-theme-transition'));
}

function resolveNavigationPath(path) {
  const value = String(path || '/hub');
  if (!isAuthPath(value)) return value;

  try {
    const target = new URL(value, window.location.origin);
    if (target.searchParams.get('redirect')) return value;
  } catch (_) {
    // Fall through and attach the current route when the path is still an auth path.
  }

  const redirect = (!isAuthRoute.value && !isAccessRoute.value) ? route.fullPath : '';
  return withAuthRedirect(value, redirect);
}

function go(path) {
  const target = resolveNavigationPath(path);
  if (isAccessRoute.value && path === '/hub') {
    sessionStorage.setItem(VISIT_POPUP_PENDING_KEY, '1');
  }
  if (target === '/hub' && !isAccessRoute.value) routeHistory.returnTo(target);
  else router.push(target);
}

function returnTo(path) { routeHistory.returnTo(resolveNavigationPath(path)); }
function goBack(fallback = '/hub') { routeHistory.back(resolveNavigationPath(fallback)); }

function scheduleRouteProgress(to, from) {
  if (typeof window === 'undefined' || !from?.name || to.fullPath === from.fullPath) return;
  const routeOwnsLoading = ['access', 'accessAlias', 'room', 'roomShared', 'live2d'].includes(String(from.name))
    || ['room', 'roomShared', 'live2d'].includes(String(to.name));
  routeMotionImmediate = routeHistory.beforeNavigation(to) || ['access', 'accessAlias', 'login', 'register', 'room', 'roomShared', 'live2d', 'pixel', 'game', 'gomoku', 'kaguyaRun']
    .some(name => name === to.name || name === from.name);
  if (routeOwnsLoading) return;
  window.clearTimeout(routeProgressTimer);
  routeProgressVisible.value = false;
  routeProgressCompleting.value = false;
  routeProgressTimer = window.setTimeout(() => {
    routeProgressVisible.value = true;
  }, ROUTE_PROGRESS_DELAY_MS);
}

function finishRouteProgress() {
  if (typeof window === 'undefined') return;
  window.clearTimeout(routeProgressTimer);
  if (!routeProgressVisible.value) return;
  routeProgressCompleting.value = true;
  routeProgressTimer = window.setTimeout(() => {
    routeProgressVisible.value = false;
    routeProgressCompleting.value = false;
  }, ROUTE_PROGRESS_SETTLE_MS);
}

function enterRoute(element, done) {
  if (routeMotionImmediate || (entryActive.value && route.name === 'hub')) {
    routeViewEntered = true;
    done();
    finishRouteProgress();
    return;
  }
  animateRouteEnter(element, () => {
    done();
    if (element.dataset.routeKey !== routeViewKey(route)) return;
    finishRouteProgress();
    const shouldFocusHeading = routeViewEntered && !route.hash;
    routeViewEntered = true;
    if (shouldFocusHeading) focusRouteHeading(element);
  });
}

function leaveRoute(element, done) { cancelRouteMotion(element); done(); }

async function logout() {
  await logoutSession();
  user.value = null;
  lastTrustedAuthAt = 0;
  refreshUser();
  router.push('/');
}

function makePopupSignature(settings) {
  return encodeURIComponent([
    settings.visitPopupTitle || '',
    settings.visitPopupContent || '',
    settings.visitPopupButton || ''
  ].join('\n'));
}

async function loadVisitPopup() {
  if (entryActive.value || route.name !== 'hub' || sessionStorage.getItem(VISIT_POPUP_PENDING_KEY) !== '1') return;
  sessionStorage.removeItem(VISIT_POPUP_PENDING_KEY);
  try {
    const settings = await loadPublicSettings();
    const content = String(settings.visitPopupContent || '').trim();
    const title = String(settings.visitPopupTitle || '').trim();
    if (settings.visitPopupEnabled !== true || (!title && !content)) return;
    const signature = makePopupSignature(settings);
    if (localStorage.getItem(VISIT_POPUP_SEEN_KEY) === signature) return;
    visitPopup.value = {
      visible: true,
      title: title || uiText('月读空间'),
      content,
      button: String(settings.visitPopupButton || '').trim() || uiText('我知道了'),
      signature
    };
  } catch (error) {
    console.warn('Visit popup settings failed:', error);
  }
}

async function applyPublicSettings() {
  try {
    const settings = await loadPublicSettings();
    setPublicAssetBaseUrl(settings.publicAssetBaseUrl || '');
  } catch (error) {
    console.warn('Public settings failed:', error);
  }
}

function closeVisitPopup() {
  localStorage.setItem(VISIT_POPUP_SEEN_KEY, visitPopup.value.signature);
  visitPopup.value.visible = false;
}

function handlePageShow(event) {
  if (!event?.persisted) return;
  hydrateCachedUser();
  refreshUser();
}

function handleVisibilityChange() {
  if (document.visibilityState !== 'visible') return;
  hydrateCachedUser();
  refreshUser();
}

function handlePerformanceProfile(event) {
  performanceProfile.value = event.detail?.profile || getPerformanceProfile();
}

provide('siteMusic', music);
// Pages can lend their current interaction to the one global pet. The page
// retains ownership of requests and clears the session when it leaves.
provide('sitePetInteraction', shallowRef(null));
// External music is scoped to the website identity as well as this browser.
// Discard previous-account UI and queued audio immediately on account changes.
watch(() => user.value?.id || '', () => music.resetAccount());

watch(isAccessRoute, (next) => {
  document.body.classList.toggle('vue-access-route', next);
}, { immediate: true });

watch(isLive2DRoute, (next) => {
  document.body.classList.toggle('vue-live2d-route', next);
}, { immediate: true });

watch(lang, setLang, { immediate: true });
watch(theme, setTheme, { immediate: true });
watch(() => route.fullPath, () => {
  if (initialRouteReady) refreshUser();
});

watch(isRoomRoute, (next) => {
  document.body.classList.toggle('vue-room-route', next);
}, { immediate: true });
router.isReady().then(() => {
  initialRouteReady = true;
  routeHistory.remember(route);
  refreshUser();
});
watch(() => route.name, () => loadVisitPopup());
watch(() => [route.path, user.value?.id], () => { if (route.name) reportSignal(['room','chatroom','login','register'].includes(route.name) ? route.name : ''); }, { flush: 'post', immediate: true });
const resumeJourney = () => { if (route.name) reportSignal(); };
let lastInputReport = Date.now();
function journeyActivity(event) {
  if (event.isTrusted && document.visibilityState === 'visible' && Date.now() - lastInputReport >= 5*60000) {
    lastInputReport = Date.now();
    reportSignal();
  }
}
onMounted(() => {
  document.addEventListener('visibilitychange', resumeJourney);
  for (const event of ['pointerdown','keydown','scroll']) window.addEventListener(event,journeyActivity,{passive:true});
});
onUnmounted(() => {
  document.removeEventListener('visibilitychange', resumeJourney);
  for (const event of ['pointerdown','keydown','scroll']) window.removeEventListener(event,journeyActivity);
});
onMounted(() => {
  // Access waits for its poster; Room hands boot off to its own asset splash.
  // Other direct routes are ready once the initial route has rendered.
  router.isReady().then(async () => {
    await nextTick();
    if (!isAccessRoute.value && !isRoomRoute.value) window.dispatchEvent(new Event('tsukuyomi:entry-ready'));
  });
  stopSeasonTracking = startSeasonTracking();
  removeRouteLinks = installRouteLinks({ router, navigate: go, prefetch: warmRoutePath });
  removeRouteProgressGuard = router.beforeEach((to, from) => scheduleRouteProgress(to, from));
  removeRouteProgressHook = router.afterEach((to, from, failure) => {
    routeHistory.afterNavigation(to, failure);
    if (failure || routeViewKey(to) === routeViewKey(from)) finishRouteProgress();
  });
  removeRouteErrorHook = router.onError(() => { routeHistory.cancel(); finishRouteProgress(); });
  applyPublicSettings();
  window.addEventListener('pageshow', handlePageShow);
  window.addEventListener(PERFORMANCE_PROFILE_EVENT, handlePerformanceProfile);
  document.addEventListener('visibilitychange', handleVisibilityChange);
});

onUnmounted(() => {
  stopSeasonTracking?.();
  if (typeof window === 'undefined') return;
  window.clearTimeout(routeProgressTimer);
  removeRouteProgressGuard?.();
  removeRouteProgressHook?.();
  removeRouteErrorHook?.();
  removeRouteLinks?.();
  window.removeEventListener('pageshow', handlePageShow);
  window.removeEventListener(PERFORMANCE_PROFILE_EVENT, handlePerformanceProfile);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<template>
  <div v-if="isAccessRoute || entryActive" ref="accessGate" class="access-gate"
    :data-phase="entryPhase" :inert="entryPhase === 'revealing'">
    <AccessPage :t="t" :entering="entryActive" :entry-failed="entryFailed"
      :skipping="skippingEntry" @enter="enterSpace" @skip="skipEntry" @warm="warmRoutePath('/hub')" />
  </div>
  <RoomEntrySplash v-if="roomEntryActive" ref="roomSplash" :phase="roomEntryPhase" :lang="lang" :t="t"
    :cinematic="roomEntryCinematic" :loaded="roomEntryLoaded" :waiting="roomEntryWaiting" :can-enter="isRoomRoute"
    @skip="skipRoomEntry" @retry="retryRoom" @leave="leaveRoom" @continue="revealRoom" />
  <AppShell
    :class="{ 'entry-destination-preparing': entryActive }"
    :inert="isAccessRoute || entryActive || roomEntryActive"
    :aria-hidden="isAccessRoute || entryActive || roomEntryActive ? 'true' : undefined"
    :lang="lang"
    :route-name="route.name"
    :show-chrome="!isImmersiveRoute"
    :t="t"
    :theme="theme"
    :user="user"
    :is-authed="isAuthed"
    :music="music"
    @go="go"
    @logout="logout"
    @set-lang="setLang"
    @open-guide="guideRequested = true"
    @toggle-theme="toggleTheme"
  >
    <div class="route-stage" :class="{ 'route-stage-immersive': isImmersiveRoute }">
      <RouterView v-slot="{ Component, route: viewRoute }">
        <Transition

          :css="false"
          @enter="enterRoute"
          @leave="leaveRoute"
          @enter-cancelled="cancelRouteMotion"
          @leave-cancelled="cancelRouteMotion"
        >
          <KeepAlive :include="routeCacheInclude" :max="ROUTE_CACHE_LIMIT">
            <component
              v-if="Component && !isAccessRoute"
              :is="frameForRoute(viewRoute)"
              :key="componentCacheKey(viewRoute)"
              :component="Component"
              :route-key="routeViewKey(viewRoute)"
              :route-name="String(viewRoute.name)"
              :page-props="{ lang, t, theme, user, entryActive: roomEntryActive }"
              @room-ready="roomReady"
              @auth-changed="refreshUser"
              @go="go"
              @back="goBack"
              @return-to="returnTo"
              @logout="logout"
              @toggle-theme="toggleTheme"
            />
          </KeepAlive>
        </Transition>
      </RouterView>
    </div>
  </AppShell>

  <div
    v-if="routeProgressVisible"
    class="route-navigation-progress"
    :class="{ 'is-completing': routeProgressCompleting }"
    role="status"
    :aria-label="routeLoadingLabel"
    aria-busy="true"
  ><span aria-hidden="true"></span></div>

  <SitePet v-if="showSitePet && !roomEntryActive"
    :floating="route.name === 'gomoku'" :open-on-mount="guideRequested" @close="guideRequested = false"
    :lang="lang" :route-name="route.name" :reduced="petReduced" :entry-active="entryActive" @go="go" />

  <div v-if="visitPopup.visible && route.name === 'hub'" class="visit-popup-backdrop" role="presentation">
    <section class="visit-popup-card" data-material="popover" role="dialog" aria-modal="true" :aria-label="visitPopup.title">
      <span class="visit-popup-kicker">Tsukuyomi Notice</span>
      <h2>{{ visitPopup.title }}</h2>
      <NoticeMarkdown class="visit-popup-content" :content="visitPopup.content" @navigate="closeVisitPopup" />
      <button class="primary-btn" type="button" @click="closeVisitPopup">{{ visitPopup.button }}</button>
    </section>
  </div>
</template>
