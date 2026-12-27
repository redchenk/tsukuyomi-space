<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsIcon from '../components/TsIcon.vue';
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { uiText } from '../i18n/runtime';
import mascot from '../assets/portraits/fushi.webp';
import yachiyo from '../assets/portraits/still-yachiyo.webp';
import { apiFetch, parseResponse } from '../api/client';
import { loadRoomPage } from '../router';
import { focusRouteHeading } from '../utils/routeNavigation';

defineOptions({ inheritAttrs: false });
const props = defineProps({
  shareId: { type: String, required: true },
  continueInRoom: Boolean
});
const RoomPage = defineAsyncComponent(loadRoomPage);
const reader = ref(null);
const share = ref(null);
const failed = ref(false);
const retry = ref(0);
const anonymous = ref(true);
const query = ref('');
const feedback = ref('');
const messages = computed(() => {
  const turn = share.value;
  if (!turn) return [];
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
  return [
    { actor: 'visitor', name: anonymous.value ? uiText('访客') : turn.author || uiText('访客'), text: turn.userMessage, avatar: mascot },
    { actor: 'host', name: uiText('八千代'), text: turn.assistantMessage, avatar: yachiyo }
  ].filter(line => words.every(word => String(line.text).toLowerCase().includes(word)));
});
// Only the two publicly shared strings are exportable, never the original
// conversation, account metadata, location or scene settings.
const excerpt = computed(() => messages.value.map(line => line.name + '\n' + line.text).join('\n\n'));
watch([query, anonymous], () => { feedback.value = ''; });
async function copyExcerpt() {
  const selected = excerpt.value;
  if (!selected) return;
  try {
    await navigator.clipboard.writeText(selected);
    if (excerpt.value === selected) feedback.value = uiText('已复制');
  } catch {
    if (excerpt.value === selected) feedback.value = uiText('无法自动复制，请手动选择正文或下载文本。');
  }
}
function saveExcerpt() {
  if (!excerpt.value) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([excerpt.value], { type: 'text/plain;charset=utf-8' }));
  link.download = uiText('月读对话') + '.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

watch([() => props.shareId, () => props.continueInRoom, retry], async ([id, continuing], _, onCleanup) => {
  // RoomPage owns the conversation and its scene once the visitor opts in.
  anonymous.value = true;
  query.value = feedback.value = '';
  if (continuing) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    controller.abort();
    clearTimeout(timeout);
  });
  share.value = null;
  failed.value = false;
  try {
    const response = await apiFetch('/api/room/shares/' + encodeURIComponent(id), { cache: 'no-store', signal: controller.signal });
    const result = await parseResponse(response);
    if (!response.ok || !result.success || !result.data) throw new Error();
    if (!disposed) share.value = result.data;
  } catch {
    if (!disposed) failed.value = true;
  } finally {
    clearTimeout(timeout);
  }
  if (retry.value) {
    await nextTick();
    if (!disposed && document.activeElement === document.body) focusRouteHeading(reader.value);
  }
}, { immediate: true });
</script>

<template>
  <main v-if="!continueInRoom" ref="reader" class="page edition-page share-reader" data-ui-layout="content">
    <nav class="transcript-nav">
      <RouterLink to="/room"><TsIcon name="arrowLeft" :size="16" />返回房间</RouterLink>
      <RouterLink to="/room/settings?section=diary"><TsIcon name="book" :size="16" />日记与存档</RouterLink>
    </nav>
    <article class="transcript-sheet">
      <h1 dir="auto">{{ share?.title || $ui('与八千代的公开对话') }}</h1>
      <template v-if="share">
        <div class="transcript-options">
          <span role="status">{{ $ui('对话分享') }} · {{ messages.length }} / 2 {{ $ui('条消息') }}</span>
          <label><input v-model="anonymous" type="checkbox">隐藏署名</label>
        </div>
        <div class="transcript-filter" role="search">
          <TsIcon name="search" :size="17" />
          <input v-model="query" type="search" maxlength="120" autocomplete="off" :aria-label="$ui('筛选消息')" :placeholder="$ui('筛选消息')" @keydown.esc="query = ''">
        </div>
        <div v-if="messages.length" class="transcript-lines">
          <section v-for="line in messages" :key="line.actor">
            <img :src="line.avatar" width="42" height="42" decoding="async" alt="">
            <div><h2 dir="auto">{{ line.name }}</h2><p dir="auto">{{ line.text }}</p></div>
          </section>
        </div>
        <div v-else class="transcript-empty" role="status">
          <span>没有匹配的消息</span><TsButton variant="ghost" @click="query = ''">清空筛选</TsButton>
        </div>
        <div v-if="messages.length" class="transcript-export ui-actions">
          <TsButton @click="copyExcerpt"><TsIcon name="copy" :size="16" />复制所选内容</TsButton>
          <TsButton variant="primary" @click="saveExcerpt"><TsIcon name="download" :size="16" />下载文本</TsButton>
        </div>
        <p v-if="feedback" class="transcript-feedback" role="status">{{ feedback }}</p>
        <div class="transcript-warning"><TsIcon name="shield" :size="16" /><p>隐藏署名只影响本页显示和导出的文字，不会修改原分享。复制或下载前请检查正文中的个人信息。</p></div>
        <div class="ui-actions transcript-continue">
          <TsButtonLink to="/hub">{{ $ui('返回大厅') }}</TsButtonLink>
          <TsButtonLink variant="primary" :to="{ name: 'roomShared', params: { shareId }, query: { continue: '1' } }">{{ $ui('在房间继续对话') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        </div>
      </template>
      <section v-else-if="failed" class="transcript-error" role="alert">
        <p>{{ $ui('暂时无法查看这段分享') }}</p>
        <div class="ui-actions">
          <TsButton variant="primary" @click="retry++">{{ $ui('重试') }}</TsButton>
          <TsButtonLink to="/room">{{ $ui('进入八千代房间') }}</TsButtonLink>
        </div>
      </section>
      <LoadingSkeleton v-else variant="list" :count="2" label="正在读取分享" />
    </article>
  </main>
  <RoomPage v-else v-bind="$attrs" :share-id="shareId" />
</template>
