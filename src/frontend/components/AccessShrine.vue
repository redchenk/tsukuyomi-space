<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useEventListener, usePointerSwipe, useResizeObserver } from '@vueuse/core';
import { nightfallDuration } from '../services/shrine/camera.js';

const props = defineProps({ holding: Boolean, paused: Boolean, night: Boolean });
const emit = defineEmits(['available', 'hold-painted']);
const canvas = ref(null);
const shot = ref('preparing');
const lifetime = new AbortController();
let scene, frame = 0, last = null, held = 0, travel = 0, ambient = 0;
let quality = 1, slowFrames = 0, resolveEntry;

const focus = { x: 0, y: 0 };
const aim = { x: 0, y: 0 };
let dusk = Number(props.night);
let lastRipple = 0;
let dragged = false;
const clamp = value => Math.max(-1.65, Math.min(1.65, value));
const active = () => scene && props.holding && !props.paused && shot.value === 'hold';
function surfacePoint(event) {
  const box = canvas.value.getBoundingClientRect();
  return { x: (event.clientX - box.left) / box.width * 2 - 1, y: 1 - (event.clientY - box.top) / box.height * 2 };
}
function glance(event) {
  if (!active()) return;
  const point = surfacePoint(event);
  aim.x = event.pointerType === 'mouse' ? point.x * .66 : 0;
  aim.y = event.pointerType === 'mouse' ? -point.y * .79 : 0;
}
const { distanceX, distanceY } = usePointerSwipe(canvas, {
  threshold: 5,
  onSwipeStart() { dragged = false; lastRipple = performance.now(); },
  onSwipe(event) {
    if (!active() || !event.isPrimary) return;
    dragged = true;
    const point = surfacePoint(event);
    aim.x = clamp(-distanceX.value * 3.4 / canvas.value.clientWidth);
    aim.y = clamp(-distanceY.value * 3.4 / canvas.value.clientHeight);
    if (performance.now() - lastRipple > 245) {
      scene.touch(point.x, point.y, .46);
      lastRipple = performance.now();
    }
  },
  onSwipeEnd: glance
});
useEventListener(canvas, 'pointermove', event => {
  if (event.pointerType === 'mouse' && !event.buttons) glance(event);
});
useEventListener(canvas, 'pointerleave', () => { aim.x = aim.y = 0; });
useEventListener(canvas, 'click', event => {
  if (dragged || !active()) return;
  const point = surfacePoint(event);
  scene.touch(point.x, point.y);
});

function stopClock() {
  cancelAnimationFrame(frame);
  frame = 0;
  last = null;
}
function settle(completed) {
  resolveEntry?.(completed);
  resolveEntry = null;
}
function loseScene() {
  stopClock();
  shot.value = 'unavailable';
  settle(false);
  lifetime.abort();
  scene = null;
  emit('available', false);
}
function paint() {
  try { scene.draw(held, travel, ambient, quality, focus, dusk ** 2 * (3 - 2 * dusk)); }
  catch (_) { loseScene(); }
}
function tick(now) {
  frame = 0;
  if (document.hidden || !scene) return;
  const dt = last === null ? 0 : Math.max(0, now - last) / 1000;
  // Render the gentle idle at 30 fps. Let the outgoing dolly use the display clock.
  const moving = Math.abs(aim.x - focus.x) + Math.abs(aim.y - focus.y) > .008 || dusk !== Number(props.night);
  if (shot.value === 'hold' && last !== null && dt < (moving ? .015 : .031)) {
    frame = requestAnimationFrame(tick);
    return;
  }
  last = now;
  slowFrames = dt > .058 ? slowFrames + 1 : 0;
  if (slowFrames >= 6 && quality > .65) {
    quality = Math.max(.65, quality * .84);
    slowFrames = 0;
  }
  const capped = Math.min(.09, dt);
  ambient += capped;
  if (shot.value === 'hold') {
    held += capped;
    const ease = 1 - Math.exp(-capped * 4.8);
    focus.x += (aim.x - focus.x) * ease;
    focus.y += (aim.y - focus.y) * ease;
    dusk = Math.max(0, Math.min(1, dusk + (props.night ? 1 : -1) * capped));
  }
  if (shot.value === 'entering') travel = Math.min(nightfallDuration, travel + dt);
  paint();
  if (!scene) return;
  if (shot.value === 'entering' && travel >= nightfallDuration) {
    shot.value = 'arrived';
    settle(true);
  }
  frame = requestAnimationFrame(tick);
}
function sync() {
  if (!scene) return;
  if (shot.value === 'ready' && props.holding && !document.hidden) {
    dusk = Number(props.night);
    paint();
    if (!scene) return;
    shot.value = 'hold';
    emit('hold-painted');
  }
  if (document.hidden || shot.value === 'ready' || (shot.value === 'hold' && (props.paused || !props.holding))) {
    if (props.paused && !document.hidden && dusk !== Number(props.night)) {
      dusk = Number(props.night);
      paint();
    }
    stopClock();
    if (document.hidden && shot.value === 'entering') settle(false);
    return;
  }
  if (!frame) frame = requestAnimationFrame(tick);
}

function enter(signal) {
  if (!scene || signal.aborted || document.hidden) return null;
  const finished = new Promise(resolve => { resolveEntry = resolve; });
  // Keep the last presented pose and clock. The following frame continues the
  // glance at its current velocity while the dolly accelerates away.
  shot.value = 'entering';
  travel = 0;
  last = performance.now();
  signal.addEventListener('abort', () => {
    settle(false);
    if (!scene) return;
    stopClock();
    travel = 0;
    ambient = held;
    shot.value = props.holding ? 'hold' : 'ready';
    paint();
    sync();
  }, { once: true });
  sync();
  return finished;
}
defineExpose({ enter });

watch(() => [props.holding, props.paused, props.night], sync, { flush: 'post' });
useResizeObserver(canvas, () => {
  if (scene && !frame && !document.hidden) paint();
});
onMounted(async () => {
  const surface = canvas.value;
  surface.addEventListener('webglcontextlost', loseScene, { signal: lifetime.signal });
  document.addEventListener('visibilitychange', sync, { signal: lifetime.signal });
  try {
    // Keep the native films and poster when WebGL would severely slow the UI.
    // Test on the actual surface before fetching Three or any scene textures.
    const context = surface.getContext('webgl2', {
      alpha: false, antialias: false, depth: true, failIfMajorPerformanceCaveat: true
    });
    if (!context) return loseScene();
    const { createShrineRenderer } = await import('../services/shrine/renderer.js');
    if (lifetime.signal.aborted) return;
    scene = await createShrineRenderer(surface, lifetime.signal, context);
    if (lifetime.signal.aborted) return;
    shot.value = 'ready';
    emit('available', true);
    sync();
  } catch (_) {
    if (!lifetime.signal.aborted) loseScene();
  }
});
onBeforeUnmount(() => {
  stopClock();
  settle(false);
  lifetime.abort();
  scene = null;
});
</script>

<template>
  <canvas ref="canvas" class="access-shrine" :data-shot="shot" aria-hidden="true"></canvas>
</template>
