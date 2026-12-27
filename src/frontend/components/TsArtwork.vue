<script setup>
import { computed, ref, watch } from 'vue';
import { artworkSources } from '../utils/imagePreview.mjs';
import { useVisibleOnce } from '../composables/useVisibleOnce';
import { limitedConnection } from '../composables/useWarmImage';

const props = defineProps({
  source: { type: [Object, String], required: true },
  alt: { type: String, default: '' },
  sizes: { type: String, required: true },
  fallback: { type: String, default: '' },
  priority: Boolean,
  large: Boolean,
  paused: Boolean,
  width: { type: Number, default: 640 },
  height: { type: Number, default: 400 }
});
const emit = defineEmits(['ready', 'failed']);
const photo = ref(null);
const near = useVisibleOnce(photo, limitedConnection() ? 0 : 240);
const active = computed(() => !props.paused && (props.priority || near.value));
const sources = computed(() => artworkSources(props.source, props.large));
const attempt = ref(0);
const ready = ref(false);
const error = ref(false);
const urls = computed(() => [...new Set([sources.value.src, ...sources.value.fallbacks, props.fallback].filter(Boolean))]);
watch([() => sources.value.src, () => props.paused], () => {
  attempt.value = 0;
  ready.value = error.value = false;
});

function recover() {
  if (!active.value) return;
  if (attempt.value + 1 < urls.value.length) attempt.value++;
  else { error.value = true; emit('failed'); }
}
</script>

<template>
  <img ref="photo" :width="width" :height="height" :alt="alt" :class="{ 'artwork-ready': ready }"
    :loading="priority ? 'eager' : 'lazy'" :fetchpriority="priority ? 'high' : 'auto'" decoding="async"
    :sizes="sizes" :srcset="active && !attempt ? sources.srcset : undefined" :src="active ? urls[attempt] : undefined"
    :hidden="error" data-image-bloom @error="recover" @load="ready = true; emit('ready', $event)">
</template>
