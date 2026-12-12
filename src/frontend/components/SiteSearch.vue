<script setup>
import TsButton from './TsButton.vue';
import { FocusScope, ListboxContent, ListboxFilter, ListboxGroup, ListboxGroupLabel, ListboxItem, ListboxRoot } from 'reka-ui';
import { useDebounceFn } from '@vueuse/core';
import { dismissMenu } from '../runtime/menuMotion';
import { useModalDialog } from '../composables/useModalDialog';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import { computed, onUnmounted, ref, watch } from 'vue';
import galleryArt from '../assets/navigation/search/gallery-yachiyo.webp';
import stageArt from '../assets/navigation/search/star-study.webp';
import plazaArt from '../assets/navigation/search/plaza-gathering.webp';
import wikiArt from '../assets/navigation/search/wiki-study.webp';
import TsIcon from './TsIcon.vue';
import { loadStageArticles } from '../services/stageArticles';
import { filterNavigationItems, navigationCopy } from '../services/siteNavigation';

const props = defineProps({ items: { type: Array, required: true }, lang: { type: String, default: 'zh' } });
const emit = defineEmits(['close', 'go']);
const input = ref(null);
const listbox = ref(null);
const dialog = useModalDialog(() => true, {
  initialFocus: () => input.value,
  origin: () => document.querySelector('.header-search')
});
const query = ref('');
const articles = ref([]);
const loading = ref(false);
const failed = ref(false);
const copy = computed(() => navigationCopy(props.lang));
const normalizedQuery = computed(() => query.value.trim().slice(0, 120));
const matches = computed(() => filterNavigationItems(props.items, normalizedQuery.value));
const covers = { stage: stageArt, gallery: galleryArt, wiki: wikiArt, plaza: plazaArt };
const featured = computed(() => normalizedQuery.value ? [] : Object.keys(covers)
  .map(key => matches.value.find(item => item.key === key)).filter(Boolean));
const indexItems = computed(() => matches.value.filter(item => !featured.value.includes(item)));
const hasOptions = computed(() => matches.value.length > 0 || articles.value.length > 0);
const allArticlesPath = computed(() => `/stage?q=${encodeURIComponent(normalizedQuery.value)}`);
const keyboardHelp = computed(() => props.lang === 'en' ? '↑ ↓ Choose · Enter Open' : props.lang === 'ja' ? '↑ ↓ 選択 · Enter 開く' : '↑ ↓ 选择 · Enter 打开');
let requestRun = 0;
const scheduleSearch = useDebounceFn(searchArticles, 300);

async function searchArticles(force = false) {
  scheduleSearch.cancel();
  const run = ++requestRun;
  const search = normalizedQuery.value;
  articles.value = [];
  failed.value = false;
  loading.value = Boolean(search);
  if (!search) return;
  try {
    const result = await loadStageArticles({ search, limit: 4 }, { force });
    if (run === requestRun) articles.value = result.articles;
  } catch (_) {
    if (run === requestRun) failed.value = true;
  } finally {
    if (run === requestRun) loading.value = false;
  }
}

useContentTranslationRefresh(() => searchArticles());
watch(normalizedQuery, () => {
  ++requestRun;
  scheduleSearch.cancel();
  articles.value = [];
  failed.value = false;
  loading.value = Boolean(normalizedQuery.value);
  if (normalizedQuery.value) scheduleSearch();
});

