<script setup>
import { ref } from 'vue';
import { useMouseInElement, useElementVisibility } from '@vueuse/core';
import { PopoverRoot, PopoverContent, PopoverTrigger } from 'reka-ui';
import TsIcon from '../TsIcon.vue';

defineProps({ compact: Boolean });
const face = ref(null);
const open = ref(false);
const { elementX, elementY } = useMouseInElement(face);
const look = (position, center) => Math.tanh((position - center) / 120) * 4;
const visible = useElementVisibility(face);
function openMusic() {
  open.value = false;
  window.dispatchEvent(new CustomEvent('tsukuyomi:music-open'));
}
</script>

<template>
  <div class="about-island">
    <RouterLink v-if="compact" to="#cover" class="about-exit" aria-label="返回手机画册"><TsIcon name="x" :size="18" /></RouterLink>
    <PopoverRoot v-model:open="open">
      <PopoverTrigger as-child>
        <button ref="face" type="button" class="about-eyes" data-ui-part="navigation" aria-label="地图指南">
          <span v-if="visible" :style="{ translate: look(elementX, compact ? 55 : 88) + 'px ' + look(elementY, 20) + 'px' }"><i></i><b></b><i></i></span>
        </button>
      </PopoverTrigger>
      <PopoverContent class="about-shortcuts" :side-offset="5" @click="open = false">
        <RouterLink to="#puzzle"><TsIcon name="grid" />拼图</RouterLink>
        <RouterLink to="#album"><TsIcon name="image" />月读四季</RouterLink>
        <RouterLink to="#map"><TsIcon name="compass" />地图指南</RouterLink>
        <RouterLink to="#journey"><TsIcon name="book" />四季行记</RouterLink>
        <RouterLink to="#guide"><TsIcon name="info" />关于月读</RouterLink>
        <button data-ui-part="navigation" type="button" @click="openMusic"><TsIcon name="music" />站内音乐</button>
      </PopoverContent>
    </PopoverRoot>
  </div>
</template>
