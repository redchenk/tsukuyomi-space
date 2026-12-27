import { galleryRevision } from '../services/galleryRevision';
import { useAsyncState } from '@vueuse/core';
import { computed, nextTick, onActivated, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { loadPublicSettings, readPublicJson } from '../api/client';
import { loadStageArticles } from '../services/stageArticles';
import { announcementContent } from '../../../shared/notice-content.mjs';
import { useContentTranslationRefresh } from './useContentTranslationRefresh';

async function loadAnnouncement() {
  const text = announcementContent(await loadPublicSettings());
  if (!text) return null;
  // Keep rich formatting and escaping, without downloading a Markdown parser
  // for the common case of a single line of prose.
  if (/^[\p{L}\p{M}\p{N} ，。！、？：“”《》・…,.!?ー]+$/u.test(text)) {
    return { content: text, title: Array.from(text.trim().replace(/ +/g, ' ')).slice(0, 100).join('') };
  }
  const [markdown, view] = await Promise.all([
    import('../../../shared/notice-markdown.mjs'),
    import('../components/NoticeMarkdown.vue')
  ]).catch(() => []);
  return {
    content: text,
    title: markdown ? markdown.noticeSummary(text) : Array.from(text).slice(0, 100).join(''),
    renderer: view?.default
  };
}

async function loadPreview() {
  const result = await readPublicJson('/api/hub-preview?view=home');
  if (!result.data) throw new Error('Missing hub preview');
  return result.data;
}

async function loadArticles() {
  const result = await loadStageArticles({ sort: 'latest', limit: 6 });
  return result.articles;
}

async function retry(event, refresh) {
  const button = event.currentTarget;
  const heading = button.closest('section').querySelector('h2');
  const hadFocus = document.activeElement === button;
  await refresh();
  await nextTick();
  if (hadFocus && heading.isConnected && document.activeElement === document.body) {
    (button.isConnected ? button : heading).focus({ preventScroll: true });
  }
}

export function useHubContent(language) {
  // VueUse retains the previous successful value and ignores out-of-order
  // completions. Each section has its own error boundary and retry action.
  const options = { resetOnExecute: false, onError: () => {} };
  const preview = useAsyncState(loadPreview, null, options);
  const listing = useAsyncState(loadArticles, [], options);
  const announcement = useAsyncState(loadAnnouncement, null, options);
  const noticeExpanded = ref(false);
  watch(announcement.state, (next, previous) => {
    if (next?.content !== previous?.content) noticeExpanded.value = false;
  });
  const content = preview.state;
  const featured = computed(() => {
    const story = content.value?.article;
    if (!story) return listing.state.value[0];
    const details = listing.state.value.find(item => String(item.id) === String(story.id));
    // The public list may still hold the previous headline as the entrance fades.
    // Keep the live preview and supplement it with counts from the list.
    return details ? { ...details, ...story } : story;
  });
  const latest = computed(() => listing.state.value.filter(item => String(item.id) !== String(featured.value?.id)).slice(0, 4));
  const messages = computed(() => Array.isArray(content.value?.messages) ? content.value.messages.slice(0, 3) : []);
  const storiesLoading = computed(() => !featured.value && (preview.isLoading.value || listing.isLoading.value));
  const messagesLoading = computed(() => !content.value && preview.isLoading.value);

  let loadedAt = Date.now();
  let refreshOnReturn = false;
  let revision = galleryRevision.value;
  function refresh() {
    loadedAt = Date.now();
    refreshOnReturn = false;
    revision = galleryRevision.value;
    void preview.execute();
    void listing.execute();
    void announcement.execute();
  }
  useContentTranslationRefresh(refresh);
  watch(language, refresh);
  onBeforeRouteLeave(to => { refreshOnReturn = to.path === '/pixel'; });
  onActivated(() => { if (refreshOnReturn || revision !== galleryRevision.value || Date.now() - loadedAt > 30000) refresh(); });

  return {
    content, featured, latest, messages, storiesLoading, messagesLoading,
    notice: announcement.state, noticeExpanded,
    error: preview.error, storiesError: listing.error,
    refreshMessages: () => preview.execute(),
    retryPreview: event => retry(event, preview.execute),
    retryStories: event => retry(event, listing.execute)
  };
}
