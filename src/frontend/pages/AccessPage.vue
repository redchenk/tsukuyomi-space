<script setup>
import { editorialLinks, navigationCopy } from '../services/siteNavigation';
import { useEventListener, unrefElement } from '@vueuse/core';
import TsButtonLink from '../components/TsButtonLink.vue';
import FushiGuide from '../components/FushiGuide.vue';
import '../styles/jingyue/navigation.css';
import NewYearGreeting from '../components/NewYearGreeting.vue';
import { isNewYear } from '../composables/useSeasonTheme';
import TsToggle from '../components/TsToggle.vue';
import MobileSheet from '../components/MobileSheet.vue';
import brandLogo from '../assets/sakura/sakura-moon-logo.webp';
import tabletPoster from '../assets/access/shrine/shrine-poster-tablet.webp';
import widePoster from '../assets/access/shrine/shrine-poster-wide.webp';
import wideMoon from '../assets/access/shrine/shrine-moon-wide.webp';
import desktopMoon from '../assets/access/shrine/shrine-moon.webp';
import tabletMoon from '../assets/access/shrine/shrine-moon-tablet.webp';
import mobileMoon from '../assets/access/shrine/shrine-moon-mobile.webp';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import BeianLink from '../components/BeianLink.vue';
import TsButton from '../components/TsButton.vue';
import TsIcon from '../components/TsIcon.vue';
import AccessShrine from '../components/AccessShrine.vue';
import desktopVideo from '../assets/access/shrine/shrine-standby.mp4';
import mobileVideo from '../assets/access/shrine/shrine-standby-mobile.mp4';
import nightfallVideo from '../assets/access/shrine/shrine-nightfall.mp4';
import mobileNightfall from '../assets/access/shrine/shrine-nightfall-mobile.mp4';
import desktopPoster from '../assets/access/shrine/shrine-poster.webp';
import mobilePoster from '../assets/access/shrine/shrine-poster-mobile.webp';

const props = defineProps({
  t: { type: Object, required: true },
  lang: { type: String, default: 'zh' },
  skipping: Boolean,
  entering: { type: Boolean, default: false },
  entryFailed: { type: Boolean, default: false }
});
const emit = defineEmits(['enter', 'warm', 'skip']);
const tr = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const controls = computed(() => ({
  fireworks: tr('元旦开场', 'New Year intro', '新春の幕開け'),
  preview: tr('预览元旦开场', 'Preview New Year intro', '新春のオープニングを見る'),
  wish: tr('元旦快乐', 'Happy New Year', '謹賀新年'),
  direct: tr('直接进入', 'Enter directly', 'すぐに入る'),
  explore: tr('探索', 'Explore', '探す'), close: tr('关闭', 'Close', '閉じる'),
  play: tr('播放序章', 'Play prologue', '序章を見る'), stop: tr('回到水面', 'Back to the lake', '湖に戻る'),
  night: tr('切换到月夜', 'Moonlit night', '月夜にする'), day: tr('切换到夕暮', 'Switch to sunset', '夕暮れにする'),
  clear: tr('隐藏界面', 'Hide controls', '画面を隠す'), reset: tr('显示界面', 'Show controls', '画面を表示')
}));
const links = computed(() => [
  { path: '/room', label: roomLabel.value, icon: 'moon' },
  { path: '/drift', label: tr('星海来信', 'Starlit Letters', '星の海からの手紙'), icon: 'mail' },
  ...editorialLinks(props.lang, props.t),
  { path: '/pixel', label: props.t.arena, icon: 'palette' },
  { path: '/chatroom', label: tr('月读聊天室', 'Moon Chat', '月読チャット'), icon: 'message' },
  { path: '/editor', label: tr('写文章', 'New article', '記事を書く'), icon: 'penLine' },
  { path: '/room/settings', label: tr('房间设置', 'Room settings', '部屋の設定'), icon: 'settings' },
  { path: '/download', label: navigationCopy(props.lang).download, icon: 'download' },
  { path: '/login', label: props.t.login, icon: 'user' }
]);
const menu = ref(false);
const clear = ref(false);
const night = ref(false);
const explore = ref(null);
const frameButton = ref(null);
const restoreButton = ref(null);
async function toggleFrame(hidden) {
  clear.value = hidden;
  await nextTick();
  unrefElement(hidden ? restoreButton : frameButton)?.focus({ preventScroll: true });
}
useEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || menu.value || event.isComposing) return;
  if (previewing.value) closePreview();
  else if (clear.value) toggleFrame(false);
  else if (props.entering && !props.skipping && !props.entryFailed) emit('skip');
  else if (!standbyEnded.value) stopOpening();
});
const roomLabel = computed(() => props.lang === 'en' ? 'Chat with Yachiyo' : props.lang === 'ja' ? 'ヤチヨと話す' : '与八千代聊天');
const videoEl = ref(null);
const nightfallEl = ref(null);
const shrine = ref(null);
const liveEntering = ref(false);
const nightfall = ref('');
const fireworkLayer = ref(null);
const lakePoster = ref(null);
const stillLake = ref(false);
const celebration = ref('');
const previewing = ref(false);
const previewButton = ref(null);
const closeButton = ref(null);
let previewController;
let showController;
// Keep the opening's playback position when the device rotates. Prepare the
// matching ending for the current orientation while the visitor is waiting.
const orientation = window.matchMedia('(orientation: portrait)');
const accessVideoSrc = ref(orientation.matches ? mobileVideo : desktopVideo);
const endingPortrait = ref(orientation.matches);
const accessNightfallSrc = computed(() => endingPortrait.value ? mobileNightfall : nightfallVideo);

