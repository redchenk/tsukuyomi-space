<script setup>
import { computed, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { createReusableTemplate } from '@vueuse/core';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { uiText } from '../i18n/runtime';
import { articlePath } from '../utils/articlePath.mjs';
import { loadStageArticles } from '../services/stageArticles';
import { useStoryActions } from '../composables/useStoryActions';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import LoadingSkeleton from '../components/LoadingSkeleton.vue';
import StoryTile from '../components/StoryTile.vue';
import StoryPeek from '../components/StoryPeek.vue';
import GalleryPage from './GalleryPage.vue';

const props = defineProps({ user: Object, lang: { type: String, default: 'zh' } });
const emit = defineEmits(['go']);
const selection = ref('mix');
const categories = computed(() => [['mix', uiText('全部')], ['stories', uiText('文章')], ['art', uiText('画作')]]);
const stories = shallowRef([]);
const peek = shallowRef(null);
const loading = ref(true), failed = ref(false);
const actions = useStoryActions(() => stories.value, () => props.user?.id);
const [DefineStories, Stories] = createReusableTemplate();
// The reference pairs the first picture with two stories, then alternates.
// If there are fewer pictures this week, keep the remaining articles in order.
const positions = [0, 0, 1, 2, 4];
function following(index, total) {
  return stories.value.filter((_, n) => Math.min(positions[n], total - 1) === index);
}
let revision = 0;
async function load(force = false) {
  const request = ++revision;
  loading.value = true;
  failed.value = false;
  try {
    const result = await loadStageArticles({ sort: 'featured', limit: positions.length }, { force });
    if (request === revision) stories.value = result.articles.slice(0, positions.length);
  } catch {
    if (request === revision) failed.value = true;
  } finally {
    if (request === revision) loading.value = false;
  }
}
onMounted(() => load());
watch(() => props.lang, () => { peek.value = null; load(); });
onDeactivated(() => { peek.value = null; });
</script>

<template>
  <main class="page edition-page picks-page" data-ui-layout="content">
    <header class="section-heading">
      <TsSectionHeading :title="uiText('月下精选')" prefix="Curated" section="Spotlight" />
    </header>
    <ToggleGroupRoot type="single" class="edition-segment picks-filter" :aria-label="uiText('月下精选')"
      :model-value="selection" @update:model-value="key => { if (key) selection = key }">
      <ToggleGroupItem v-for="[key, label] in categories" :key="key" :value="key" data-ui="choice">{{ label }}</ToggleGroupItem>
    </ToggleGroupRoot>
    <DefineStories v-slot="{ list }">
      <StoryTile v-for="article in list" :key="article.id" :article="article" :actions="actions" :to="articlePath(article)" @preview="peek = $event" />
    </DefineStories>
    <div v-if="selection !== 'art' && failed" class="ui-empty" role="alert">
      <p>文章暂时没能加载</p>
      <TsButton @click="load(true)">重新加载</TsButton>
    </div>
    <template v-if="selection === 'stories'">
      <LoadingSkeleton v-if="loading" class="artwork-grid" variant="gallery" :count="positions.length" :label="uiText('正在读取文章…')" />
      <div v-else-if="stories.length" class="artwork-grid"><Stories :list="stories" /></div>
      <div v-else-if="!failed" class="ui-empty" role="status"><p>暂无精选文章</p><TsButtonLink to="/stage">阅读更多文章</TsButtonLink></div>
    </template>
    <GalleryPage v-show="selection !== 'stories'" spotlight :spotlight-limit="7" :user="user" :lang="lang" @go="emit('go', $event)">
      <template v-if="selection === 'mix'" #after-artwork="{ index, total }">
        <Stories :list="following(index, total)" />
      </template>
      <template #unavailable>
        <div v-if="selection === 'mix' && stories.length" class="artwork-grid"><Stories :list="stories" /></div>
      </template>
      <template #fallback>
        <LoadingSkeleton v-if="selection === 'mix' && loading" class="artwork-grid" variant="gallery" :count="positions.length" :label="uiText('正在读取文章…')" />
        <div v-else-if="selection === 'mix' && stories.length" class="artwork-grid"><Stories :list="stories" /></div>
        <div v-else class="ui-empty" role="status"><p>暂无精选画作</p><TsButtonLink to="/gallery">浏览画廊</TsButtonLink></div>
      </template>
    </GalleryPage>
    <StoryPeek :story="peek" :to="articlePath(peek)" @close="peek = null" />
  </main>
</template>
