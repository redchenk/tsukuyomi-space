import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import { animateCircleReveal } from '../utils/circleReveal';
import { promiseTimeout, until, useEventListener } from '@vueuse/core';
import { lockPageScroll } from '../utils/pageScrollLock';
import { preloadRoomBinary } from '../services/room/roomModelPreload';
import { readRoomDisplay } from '../services/room/roomDisplay';
import { readJson } from '../services/room/roomStorage';
import { readPreference, writePreference } from '../services/preferences.mjs';
import { routeViewKey } from '../utils/routeNavigation';

const SCRIPT_GRACE = 1200;
const IMAGE_GRACE = 1800;
const INTRO_DAY_KEY = 'tsukuyomi_room_intro_day';

export const isRoom = route => route.name === 'room' || (route.name === 'roomShared' && route.query.continue === '1');

export function useRoomEntryTransition({ route, router }) {
  const splash = ref(null);
  const phase = ref('idle');
  const cinematic = ref(false);
  const intro = shallowRef(null);
  const loaded = ref(false);
  const waiting = ref(false);
  const active = computed(() => phase.value !== 'idle');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const motionAllowed = () => !motion.matches && !connection?.saveData;
  let pendingKey;
  let revision = 0;
  let width;
  let height;
  let film;
  let filmReady;
  let glare;
  let animation;
  let deadline;
  let releaseScroll;
  let revealing = false;
  let lastIntroDay = '';

  function seenToday() {
    const today = new Date().toDateString();
    return lastIntroDay === today || readPreference(INTRO_DAY_KEY) === today;
  }

  function rememberIntro() {
    // Keep SPA visits quiet even when this browser blocks persistent storage.
    lastIntroDay = new Date().toDateString();
    writePreference(INTRO_DAY_KEY, lastIntroDay);
  }

  function stopFilm() {
    film?.dispose();
    film = null;
    cinematic.value = false;
    intro.value = null;
    waiting.value = false;
  }

  function reset() {
    revision++;
    window.clearTimeout(deadline);
    animation?.cancel();
    animation = null;
    glare?.revert();
    glare = null;
    stopFilm();
    releaseScroll?.();
    releaseScroll = null;
    pendingKey = null;
    loaded.value = false;
    revealing = false;
    phase.value = 'idle';
  }

  function start(to) {
    const key = routeViewKey(to);
    // Direct visits can start fetching alongside the route. In-app navigation
    // must first resolve RoomPage, since a failed import retries in a new document.
    if ((!route.matched.length || key === routeViewKey(route)) && readRoomDisplay().character === 'live') preloadRoomBinary({ early: true });
    if (pendingKey === key) return;
    reset();
    const run = revision;
    pendingKey = key;
    width = window.innerWidth;
    height = window.innerHeight;
    phase.value = 'loading';
    cinematic.value = motionAllowed() && !document.hidden
      && readJson('roomModelSettings', {}).skipIntro !== true && !seenToday();
    releaseScroll = lockPageScroll(() => false);
    // Slow connections stay covered, with an escape route instead of a trap.
    deadline = window.setTimeout(() => {
      if (phase.value !== 'loading') return;
      stopFilm();
      phase.value = 'stalled';
    }, 20000);
    filmReady = nextTick(async () => {
      if (run !== revision) return;
      window.dispatchEvent(new CustomEvent('tsukuyomi:entry-ready', { detail: { handoff: true } }));
      if (!cinematic.value) return;
      const element = splash.value?.$el;
      try {
        // The optional timeline is never on the critical path of a public page.
        // Skipping, navigating away or a slow chunk must not block a ready room.
        const scene = import('../components/MoonlightEntry.vue').then(({ default: component }) => {
          if (run === revision && cinematic.value) intro.value = component;
          return nextTick();
        });
        // A late script may use the remaining artwork budget while Room is
        // loading. Give way as soon as Room is ready if it missed its grace.
        const late = ref(false);
        const timer = window.setTimeout(() => { late.value = true; }, SCRIPT_GRACE);
        const cancelled = until(() => !cinematic.value || (late.value && loaded.value))
          .toBe(true, { timeout: SCRIPT_GRACE + IMAGE_GRACE }).then(() => null);
        const modules = await Promise.race([
          Promise.all([import('../utils/moonlightEntryMotion'), scene]),
          cancelled
        ]).finally(() => window.clearTimeout(timer));
        if (run !== revision || !cinematic.value) return;
        if (!modules) { stopFilm(); return; }
        // Never open onto a blank corridor or let a missing portrait block entry.
        const [motion] = modules;
        const painted = await Promise.race([
          motion.decodeMoonlightEntry(element).then(() => true),
          cancelled,
          promiseTimeout(IMAGE_GRACE)
        ]);
        if (run !== revision || !cinematic.value) return;
        // A different tab may have started the intro while the images decoded.
        if (!painted || seenToday()) { stopFilm(); return; }
        film = motion.playMoonlightEntry(element);
        rememberIntro();
      } catch (_) {
        if (run === revision) stopFilm();
        return;
      }
      await film.finished;
      if (run === revision && cinematic.value && !loaded.value) waiting.value = true;
    });
  }

  async function reveal() {
    if (!active.value || revealing || !isRoom(route)) return;
    revealing = true;
    const run = revision;
    window.clearTimeout(deadline);
    await filmReady;
    if (run !== revision) return;
    waiting.value = false;
    await nextTick();
    if (run !== revision) return;
    const element = splash.value?.$el;
    if (!element) { reset(); return; }
    const fullReveal = cinematic.value && !document.hidden;
    phase.value = 'revealing';
    const origin = fullReveal ? film.origin() : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (fullReveal) glare = film.reveal(origin);
    animation = animateCircleReveal(element, origin, { short: !fullReveal });
    if (document.hidden) animation.finish();
    try { await animation.finished; } catch (_) { return; }
    if (run !== revision) return;
    reset();
    await nextTick();
    document.querySelector('.room-page')?.focus({ preventScroll: true });
  }

  function showError() {
    window.clearTimeout(deadline);
    stopFilm();
    phase.value = 'error';
  }

  function roomReady({ routeKey, error }) {
    if (routeKey !== pendingKey || !isRoom(route) || !active.value) return;
    loaded.value = true;
    if (error) showError();
    else reveal();
  }

  const removeGuard = router.beforeEach((to, from) => {
    if (isRoom(to) && routeViewKey(to) !== routeViewKey(from)) start(to);
    else if (!isRoom(to)) reset();
  });
  const removeAfter = router.afterEach((to, _from, failure) => {
    if (failure && routeViewKey(to) === pendingKey && routeViewKey(route) !== pendingKey) reset();
  });
  const removeError = router.onError((_error, to) => {
    if (routeViewKey(to) === pendingKey) showError();
  });
  watch(() => routeViewKey(route), () => {
    if (isRoom(route)) start(route);
    else reset();
  }, { immediate: true });

  function skip() {
    if (animation) animation.finish();
    else stopFilm();
  }
  function skipIntro() {
    // An explicit skip counts even before the scene loads. Automatic fallbacks don't.
    if (cinematic.value && !film) rememberIntro();
    skip();
  }
  function resize() {
    if (animation || Math.abs(window.innerWidth - width) > 36 || Math.abs(window.innerHeight - height) > 100) skip();
  }
  function visibility() { if (document.hidden) skip(); }
  function preference() { if (!motionAllowed()) skip(); }
  function restore(event) {
    if (!event.persisted || !active.value) return;
    skip();
    if (loaded.value && phase.value !== 'error') reveal();
  }
  async function retry() {
    const run = revision;
    await window.tsukuyomiRefreshFailedAssets?.();
    if (active.value && run === revision) window.location.assign(pendingKey || '/room');
  }
  function leave() {
    // There is no rendered page underneath a failed direct document.
    if (!route.name) { revision++; window.location.replace('/hub'); return; }
    reset();
    return router.push('/hub');
  }
  useEventListener(window, 'resize', resize);
  useEventListener(window, 'pageshow', restore);
  useEventListener(document, 'visibilitychange', visibility);
  useEventListener(motion, 'change', preference);
  if (connection) useEventListener(connection, 'change', preference);
  onUnmounted(() => {
    reset();
    removeGuard(); removeAfter(); removeError();
  });
  return { splash, phase, active, cinematic, intro, waiting, roomReady, reveal, retry, leave, skip: skipIntro };
}
