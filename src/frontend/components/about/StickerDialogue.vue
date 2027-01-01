<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import { uiText } from '../../i18n/runtime';
import mascot from '../../../../assets/pets/yachiyo/idle.webp';
import press from '../../assets/about/doll-press.mp3';
import release from '../../assets/about/doll-loosen.mp3';

const props = defineProps({ alpha: Number, greeting: Boolean });
const lines = computed(() => [
  uiText('欢迎来到月读空间。今天的月色刚刚好。'),
  uiText('看见水面上的花瓣了吗？下一幅画里藏着烟花。'),
  uiText('点一下顶部的 Fushi，可以找到月读的地图。'),
  uiText('今天想去赏樱，还是看一场初雪？'),
  uiText('再往下走，两把折扇后面还有风景。'),
  uiText('想听点音乐的话，试试左下角的小唱片。')
]);
const index = ref(-1);
const sticker = ref(null);
const pressed = ref(false);
const effects = new Map();
function sound(src) {
  if (!effects.has(src)) effects.set(src, new Audio(src));
  const audio = effects.get(src);
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
function letGo() {
  if (!pressed.value) return;
  pressed.value = false;
  sound(release);
  sticker.value.animate([[1.07, .9], [1.16, .8], [.92, 1.08], [1.06, .94], [.98, 1.02], [1, 1]]
    .map(([x, y], i) => ({ offset: [0, .18, .42, .62, .82, 1][i], transform: 'scale(' + x + ',' + y + ')' })),
    { duration: 560, easing: 'cubic-bezier(.36,.9,.32,1)' });
}
watch(() => props.greeting, greeting => { index.value = greeting ? 0 : -1; });
watch(() => props.alpha, alpha => { if (!alpha) index.value = -1; });
useEventListener(window, ['pointerup', 'pointercancel', 'blur'], letGo);
onBeforeUnmount(() => effects.forEach(audio => audio.pause()));
</script>

<template>
  <aside class="home-hero__dialogue" :data-scene-visible="alpha > 0">
    <div class="home-hero__dialogue-anchor" :style="{ opacity: alpha, visibility: alpha > 0 ? 'visible' : 'hidden' }">
      <p :key="index" aria-live="polite" class="home-hero__dialogue-bubble" :data-open="index >= 0">{{ lines[index] }}</p>
      <figure ref="sticker" class="home-hero__sticker" :data-pressed="pressed">
        <img :src="mascot" class="home-hero__sticker-image" alt="" width="1254" height="1254">
      </figure>
      <button type="button" class="home-hero__dialogue-trigger" data-ui-part="media" aria-label="下一句" title="下一句"
        @pointerdown.left="pressed = true; sound(press)" @click="index = (index + 1) % lines.length"></button>
    </div>
  </aside>
</template>
