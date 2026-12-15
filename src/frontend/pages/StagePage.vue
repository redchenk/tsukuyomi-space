<script setup>
import { imagePreview, recoverImage } from '../utils/imagePreview.mjs';
import { useDebounceFn } from '@vueuse/core';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsPageHeader from '../components/TsPageHeader.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import { MobileSheet } from '../components/lazyOverlays';
import { useCompactLayout } from '../composables/useCompactLayout';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { loadStageArticles, STAGE_PAGE_SIZE } from '../services/stageArticles';
import { useArticleCategories } from '../composables/useArticleCategories';
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { useUserLevels } from '../composables/useUserLevels';
import { formatDateMinute } from '../utils/time';
import { createArticleDiscoveryTracker } from '../services/articleDiscovery.mjs';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import { readingTimeLabel } from '../utils/reading';
import { nameInitial } from '../utils/userName.mjs';
import TsIcon from '../components/TsIcon.vue';
const props = defineProps({ lang: { type: String, default: 'zh' }, t: Object });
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
const author = article => article.author_nickname || article.author_username || article.author || tr('月下旅人', 'Moonlit traveler', '月下の旅人');
const publishedAt = article => article?.published_at || article?.created_at || article?.publish_date;
const date = article => formatDateMinute(publishedAt(article), props.lang === 'en' ? 'en-US' : props.lang === 'ja' ? 'ja-JP' : 'zh-CN');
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
onDeactivated(() => { active = false; sortOpen.value = false; discoveryTracker.stop(); searchLater.cancel(); });
onBeforeUnmount(() => { active = false; discoveryTracker.destroy(); revision++; searchLater.cancel(); });
useContentTranslationRefresh(() => load());
</script>

<template>
  <main data-ui-layout="content" class="page stage-page" :aria-busy="loading || loadingMore">
    <TsPageHeader class="stage-heading" :title="tr('主舞台', 'The journal', 'メインステージ')"
      :description="tr('读故事、译文与创作手记。', 'Stories, translations and notes from creators.', '物語、翻訳、創作ノートを読む。')">
      <template #actions><TsButtonLink to="/editor" variant="primary"><TsIcon name="penLine" :size="17" />{{ tr('写点什么', 'Write a story', '書いてみる') }}</TsButtonLink></template>
    </TsPageHeader>
    <div class="journal-toolbar">
      <ToggleGroupRoot class="journal-tabs ui-section-tabs" type="single" :aria-label="tr('文章分类', 'Categories', '記事のカテゴリー')"
        :model-value="category" @update:model-value="value => { if (value !== undefined) setFilter('category', value) }">
        <ToggleGroupItem data-ui-part="navigation" value="">{{ tr('全部', 'All', 'すべて') }}</ToggleGroupItem>
        <ToggleGroupItem data-ui-part="navigation" v-for="item in categories" :key="item.id" :value="item.name">{{ item.name }}</ToggleGroupItem>
      </ToggleGroupRoot>
      <div class="journal-tools ui-actions">
        <label class="journal-search shelf-field">
          <TsIcon name="search" :size="17" />
          <input v-model="search" type="search" maxlength="120" enterkeyhint="search" @keydown.enter="submitSearch" :aria-label="t.searchPlaceholder" :placeholder="tr('搜索', 'Search', '検索')">
        </label>
        <TsButton v-if="compactLayout" ref="sortTrigger" class="journal-sort-button"
          :aria-label="tr('文章排序', 'Sort stories', '記事の並べ替え')" :aria-expanded="sortOpen" @click="sortOpen = true">
          <TsIcon name="list" :size="18" />{{ sortOptions.find(item => item.value === order)?.label }}<TsIcon name="chevronDown" :size="16" />
        </TsButton>
        <select v-else :value="order" :aria-label="tr('文章排序', 'Sort stories', '記事の並べ替え')" @change="setFilter('sort', $event.target.value)">
          <option v-for="item in sortOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </div>
    </div>
    <div class="journal-result-line">
      <div class="journal-result-summary">
        <span>{{ category || tr('所有故事', 'All stories', 'すべての記事') }}</span>
        <span v-if="querySearch" class="journal-keyword">“{{ querySearch }}”</span>
        <TsButton v-if="hasFilters" variant="ghost" size="sm" @click="resetFilters">
          <TsIcon name="x" :size="15" />{{ tr('清除筛选', 'Clear filters', '絞り込みを解除') }}
        </TsButton>
      </div>
      <span role="status" v-if="!loading && articles.length">{{ total }} {{ tr('篇文字', 'stories', '件') }}</span>
    </div>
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
      <article v-for="(article, index) in articles" :key="article.id" :data-article-id="article.id" class="journal-row">
        <div class="journal-copy">
          <div class="journal-meta">
            <span>{{ article.category }}</span>
            <span v-if="article.pinned_at" class="journal-pinned">
              <TsIcon name="sparkles" :size="13" />{{ tr('精选', 'Featured', 'おすすめ') }}
            </span>
            <span>{{ readingTimeLabel(article, lang) }}</span>
          </div>
          <RouterLink :to="articlePath(article)" class="journal-title">
            <h2>{{ article.title }}</h2>
          </RouterLink>
          <p v-if="article.excerpt" class="journal-excerpt">{{ article.excerpt }}</p>
          <div class="journal-byline">
            <RouterLink v-if="article.author_username" :to="`/users/${encodeURIComponent(article.author_username)}`" class="journal-author">
              <span class="journal-avatar">
                <img v-if="article.author_avatar" :src="article.author_avatar" alt="" loading="lazy">
                <span v-else>{{ nameInitial(author(article)) }}</span>
              </span>
              {{ author(article) }}
            </RouterLink>
            <span v-else>{{ author(article) }}</span>
            <UserLevelBadge v-if="article.author_id" :level="userLevel(article.author_id)" :lang="lang" compact :show-title="false" />
            <time :datetime="publishedAt(article)">{{ date(article) }}</time>
            <span class="journal-engagement">
              <TsIcon name="eye" :size="15" /><span class="sr-only">{{ tr('阅读', 'Views', '閲覧') }}</span>{{ article.view_count || 0 }}
              <TsIcon name="heart" :size="15" /><span class="sr-only">{{ tr('点赞', 'Likes', 'いいね') }}</span>{{ article.like_count || 0 }}
            </span>
          </div>
        </div>
        <RouterLink v-if="article.cover_image" class="journal-cover" :to="articlePath(article)" tabindex="-1" aria-hidden="true">
          <img :key="article.cover_image" :src="imagePreview(article.cover_image, index === 0 ? 960 : 320)"
            alt="" :loading="index === 0 ? 'eager' : 'lazy'" decoding="async" width="400" height="260"
            @error="recoverImage($event, article.cover_image)">
          <TsIcon name="book" :size="24" />
        </RouterLink>
      </article>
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
