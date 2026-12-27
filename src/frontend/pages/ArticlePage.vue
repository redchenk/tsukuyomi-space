<script setup>
import { FocusScope } from 'reka-ui';
import { useReaderPhotos } from '../composables/useReaderPhotos';
import { useModalDialog } from '../composables/useModalDialog';
import ReadingOptions from '../components/ReadingOptions.vue';
import TsArtwork from '../components/TsArtwork.vue';
import TsIconButton from '../components/TsIconButton.vue';
import { uiText } from '../i18n/runtime';
import { copyShareText } from '../utils/copyShareText';
import { recordShareGrowth } from '../services/userGrowth';
import { useTimeoutFn, useStorage } from '@vueuse/core';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsToggle from '../components/TsToggle.vue';
import LikeButton from '../components/LikeButton.vue';
import { MobileSheet, SocialShareDialog } from '../components/lazyOverlays';
import { useMobileKeyboard } from '../composables/useMobileKeyboard';
import { nameInitial } from '../utils/userName.mjs';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { reportSignal } from '../services/growthSignals';
import { useQualifiedArticleRead } from '../composables/useQualifiedArticleRead';
import { useArticleReading } from '../composables/useArticleReading';
import { readingTimeLabel } from '../utils/reading';
import { useRoute } from 'vue-router';
import { apiFetch, authFetch, authHeaders, getSession, parseResponse } from '../api/client';
import SocialText from '../components/SocialText.vue';
import ModerationNotice from '../components/ModerationNotice.vue';
import PlazaReplyForm from '../components/PlazaReplyForm.vue';
import ReplyRecipient from '../components/ReplyRecipient.vue';
import { messageThreads, replyCopy } from '../services/messageThreads.mjs';
import TsIcon from '../components/TsIcon.vue';
import ContentAnalysisLine from '../components/ContentAnalysisLine.vue';
import ContentTranslationControl from '../components/ContentTranslationControl.vue';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { useUserLevels } from '../composables/useUserLevels';
import { applyMessageLikeState } from '../services/messageLikes';
import { applyGrowthResult } from '../services/userGrowth';
import { renderBilibiliEmbed, renderIframeEmbed, renderMarkdown, renderMediaCard, sanitizeRenderedHtml, vMarkdownExtras } from '../utils/markdown';
import { handleMarkdownClick } from '../utils/markdownActions';
import { applySeo, articleSeo } from '../utils/seo';
import { formatDateMinute, formatDateTime } from '../utils/time';

const props = defineProps({
  user: {type:Object,default:null},
  lang: { type: String, default: 'zh' },
  t: { type: Object, required: true }
});

const emit = defineEmits(['go', 'return-to']);
const route = useRoute();
const article = ref(null);
const failedCover = ref('');
const coverOpen = ref(false);
const coverTrigger = ref(null);
const originalFailed = ref(false);
const bodyPhoto = ref(null);
const coverDialog = useModalDialog(() => coverOpen.value, { returnFocus: () => bodyPhoto.value?.trigger || coverTrigger.value });
function openOriginal(photo = null) {
  bodyPhoto.value = photo;
  originalFailed.value = false;
  coverOpen.value = true;
}
const vReaderPhotos = useReaderPhotos((src, alt, trigger) => openOriginal({ src, alt, trigger }));
watch([() => article.value?.id, () => article.value?.cover_image], () => {
  bodyPhoto.value = null;
  failedCover.value = '';
  coverOpen.value = originalFailed.value = false;
});
const byline = computed(() => article.value?.author_nickname || article.value?.author_username || article.value?.author || uiText('月下旅人'));
const published = computed(() => article.value?.published_at || article.value?.created_at || article.value?.publish_date);
const readingReceipt = ref(null);
useQualifiedArticleRead(article, readingReceipt);
let articleLoadRevision = 0;
let articleRequests;
const articleContentRef = ref(null);
const renderedContent = computed(() => article.value ? formatContent(article.value.content, article.value.content_format) : '');
const { headings, activeHeading, progress, plainText, tocOpen, goToHeading, scrollToTarget } = useArticleReading(articleContentRef, renderedContent);
// Scrolling updates progress, not the text used to calculate reading time.
const characterCount = computed(() => plainText.value.replace(/\s+/g, '').length.toLocaleString(props.lang));
const articleReadingTime = computed(() => readingTimeLabel(article.value, props.lang, plainText.value));
const readerCopy = computed(() => ({
  zh: { back: '返回主舞台', toc: '文章目录', tocButton: '目录', share: '分享', views: '次阅读', category: '未分类', bookmark: '收藏', saved: '已收藏', like: '点赞', liked: '已点赞', comments: '评论' },
  ja: { back: 'ステージに戻る', toc: '目次', tocButton: '目次', share: 'シェア', views: '回閲覧', category: '未分類', bookmark: '保存', saved: '保存済み', like: 'いいね', liked: 'いいね済み', comments: 'コメント' },
  en: { back: 'Back to the Stage', toc: 'On this page', tocButton: 'TOC', share: 'Share', views: 'views', category: 'Uncategorized', bookmark: 'Save', saved: 'Saved', like: 'Like', liked: 'Liked', comments: 'Comments' }
}[props.lang]));
const comments = ref([]);
const commentsLoading = ref(false);
const commentsError = ref(false);
const loading = ref(true);
const message = ref('');
const messageType = ref('error');
const commentText = ref('');
const openReplies = reactive({});
const expandedReplies = reactive({});
const commentModeration = ref(null);
const replyModeration = reactive({});
// Keep unsent replies in this page's memory when translated lists remount.
const replyDrafts = reactive({});
const session = ref(getSession());
const articleShareOpen = ref(false);
let articleShareTrigger = null;
const contentsOpen = ref(false), contentsTrigger = ref(null);
const { keyboardOpen } = useMobileKeyboard();
async function selectHeading(id) { contentsOpen.value = false; await nextTick(); goToHeading(id); }
const articleLike = reactive({ loading: false, liked: false, count: 0 });
const articleTaskMessage = ref('');
const bookmark = reactive({
  loading: false,
  ready: false,
  bookmarked: false,
  count: 0
});
const { hydrateUserLevels, userLevel } = useUserLevels();

