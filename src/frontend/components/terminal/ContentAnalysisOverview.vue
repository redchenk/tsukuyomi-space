<script setup>
import { computed, ref, watch, onScopeDispose } from 'vue';
import { useDocumentVisibility, useTimeoutFn } from '@vueuse/core';
import { uiText } from '../../i18n/runtime';
import TsIcon from '../TsIcon.vue';
import TsButton from '../TsButton.vue';

const props = defineProps({ request: { type: Function, required: true } });
const visibility = useDocumentVisibility();
const overview = ref(null);
const busy = ref(false);
const failed = ref(false);
const retrying = ref(false);
const note = ref('');
const labels = computed(() => ({
  article: uiText('文章'), gallery: uiText('画廊'), inline: uiText('正文与封面'),
  message: uiText('广场与文章评论'), discussion: uiText('图片评论'), reference: uiText('百科与指南'),
  link: uiText('友链'), pixel: uiText('像素画'), chat: uiText('公开聊天')
}));
const counts = computed(() => (overview.value?.groups || []).reduce((sum, row) => ({
  total: sum.total + row.total, ready: sum.ready + row.ready, retry: sum.retry + row.retry,
  failed: sum.failed + row.failed, visual: sum.visual + row.visual
}), { total: 0, ready: 0, retry: 0, failed: 0, visual: 0 }));
const state = computed(() => !overview.value?.online ? uiText('等待服务恢复') : overview.value.paused
  ? uiText('资源繁忙，稍后继续') : counts.value.ready < counts.value.total - counts.value.failed
    ? uiText('分析中') : counts.value.failed ? uiText('有待重试的内容') : uiText('已同步'));

let disposed = false;
onScopeDispose(() => { disposed = true; stop(); });
async function refresh() {
  if (disposed || busy.value || visibility.value !== 'visible') return;
  busy.value = true;
  try {
    overview.value = await props.request('/content-analysis/overview');
    failed.value = false;
  } catch { failed.value = true; }
  finally {
    busy.value = false;
    if (!disposed && overview.value?.enabled && visibility.value === 'visible') start();
  }
}
const { start, stop } = useTimeoutFn(refresh, () => counts.value.ready + counts.value.failed < counts.value.total ? 12000 : 45000, { immediate: false });
watch(visibility, value => value === 'visible' ? refresh() : stop(), { immediate: true });
async function retry() {
  if (busy.value || retrying.value || !counts.value.failed) return;
  retrying.value = true;
  try {
    const { count } = await props.request('/content-analysis/retry', { method: 'POST', body: '{}' });
    note.value = uiText('已重新加入队列 {0} 项', [count]);
    await refresh();
  } catch { note.value = uiText('暂时无法重试，请稍后再试'); }
  finally { retrying.value = false; }
}
</script>

<template>
  <section v-if="overview?.enabled || failed" class="console-sheet console-analysis" :aria-label="uiText('公开内容分析')">
    <div class="analysis-heading">
      <h2><TsIcon name="sparkles" :size="19" /> {{ uiText('公开内容分析') }}</h2>
      <span v-if="!failed" :class="{ delayed: !overview.online || overview.paused }">{{ state }}</span>
      <TsButton variant="ghost" size="sm" :disabled="busy || retrying" @click="refresh">{{ uiText('刷新') }}</TsButton>
    </div>
    <p v-if="failed" role="alert" class="console-value">{{ uiText('暂时无法读取分类进度') }}</p>
    <template v-else-if="counts.total">
      <div class="analysis-tally">
        <strong>{{ counts.ready.toLocaleString() }} / {{ counts.total.toLocaleString() }}</strong>
        <span>{{ uiText('已分析') }}</span>
        <span>{{ uiText('已读图 {0} 张', [counts.visual.toLocaleString()]) }}</span>
        <span v-if="counts.retry">{{ uiText('等待重试 {0} 项', [counts.retry]) }}</span>
      </div>
      <progress :max="counts.total" :value="counts.ready" :aria-label="uiText('分析进度')" />
      <dl class="analysis-sources">
        <div v-for="row in overview.groups" :key="row.kind">
          <dt>{{ labels[row.kind] }}</dt>
          <dd>{{ row.ready.toLocaleString() }} / {{ row.total.toLocaleString() }}</dd>
        </div>
      </dl>
      <div v-if="overview?.topics?.length" class="analysis-topics">
        <span>{{ uiText('常见主题') }}</span>
        <span v-for="topic in overview.topics" :key="topic.name">{{ uiText(topic.name) }} <b>{{ topic.total.toLocaleString() }}</b></span>
      </div>
      <p class="analysis-policy">{{ uiText('仅分析已公开内容。作者手选的分类优先。') }}</p>
      <TsButton v-if="counts.failed" variant="secondary" :disabled="retrying || busy || !overview.online" @click="retry">
        {{ uiText('重试失败项（{0}）', [Math.min(counts.failed, 100)]) }}
      </TsButton>
      <span v-if="note" role="status" class="console-value">{{ note }}</span>
    </template>
    <p v-else class="console-no-records">{{ uiText('暂无待分析的公开内容') }}</p>
  </section>
</template>
