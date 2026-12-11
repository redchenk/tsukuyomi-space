<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';

const tokens = [
  ['paper', '页面底色'], ['surface', '卡片底色'], ['soft', '次级底色'],
  ['ink', '标题与正文'], ['read-secondary', '可阅读的说明'], ['muted', '控件辅助色'],
  ['line', '条目分隔线'], ['line-strong', '控件边界'], ['accent', '主操作底色'],
  ['on-accent', '主操作文字'], ['accent-ink', '链接与选中'], ['danger', '错误与删除'], ['success', '完成与成功']
];
const list = ref(null);
const colors = ref({});
let observer;
onMounted(() => {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) return;
  function refresh() {
    const values = {};
    for (const swatch of list.value.querySelectorAll('[data-swatch]')) {
      context.fillStyle = getComputedStyle(swatch).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const rgb = context.getImageData(0, 0, 1, 1).data.slice(0, 3);
      values[swatch.dataset.swatch] = '#' + Array.from(rgb, channel => channel.toString(16).padStart(2,'0')).join('').toUpperCase();
    }
    colors.value = values;
  }
  refresh();
  observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-season','data-theme'] });
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <ul ref="list" class="spec-swatch-list" aria-label="当前主题颜色">
    <li v-for="[token, role] in tokens" :key="token"><span :data-swatch="token" :style="{ backgroundColor: 'var(--' + token + ')' }"></span><strong>{{ role }}</strong><code>--{{ token }}</code><small>{{ colors[token] }}</small></li>
  </ul>
</template>
