<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useEventListener, useResizeObserver } from '@vueuse/core';
import { uiText } from '../i18n/runtime';
import { readPreference, writePreference } from '../services/preferences.mjs';
import ArcadeLake from './ArcadeLake.vue';
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';
import TsToggle from './TsToggle.vue';

defineProps({ title: String });
const storageKey = 'tsukuyomi.practice.best';
const best = ref(Math.max(0, Math.min(1200, Number(readPreference(storageKey)) || 0)));
const slow = ref(false);
const phase = ref('ready');
const streak = ref(0);
const score = ref(0);
const number = ref(0);
const feedback = ref('');
const running = computed(() => phase.value === 'running');
const track = ref(null);
const orb = ref(null);
const startControl = ref(null);
let width = 0;
let frame = 0;
let elapsed = 0;
let started = 0;
useResizeObserver(track, entries => { width = entries[0].contentRect.width; });

function position(now) {
  return 1 - (elapsed + now - started) / (slow.value ? 2100 : 1450);
}
function advance(tapped, now) {
  if (!running.value) return;
  const delta = position(now) - .265;
  const distance = Math.abs(delta);
  const points = !tapped || distance > .1 ? 0 : distance < .047 ? 100 : 60;
  feedback.value = points === 100 ? uiText('正中') + '  +100'
    : points ? uiText('接住了') + '  +60' : tapped && delta > 0 ? uiText('早了一点') : uiText('错过了');
  score.value += points;
  streak.value = points ? streak.value + 1 : 0;
  elapsed = 0;
  started = now;
  if (++number.value < 12) return;
  phase.value = 'finished';
  stop();
  if (score.value > best.value) {
    best.value = score.value;
    writePreference(storageKey, String(best.value));
  }
  nextTick(focusStart);
}
function stop() {
  cancelAnimationFrame(frame);
  frame = 0;
  orb.value?.style.removeProperty('transform');
}
function draw() {
  if (!running.value) return;
  const now = performance.now();
  if (position(now) < .165) advance(false, now);
  if (!running.value) return;
  if (orb.value) orb.value.style.transform = 'translate3d(' + (position(now) * width) + 'px,0,0)';
  frame = requestAnimationFrame(draw);
}
function begin() {
  if (running.value) return;
  if (phase.value !== 'paused') {
    elapsed = 0;
    score.value = streak.value = number.value = 0;
    feedback.value = '';
  }
  phase.value = 'running';
  width = track.value.clientWidth;
  started = performance.now();
  nextTick(() => track.value?.focus({ preventScroll: true }));
  draw();
}
function focusStart() {
  startControl.value?.querySelector('[data-ui="primary"]')?.focus({ preventScroll: true });
}
function pause() {
  if (!running.value) return;
  elapsed += performance.now() - started;
  phase.value = 'paused';
  stop();
  if (!document.hidden) nextTick(focusStart);
}
function press(event) {
  if (event.isPrimary && event.button === 0) {
    event.preventDefault();
    advance(true, performance.now());
  }
}
function virtualClick(event) {
  if (event.detail === 0) advance(true, performance.now());
}
function keyboard(event) {
  if (!running.value || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
  if (event.key === 'Escape') { pause(); return; }
  if (event.code !== 'Space' || (event.target !== track.value && event.target !== document.body)) return;
  event.preventDefault();
  if (!event.repeat) advance(true, performance.now());
}

useEventListener('keydown', keyboard);
useEventListener('blur', pause);
useEventListener(document, 'visibilitychange', () => { if (document.hidden) pause(); });
onBeforeUnmount(stop);
</script>

<template>
  <section class="run-stage" :aria-label="title">
    <ArcadeLake />
    <div class="run-line">
      <RouterLink to="/game"><TsIcon name="arrowLeft" :size="17" />游戏中心</RouterLink>
      <div>
        <span>最高分　{{ best }}</span>
        <TsButton v-if="running" variant="ghost" size="sm" @click="pause"><TsIcon name="pause" :size="15" />暂停</TsButton>
      </div>
    </div>
    <div v-if="running" class="run-score">
      <p>{{ number + 1 }} / 12　·　{{ $ui('连击') }} {{ streak }}</p>
      <strong>{{ score }}</strong>
      <span role="status">{{ feedback }}</span>
    </div>
    <div v-else class="run-intro">
      <small>{{ $ui('月光轨迹') }}　/　{{ $ui('静音练习') }}</small>
      <h1>{{ phase === 'ready' ? title : phase === 'paused' ? $ui('已暂停') : score + ' ' + $ui('分') }}</h1>
      <p v-if="phase === 'finished'">本轮完成 · 12 道月光</p>
      <p v-else>光点进入圆环时，轻触轨道或按空格。</p>
      <div ref="startControl">
        <TsToggle v-if="phase !== 'paused'" v-model:pressed="slow" :aria-label="$ui('慢速模式')">
          <TsIcon name="clock" :size="16" />{{ slow ? $ui('慢速') : $ui('标准速度') }}
        </TsToggle>
        <TsButton variant="primary" @click="begin"><TsIcon name="play" :size="17" />
          {{ phase === 'ready' ? $ui('开始练习') : phase === 'paused' ? $ui('继续练习') : $ui('再来一次') }}
        </TsButton>
      </div>
      <RouterLink class="run-full" to="/game/kaguya-run?play=1">进入完整版<TsIcon name="arrowUpRight" :size="15" /></RouterLink>
    </div>
    <button type="button" data-ui-part="canvas" class="arc-track" ref="track" :aria-label="$ui('轻触轨道接住光点')"
      :disabled="!running" @pointerdown="press" @click="virtualClick">
      <span class="track-hole" /><span class="track-orb" ref="orb" />
    </button>
  </section>
</template>