const articleId = computed(() => String(route.query.id || route.params.id || ''));
const articlePath = computed(() => {
  if (!article.value?.id) return `/article?id=${encodeURIComponent(articleId.value)}`;
  return `/articles/${encodeURIComponent(article.value.id)}${article.value.slug ? `/${encodeURIComponent(article.value.slug)}` : ''}`;
});
// Sharing uses the stable ID entry; the full slug remains the SEO canonical.
const articleSharePath = computed(() => article.value?.id ? `/articles/${encodeURIComponent(article.value.id)}` : articlePath.value);
const savedLarge = useStorage('tsukuyomi_reading_large_v1', false, undefined, { writeDefaults: false });
const serif = useStorage('tsukuyomi_reading_serif_v1', true, undefined, { writeDefaults: false });
const savedSize = useStorage('tsukuyomi_reading_size_v1', savedLarge.value ? 21 : 17, undefined, { writeDefaults: false });
const typeSize = computed({
  get: () => [15,17,19,21,23].includes(savedSize.value) ? savedSize.value : 17,
  set: value => { savedSize.value = value; }
});
const typeStyle = computed(() => ({ '--reader-size': typeSize.value / 16 + 'rem' }));
const typeTrigger = ref(null);
const typeOpen = ref(false);
function openType(event) {
  typeTrigger.value = event.currentTarget;
  typeOpen.value = true;
}
const copiedLink = ref('');
const clearCopy = useTimeoutFn(() => { copiedLink.value = ''; }, 2400, { immediate: false });
async function copyArticleLink(event) {
  const trigger = event.currentTarget;
  const path = articleSharePath.value;
  const url = absoluteUrl(path);
  try {
    await copyShareText(url);
    if (!trigger.isConnected || articleSharePath.value !== path) return;
    copiedLink.value = url;
    clearCopy.start();
    recordShareGrowth('copy').catch(() => {});
  } catch {
    if (trigger.isConnected && articleSharePath.value === path) openArticleShare({ currentTarget: trigger });
  }
}
const articleBackPath = computed(() => normalizeStageReturnPath(route.query.from));
const threads = computed(() => messageThreads(comments.value));
const topComments = computed(() => threads.value.top);
const replyLabels = computed(() => replyCopy(props.lang));
const bookmarkLabel = computed(() => {
  const count = bookmark.count ? ` ${Number(bookmark.count).toLocaleString('zh-CN')}` : '';
  return `${bookmark.bookmarked ? readerCopy.value.saved : readerCopy.value.bookmark}${count}`;
});

function formatDate(value) {
  return formatDateTime(value, 'zh-CN');
}

function formatPublishedDate(value) {
  return formatDateMinute(value, 'zh-CN');
}

