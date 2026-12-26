<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useEventListener, usePreferredReducedMotion, useTimeoutFn } from '@vueuse/core';
import { FocusScope } from 'reka-ui';
import { useModalDialog } from '../../../composables/useModalDialog';
import { interfaceLanguage } from '../../../i18n/runtime';
import { animateCircleReveal } from '../../../utils/circleReveal';
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';

const emit = defineEmits(['close']);
const props = defineProps({ trigger: { type: Object, required: true } });
const modal = useModalDialog(() => true, { returnFocus: () => props.trigger });
const intro = shallowRef(null);
const failed = ref(false);
const motion = usePreferredReducedMotion();
let disposed = false;
let film;
let glare;
let reveal;
const deadline = useTimeoutFn(() => {
  if (film) emit('close');
  else failed.value = true;
}, 9000);
const close = () => emit('close');
watch(motion, close);
useEventListener(document, 'visibilitychange', () => { if (document.hidden) close(); });

onMounted(async () => {
  try {
    const still = motion.value === 'reduce';
    const [scene, timeline] = await Promise.all([
      import('../../MoonlightEntry.vue'),
      still ? null : import('../../../utils/moonlightEntryMotion')
    ]);
    if (disposed || failed.value) return;
    intro.value = scene.default;
    if (still) { deadline.stop(); return; }
    await nextTick();
    if (disposed || failed.value) return;
    await timeline.decodeMoonlightEntry(modal.value);
    if (disposed || failed.value) return;
    deadline.start();
    film = timeline.playMoonlightEntry(modal.value);
    await film.finished;
    if (disposed) return;
    const origin = film.origin();
    glare = film.reveal(origin);
    reveal = animateCircleReveal(modal.value, origin);
    await reveal.finished;
    if (!disposed) close();
  } catch {
    if (!disposed) failed.value = true;
  }
});
onBeforeUnmount(() => {
  disposed = true;
  reveal?.cancel();
  glare?.revert();
  film?.dispose();
});
</script>

<template>
  <Teleport to="body">
    <FocusScope as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="modal" class="room-entry-splash settings-intro-preview" aria-label="预览房间开场" @cancel.prevent="close">
        <div class="moonlight-entry" data-ui-tone="inverse">
          <p v-if="failed" role="alert">开场暂时无法加载，请稍后重试。</p>
          <component v-else-if="intro" :is="intro" :lang="interfaceLanguage" :title="$ui('私人居所')" />
          <p v-else role="status">正在准备开场…</p>
          <TsButton variant="secondary" class="moon-entry-skip" @click="close">
            关闭预览<TsIcon name="x" :size="16" />
          </TsButton>
        </div>
      </dialog>
    </FocusScope>
  </Teleport>
</template>
