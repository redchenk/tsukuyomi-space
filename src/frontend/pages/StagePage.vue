<script setup>
import { uiText } from '../i18n/runtime';
import { useStoryActions } from '../composables/useStoryActions';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsSectionLabel from '../components/TsSectionLabel.vue';
import StoryRow from '../components/StoryRow.vue';
import StoryPeek from '../components/StoryPeek.vue';
import wikiCover from '../assets/navigation/wiki-study.webp?banner';
import { useDebounceFn } from '@vueuse/core';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import { MobileSheet } from '../components/lazyOverlays';
import { useCompactLayout } from '../composables/useCompactLayout';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { loadStageArticles, STAGE_PAGE_SIZE } from '../services/stageArticles';
import { useArticleCategories } from '../composables/useArticleCategories';
import { useUserLevels } from '../composables/useUserLevels';
import { createArticleDiscoveryTracker } from '../services/articleDiscovery.mjs';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import TsIcon from '../components/TsIcon.vue';
const props = defineProps({ lang: { type: String, default: 'zh' }, t: Object, user: Object });
const route = useRoute(), router = useRouter();
const compactLayout = useCompactLayout();
const sortOpen = ref(false), sortTrigger = ref(null);
watch(compactLayout, () => { sortOpen.value = false; });
const sortOptions = computed(() => [{ value: 'latest', label: tr('最新发布', 'Latest', '新着順') }, { value: 'featured', label: tr('编辑精选', 'Featured', '編集部のおすすめ') }, { value: 'daily', label: tr('每日推荐', 'Daily picks', '今日のおすすめ') }]);
const { hydrateUserLevels, userLevel } = useUserLevels();
const tr = (zh, en, ja = zh) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const { categories } = useArticleCategories({ enabled: computed(() => route.name === 'stage') });
const articles = ref([]), loading = ref(true), loadingMore = ref(false), error = ref(''), search = ref('');
const page = ref(1), total = ref(0), totalPages = ref(1);
const category = computed(() => String(route.query.category || ''));
const order = computed(() => ['daily', 'featured'].includes(route.query.sort) ? route.query.sort : 'latest');
const querySearch = computed(() => String(route.query.q || ''));
const hasFilters = computed(() => Boolean(category.value || querySearch.value.trim()));
let revision = 0, snapshot = '', loadedAt = 0, active = true, loadedQuery = '';
const queryKey = () => JSON.stringify([category.value, order.value, querySearch.value, route.query.page || 1, props.lang]);
const stageGrid = ref(null);
const discoveryTracker = createArticleDiscoveryTracker();
const discoveryContext = () => ({ page: page.value, limit: STAGE_PAGE_SIZE, category: category.value, search: querySearch.value, sort: order.value, snapshot });
async function trackVisibleArticles() {
  await nextTick();
  if (active && !error.value) void discoveryTracker.start(stageGrid.value, discoveryContext());
}
const actions = useStoryActions(() => articles.value, () => props.user?.id);
const peek = ref(null);
const recommendations = computed(() => [...articles.value]
  .sort((a, b) => Number(Boolean(b.pinned_at)) - Number(Boolean(a.pinned_at))
    || Number(b.featured_score || b.like_count || 0) - Number(a.featured_score || a.like_count || 0))
  .slice(0, 3));