function queryValue(value) {
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

function normalizeStageReturnPath(value) {
  let raw = String(queryValue(value)).trim();
  if (!raw) return '/stage';
  try {
    raw = decodeURIComponent(raw);
  } catch (_) {
    // Vue Router usually decodes query values already.
  }
  if (!raw.startsWith('/stage')) return '/stage';

  try {
    const url = new URL(raw, 'https://yachiyo.hk');
    if (url.pathname !== '/stage') return '/stage';

    const params = new URLSearchParams();
    if (['featured', 'latest', 'daily'].includes(url.searchParams.get('sort'))) params.set('sort', url.searchParams.get('sort'));
    const page = Number(url.searchParams.get('page'));
    if (Number.isFinite(page) && page > 1) params.set('page', String(Math.trunc(page)));

    const category = String(url.searchParams.get('category') || '').slice(0, 40);
    if (category) params.set('category', category);

    const search = String(url.searchParams.get('q') || '').slice(0, 120);
    if (search) params.set('q', search);

    const query = params.toString();
    return query ? `/stage?${query}` : '/stage';
  } catch (_) {
    return '/stage';
  }
}

function goBackToStage() {
  emit('return-to', articleBackPath.value);
}

function absoluteUrl(value) {
  try {
    return new URL(String(value || ''), location.origin).href;
  } catch (_) {
    return location.href;
  }
}

function openArticleShare(event) {
  articleShareTrigger = event?.currentTarget || document.activeElement;
  if (!article.value) return;
  articleShareOpen.value = true;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeMediaUrl(value) {
  return /^(https?:\/\/|\/(?!\/)|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(String(value || '').trim());
}

function renderBlockContent(content) {
  try {
    const blocks = JSON.parse(String(content || '[]'));
    if (!Array.isArray(blocks)) return renderMarkdown(content, { lang: props.lang, deferImages: true });
    return sanitizeRenderedHtml(blocks.map((block) => {
      if (block?.type === 'heading') return `<h2>${escapeHtml(block.text || '')}</h2>`;
      if (block?.type === 'image' && isSafeMediaUrl(block.url)) return `<figure class="markdown-image"><img data-reader-src="${escapeHtml(block.url)}" alt="${escapeHtml(block.alt ?? (block.text || block.title || block.description || ''))}" loading="lazy" decoding="async" data-image-bloom></figure>`;
      if (block?.type === 'bilibili') return renderBilibiliEmbed(block.bvid || block.url || block.aid, block.title || 'Bilibili video');
      if (block?.type === 'video' && /bilibili\.com|BV[a-zA-Z0-9]+|av\d+/i.test(`${block.url || ''} ${block.bvid || ''} ${block.aid || ''}`)) return renderBilibiliEmbed(block.bvid || block.url || block.aid, block.title || 'Bilibili video');
      if (block?.type === 'iframe' && block.url) return renderIframeEmbed(block.url, block.title || 'Embedded content', block.height);
      if (block?.type === 'media' && block.url) return renderMediaCard(block.url, block.title, block.description);
      if (block?.type === 'video' && block.url) return renderMediaCard(block.url, block.title || 'Video', block.description || '');
      return `<p>${escapeHtml(block?.text || block?.content || '')}</p>`;
    }).join(''));
  } catch (_) {
    return renderMarkdown(content, { lang: props.lang, deferImages: true });
  }
}

function formatContent(content, format = 'markdown') {
  if (format === 'block') return renderBlockContent(content);
  if (format === 'html') return escapeHtml(content).replace(/\n/g, '<br>');
  return renderMarkdown(content, { lang: props.lang, deferImages: true });
}

function goProfile(username) {
  const value = String(username || '').trim();
  if (!value) return;
  emit('go', `/users/${encodeURIComponent(value)}`);
}

function goTopic(topic) {
  const value = String(topic || '').trim();
  if (!value) return;
  emit('go', `/plaza?topic=${encodeURIComponent(value)}`);
}

function commentAuthorName(item) {
  return item?.author_nickname || item?.author || item?.username || '访客';
}

function commentInitial(item) {
  return nameInitial(commentAuthorName(item));
}

function commentAvatarAlt(item) {
  return `${commentAuthorName(item)} avatar`;
}

function showMessage(text, type = 'error') {
  message.value = text || '';
  messageType.value = type;
}

async function loadArticle(options = {}) {
  const background = options?.background === true;
  articleTaskMessage.value = '';
  const revision = ++articleLoadRevision;
  articleRequests?.abort();
  articleRequests = new AbortController();
  const context = { revision, id: articleId.value, signal: articleRequests.signal };
  if (!background) readingReceipt.value = null;
  if (!background) {
    comments.value = [];
    commentsLoading.value = false;
    commentsError.value = false;
    commentModeration.value = null;
    for (const state of [replyModeration, expandedReplies, openReplies, replyDrafts]) {
      Object.keys(state).forEach(key => delete state[key]);
    }
    loading.value = true;
    article.value = null;
  }
  showMessage('');

  if (!articleId.value) {
    showMessage('文章 ID 不存在');
    loading.value = false;
    return;
  }

  try {
    const response = await authFetch(`/api/articles/${encodeURIComponent(articleId.value)}/live/${Date.now()}`, {
      cache: 'no-store', signal: context.signal
    });
    const result = await parseResponse(response);
    if (revision !== articleLoadRevision) return;
    if (!result.success || !result.data) throw new Error(result.message || '文章不存在');
    article.value = result.data;
    if (!background || options?.renewReceipt || !readingReceipt.value) readingReceipt.value = result.reading || null;
    applySeo(articleSeo(result.data, articlePath.value));
    // Publish the body immediately. Slow or unavailable secondary services must
    // not gate reading, and each result belongs to this navigation revision.
    loading.value = false;
    void loadComments(context);
    void loadBookmarkStatus(context);
    void loadArticleLikeStatus(context);
    void hydrateUserLevels([result.data.author_id]).catch(() => {});
  } catch (error) {
    if (revision !== articleLoadRevision) return;
    if (!background) reportSignal('article_load_failed');
    showMessage(error.message || props.t.loadFailed || '加载失败');
  } finally {
    if (revision === articleLoadRevision) loading.value = false;
  }
}

function isCurrentArticle(context) {
  return context.revision === articleLoadRevision && context.id === articleId.value && !context.signal?.aborted;
}

async function loadBookmarkStatus(context) {
  session.value = getSession();
  bookmark.ready = false;
  bookmark.bookmarked = false;
  bookmark.loading = false;
  bookmark.count = Number(article.value?.bookmark_count || 0);
  if (!session.value || !articleId.value) return;

  bookmark.loading = true;
  try {
    const response = await authFetch(`/api/user/bookmarks/${encodeURIComponent(context.id)}/status`, {
      headers: authHeaders(),
      cache: 'no-store', signal: context.signal
    });
    const result = await parseResponse(response);
    if (isCurrentArticle(context) && result.success) {
      bookmark.ready = true;
      bookmark.bookmarked = Boolean(result.data?.bookmarked);
      bookmark.count = Number(result.data?.count || 0);
    }
  } catch (_) {
    if (isCurrentArticle(context)) bookmark.ready = false;
  } finally {
    if (isCurrentArticle(context)) bookmark.loading = false;
  }
}

async function loadArticleLikeStatus(context) {
  const id = context.id;
  articleLike.liked = false;
  articleLike.count = Number(article.value?.like_count || 0);
  articleLike.loading = false;
  if (!getSession() || !id) return;
  articleLike.loading = true;
  try {
    const response = await authFetch(`/api/user/article-likes/${encodeURIComponent(id)}/status`, { headers: authHeaders(), cache: 'no-store', signal: context.signal });
    const result = await parseResponse(response);
    if (isCurrentArticle(context) && result.success) {
      articleLike.liked = Boolean(result.data?.liked);
      articleLike.count = Number(result.data?.count || 0);
    }
  } catch (_) {
    // The public count remains visible when the private status cannot be read.
  } finally {
    if (isCurrentArticle(context)) articleLike.loading = false;
  }
}

function applyArticleGrowth(result, owner) {
  if (!result?.state || getSession()?.user?.id !== owner) return '';
  applyGrowthResult(result);
  if (!result.award?.awarded) return '';
  const xp = result.award.xp;
  return props.lang === 'ja' ? `今日のタスクを達成：+${xp} 経験値`
    : props.lang === 'en' ? `Today's task completed, +${xp} XP`
      : `今日任务已完成，+${xp} 经验`;
}

async function toggleArticleLike() {
  if (articleLike.loading || !requireLogin()) return;
  const id = articleId.value;
  const context = { id, revision: articleLoadRevision };
  const owner = getSession()?.user?.id;
  const previous = { liked: articleLike.liked, count: articleLike.count };
  articleLike.loading = true;
  articleLike.liked = !previous.liked;
  articleLike.count = Math.max(0, previous.count + (previous.liked ? -1 : 1));
  try {
    const response = await authFetch(`/api/user/article-likes/${encodeURIComponent(id)}`, {
      method: previous.liked ? 'DELETE' : 'POST', headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.loadFailed);
    if (!isCurrentArticle(context)) return;
    articleLike.liked = Boolean(result.data?.liked);
    articleLike.count = Number(result.data?.count || 0);
    const completed = applyArticleGrowth(result.growth, owner);
    if (completed) articleTaskMessage.value = completed;
    showMessage('');
    return !previous.liked && articleLike.liked && result.changed !== false && getSession()?.user?.id === owner;
  } catch (error) {
    if (isCurrentArticle(context)) {
      Object.assign(articleLike, previous);
      showMessage(error.message || props.t.loadFailed);
    }
  } finally {
    if (isCurrentArticle(context)) articleLike.loading = false;
  }
}

async function loadComments(context = { revision: articleLoadRevision, id: articleId.value, signal: articleRequests?.signal }) {
  commentsLoading.value = true;
  commentsError.value = false;
  try {
    const response = await apiFetch(`/api/articles/${encodeURIComponent(context.id)}/messages`, { signal: context.signal });
    const result = await parseResponse(response);
    if (!isCurrentArticle(context)) return;
    if (!result.success || !Array.isArray(result.data)) throw new Error('comments_unavailable');
    const loaded = result.data.filter((item) => String(item.article_id) === context.id);
    comments.value = loaded;
    void hydrateUserLevels(loaded.map(item => item.user_id)).catch(() => {});
    // Mutate only the captured list; an old like request cannot affect a new article.
    if (session.value) void applyMessageLikeState(comments.value).catch(() => {});
  } catch (_) {
    if (isCurrentArticle(context)) commentsError.value = true;
  } finally {
    if (isCurrentArticle(context)) {
      commentsLoading.value = false;
      await revealCommentHash();
    }
  }
}

function repliesFor(commentId) {
  return [...(threads.value.replies.get(String(commentId)) || [])].sort((a, b) => Number(b.id) - Number(a.id));
}

function visibleReplies(commentId) {
  const replies = repliesFor(commentId);
  return expandedReplies[commentId] ? replies : replies.slice(0, 1);
}

function repliesToggleLabel(commentId) {
  const count = repliesFor(commentId).length;
  if (props.lang === 'en') return expandedReplies[commentId] ? 'Collapse replies' : `Show all ${count} replies`;
  if (props.lang === 'ja') return expandedReplies[commentId] ? '返信を折りたたむ' : `${count} 件の返信をすべて表示`;
  return expandedReplies[commentId] ? '收起回复' : `展开全部 ${count} 条回复`;
}

let lastAnchor = '';
async function revealCommentHash() {
  const key = articleId.value + route.hash;
  if (lastAnchor !== key) lastAnchor = '';
  if (route.hash === '#article-comments') {
    if (lastAnchor || !article.value || loading.value || commentsLoading.value || commentsError.value) return;
    await nextTick();
    if (key !== articleId.value + route.hash) return;
    lastAnchor = key;
    scrollToTarget(document.getElementById('article-comments'), { behavior: 'instant' });
    return;
  }
  const match = String(route.hash || '').match(/^#comment-(\d+)$/);
  if (!match || loading.value || commentsLoading.value) return;
  await revealComment(match[1]);
}

async function revealComment(id) {
  const root = threads.value.rootId(id);
  if (!root) return;
  if (root !== String(id)) expandedReplies[root] = true;
  await nextTick();
  scrollToTarget(document.getElementById(`comment-${id}`), { block: 'center', behavior: 'instant', focus: false });
}

function upsertComment(message) {
  if (!message?.id) return;
  const normalized = { ...message, article_id: message.article_id || articleId.value };
  const index = comments.value.findIndex((item) => item.id === normalized.id);
  if (index >= 0) comments.value.splice(index, 1, { ...comments.value[index], ...normalized });
  else comments.value.unshift(normalized);
  if (normalized.user_id) hydrateUserLevels([normalized.user_id]).catch(() => {});
}

function patchComment(message) {
  if (!message?.id) return;
  const index = comments.value.findIndex((item) => item.id === message.id);
  if (index >= 0) comments.value.splice(index, 1, { ...comments.value[index], ...message });
}

function requireLogin() {
  session.value = getSession();
  if (session.value) return true;
  emit('go', '/login');
  return false;
}

async function submitComment() {
  commentModeration.value = null;
  if (!requireLogin()) return;
  const content = commentText.value.trim();
  if (!content) {
    showMessage('评论内容不能为空');
    return;
  }

  try {
    const response = await authFetch('/api/messages', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content, article_id: articleId.value })
    });
    const result = await parseResponse(response);
    commentModeration.value = result.moderation || null;
    if (!result.success) throw new Error(result.message || '发布失败');
    commentText.value = '';
    showMessage(result.moderation?.status === 'pending' ? '评论已提交，等待人工审核。' : result.message || '评论已提交', 'success');
    if (result.data?.id && (result.data.status || 'approved') === 'approved') upsertComment(result.data);
  } catch (error) {
    showMessage(error.message || '发布失败');
  }
}

async function submitReply(commentId, text) {
  replyModeration[commentId] = null;
  if (!requireLogin()) return false;
  const content = String(text || '').trim();
  if (!content) {
    showMessage('回复内容不能为空');
    return false;
  }

  try {
    const response = await authFetch(`/api/messages/${commentId}/reply`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content })
    });
    const result = await parseResponse(response);
    replyModeration[commentId] = result.moderation || null;
    if (!result.success) throw new Error(result.message || '回复失败');
    delete replyDrafts[commentId];
    openReplies[commentId] = false;
    showMessage(result.moderation?.status === 'pending' ? '回复已提交，等待人工审核。' : result.message || '回复已提交', 'success');
    if (result.data?.id && (result.data.status || 'approved') === 'approved') upsertComment(result.data);
    return true;
  } catch (error) {
    showMessage(error.message || '回复失败');
    return false;
  }
}