function syncEndingOrientation() {
  if (!nightfall.value && !finishNightfall) endingPortrait.value = orientation.matches;
}
// A slow estimate defers the film. Accessibility and data-saving preferences
// also hide the control, so neither can be overridden by a network change.
const motionAvailable = ref(false);
const motionAllowed = ref(false);
let requestedFilm = false;
const showMotion = computed(() => motionAllowed.value && !props.skipping);
const bootDismissed = ref(!document.getElementById('boot-splash'));
const userPaused = ref(false);
const standbyEnded = ref(true);
const liveFailed = ref(false);
const videoState = reactive({ ready: false, failed: false });
const isMotionPaused = computed(() => userPaused.value || !motionAllowed.value);
let splashTimer = 0;
let disposed = false;
let playVersion = 0;
let reducedMotionQuery;
let connection;
let finishNightfall;

// The lake is immediately interactive. The ten-second film is optional,
// including on a fast connection. Its orientation is fixed until it ends.
function stopOpening() {
  standbyEnded.value = true;
  videoState.ready = false;
  userPaused.value = false;
}
function replay() {
  menu.value = false;
  night.value = false;
  requestedFilm = true;
  videoState.failed = false;
  videoState.ready = false;
  userPaused.value = false;
  accessVideoSrc.value = orientation.matches ? mobileVideo : desktopVideo;
  standbyEnded.value = false;
  return syncMotionPreference();
}
function markVideoFailed() {
  videoState.ready = false;
  videoState.failed = true;
  stopOpening();
}

function tryPlayAccessVideo() {
  const video = videoEl.value;
  if (!video || video.paused === false || props.skipping || !bootDismissed.value || standbyEnded.value || nightfall.value || isMotionPaused.value || videoState.failed || document.hidden || disposed) return;
  video.muted = true;
  video.playsInline = true;
  const attempt = ++playVersion;
  video.play()?.catch(() => {
    // Preference changes and leaving can interrupt play without a media failure.
    if (attempt === playVersion && !disposed && !isMotionPaused.value && !document.hidden) markVideoFailed();
  });
}

function markVideoReady(event) {
  // A paused prologue may have a decoded frame without a playing event.
  if (event.currentTarget !== videoEl.value || disposed || standbyEnded.value || videoState.failed) return;
  videoState.ready = true;
  videoState.failed = false;
}

function setMotionPaused(paused) {
  userPaused.value = paused;
  if (!paused && !motionAllowed.value && motionAvailable.value) {
    return replay();
  }
  if (userPaused.value) { playVersion++; videoEl.value?.pause(); }
  else tryPlayAccessVideo();
}