const articlePath = article => `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}?from=${encodeURIComponent(route.fullPath)}`;
function setFilter(key, value) {
  const query = { ...route.query }; delete query.page;
  if (!value || key === 'sort' && value === 'latest') delete query[key]; else query[key] = value;
  router.replace({ path: '/stage', query });
}
function resetFilters() {
  searchLater.cancel();
  router.replace({ path: '/stage', query: { ...route.query, category: undefined, q: undefined, page: undefined } });
}
async function jumpToPage(event) {
  const target = event.currentTarget.elements.page.valueAsNumber;
  if (loading.value || loadingMore.value || !Number.isSafeInteger(target) || target < 1 || target > totalPages.value) return;
  event.currentTarget.reset();
  const currentRoutePage = Math.max(1, Number.parseInt(route.query.page, 10) || 1);
  if (target === currentRoutePage) {
    // "More stories" can append later pages without changing this URL.
    await load();
    if (active && route.name === 'stage') window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  const query = { ...route.query };
  if (target === 1) delete query.page; else query.page = String(target);
  router.push({ path: '/stage', query });
}
async function load(more = false, background = false) {
  if (more && (loadingMore.value || page.value >= totalPages.value)) return;
  const run = ++revision;
  const requestedQuery = queryKey();
  const requestPage = more ? page.value + 1 : Math.max(1, Number.parseInt(route.query.page, 10) || 1);
  if (more) loadingMore.value = true;
  else if (!background) { loading.value = true; loadingMore.value = false; snapshot = ''; }
  error.value = '';
  try {
    const result = await loadStageArticles({ page: requestPage, limit: STAGE_PAGE_SIZE, category: category.value, search: querySearch.value, sort: order.value, snapshot });
    if (run !== revision) return;
    const existing = more ? articles.value : [];
    articles.value = [...new Map([...existing, ...result.articles].map(article => [article.id, article])).values()];
    page.value = result.pagination.page; total.value = result.pagination.total; totalPages.value = result.pagination.totalPages;
    snapshot = result.recommendationSnapshot; loadedAt = Date.now(); loadedQuery = requestedQuery;
    hydrateUserLevels(result.articles.map(article => article.author_id)).catch(() => {});
  } catch (cause) {
    if (run !== revision) return;
    if (more && cause.status === 409) { snapshot = ''; return load(false); }
    if (background) return;
    error.value = cause.message || tr('文章暂时未能加载，请重试。', 'Unable to load stories. Please try again.');
    if (!more) { articles.value = []; total.value = 0; loadedQuery = ''; }
  } finally { if (run === revision) { loading.value = false; loadingMore.value = false; trackVisibleArticles(); } }
}
function submitSearch(event) {
  if (event.isComposing) return;
  searchLater.cancel();
  setFilter('q', search.value.trim());
}
const searchLater = useDebounceFn(value => setFilter('q', value.trim()), 250);
watch(search, value => {
  if (value === querySearch.value) searchLater.cancel();
  else searchLater(value);
});
watch(() => [category.value, order.value, querySearch.value, route.query.page, props.lang], () => {
  if (route.name !== 'stage') return;
  search.value = querySearch.value;
  if (loading.value || loadingMore.value || !loadedAt || loadedQuery !== queryKey()) load();
});
onMounted(() => { search.value = querySearch.value; load(); });
onActivated(() => { active = true; if (loadedAt && Date.now() - loadedAt > 30000) load(false, true); else if (loadedAt) trackVisibleArticles(); });
onDeactivated(() => { active = false; peek.value = null; sortOpen.value = false; discoveryTracker.stop(); searchLater.cancel(); });
onBeforeUnmount(() => { active = false; discoveryTracker.destroy(); revision++; searchLater.cancel(); });
useContentTranslationRefresh(() => load());
</script>

<template>
  <main data-ui-layout="content" class="page edition-page stage-page" :aria-busy="loading || loadingMore">
    <header class="section-heading">
      <TsSectionHeading :title="tr('主舞台', 'Stage', 'メインステージ')" prefix="Main" section="Stage" />
      <div class="heading-tools">
        <TsButtonLink to="/editor" variant="primary"><TsIcon name="penLine" :size="16" />{{ uiText('写文章') }}</TsButtonLink>
      </div>
    </header>
    <div class="journal-toolbar">
      <ToggleGroupRoot class="journal-tabs edition-segment" type="single" :aria-label="tr('文章分类', 'Categories', '記事のカテゴリー')"
        :model-value="category" @update:model-value="value => { if (value !== undefined) setFilter('category', value) }">
        <ToggleGroupItem data-ui="choice" value="">{{ tr('全部', 'All', 'すべて') }}</ToggleGroupItem>
        <ToggleGroupItem data-ui="choice" v-for="item in categories" :key="item.id" :value="item.name">{{ item.name }}</ToggleGroupItem>
      </ToggleGroupRoot>
      <div class="journal-tools discovery-tools">
        <div class="journal-search edition-search" :class="{ filled: search }" role="search">
          <TsIcon name="search" :size="16" />
          <input v-model="search" type="search" maxlength="120" enterkeyhint="search"
            @keydown.enter="submitSearch" :aria-label="t.searchPlaceholder" :placeholder="tr('搜索文章', 'Search stories', '記事を検索')">
          <TsButton v-if="search" variant="icon" size="sm" :aria-label="uiText('清空搜索')" @click="search = ''; setFilter('q','')">
            <TsIcon name="x" :size="16" />
          </TsButton>
        </div>
        <TsButton v-if="compactLayout" ref="sortTrigger" class="journal-sort-button" variant="ghost"
          :aria-label="tr('文章排序', 'Sort stories', '記事の並べ替え')" :aria-expanded="sortOpen" @click="sortOpen = true">
          <TsIcon name="listFilter" :size="15" />{{ order === 'latest' ? uiText('默认排序') : sortOptions.find(item => item.value === order)?.label }}
        </TsButton>
        <label v-else class="edition-sort">
          <TsIcon name="listFilter" :size="15" />{{ order === 'latest' ? uiText('默认排序') : sortOptions.find(item => item.value === order)?.label }}
          <select :value="order" :aria-label="tr('文章排序', 'Sort stories', '記事の並べ替え')" @change="setFilter('sort', $event.target.value)">
            <option v-for="item in sortOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
      </div>
    </div>
    <div class="journal-result-line" v-if="hasFilters">
      <div class="journal-result-summary">
        <span>{{ category || tr('所有故事', 'All stories', 'すべての記事') }}</span>
        <span v-if="querySearch" class="journal-keyword">“{{ querySearch }}”</span>
        <TsButton v-if="hasFilters" variant="ghost" size="sm" @click="resetFilters">
          <TsIcon name="x" :size="15" />{{ tr('清除筛选', 'Clear filters', '絞り込みを解除') }}
        </TsButton>
      </div>
      <span role="status" v-if="!loading && articles.length">{{ total }} {{ tr('篇文字', 'stories', '件') }}</span>
    </div>
    <div class="edition-columns stage-columns">
      <section class="journal-feed" :aria-label="tr('文章', 'Stories', '記事')">
    <LoadingSkeleton v-if="loading" variant="stage" :count="STAGE_PAGE_SIZE" :label="t.loading" />
    <div v-else-if="!articles.length && !error" class="ui-empty" role="status">
      <TsIcon :name="hasFilters ? 'search' : 'book'" :size="28" />
      <h2>{{ hasFilters ? tr('没有找到匹配的文章', 'No matching stories', '条件に合う記事がありません') : t.noArticles }}</h2>
      <template v-if="hasFilters || route.query.page">
        <p>{{ tr('试试其他关键词，或回到全部文章。', 'Try another search or browse all stories.', '別のキーワードで検索するか、記事一覧に戻ってください。') }}</p>
        <TsButton @click="resetFilters">{{ tr('浏览全部文章', 'See all stories', 'すべての記事を見る') }}</TsButton>
      </template>
      <TsButtonLink v-else to="/editor">{{ tr('写点什么', 'Write a story', '書いてみる') }}</TsButtonLink>
    </div>
    <div v-else ref="stageGrid" class="journal-list">
      <StoryRow v-for="(article, index) in articles" :key="article.id" :article="article" :actions="actions"
        :to="articlePath(article)" :priority="index === 0" :level="userLevel(article.author_id)" :lang="lang" @preview="peek = $event" />
    </div>
    <div v-if="error" class="journal-error" :class="articles.length ? 'ui-inline-message' : 'ui-empty'" role="alert">
      <TsIcon v-if="!articles.length" name="book" :size="28" />
      <h2 v-if="!articles.length">{{ t.loadFailed }}</h2>
      <p>{{ error }}</p>
      <TsButton @click="load(Boolean(articles.length))"><TsIcon name="refresh" :size="16" />{{ tr('重新加载', 'Try again', '再読み込み') }}</TsButton>
    </div>
    <footer v-if="!loading && articles.length" class="journal-pagination">
      <span>{{ tr('已读到这里', 'You’re here', 'ここまで表示') }} · {{ articles.length }} / {{ total }}</span>
      <nav v-if="totalPages > 1" class="journal-page-navigation" :aria-label="tr('文章分页', 'Story pages', '記事のページ')">
        <span class="journal-page-count">{{ tr('页码', 'Page', 'ページ') }} {{ page }} / {{ totalPages }}</span>
        <form class="journal-page-jump" @submit.prevent="jumpToPage">
          <label for="stage-page-number">{{ tr('跳到', 'Go to', '移動先') }}</label>
          <input id="stage-page-number" name="page" type="number" min="1" :max="totalPages" step="1" required inputmode="numeric" enterkeyhint="go" autocomplete="off" :placeholder="String(page)" :aria-label="tr('跳转页码', 'Page number', 'ページ番号')" :disabled="loadingMore">
          <TsButton variant="secondary" class="ghost-btn" type="submit" :disabled="loadingMore">{{ tr('跳转', 'Go', '移動') }}</TsButton>
        </form>
      </nav>
      <TsButton v-if="page < totalPages && !error" class="ghost-btn" :loading="loadingMore" @click="load(true)">{{ tr('再读一些', 'More stories', 'もっと読む') }}<TsIcon name="arrowDown" :size="17" /></TsButton>
      <p v-else-if="!error">{{ tr('暂时读到这里，新的故事还在路上。', 'That’s all for now. More stories are on their way.', 'ここまでです。次の物語をお楽しみに。') }}</p>
    </footer>
      </section>
      <aside class="journal-sidebar">
        <header class="edition-bar"><TsSectionLabel icon="sparkles">{{ uiText('推荐阅读') }}</TsSectionLabel></header>
        <LoadingSkeleton v-if="loading" variant="list" :count="3" :label="t.loading" />
        <div v-else-if="recommendations.length" class="edition-panel edition-ranking">
          <RouterLink v-for="(item, index) in recommendations" :key="item.id" :to="articlePath(item)">
            <b>0{{ index + 1 }}</b><span>{{ item.title }}</span><TsIcon name="arrowUpRight" :size="15" />
          </RouterLink>
        </div>
        <RouterLink class="edition-invite" to="/wiki">
          <img :src="wikiCover" alt="" loading="lazy" decoding="async" width="500" height="216">
          <div><span>World guide</span><h3>{{ uiText('月读百科') }}</h3></div>
          <TsIcon name="arrowUpRight" :size="18" />
        </RouterLink>
      </aside>
    </div>
    <StoryPeek :story="peek" :to="peek ? articlePath(peek) : ''" @close="peek = null" />
    <MobileSheet v-if="compactLayout" :open="sortOpen" :return-focus="sortTrigger" :title="tr('文章排序', 'Sort stories', '記事の並べ替え')" @close="sortOpen = false">
      <ToggleGroupRoot type="single" class="sheet-options ui-action-list" orientation="vertical" :aria-label="tr('文章排序', 'Sort stories', '記事の並べ替え')"
        :model-value="order" @update:model-value="value => { if (value) setFilter('sort', value); sortOpen = false }">
        <ToggleGroupItem v-for="item in sortOptions" :key="item.value" :value="item.value" data-ui="ghost">
          {{ item.label }}<TsIcon v-if="order === item.value" name="check" :size="20" />
        </ToggleGroupItem>
      </ToggleGroupRoot>
    </MobileSheet>
  </main>
</template>