async function likeComment(commentId) {
  if (!requireLogin()) return;
  const liking = !isCommentLiked(commentId);
  const owner = getSession()?.user?.id;
  const context = { id: articleId.value, revision: articleLoadRevision };
  try {
    const response = await authFetch(`/api/messages/${commentId}/like`, {
      method: liking ? 'POST' : 'DELETE', headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!isCurrentArticle(context) || owner !== getSession()?.user?.id) return;
    if (!result.success) throw new Error(result.message || '点赞失败');
    patchComment(result.data);
    showMessage('');
    return liking && result.data.viewer_liked;
  } catch (error) {
    if (isCurrentArticle(context)) showMessage(error.message || '点赞失败');
  }
}

function isCommentLiked(commentId) {
  return Boolean(comments.value.find((item) => item.id === commentId)?.viewer_liked);
}

async function toggleBookmark() {
  if (bookmark.loading || !requireLogin()) return;
  const context = { id: articleId.value, revision: articleLoadRevision };
  const owner = getSession()?.user?.id;
  bookmark.loading = true;
  try {
    const response = await authFetch(`/api/user/bookmarks/${encodeURIComponent(context.id)}`, {
      method: bookmark.bookmarked ? 'DELETE' : 'POST',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '操作失败');
    if (!isCurrentArticle(context)) return;
    bookmark.ready = true;
    bookmark.bookmarked = Boolean(result.data?.bookmarked);
    bookmark.count = Number(result.data?.count || 0);
    const completed = applyArticleGrowth(result.growth, owner);
    if (completed) articleTaskMessage.value = completed;
    showMessage(result.message || '', 'success');
  } catch (error) {
    if (isCurrentArticle(context)) showMessage(error.message || '操作失败');
  } finally {
    if (isCurrentArticle(context)) bookmark.loading = false;
  }
}

function toggleReply(id) {
  if (!requireLogin()) return;
  openReplies[id] = !openReplies[id];
}

function jumpToArticleTarget(id) {
  const target = document.getElementById(id);
  scrollToTarget(target);
}

let openedToken = '';
function recordOpen() {
  const token = readingReceipt.value?.token;
  if (!token || !article.value || document.visibilityState !== 'visible' || token === openedToken) return;
  openedToken = token;
  void authFetch('/api/articles/' + encodeURIComponent(article.value.id) + '/open', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token}), keepalive:true
  }).then(r => { if (!r.ok && openedToken === token) openedToken = ''; })
    .catch(() => { if (openedToken === token) openedToken = ''; });
}
let hiddenAt = 0;
function resumeArticle() {
  if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt >= 30 * 60000 && article.value) {
    hiddenAt = 0;
    void loadArticle({background:true, renewReceipt:true});
  } else recordOpen();
}
watch(() => props.user?.id, (next,previous) => { if (next !== previous && article.value) void loadArticle({background:true,renewReceipt:true}); });
watch(readingReceipt, recordOpen, {flush:'post'});
onMounted(() => document.addEventListener('visibilitychange',resumeArticle));
onBeforeUnmount(() => document.removeEventListener('visibilitychange',resumeArticle));
onMounted(loadArticle);
useContentTranslationRefresh(() => loadArticle({ background: true }));
onBeforeUnmount(() => {
  articleLoadRevision += 1;
  articleRequests?.abort();
});
watch(articleId, loadArticle);
watch(() => route.hash, revealCommentHash);
</script>