async function syncMotionPreference() {
  motionAvailable.value = !reducedMotionQuery?.matches && !connection?.saveData;
  if (!motionAvailable.value) requestedFilm = false;
  const slowLink = ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
  motionAllowed.value = motionAvailable.value && (requestedFilm || !slowLink);
  if (!motionAllowed.value) {
    showController?.abort();
    liveFailed.value = false;
    finishNightfall?.();
    playVersion++;
    videoEl.value?.pause();
    videoState.ready = false;
    return;
  }
  videoState.failed = false;
  if (standbyEnded.value) return;
  await nextTick();
  if (!disposed) tryPlayAccessVideo();
}

function syncVisibility() {
  if (document.hidden) {
    closePreview();
    showController?.abort();
    finishNightfall?.();
    playVersion++;
    videoEl.value?.pause();
  }
  else tryPlayAccessVideo();
}

function restoreEntry(event) {
  // Safari can restore a page captured during the exit fade from BFCache.
  // Entry controls must never depend on video playback, focus, or a gesture.
  if (event?.persisted && previewing.value) closePreview();
  if (event?.persisted || !document.hidden) {
    tryPlayAccessVideo();
  }
}

function preventVideoFullscreen() {
  videoEl.value?.webkitExitFullscreen?.();
  videoEl.value?.pause();
  markVideoFailed();
}

// A warm scene inherits the displayed camera. While it is loading, the native
// film can start immediately inside the same pointer or keyboard activation.
function playNightfall(signal) {
  if (!motionAllowed.value || document.hidden) return;
  if (userPaused.value) return;
  const live = shrine.value?.enter(signal);
  if (live) {
    liveEntering.value = true;
    nightfall.value = 'playing';
    playVersion++;
    videoEl.value?.pause();
    signal.addEventListener('abort', () => {
      liveEntering.value = false;
      nightfall.value = '';
      syncEndingOrientation();
      nextTick(tryPlayAccessVideo);
    }, { once: true });
    return live.then(completed => {
      if (!signal.aborted) nightfall.value = 'finished';
      return completed;
    });
  }
  const video = nightfallEl.value;
  if (!video || video.error || night.value) return;
  return new Promise(resolve => {
    let timer;
    function renewDeadline() {
      window.clearTimeout(timer);
      timer = window.setTimeout(finish, 3000);
    }
    function show() {
      nightfall.value = 'playing';
      playVersion++;
      videoEl.value?.pause();
      renewDeadline();
    }
    function finish() {
      if (finishNightfall !== finish) return;
      finishNightfall = undefined;
      window.clearTimeout(timer);
      video.removeEventListener('playing', show);
      video.removeEventListener('timeupdate', renewDeadline);
      video.removeEventListener('ended', finish);
      video.removeEventListener('error', finish);
      video.pause();
      if (nightfall.value) nightfall.value = 'finished';
      resolve(video.ended);
    }
    // Keep the last frame through the Hub reveal. An aborted navigation or
    // restored history entry instead gives the controls and standby shot back.
    signal.addEventListener('abort', () => {
      finish();
      nightfall.value = '';
      syncEndingOrientation();
      if (!disposed) nextTick(tryPlayAccessVideo);
    }, { once: true });
    finishNightfall = finish;
    video.addEventListener('playing', show);
    video.addEventListener('timeupdate', renewDeadline);
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);
    renewDeadline();
    try {
      video.currentTime = 0;
      video.muted = true;
      video.play()?.catch(finish);
    } catch (_) { finish(); }
  });
}

