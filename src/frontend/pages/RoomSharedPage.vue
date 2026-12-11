<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { apiFetch, parseResponse } from '../api/client';
const RoomPage = defineAsyncComponent(() => Promise.all([import('./RoomPage.vue'), import('../styles/routes/room.css')]).then(([page]) => page.default));

defineOptions({ inheritAttrs: false });
const route = useRoute();
const shareId = computed(() => String(route.params.shareId || ''));
const share = ref(null);
const failed = ref(false);
const retry = ref(0);
watch([shareId, retry], async ([id], _, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  share.value = null;
  failed.value = false;
  try {
    const response = await apiFetch('/api/room/shares/' + encodeURIComponent(id), { cache: 'no-store', signal: controller.signal });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error();
    if (!controller.signal.aborted) share.value = result.data;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });
</script>

<template>
  <main v-if="route.query.continue !== '1'" class="ui-page share-reader" data-ui-layout="content">
    <article v-if="share" class="ui-stack">
      <h1 class="ui-page-title">{{ share.title }}</h1>
      <section v-for="(line, index) in [[share.author || $ui('访客'), share.userMessage], [$ui('八千代'), share.assistantMessage]]" :key="index" class="ui-panel">
        <h2>{{ line[0] }}</h2><p>{{ line[1] }}</p>
      </section>
      <div class="ui-actions"><RouterLink class="primary-btn" :to="{ name:'roomShared', params:{shareId}, query:{continue:'1'} }">在房间继续对话</RouterLink><RouterLink class="ghost-btn" to="/hub">返回大厅</RouterLink></div>
    </article>
    <section v-else-if="failed" class="ui-panel ui-stack"><h1 class="ui-page-title">暂时无法查看这段分享</h1><div class="ui-actions"><button class="ghost-btn" @click="retry++">重试</button><RouterLink class="ghost-btn" to="/room">进入八千代房间</RouterLink></div></section>
    <LoadingSkeleton v-else variant="list" :count="2" label="正在读取分享" />
  </main>
  <RoomPage v-else v-bind="$attrs" :share-id="shareId" />
</template>
