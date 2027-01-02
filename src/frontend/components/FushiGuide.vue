<script setup>
import { computed, ref } from 'vue';
import { useElementBounding, useIdle, useMouse, usePreferredReducedMotion } from '@vueuse/core';
import '../styles/jingyue/fushi.css';
import { useIslandMotion } from '../runtime/islandMotion';

const surface = ref(null);
useIslandMotion(surface);

const face = ref(null);
const { x, y, sourceType } = useMouse({ type: 'client', touch: false });
const { left, top, width, height } = useElementBounding(face, { windowScroll: false });
const motion = usePreferredReducedMotion();
const { idle } = useIdle(60000);
const moods = ['happy', 'wink', 'shy', 'love', 'surprise', 'squint', 'star'];
const mood = ref(-1);
const gaze = computed(() => {
  if (motion.value === 'reduce' || !width.value || !sourceType.value || idle.value) return {};
  const dx = x.value - left.value - width.value / 2;
  const dy = y.value - top.value - height.value / 2;
  return { '--look-x': Math.tanh(dx / 110), '--look-y': Math.tanh(dy / 110) };
});
</script>

<template>
  <span ref="surface" class="island-surface" aria-hidden="true">
    <span class="island-glass"></span>
    <canvas data-ui-part="canvas"></canvas>
  </span>
  <span ref="face" class="fushi-guide" :style="gaze" :data-mood="idle ? 'sleep' : moods[mood]"
    aria-hidden="true" @pointerenter="mood = (mood + 1) % moods.length">
    <span class="fushi-expression"><i></i><b></b><i></i></span>
  </span>
</template>