// The camera and the firework score start on the same gesture. Keep loading
// Hub in parallel, and retain the final frame through its normal dissolve.
async function playArrival(signal) {
  if (!isNewYear.value || !motionAllowed.value || userPaused.value || document.hidden) return playNightfall(signal);
  const controller = new AbortController();
  showController = controller;
  stillLake.value = false;
  const camera = Promise.resolve(playNightfall(signal)).then(arrived => {
    if (showController === controller && !signal.aborted) stillLake.value = !nightfall.value;
    return arrived;
  });
  celebration.value = 'playing';
  signal.addEventListener('abort', () => {
    controller.abort();
    if (showController === controller) celebration.value = '';
  }, { once: true });
  const film = new Promise(resolve => {
    const finish = completed => {
      window.clearTimeout(timeout);
      resolve(completed);
    };
    let timeout = window.setTimeout(() => controller.abort(), 900);
    controller.signal.addEventListener('abort', () => finish(false), { once: true });
    import('../utils/newYearOpening.js').then(({ playNewYearOpening }) => {
      if (controller.signal.aborted || !fireworkLayer.value) return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => controller.abort(), 5500);
      playNewYearOpening(fireworkLayer.value, controller.signal, finish);
    }).catch(() => controller.abort());
  });
  const [arrived, played] = await Promise.all([camera, film]);
  if (showController === controller && !signal.aborted) celebration.value = played ? 'finished' : '';
  return arrived || played;
}

function closePreview() {
  if (!previewing.value) return;
  previewController.abort();
  previewController = null;
  previewing.value = false;
  nextTick(() => unrefElement(previewButton)?.focus({ preventScroll: true }));
}

