<script setup>
import { ref, watch } from 'vue';
import { animate } from 'animejs';
import { isReducedPerformance } from '../utils/performance';

// Animates numeric strings (e.g. "1,234") from the previous value to the new
// one; anything non-numeric ("--", "3天4时") renders as-is.
const props = defineProps({
  value: { type: [String, Number], default: '' },
  duration: { type: Number, default: 900 }
});

const display = ref(String(props.value ?? ''));
let currentNumber = null;

function parseNumeric(value) {
  const raw = String(value ?? '').trim();
  if (!/^[\d,]+$/.test(raw)) return null;
  const parsed = Number(raw.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function reduceMotion() {
  return isReducedPerformance() || (typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function render(value) {
  currentNumber = Math.round(value);
  display.value = currentNumber.toLocaleString('zh-CN');
}

watch(() => props.value, (next, _, onCleanup) => {
  const target = parseNumeric(next);
  if (target === null) {
    currentNumber = null;
    display.value = String(next ?? '');
    return;
  }
  if (reduceMotion() || document.hidden || currentNumber === target) return render(target);

  const counter = { value: currentNumber ?? 0 };
  const tween = animate(counter, {
    value: target,
    duration: Math.max(160, props.duration),
    ease: 'outCubic',
    onUpdate(animation) {
      if (document.hidden || reduceMotion()) {
        animation.cancel();
        render(target);
      } else render(counter.value);
    }
  });
  onCleanup(() => tween.cancel());
}, { immediate: true });
</script>

<template>
  <span>{{ display }}</span>
</template>
