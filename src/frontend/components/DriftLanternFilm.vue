<script setup>
import { onMounted, ref, watch } from 'vue';
import { useEventListener, usePreferredReducedMotion, useRafFn, useTimeoutFn } from '@vueuse/core';
import { FocusScope } from 'reka-ui';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';
import moonCloseup from '../assets/drift/lantern/moon-closeup.webp';
import { useModalDialog } from '../composables/useModalDialog';
import { FILM, lakeCamera } from '../services/driftLanternMotion';
import { createLakeLight } from '../services/driftLanternLight';

const props = defineProps({ shot: { type: Object, required: true } });
const emit = defineEmits(['cover', 'finish']);
// The shelf opened beneath the dialog owns the new scroll position.
const layer = useModalDialog(() => true, { restorePosition: false });
const reduced = usePreferredReducedMotion();
const frames = useRafFn(tick, { immediate: false });
const deadline = useTimeoutFn(finish, FILM.end + 1300, { immediate: false });
const world = ref(null);
const backdrop = ref(null);
const detail = ref(null);
const canvas = ref(null);
const veil = ref(null);
const act = ref('ignite');
const { geometry, src, copy } = props.shot;
const { draw, moon, viewport } = geometry;
const worldStyle = {
  width: draw.width + 'px', height: draw.height + 'px',
  left: draw.x + 'px', top: draw.y + 'px',
  transformOrigin: (moon.x - draw.x) + 'px ' + (moon.y - draw.y) + 'px'
};
const cap = n => Math.max(0, Math.min(1, n));
let paint;
let covered = false;
let done = false;
let startedAt;
let coveredAt;

function switchView() {
  if (covered) return;
  covered = true;
  emit('cover');
}

function finish() {
  if (done) return;
  done = true;
  frames.pause();
  deadline.stop();
  switchView();
  emit('finish');
}

function compose(time) {
  const camera = lakeCamera(time, geometry);
  if (time >= FILM.cover) {
    act.value = 'reveal';
    switchView();
  } else {
    act.value = time < FILM.ignite ? 'ignite' : time < FILM.shore ? 'drift' : time < FILM.zoom ? 'ascend' : 'zoom';
    backdrop.value.style.opacity = camera.reveal;
    paint(time);
  }
  if (act.value === 'zoom') {
    const push = cap((time - FILM.zoom) / 490);
    const lift = 'translate3d(' + (camera.x - moon.x) + 'px,' + (camera.y - moon.y) + 'px,0)';
    // Move the world and the higher-resolution lunar disc around one
    // optical centre. Keep the painting through the dissolve on slow links.
    world.value.style.transform = lift + ' scale(' + Math.min(camera.scale, 3.6) + ')';
    canvas.value.style.opacity = 1 - cap(push * 3);
    if (detail.value.naturalWidth) {
      detail.value.style.transform = 'translate3d(' + camera.x + 'px,' + camera.y + 'px,0) translate(-50%,-50%) scale('
        + (moon.radius * 2 * camera.scale / 1192) + ')';
      detail.value.style.opacity = cap(push * 1.9);
      world.value.style.opacity = 1 - cap((push - .54) / .46);
    }
  }
  veil.value.style.setProperty('--film-glare-edge', (40 + 125 * camera.veil) + '%');
  veil.value.style.opacity = camera.veil;
}

function tick({ timestamp }) {
  if (done) return;
  startedAt ??= timestamp;
  const elapsed = timestamp - startedAt;
  // Guarantee an opaque frame across a slow route commit.
  if (elapsed >= FILM.cover) coveredAt ??= elapsed;
  const time = coveredAt === undefined ? elapsed : FILM.cover + elapsed - coveredAt;
  if (time >= FILM.end) return finish();
  try { compose(time); } catch { finish(); }
}

watch(reduced, value => { if (value === 'reduce') finish(); });
useEventListener(document, 'visibilitychange', () => { if (document.hidden) finish(); });
useEventListener('resize', () => {
  if (Math.abs(innerWidth - viewport.width) > 36 || Math.abs(innerHeight - viewport.height) > 125) finish();
});

onMounted(() => {
  if (reduced.value === 'reduce' || document.hidden) return finish();
  deadline.start();
  try {
    const lean = document.documentElement.dataset.performance === 'reduced';
    const dpr = Math.min(devicePixelRatio || 1, lean ? 1 : 1.5, Math.sqrt(2800000 / (viewport.width * viewport.height)));
    canvas.value.width = Math.round(viewport.width * dpr);
    canvas.value.height = Math.round(viewport.height * dpr);
    const context = canvas.value.getContext('2d');
    if (!context) return finish();
    context.scale(dpr, dpr);
    paint = createLakeLight(context, geometry, lean);
    if (!paint) return finish();
    compose(0);
    frames.resume();
  } catch { finish(); }
});
</script>

<template>
  <Teleport to="body">
    <FocusScope as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="layer" class="drift-film" :data-act="act" :aria-label="copy.film" @cancel.prevent="finish">
        <div ref="backdrop" class="drift-film-backdrop" aria-hidden="true">
          <img ref="world" :src="src" :style="worldStyle" alt="" class="drift-film-world" data-image-bloom="off">
        </div>
        <img ref="detail" class="drift-film-moon-detail" :src="moonCloseup" width="1254" height="1254" alt="" aria-hidden="true" data-image-bloom="off">
        <canvas ref="canvas" class="drift-film-light" aria-hidden="true"></canvas>
        <div ref="veil" class="drift-film-veil" aria-hidden="true"></div>
        <div role="status" aria-live="polite" class="drift-film-status">
          <Transition name="drift-film-caption">
            <p v-if="act === 'drift' || act === 'ascend'" class="drift-film-reply">
              <span><TsIcon name="moon" :size="15" />{{ copy.speaker }}</span>{{ copy.reply }}
            </p>
          </Transition>
        </div>
        <div class="drift-film-controls" data-ui-tone="inverse">
          <TsButton data-modal-close variant="secondary" class="drift-film-skip" @click="finish">
            {{ copy.skip }} <TsIcon name="skipForward" :size="16" />
          </TsButton>
        </div>
      </dialog>
    </FocusScope>
  </Teleport>
</template>