async function previewOpening() {
  if (previewing.value || props.entering || !motionAvailable.value) return;
  const controller = new AbortController();
  const { signal } = controller;
  const wasPaused = userPaused.value;
  const wasRequested = requestedFilm;
  signal.addEventListener('abort', () => {
    userPaused.value = wasPaused;
    requestedFilm = wasRequested && motionAvailable.value;
    if (!disposed) syncMotionPreference();
  }, { once: true });
  previewController = controller;
  previewing.value = true;
  userPaused.value = false;
  requestedFilm = true;
  try {
    await syncMotionPreference();
    await nextTick();
    if (disposed || signal.aborted || !motionAllowed.value || props.entering) return;
    unrefElement(closeButton)?.focus({ preventScroll: true });
    const played = await playArrival(signal);
    // Dissolve back to the same lake before restoring the live camera.
    if (played && !signal.aborted && motionAllowed.value && !document.hidden && lakePoster.value?.naturalWidth) {
      const fade = lakePoster.value.animate([{ opacity: 0, zIndex: 4 }, { opacity: 1, zIndex: 4 }],
        { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
      signal.addEventListener('abort', () => fade.cancel(), { once: true });
      await fade.finished.catch(() => {});
    }
  } finally {
    if (previewController === controller && !disposed) closePreview();
  }
}

watch(isNewYear, enabled => {
  if (enabled) return;
  closePreview();
  showController?.abort();
  celebration.value = '';
});

function startAccess() {
  if (!props.entering && !previewing.value && !disposed) emit('enter', playArrival);
}

function entryReady() {
  window.clearTimeout(splashTimer);
  window.dispatchEvent(new Event('tsukuyomi:entry-ready'));
}

function beginOpening() {
  bootDismissed.value = true;
  tryPlayAccessVideo();
}

onMounted(() => {
  orientation.addEventListener?.('change', syncEndingOrientation);
  reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  connection = navigator.connection;
  reducedMotionQuery.addEventListener('change', syncMotionPreference);
  connection?.addEventListener?.('change', syncMotionPreference);
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('pageshow', restoreEntry);
  window.addEventListener('tsukuyomi:boot-dismissed', beginOpening, { once: true });
  syncMotionPreference();
  // The poster may be slow or unavailable; optional media never blocks entry.
  splashTimer = window.setTimeout(entryReady, 1200);
});

onBeforeUnmount(() => {
  disposed = true;
  showController?.abort();
  previewController?.abort();
  finishNightfall?.();
  playVersion++;
  window.clearTimeout(splashTimer);
  window.dispatchEvent(new Event('tsukuyomi:entry-ready'));
  orientation.removeEventListener?.('change', syncEndingOrientation);
  reducedMotionQuery?.removeEventListener('change', syncMotionPreference);
  connection?.removeEventListener?.('change', syncMotionPreference);
  document.removeEventListener('visibilitychange', syncVisibility);
  window.removeEventListener('pageshow', restoreEntry);
  window.removeEventListener('tsukuyomi:boot-dismissed', beginOpening);
  const video = videoEl.value;
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
});
</script>

<template>
  <main data-ui-layout="scene" class="page center-page access-page"
    :class="{ 'video-ready': videoState.ready, 'uses-live-shrine': liveEntering || (celebration && !nightfall), 'frame-only': clear }"
    :data-nightfall="celebration || nightfall || undefined" :data-light="night ? 'night' : 'sunset'" :aria-busy="entering">
    <div class="access-media" aria-hidden="true">
      <picture>
        <source media="(aspect-ratio > 16/9)" :srcset="night ? wideMoon : widePoster">
        <source media="(min-aspect-ratio: 68/65)" :srcset="night ? desktopMoon : desktopPoster">
        <source media="(min-aspect-ratio: 2/3)" :srcset="night ? tabletMoon : tabletPoster">
        <img ref="lakePoster" class="access-poster" :src="night ? mobileMoon : mobilePoster" alt="" fetchpriority="high" decoding="async"
          data-image-bloom="off" @load="entryReady" @error="entryReady">
      </picture>
      <AccessShrine v-if="bootDismissed && showMotion" ref="shrine" :holding="standbyEnded && !nightfall"
        :paused="userPaused || menu" :night="night" @available="liveFailed = !$event" />
      <video v-if="showMotion && !standbyEnded" ref="videoEl" class="access-video" :class="{ 'is-paused': userPaused }" :src="accessVideoSrc"
        :autoplay="bootDismissed && !userPaused" muted playsinline webkit-playsinline disablepictureinpicture disableremoteplayback
        controlslist="nodownload noplaybackrate noremoteplayback" x-webkit-airplay="deny" tabindex="-1"
        preload="auto" aria-hidden="true" @loadeddata="markVideoReady" @playing="markVideoReady" @seeked="markVideoReady"
        @canplay="tryPlayAccessVideo" @ended="stopOpening"
        @error="markVideoFailed" @webkitbeginfullscreen="preventVideoFullscreen"></video>
      <video v-if="showMotion" ref="nightfallEl" class="access-nightfall" :src="accessNightfallSrc"
        preload="none" muted playsinline webkit-playsinline disablepictureinpicture disableremoteplayback
        tabindex="-1" @webkitbeginfullscreen="nightfallEl?.webkitExitFullscreen?.(); finishNightfall?.()"></video>
      <div v-if="celebration" ref="fireworkLayer" class="new-year-film" :class="{ 'still-lake': !nightfall }">
        <picture v-if="stillLake && !night">
          <source media="(aspect-ratio > 16/9)" :srcset="wideMoon">
          <source media="(min-aspect-ratio: 68/65)" :srcset="desktopMoon">
          <source media="(min-aspect-ratio: 2/3)" :srcset="tabletMoon">
          <img :src="mobileMoon" alt="" data-image-bloom="off">
        </picture>
        <canvas></canvas>
        <span class="new-year-wish">{{ controls.wish }}</span>
      </div>
      <div class="access-overlay"></div>
    </div>
    <div class="access-content" :inert="!!nightfall || !!celebration || clear">
      <header class="access-brand">
        <img :src="brandLogo" alt="" data-image-bloom="off" width="44" height="44">
        <h1 class="access-title"><span class="site-wordmark">{{ t.title }}</span></h1>
      </header>
      <div class="access-actions" data-ui-tone="inverse">
        <NewYearGreeting v-if="isNewYear && !entryFailed" />
        <TsButton variant="primary" size="lg" class="access-enter" :disabled="entering"
          :aria-busy="entering" @pointerenter="emit('warm')" @focus="emit('warm')" @click="startAccess">
          <span v-if="entering" class="access-enter-spinner" aria-hidden="true"></span>
          <TsIcon v-else class="access-enter-moon" name="moon" :size="19" />
          <span>{{ entering ? t.accessOpening : entryFailed ? t.accessReload : t.accessEnter }}</span>
          <TsIcon name="arrowRight" :size="20" :stroke-width="1.7" />
        </TsButton>
        <p v-if="entryFailed" class="access-entry-error" role="alert">{{ t.accessRetry }}</p>
      </div>
      <footer class="access-beian"><BeianLink /></footer>
    </div>
    <button v-if="!clear && !previewing && !entering" ref="explore" type="button" data-ui-part="navigation"
      class="fushi-pull access-explore" :aria-label="controls.explore" :aria-expanded="menu" aria-haspopup="dialog"
      @click="menu = true"><FushiGuide /></button>
    <div v-if="!clear" class="access-controls" data-ui-tone="inverse">
      <TsButton v-if="previewing" ref="closeButton" class="access-stop-preview" @click="closePreview">
        {{ controls.close }} <TsIcon name="x" :size="16" />
      </TsButton>
      <TsButton v-if="!entryFailed" v-show="entering" class="access-skip" :busy="skipping" :title="t.accessSkip" :aria-label="t.accessSkip"
        @click="emit('skip')">
        <span>{{ t.accessSkip }}</span>
        <TsIcon name="skipForward" :size="16" />
      </TsButton>
    </div>
    <div v-if="!entering && !previewing" class="access-tools" data-ui-tone="inverse">
      <TsButton v-if="clear" ref="restoreButton" :title="controls.reset" :aria-label="controls.reset"
        @click="toggleFrame(false)"><TsIcon name="minimize" :size="18" /></TsButton>
      <template v-else>
        <TsButton v-if="isNewYear && motionAvailable && standbyEnded" ref="previewButton" class="access-fireworks"
          :title="controls.preview" :aria-label="controls.preview" @click="previewOpening">
          <TsIcon name="sparkles" :size="17" /><span>{{ controls.fireworks }}</span>
        </TsButton>
        <TsButton v-if="!standbyEnded" class="access-stop-opening" :title="controls.stop" :aria-label="controls.stop"
          @click="stopOpening"><TsIcon name="x" :size="18" /></TsButton>
        <TsToggle v-else v-model:pressed="night" class="access-night" :title="night ? controls.day : controls.night"
          :aria-label="night ? controls.day : controls.night">
          <TsIcon :name="night ? 'sun' : 'moonStar'" :size="18" />
        </TsToggle>
        <TsToggle v-if="motionAvailable && (!liveFailed || !standbyEnded || !motionAllowed)" class="access-motion-control"
          :aria-label="isMotionPaused ? t.accessPlay : t.accessPause" :title="isMotionPaused ? t.accessPlay : t.accessPause"
          :pressed="isMotionPaused" @update:pressed="setMotionPaused">
          <TsIcon :name="isMotionPaused ? 'play' : 'pause'" :size="18" />
        </TsToggle>
        <TsButton ref="frameButton" class="access-frame" :title="controls.clear" :aria-label="controls.clear"
          @click="toggleFrame(true)"><TsIcon name="maximize" :size="18" /></TsButton>
      </template>
    </div>
    <MobileSheet v-if="menu" open class="access-sheet" :title="controls.explore" :close-label="controls.close"
      :return-focus="explore" @close="menu = false">
      <nav class="access-nav" :aria-label="t.navigation">
        <TsButtonLink v-for="item in links" :key="item.path" variant="ghost" :to="item.path" data-menu-item
          :class="{ 'access-room': item.path === '/room' }" @click="menu = false">
          <TsIcon :name="item.icon" :size="18" :stroke-width="1.75" />{{ item.label }}
        </TsButtonLink>
      </nav>
      <TsButton v-if="motionAvailable && standbyEnded" class="access-replay" data-menu-item @click="replay">
        <TsIcon name="play" :size="16" />{{ controls.play }}
      </TsButton>
      <TsButton v-if="!entryFailed" class="access-direct" data-menu-item @click="menu = false; emit('skip')">
        <TsIcon name="skipForward" :size="16" />{{ controls.direct }}
      </TsButton>
      <p class="access-copyright">{{ t.accessCopyright }}</p>
    </MobileSheet>
    <span class="access-entry-status" :class="{ 'is-waiting': (celebration || nightfall) === 'finished' && entering }"
      role="status" aria-live="polite">{{ entering ? t.accessOpening : '' }}</span>
  </main>
</template>