<template>
  <main data-ui-layout="content" id="article-top" tabindex="-1" class="page edition-page article-page" :aria-busy="loading">
    <div class="article-progress" :style="{ transform: `scaleX(${progress})` }" role="progressbar"
      :aria-label="uiText('阅读进度')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(progress * 100)"></div>
    <div class="article-shell">
      <div class="article-topline">
        <TsButtonLink variant="secondary" class="ghost-btn article-back" :href="articleBackPath" @click.prevent="goBackToStage">
          <TsIcon name="arrowLeft" :size="17" />
          <span>{{ readerCopy.back }}</span>
        </TsButtonLink>
        <div v-if="article && !loading" class="ui-actions">
          <TsIconButton icon="type" :label="uiText('阅读设置')" :title="uiText('阅读设置')" aria-haspopup="dialog" @click="openType" />
          <TsButton variant="icon" aria-label="复制文章链接" :title="$ui('复制文章链接')" @click="copyArticleLink">
            <TsIcon :name="copiedLink === absoluteUrl(articleSharePath) ? 'check' : 'link'" :size="18" />
          </TsButton>
          <TsButtonLink variant="icon" :href="articleSharePath" target="_blank" rel="noopener" :aria-label="uiText('在新标签页打开文章')" :title="uiText('在新标签页打开文章')">
            <TsIcon name="external" :size="17" />
          </TsButtonLink>
          <span role="status" class="ts-visually-hidden">{{ copiedLink === absoluteUrl(articleSharePath) ? $ui('已复制文章链接') : '' }}</span>
        </div>
      </div>

      <ContentTranslationControl compact />
      <LoadingSkeleton v-if="loading" variant="article" :count="1" :label="t.loading" />
      <div v-else-if="message && !article" class="article-status error" role="alert">{{ message }}</div>

      <article v-else-if="article" class="article-reader" :style="typeStyle" :class="{ 'serif-reading': serif }">
        <header class="article-hero">
          <div class="article-kicker">
            <a :href="articleBackPath" @click.prevent="goBackToStage">{{ uiText('主舞台') }}</a>
            <TsIcon name="chevronRight" :size="14" />
            <RouterLink v-if="article.category" :to="{ path: '/stage', query: { category: article.category } }">{{ article.category }}</RouterLink>
            <span v-else>{{ readerCopy.category }}</span>
          </div>
          <h1 :class="{ 'long-title': article.title.length > 32 }">{{ article.title }}</h1>
          <div class="article-meta">
            <component :is="article.author_username ? 'a' : 'span'" class="article-author-link" :title="formatPublishedDate(published)"
              :href="article.author_username ? `/users/${encodeURIComponent(article.author_username)}` : undefined"
              @click.prevent="article.author_username && goProfile(article.author_username)">
              <span class="writer-thumb">
                {{ nameInitial(byline) }}
                <img v-if="article.author_avatar" :src="article.author_avatar" alt="" width="29" height="29" decoding="async" @error="$event.target.hidden = true">
              </span>
              <strong>{{ byline }}</strong>
            </component>
            <UserLevelBadge v-if="userLevel(article.author_id)" :level="userLevel(article.author_id)" :lang="lang" compact :show-title="false" />
            <i aria-hidden="true"></i>
            <span>{{ uiText('{0} 字', [characterCount]) }}</span>
            <span><TsIcon name="clock" :size="14" />{{ articleReadingTime }}</span>
            <time v-if="published" :datetime="published">{{ formatPublishedDate(published) }}</time>
            <span class="read-counter" title="正文累计可见 3 秒计入阅读。同一读者上次计入满 5 分钟后，再读可计一次。">{{ Number(article.view_count || 0).toLocaleString('zh-CN') }} {{ readerCopy.views }}</span>
          </div>
          <ContentAnalysisLine v-if="article.id" kind="article" :id="article.id"
            @classified="data => { if (article?.id === data.id) article.category = data.current }" />
          <section v-if="article.excerpt?.trim() && article.excerpt.trim() !== article.content?.trim?.()" class="article-excerpt" :aria-label="t.editorFieldExcerpt">
            <h2>{{ t.editorFieldExcerpt }}</h2>
            <p>{{ article.excerpt }}</p>
          </section>
          <div class="article-social-actions ui-actions">
            <LikeButton data-ui="ghost" class="article-bookmark-btn article-like-btn" :class="{ liked: articleLike.liked }" type="button" :disabled="articleLike.loading" :aria-busy="articleLike.loading" :pressed="articleLike.liked" :icon-size="17" :toggle="toggleArticleLike">
              <span>{{ articleLike.liked ? readerCopy.liked : readerCopy.like }} {{ articleLike.count.toLocaleString(lang) }}</span>
            </LikeButton>
            <TsButton variant="ghost" type="button" @click="jumpToArticleTarget('article-comments')">
              <TsIcon name="message" :size="17" />{{ replyLabels.comments }} {{ comments.length }}
            </TsButton>
            <TsButton variant="ghost" class="article-bookmark-btn" type="button" @click="openArticleShare">
              <TsIcon name="external" :size="17" />
              <span>{{ readerCopy.share }}</span>
            </TsButton>
            <TsButton variant="secondary"
              class="article-bookmark-btn"
              :class="{ liked: bookmark.bookmarked }"
              type="button"
              :disabled="bookmark.loading"
              :aria-busy="bookmark.loading"
              @click="toggleBookmark"
            >
              <TsIcon :class="{ 'ts-status-loader-icon': bookmark.loading }" :name="bookmark.loading ? 'loader' : 'bookmark'" :size="17" />
              <span>{{ bookmarkLabel }}</span>
              <span v-if="bookmark.loading" class="ts-visually-hidden" role="status">正在更新收藏状态</span>
            </TsButton>
          </div>
          <p v-if="articleTaskMessage" class="article-task-feedback" role="status">{{ articleTaskMessage }}</p>
        </header>

        <button v-if="article.cover_image && article.cover_image !== failedCover" ref="coverTrigger" type="button" data-ui-part="media"
          class="reader-plate" :aria-label="uiText('查看完整封面')" aria-haspopup="dialog" @click="openOriginal()">
          <TsArtwork :key="article.cover_image" class="article-cover" priority large
            :source="article.cover_image" :width="1140" :height="452" sizes="(min-width: 1260px) 1140px, 92vw" :alt="article.title"
            @failed="failedCover = article.cover_image" />
          <span><TsIcon name="maximize" :size="18" /></span>
        </button>
        <div v-else-if="failedCover" class="ui-empty">
          {{ uiText('封面加载失败') }}
          <TsButton variant="secondary" @click="failedCover = ''">{{ uiText('重试') }}</TsButton>
        </div>
        <div class="article-reading-layout" :class="{ 'has-toc': headings.length > 1 }">
          <aside v-if="headings.length > 1" class="article-toc">
            <details :open="tocOpen" @toggle="tocOpen = $event.target.open">
              <summary><TsIcon name="list" :size="16" />{{ readerCopy.toc }} <small>{{ Math.round(progress * 100) }}%</small><TsIcon name="chevronDown" :size="16" /></summary>
              <nav :aria-label="readerCopy.toc">
                <a v-for="heading in headings" :key="heading.id" :href="`#${heading.id}`" :class="{ 'is-subheading': heading.level === 3 }" :aria-current="activeHeading === heading.id ? 'location' : undefined" @click.prevent="goToHeading(heading.id)">{{ heading.text }}</a>
              </nav>
            </details>
          </aside>
          <section ref="articleContentRef" class="article-content" @click="handleMarkdownClick" v-html="renderedContent" v-reader-photos="renderedContent" v-markdown-extras="renderedContent"></section>
          <aside class="reader-margin">
            <TsIconButton icon="type" :label="uiText('调整正文排版')" :title="uiText('阅读设置')" aria-haspopup="dialog" @click="openType" />
          </aside>
        </div>

        <section id="article-comments" tabindex="-1" class="comments-section" :aria-busy="commentsLoading">
          <div class="comments-head">
            <h2>{{ readerCopy.comments }}</h2>
            <span>{{ comments.length }}</span>
          </div>

          <div v-if="message" class="form-message" :class="messageType" :role="messageType === 'error' ? 'alert' : 'status'">{{ message }}</div>
          <ModerationNotice :feedback="commentModeration" />

          <div v-if="session" class="comment-form">
            <textarea v-model="commentText" class="comment-input" aria-label="写下你的评论..." placeholder="写下你的评论..."></textarea>
            <div class="comment-actions">
              <TsButton variant="primary" class="primary-btn" type="button" :disabled="commentsLoading" @click="submitComment">
                <TsIcon name="send" :size="17" />
                <span>发布评论</span>
              </TsButton>
            </div>
          </div>
          <div v-else class="comment-login">
            <span>登录后可以发表评论和回复。</span>
            <TsButtonLink variant="secondary" class="ghost-btn" href="/login" @click.prevent="$emit('go', '/login')">
              <TsIcon name="user" :size="17" />
              <span>去登录</span>
            </TsButtonLink>
          </div>

          <div v-if="commentsLoading && !topComments.length" class="article-empty" role="status">{{ t.loading }}</div>
          <div v-else-if="commentsError" class="article-empty" role="status">
            {{ t.loadFailed }} <TsButton variant="secondary" class="ghost-btn" type="button" @click="loadComments()">{{ lang === 'en' ? 'Retry' : lang === 'ja' ? '再試行' : '重试' }}</TsButton>
          </div>
          <div v-else-if="!topComments.length" class="article-empty">暂无评论，快来发布第一条吧。</div>
          <div v-else class="comment-list">
            <article v-for="comment in topComments" :id="'comment-' + comment.id" :key="comment.id" class="comment-item">
              <div class="comment-header">
                <TsButton variant="quiet" class="comment-author-link" type="button" @click="goProfile(comment.author || comment.username)">
                  <span class="comment-avatar">
                    <img v-if="comment.avatar" :src="comment.avatar" :alt="commentAvatarAlt(comment)" loading="lazy" decoding="async">
                    <span v-else>{{ commentInitial(comment) }}</span>
                  </span>
                  <span class="comment-author-name">{{ commentAuthorName(comment) }}</span>
                  <UserLevelBadge v-if="userLevel(comment.user_id)" :level="userLevel(comment.user_id)" :lang="lang" compact :show-title="false" />
                </TsButton>
                <span class="comment-time">{{ formatDate(comment.created_at) }}</span>
              </div>
              <SocialText class="comment-content" :content="comment.content" @mention="goProfile" @topic="goTopic" />
              <div class="comment-tools">
                <LikeButton data-ui="quiet"
                  class="icon-btn comment-tool-btn like-btn"
                  :class="{ liked: isCommentLiked(comment.id) }"
                  :pressed="isCommentLiked(comment.id)"
                  type="button"
                  :toggle="() => likeComment(comment.id)"
                >
                  <span>喜欢 {{ comment.like_count || 0 }}</span>
                </LikeButton>
                <TsButton variant="quiet" class="icon-btn comment-tool-btn" type="button" @click="toggleReply(comment.id)">
                  <TsIcon name="message" :size="16" />
                  <span>回复</span>
                </TsButton>
              </div>

              <div v-if="openReplies[comment.id]" class="reply-form">
                <PlazaReplyForm v-model="replyDrafts[comment.id]" :t="t" :lang="lang" :target="comment" :msg-id="comment.id" variant="article" :on-submit="submitReply" @cancel="toggleReply(comment.id)" />
              </div>

              <ModerationNotice :feedback="replyModeration[comment.id]" />
              <div v-if="repliesFor(comment.id).length" :id="'article-replies-' + comment.id" class="reply-list">
                <div v-for="reply in visibleReplies(comment.id)" :id="'comment-' + reply.id" :key="reply.id" class="comment-item reply-item">
                  <div class="comment-header">
                    <TsButton variant="quiet" class="comment-author-link" type="button" @click="goProfile(reply.author || reply.username)">
                      <span class="comment-avatar small">
                        <img v-if="reply.avatar" :src="reply.avatar" :alt="commentAvatarAlt(reply)" loading="lazy" decoding="async">
                        <span v-else>{{ commentInitial(reply) }}</span>
                      </span>
                      <span class="comment-author-name">{{ commentAuthorName(reply) }}</span>
                      <UserLevelBadge v-if="userLevel(reply.user_id)" :level="userLevel(reply.user_id)" :lang="lang" compact :show-title="false" />
                    </TsButton>
                    <span class="comment-time">{{ formatDate(reply.created_at) }}</span>
                  </div>
                  <ReplyRecipient :target="threads.target(reply)" prefix="comment" :lang="lang" @navigate="revealComment" />
                  <SocialText class="comment-content" :content="reply.content" @mention="goProfile" @topic="goTopic" />
                  <div class="comment-tools">
                    <TsButton variant="quiet" class="icon-btn comment-tool-btn" type="button" :aria-label="`${replyLabels.to} ${commentAuthorName(reply)}`" @click="toggleReply(reply.id)"><TsIcon name="message" :size="16" /><span>{{ t.reply }}</span></TsButton>
                  </div>
                  <div v-if="openReplies[reply.id]" class="reply-form">
                    <PlazaReplyForm v-model="replyDrafts[reply.id]" :t="t" :lang="lang" :target="reply" :msg-id="reply.id" variant="article" :on-submit="submitReply" @cancel="toggleReply(reply.id)" />
                  </div>
                  <ModerationNotice :feedback="replyModeration[reply.id]" />
                </div>
              </div>
              <TsButton variant="secondary" v-if="repliesFor(comment.id).length > 1" class="ghost-btn article-replies-toggle" type="button"
                :aria-expanded="Boolean(expandedReplies[comment.id])" :aria-controls="'article-replies-' + comment.id"
                @click="expandedReplies[comment.id] = !expandedReplies[comment.id]">
                <TsIcon :name="expandedReplies[comment.id] ? 'chevronUp' : 'chevronDown'" :size="16" />
                <span>{{ repliesToggleLabel(comment.id) }}</span>
              </TsButton>
            </article>
          </div>
        </section>
      </article>
    </div>
  </main>
  <MobileSheet v-if="typeOpen" open :title="uiText('阅读设置')" :return-focus="typeTrigger" @close="typeOpen = false">
    <ReadingOptions v-model:size="typeSize" v-model:serif="serif" />
    <p class="reader-sample" :style="typeStyle" :class="{ 'serif-reading': serif }">{{ plainText.slice(0, 76) || article?.title }}</p>
    <div class="reader-preferences">
      <TsButton variant="ghost" @click="typeSize = 17; serif = true"><TsIcon name="refresh" :size="16" />{{ uiText('恢复默认') }}</TsButton>
      <TsButton variant="primary" @click="typeOpen = false">{{ uiText('完成') }}</TsButton>
    </div>
  </MobileSheet>
  <MobileSheet v-if="contentsOpen" open :return-focus="contentsTrigger" :title="readerCopy.toc" @close="contentsOpen = false"><nav class="mobile-article-toc" :aria-label="readerCopy.toc"><TsButton variant="secondary" class="ghost-btn" type="button" @click="contentsOpen = false; nextTick(() => jumpToArticleTarget('article-top'))"><TsIcon name="chevronUp" :size="18" />{{ replyLabels.top }}</TsButton><a v-for="heading in headings" :key="heading.id" :href="`#${heading.id}`" :class="{ 'is-subheading': heading.level === 3 }" :aria-current="activeHeading === heading.id ? 'location' : undefined" @click.prevent="selectHeading(heading.id)">{{ heading.text }}</a><p v-if="!headings.length">{{ lang === 'en' ? 'This story has no headings.' : '这篇故事没有分节标题，可以直接阅读。' }}</p></nav>
    <ReadingOptions v-model:size="typeSize" v-model:serif="serif" />
  </MobileSheet>
  <nav v-if="article && !loading" v-show="!keyboardOpen" class="article-reading-tools" :aria-label="replyLabels.navigation">
    <TsButton variant="ghost" ref="contentsTrigger" type="button" :aria-label="lang === 'en' ? 'Table of contents (TOC)' : readerCopy.toc" aria-haspopup="dialog" :aria-expanded="contentsOpen" @click="contentsOpen = true"><TsIcon name="list" :size="20" /><span>{{ readerCopy.tocButton }}</span></TsButton>
    <LikeButton data-ui="ghost" type="button" :pressed="articleLike.liked" :disabled="articleLike.loading" :icon-size="20" :toggle="toggleArticleLike"><span>{{ articleLike.liked ? readerCopy.liked : readerCopy.like }}</span></LikeButton>
    <TsToggle variant="ghost" type="button" :pressed="bookmark.bookmarked" :disabled="bookmark.loading" @update:pressed="toggleBookmark"><TsIcon name="bookmark" :size="20" /><span>{{ bookmark.bookmarked ? readerCopy.saved : readerCopy.bookmark }}</span></TsToggle>
    <TsButton variant="ghost" type="button" :aria-label="replyLabels.comments" @click="jumpToArticleTarget('article-comments')"><TsIcon name="message" :size="20" /><span>{{ readerCopy.comments }}</span></TsButton>
    <TsButton variant="ghost" type="button" @click="openArticleShare"><TsIcon name="external" :size="20" /><span>{{ readerCopy.share }}</span></TsButton>
  </nav>
  <Teleport to="body">
    <FocusScope v-if="coverOpen && article" as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="coverDialog" class="full-plate" :aria-label="bodyPhoto ? uiText('查看原图') : uiText('查看完整封面')" @cancel.prevent="coverOpen = false" @click.self="coverOpen = false">
        <TsIconButton data-modal-close icon="x" :label="uiText('关闭')" @click="coverOpen = false" />
        <img v-if="!originalFailed" :src="bodyPhoto?.src || article.cover_image" :alt="bodyPhoto?.alt || article.title" fetchpriority="high" decoding="async" @error="originalFailed = true">
        <TsButton v-else variant="secondary" @click="originalFailed = false">{{ bodyPhoto ? uiText('图片加载失败') : uiText('封面加载失败') }} · {{ uiText('重试') }}</TsButton>
      </dialog>
    </FocusScope>
    <nav v-if="article && !loading" class="article-quick-nav" :aria-label="replyLabels.navigation">
      <TsButton variant="secondary" class="article-quick-button" type="button" :aria-label="replyLabels.comments" :title="replyLabels.comments" @click="jumpToArticleTarget('article-comments')"><TsIcon name="message" :size="19" /><span>{{ replyLabels.comments }}</span></TsButton>
      <TsButton variant="secondary" class="article-quick-button" type="button" :aria-label="replyLabels.top" :title="replyLabels.top" @click="jumpToArticleTarget('article-top')"><TsIcon name="chevronUp" :size="20" /><span>{{ replyLabels.top }}</span></TsButton>
    </nav>
  </Teleport>
  <SocialShareDialog v-if="articleShareOpen" open
    :return-focus="articleShareTrigger"
    :lang="lang"
    :title="article?.title || '月读空间文章'"
    :text="article?.excerpt || ''"
    :url="absoluteUrl(articleSharePath)"
    :image-url="absoluteUrl(article?.cover_image || '/assets/icons/icon-512.png')"
    @close="articleShareOpen = false"
  />
</template>
