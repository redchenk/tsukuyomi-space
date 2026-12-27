<script setup>
import { computed, ref, watch } from 'vue';
import { useDocumentVisibility, useTimeoutFn } from '@vueuse/core';
import { uiText } from '../i18n/runtime';
import { analysisAvailable, analysisItem } from '../composables/useContentAnalysis';
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';

const props = defineProps({ kind: { type: String, required: true }, id: { type: [String, Number], required: true } });
const emit = defineEmits(['classified', 'topic']);
const visible = useDocumentVisibility();
const item = ref(null);
let revision = 0;
const turns = ref(0);
const busy = computed(() => ['pending', 'running'].includes(item.value?.state));
const tags = computed(() => {
  const info = item.value;
  if (!info || info.state !== 'ready') return '';
  const topics = (info.tags || []).map(tag => uiText(tag));
  if (!topics.length && info.automatic && info.current === info.suggestion) {
    const gallery = { illustration: uiText('插画'), scene: uiText('场景'), still: uiText('剧照') };
    topics.push(props.kind === 'gallery' ? gallery[info.current] : uiText(info.current));
  }
  return topics.filter(Boolean).join(' · ');
});
const caption = computed(() => {
  const info = item.value;
  if (!info) return '';
  if (info.state === 'ready') {
    if (info.automatic && info.current === info.suggestion) return info.tentative ? uiText('AI 初判') : uiText('AI 分类');
    return tags.value ? uiText('AI 标签') : '';
  }
  if (!info.automatic) return '';
  if (info.state === 'failed') return uiText('暂未识别分类');
  if (info.state === 'retry' || turns.value >= 10) return uiText('等待自动分类');
  return uiText('正在自动分类');
});

async function refresh() {
  const ticket = revision;
  if (!props.id || visible.value !== 'visible') return;
  if ((!item.value && !await analysisAvailable()) || revision !== ticket) return;
  const next = await analysisItem(props.kind, props.id).catch(() => null);
  if (revision !== ticket) return;
  item.value = next;
  if (next?.current) emit('classified', { id: props.id, ...next });
  if (busy.value && ++turns.value < 10) start();
}
const { start, stop } = useTimeoutFn(refresh, () => turns.value ? Math.min(6000, 1000 + turns.value * 600) : 160, { immediate: false });

watch([() => props.id, () => props.kind, visible], ([id, kind, state], previous, cleanup) => {
  revision++;
  if (id !== previous?.[0] || kind !== previous?.[1]) item.value = null;
  turns.value = 0;
  if (state === 'visible' && id) start();
  cleanup(() => { revision++; stop(); });
}, { immediate: true });
</script>

<template>
  <p v-if="caption" class="classification-line" role="status">
    <TsIcon name="sparkles" :size="14" />
    <span>{{ caption }}</span>
    <span v-if="kind === 'gallery' && tags && item?.tags?.length" class="classification-labels classification-links">
      <TsButton v-for="tag in item.tags" :key="tag" variant="quiet" size="sm"
        :title="uiText('查看同类图片')"
        :aria-label="uiText('查看同类图片') + ' · ' + uiText(tag)"
        @click="emit('topic', tag)">{{ uiText(tag) }}</TsButton>
    </span>
    <span v-else-if="tags" class="classification-labels">{{ tags }}</span>
  </p>
</template>
