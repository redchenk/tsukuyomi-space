<script setup>
import { computed } from 'vue';

const props = defineProps({
  variant: { type: String, default: 'list' },
  count: { type: Number, default: 3 },
  label: { type: String, default: '正在加载内容' },
  delay: { type: Number, default: 200 }
});

const itemCount = computed(() => Math.min(12, Math.max(1, Math.trunc(props.count || 1))));
const lineCount = computed(() => props.variant === 'article' || props.variant === 'editor' ? 6 : 2);
const showsMedia = computed(() => ['article', 'cards', 'editor', 'gallery', 'pixel', 'profile', 'stage'].includes(props.variant));
</script>

<template>
  <div class="ts-skeleton" :style="{ '--skeleton-delay': `${Math.max(0, delay)}ms` }" :data-skeleton-variant="variant">
    <div v-for="index in itemCount" :key="index" class="ts-skeleton-item" aria-hidden="true">
      <span v-if="showsMedia || (variant === 'hub' && index === 1)" class="ts-skeleton-block ts-skeleton-media"></span>
      <div v-if="variant === 'hub' && index === 2" class="ts-skeleton-stories">
        <span class="ts-skeleton-block ts-skeleton-kicker"></span>
        <div v-for="row in 4" :key="row" class="ts-skeleton-body">
          <span class="ts-skeleton-block ts-skeleton-kicker"></span>
          <span class="ts-skeleton-block ts-skeleton-title"></span>
          <span class="ts-skeleton-block ts-skeleton-line short"></span>
        </div>
      </div>
      <div v-else class="ts-skeleton-body">
        <span class="ts-skeleton-block ts-skeleton-kicker"></span>
        <span class="ts-skeleton-block ts-skeleton-title"></span>
        <span
          v-for="line in lineCount"
          :key="line"
          class="ts-skeleton-block ts-skeleton-line"
          :class="{ short: line === lineCount }"
        ></span>
        <div class="ts-skeleton-actions">
          <span class="ts-skeleton-block"></span>
          <span class="ts-skeleton-block"></span>
        </div>
      </div>
    </div>
    <span class="ts-visually-hidden" aria-live="polite" aria-atomic="true">{{ $ui(label) }}</span>
  </div>
</template>
