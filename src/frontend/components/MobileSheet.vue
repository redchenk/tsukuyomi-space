<script setup>
import TsButton from './TsButton.vue';
import { FocusScope } from 'reka-ui';
import { dismissMenu } from '../runtime/menuMotion';
import { ref, watch } from 'vue';
import { unrefElement, usePointerSwipe, usePreferredReducedMotion } from '@vueuse/core';
import { useModalDialog } from '../composables/useModalDialog';
import TsIcon from './TsIcon.vue';

const props = defineProps({ open: Boolean, title: { type: String, required: true }, closeLabel: { type: String, default: '关闭 / Close' }, returnFocus: Object });
const emit = defineEmits(['close']);
const dialog = useModalDialog(() => props.open, { returnFocus: () => unrefElement(props.returnFocus) });
const handle = ref(null);
const reducedMotion = usePreferredReducedMotion();
let closing = false;
watch(() => props.open, () => {
  closing = false;
  if (dialog.value) dialog.value.style.transform = '';
});
function close() {
  if (closing || !props.open) return;
  closing = true;
  dismissMenu(dialog.value, () => { if (closing) emit('close'); });
}
function backdrop(event) {
  if (event.target !== dialog.value) return;
  const r = dialog.value.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
}
let startedAt;
const { distanceY } = usePointerSwipe(handle, {
  threshold: 6,
  onSwipeStart(event) { startedAt = event.timeStamp; },
  onSwipe() {
    if (closing || !props.open) return;
    const delta = -distanceY.value;
    const offset = dialog.value.dataset.menuOrigin === 'header' ? delta : Math.max(0, delta);
    dialog.value.style.transform = `translateY(${offset}px)`;
  },
  onSwipeEnd(event) {
    if (closing || !props.open) return;
    const distance = dialog.value.dataset.menuOrigin === 'header' ? Math.abs(distanceY.value) : Math.max(0, -distanceY.value);
    const speed = distance / Math.max(1, event.timeStamp - startedAt);
    if (event.type !== 'pointercancel' && (distance > 100 || distance > 24 && speed > .6)) return close();
    if (reducedMotion.value !== 'reduce') {
      dialog.value.animate([{ transform: dialog.value.style.transform }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
    }
    dialog.value.style.transform = '';
  }
});
</script>

<template>
  <FocusScope as-child loop :present="open" @mount-auto-focus.prevent @unmount-auto-focus.prevent>
    <dialog ref="dialog" class="ts-sheet" data-menu-surface :aria-label="title" @cancel.prevent="close" @click="backdrop">
      <div ref="handle" class="sheet-handle" aria-hidden="true"><span></span></div>
      <header class="ts-sheet-head"><h2><slot name="title">{{ title }}</slot></h2><TsButton variant="icon" tabindex="0" class="icon-button" type="button" data-modal-close :aria-label="closeLabel" @click="close"><TsIcon name="x" :size="22" /></TsButton></header>
      <div class="ts-sheet-body"><slot /></div>
    </dialog>
  </FocusScope>
</template>
