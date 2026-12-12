<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { defineAsyncComponent, nextTick, ref, watch } from 'vue';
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

watch([() => props.shareId, () => props.continueInRoom, retry], async ([id, continuing], _, onCleanup) => {
  // RoomPage owns the conversation and its scene once the visitor opts in.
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
  <main v-if="!continueInRoom" ref="reader" class="ui-page share-reader ui-stack" data-ui-layout="content">
    <h1 class="ui-page-title" dir="auto">{{ share?.title || $ui('与八千代的公开对话') }}</h1>
    <article v-if="share" class="ui-stack">
      <section>
        <h2 dir="auto">{{ share.author || $ui('访客') }}</h2>
        <p dir="auto">{{ share.userMessage }}</p>
      </section>
      <section>
        <h2>{{ $ui('八千代') }}</h2>
        <p dir="auto">{{ share.assistantMessage }}</p>
      </section>
      <div class="ui-actions">
        <TsButtonLink variant="primary" :to="{ name: 'roomShared', params: { shareId }, query: { continue: '1' } }">{{ $ui('在房间继续对话') }}</TsButtonLink>
        <TsButtonLink variant="secondary" to="/hub">{{ $ui('返回大厅') }}</TsButtonLink>
      </div>
    </article>
    <section v-else-if="failed" class="ui-panel ui-stack" role="alert">
      <p>{{ $ui('暂时无法查看这段分享') }}</p>
      <div class="ui-actions">
        <TsButton variant="primary" type="button" @click="retry++">{{ $ui('重试') }}</TsButton>
        <TsButtonLink variant="secondary" to="/room">{{ $ui('进入八千代房间') }}</TsButtonLink>
      </div>
    </section>
    <LoadingSkeleton v-else variant="list" :count="2" label="正在读取分享" />
  </main>
  <RoomPage v-else v-bind="$attrs" :share-id="shareId" />
</template>