function retrySearch() {
  // The retry button leaves the DOM while loading. Keep keyboard focus in the search field.
  input.value?.focus({ preventScroll: true });
  return searchArticles(true);
}
function navigate(event, item) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
  if (item.spa !== false) {
    event.preventDefault();
    emit('go', item.path);
  }
  emit('close');
}
function articlePath(article) { return `/articles/${encodeURIComponent(article.id)}${article.slug ? '/' + encodeURIComponent(article.slug) : ''}`; }
// Reka activates the highlighted link on Enter, including IME protection.
// A mobile search key or the submit button may submit with no highlighted row.
function submitSearch(event) {
  const option = listbox.value?.highlightedElement || dialog.value?.querySelector('[role="option"]');
  if (option) option.click();
  else if (normalizedQuery.value) navigate(event, { path: allArticlesPath.value });
}
function closeSearch() { dismissMenu(dialog.value, () => emit('close')); }
function onEscape(event) {
  if (event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  closeSearch();
}
function onBackdrop(event) {
  if (event.target !== dialog.value) return;
  const r = dialog.value.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeSearch();
}
onUnmounted(() => {
  ++requestRun;
  scheduleSearch.cancel();
});
</script>

<template>
  <FocusScope as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
    <dialog data-menu-surface id="site-search" ref="dialog" class="site-search-dialog"
      aria-labelledby="site-search-title" @cancel.prevent="closeSearch" @click="onBackdrop"
      @keydown.esc="onEscape">
      <header data-menu-item class="shelf-search-heading">
        <h2 id="site-search-title">{{ copy.searchTitle }}</h2>
        <span class="shelf-moon" aria-hidden="true"></span>
        <TsButton variant="icon" type="button" class="site-tool-button" :aria-label="copy.close" @click="closeSearch"><TsIcon name="x" :size="19" /></TsButton>
      </header>
      <ListboxRoot ref="listbox" class="site-search-list" loop highlight-on-hover>
        <form data-menu-item class="site-search-field" role="search" autocomplete="off" @submit.prevent="submitSearch">
          <TsIcon name="search" :size="20" />
          <ListboxFilter v-model="query" as-child>
            <input ref="input" type="search" maxlength="120" :aria-label="copy.search" :placeholder="copy.searchHint"
              name="site-search-query-query" autocapitalize="off" autocorrect="off" spellcheck="false"
              autocomplete="off" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
              role="combobox" aria-autocomplete="list" aria-controls="site-search-options" :aria-expanded="hasOptions">
          </ListboxFilter>
          <TsButton variant="icon" class="site-tool-button" type="submit" :aria-label="copy.search"><TsIcon name="arrowRight" :size="20" /></TsButton>
        </form>
        <div class="site-search-results">
          <ListboxContent v-show="hasOptions" id="site-search-options" :aria-label="copy.searchTitle">
            <ListboxGroup as="section" data-menu-item v-if="featured.length" class="shelf-featured">
              <ListboxGroupLabel as="h3" aria-hidden="true">{{ copy.discover }}</ListboxGroupLabel>
              <div class="shelf-covers" role="presentation">
                <ListboxItem v-for="item in featured" :key="item.key" as="a" :value="item.key"
                  class="site-search-result shelf-cover" :href="item.path" @click="navigate($event, item)">
                  <img :src="covers[item.key]" alt="" width="156" height="72">
                  <span>{{ item.label }}<TsIcon name="arrowUpRight" :size="14" /></span>
                </ListboxItem>
              </div>
            </ListboxGroup>
            <ListboxGroup as="section" data-menu-item v-if="indexItems.length">
              <ListboxGroupLabel as="h3" aria-hidden="true">{{ copy.shortcuts }}</ListboxGroupLabel>
              <div class="shelf-index" role="presentation">
                <ListboxItem v-for="item in indexItems" :key="item.key" as="a" :value="item.key"
                  class="site-search-result" :href="item.path" @click="navigate($event, item)">
                  <TsIcon :name="item.icon" :size="17" /><span>{{ item.label }}</span>
                </ListboxItem>
              </div>
            </ListboxGroup>
            <ListboxGroup as="section" data-menu-item v-if="articles.length">
              <ListboxGroupLabel as="h3" aria-hidden="true">{{ copy.articles }}</ListboxGroupLabel>
              <ListboxItem v-for="article in articles" :key="article.id" as="a" :value="`article-${article.id}`"
                class="site-search-result" :href="articlePath(article)" @click="navigate($event, { path: articlePath(article) })">
                <TsIcon name="book" :size="20" /><span>{{ article.title }}</span><TsIcon name="arrowRight" :size="15" />
              </ListboxItem>
              <ListboxItem as="a" value="all-articles" class="site-search-result site-search-all"
                :href="allArticlesPath" @click="navigate($event, { path: allArticlesPath })">
                {{ copy.allArticles }}<TsIcon name="arrowRight" :size="16" />
              </ListboxItem>
            </ListboxGroup>
          </ListboxContent>
          <section v-if="normalizedQuery && !articles.length" data-menu-item>
            <h3>{{ copy.articles }}</h3>
            <p role="status" class="site-search-status">{{ loading ? copy.loading : failed ? copy.failed : copy.empty }}</p>
            <TsButton v-if="failed" size="sm" @click="retrySearch">{{ copy.retry }}</TsButton>
          </section>
        </div>
      </ListboxRoot>
      <p data-menu-item class="site-search-help"><span>{{ keyboardHelp }}</span><span><kbd>Esc</kbd> {{ copy.close }}</span></p>
    </dialog>
  </FocusScope>
</template>
