<script setup>
import { computed, ref, watch, watchPostEffect } from 'vue';
import { useMutationObserver, useResizeObserver } from '@vueuse/core';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { uiText } from '../../i18n/runtime';
import TsIcon from '../TsIcon.vue';

const props = defineProps({
  stats: { type: Object, required: true }, period: { type: Number, required: true },
  superAdmin: Boolean
});
defineEmits(['open']);
const cards = computed(() => [
  { key: 'todayViews', label: uiText('今日访客'), icon: 'activity', panel: 'analytics' },
  { key: 'users', label: uiText('用户总数'), icon: 'users', panel: 'users' },
  { key: 'articles', label: uiText('文章总数'), icon: 'fileText', panel: 'articles' },
  { key: 'pendingMessages', label: uiText('待审留言'), icon: 'message', panel: 'messages' }
]);
const work = computed(() => [
  { title: uiText('留言审核'), url: '/admin?tab=messages', count: props.stats.pendingMessages },
  { title: uiText('图片评论'), url: '/admin?tab=galleryComments', count: props.stats.pendingGalleryComments },
  { title: uiText('星海来信'), url: '/admin?tab=drift' },
  ...(props.superAdmin ? [
    { title: uiText('注销申请'), url: '/admin/account-deletions' },
    { title: uiText('测试申请'), url: '/admin/play-testing' }
  ] : [])
]);

const metric = ref('visits');
const plot = ref(null);
const days = computed(() => (props.stats.daily || []).slice(-props.period));
const series = computed(() => days.value.map(row => row[metric.value]));
const active = ref(0);
watch(days, rows => { active.value = Math.max(0, rows.length - 1); }, { immediate: true });
const observed = computed(() => series.value.some(n => Number.isFinite(n)));
const title = computed(() => metric.value === 'visits' ? uiText('每日访客') : uiText('新增账号'));
const label = computed(() => days.value[active.value]?.day + ' · ' + title.value);
const value = computed(() => series.value[active.value]?.toLocaleString() ?? uiText('暂无记录'));
const ticks = computed(() => days.value.map((d,i) => ({ key: d.day, text: d.day.slice(5).replace('-', '/'), i }))
  .filter(({ i }) => props.period === 7 || i === series.value.length - 1 || i % 5 === 0 && i < series.value.length - 3));
function point(event) {
  if (event.pointerType !== 'mouse') return;
  const rect = event.currentTarget.getBoundingClientRect();
  const t = (event.clientX - rect.left - 8) / Math.max(1, rect.width - 16);
  active.value = Math.round(Math.max(0, Math.min(1, t)) * (series.value.length - 1));
}

// Draw a real gap wherever the source lacks a date. A line across a gap
// would look like observed traffic, especially on a lightly visited site.
function draw() {
  const el = plot.value;
  const data = series.value;
  if (!el || !observed.value) return;
  const width = el.clientWidth, height = el.clientHeight;
  const ctx = el.getContext('2d');
  if (!ctx || width < 24 || height < 24) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  el.width = Math.round(width * ratio);
  el.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
  const style = getComputedStyle(el);
  const color = style.color;
  const floor = height - 10;
  const peak = Math.max(1, ...data.filter(Number.isFinite));
  const x = i => 8 + (width - 16) * i / (data.length - 1 || 1);
  const y = n => floor - n / peak * (height - 34);
  ctx.lineWidth = 1;
  ctx.strokeStyle = style.getPropertyValue('--rule');
  ctx.setLineDash([4, 4]);
  for (let j = 0; j < 4; j++) {
    const level = 8 + (floor - 8) * j / 3;
    ctx.beginPath(); ctx.moveTo(8, level); ctx.lineTo(width - 8, level); ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.beginPath(); ctx.moveTo(x(active.value), 8); ctx.lineTo(x(active.value), floor);
  ctx.globalAlpha = .45; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  const gradient = ctx.createLinearGradient(0, 10, 0, floor);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  for (let start = 0; start < data.length; start++) {
    if (!Number.isFinite(data[start])) continue;
    ctx.beginPath(); ctx.moveTo(x(start), y(data[start]));
    let end = start;
    while (Number.isFinite(data[end + 1])) {
      end++;
      ctx.lineTo(x(end), y(data[end]));
    }
    ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineTo(x(end), floor); ctx.lineTo(x(start), floor);
    ctx.fillStyle = gradient; ctx.globalAlpha = .23; ctx.fill(); ctx.globalAlpha = 1;
    for (let i = start; i <= end; i++) {
      const selected = active.value === i;
      if (start !== end && !selected) continue;
      ctx.beginPath(); ctx.arc(x(i), y(data[i]), selected ? 5.5 : 3, 0, 2 * Math.PI);
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = style.getPropertyValue('--card'); ctx.stroke();
      ctx.strokeStyle = color;
    }
    start = end;
  }
}
watchPostEffect(draw);
useResizeObserver(plot, draw);
useMutationObserver(document.documentElement, draw, { attributes: true, attributeFilter: ['data-theme'] });
</script>

<template>
  <div class="console-overview">
    <div class="console-metrics">
      <button v-for="card in cards" :key="card.key" type="button" class="terminal-stat-card console-metric"
        data-ui-part="row" data-ui-shape="card" @click="$emit('open', card.panel)">
        <span><TsIcon :name="card.icon" :size="17" />{{ card.label }}</span>
        <strong>{{ stats[card.key]?.toLocaleString() ?? '—' }}</strong>
      </button>
    </div>
    <div class="console-split">
      <section class="console-sheet console-trend">
        <div class="console-line">
          <h2>访问趋势</h2>
          <ToggleGroupRoot class="edition-segment" type="single" :model-value="metric" :aria-label="$ui('统计指标')"
            @update:model-value="v => { if (v) metric = v }">
            <ToggleGroupItem data-ui="choice" value="visits">每日访客</ToggleGroupItem>
            <ToggleGroupItem data-ui="choice" value="accounts">新增账号</ToggleGroupItem>
          </ToggleGroupRoot>
        </div>
        <template v-if="observed">
          <p class="console-value">{{ label }} <strong>{{ value }}</strong></p>
          <div class="console-chart">
            <canvas ref="plot" aria-hidden="true"></canvas>
            <input :key="series.length" type="range" :aria-label="$ui('查看每日数据')" :aria-valuetext="label + ' ' + value"
              min="0" :max="series.length - 1" v-model.number="active" @pointermove="point">
          </div>
          <div class="console-ticks" aria-hidden="true">
            <span v-for="tick in ticks" :key="tick.key" :style="{ left: tick.i * 100 / (days.length - 1 || 1) + '%' }">{{ tick.text }}</span>
          </div>
        </template>
        <p v-else class="console-no-records" role="status">所选时段暂无记录</p>
      </section>
      <section class="console-sheet console-review">
        <h2>待办事项</h2>
        <RouterLink v-for="item in work" :key="item.url" :to="item.url">
          <span>{{ item.title }}</span><b>{{ item.count }}</b><TsIcon name="chevronRight" :size="15" />
        </RouterLink>
      </section>
    </div>
  </div>
</template>
