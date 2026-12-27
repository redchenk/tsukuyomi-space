<script setup>
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import LikeButton from '../components/LikeButton.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsSectionLabel from '../components/TsSectionLabel.vue';
import TsIconButton from '../components/TsIconButton.vue';
import TsToggle from '../components/TsToggle.vue';
import TsArtwork from '../components/TsArtwork.vue';
import { uiText } from '../i18n/runtime';
import { siteArt } from '../data/siteArt';
import { MobileSheet } from '../components/lazyOverlays';
import { useCompactLayout } from '../composables/useCompactLayout';
import { useDebounceFn } from '@vueuse/core';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import { nameInitial } from '../utils/userName.mjs';
import { computed, defineAsyncComponent, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { usePublishedTopics } from '../composables/useContentAnalysis';
import TopicFilter from '../components/TopicFilter.vue';
import { useRoute, useRouter } from 'vue-router';
import { apiFetch, authFetch, authHeaders, getSession, loadCurrentSession, loadPublicStats, parseResponse } from '../api/client';
import PlazaReplyForm from '../components/PlazaReplyForm.vue';
import ReplyRecipient from '../components/ReplyRecipient.vue';
import { messageThreads, replyCopy } from '../services/messageThreads.mjs';
import ModerationNotice from '../components/ModerationNotice.vue';
import SocialText from '../components/SocialText.vue';
import TsIcon from '../components/TsIcon.vue';
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { useUserLevels } from '../composables/useUserLevels';
import { applyMessageLikeState } from '../services/messageLikes';
import { clearPlazaMessageCache, loadPlazaPage, loadPlazaReplies, PLAZA_PAGE_SIZE } from '../services/plazaMessages';
import { applyGrowthResult } from '../services/userGrowth';
import { compareAppDate, formatDateTime, parseAppDate } from '../utils/time';

const props = defineProps({
  lang: { type: String, required: true },
  t: { type: Object, required: true }
});

const emit = defineEmits(['go']);
const mobileCompose = useCompactLayout();
const topicFilter = ref(null), activeTag = ref('');
function chooseTag(value) {
  activeTag.value = value;
  plaza.query = plaza.category = '';
  plaza.filter = 'latest';
  if (route.query.topic || route.hash) router.replace({ path: '/plaza', query: { ...route.query, topic: undefined } });
}
const expandedTags = ref(new Set());
const followPublication = usePublishedTopics('plaza', () => user.value?.id, (id, info) => {
  patchPlazaMessage({ id, ai_tags: info.tags, category: info.current });
  clearPlazaMessageCache();
  topicFilter.value?.refresh();
});
// Guests and speculative route warmups never use the publishing toolbar.
const PlazaComposer = defineAsyncComponent(() => import('../components/PlazaComposer.vue'));
const composeOpen = ref(false), composeTrigger = ref(null);
const plazaSearch = ref(null);
const composerDraft = ref('');
const freshCard = () => ({ category: '', title: '', asset: null });
const card = ref(freshCard());
const composing = ref(false);
const messageActions = ref(null);
watch(mobileCompose, () => {
  messageActions.value = null;
});
const route = useRoute();
const router = useRouter();
const { hydrateUserLevels, userLevel } = useUserLevels();
const session = ref(getSession());
const plaza = reactive({
  messages: [],
  activity: [],
  pagination: { page: 1, total: 0, totalPages: 1 },
  repliesCursor: {},
  repliesLoaded: {},
  repliesLoading: {},
  repliesError: {},
  stats: null,
  topics: [],
  topicsLoading: true,
  topicsError: '',
  filter: 'latest',
  category: '',
  query: '',
  page: 1,
  loading: true,
  loadError: '',
  replyOpen: {},
  repliesExpanded: {}
});
const plazaToast = reactive({ text: '', type: 'success', visible: false });
const messageModeration = ref(null);
const replyModeration = reactive({});
const replyDrafts = reactive({});
let plazaToastTimer = 0;
let plazaMounted = false;
let applyingPlazaPage = false;
let plazaRequestRevision = 0;
const reloadDelay = ref(0);
const reloadPlaza = useDebounceFn(() => loadPlazaMessages(), reloadDelay);
let plazaLoadedAt = 0;
let plazaLoadedRequest = '';
let appliedTopic = '';
let renderedHash = '';
const successfulLikes = new Map();
const pendingLikes = reactive({});
const user = computed(() => session.value?.user || null);
const isAuthed = computed(() => Boolean(session.value));
const isZh = computed(() => props.lang === 'zh');
const isEn = computed(() => props.lang === 'en');
const plazaCopy = computed(() => isEn.value ? {
  friendRule: 'Apply for a link exchange through the dedicated entry above and track its review status there.'
} : isZh.value ? {
  friendRule: '\u53cb\u94fe\u7533\u8bf7\u8bf7\u4f7f\u7528\u4e0a\u65b9\u72ec\u7acb\u5165\u53e3\uff0c\u5ba1\u6838\u72b6\u6001\u53ef\u968f\u65f6\u67e5\u770b\u3002'
} : {
  friendRule: '\u76f8\u4e92\u30ea\u30f3\u30af\u306f\u4e0a\u306e\u5c02\u7528\u5165\u53e3\u304b\u3089\u7533\u8acb\u3057\u3001\u5be9\u67fb\u72b6\u6cc1\u3092\u78ba\u8a8d\u3067\u304d\u307e\u3059\u3002'
});

const friends = computed(() => {
  const builtIn = isEn.value ? [
    { name: 'Tsukuyomi Space', desc: 'Project repository and update history', url: 'https://github.com/redchenk/tsukuyomi-space', avatar: 'T', external: true },
    { name: 'Kaguya-hime Blog', desc: 'Articles, notices and creative notes', url: '/stage', avatar: 'B' },
    { name: 'Moonlit Pixel Workshop', desc: 'Draw pixel art and share it with the public gallery', url: '/pixel/', avatar: 'P' }
  ] : isZh.value ? [
    { name: '\u6708\u8bfb\u7a7a\u95f4\u5b98\u65b9', desc: '\u9879\u76ee\u4ed3\u5e93\u4e0e\u66f4\u65b0\u8bb0\u5f55', url: 'https://github.com/redchenk/tsukuyomi-space', avatar: '\u6708', external: true },
    { name: '\u8f89\u591c\u59ec\u535a\u5ba2', desc: '\u6587\u7ae0\u3001\u516c\u544a\u4e0e\u521b\u4f5c\u624b\u8bb0', url: '/stage', avatar: '\u6587' },
    { name: '\u6708\u5149\u50cf\u7d20\u5de5\u574a', desc: '\u753b\u50cf\u7d20\u753b\u5e76\u5206\u4eab\u5230\u516c\u5f00\u753b\u5eca', url: '/pixel/', avatar: '\u753b' }
  ] : [
    { name: '\u6708\u8aad\u7a7a\u9593\u516c\u5f0f', desc: '\u30d7\u30ed\u30b8\u30a7\u30af\u30c8\u30ea\u30dd\u30b8\u30c8\u30ea\u3068\u66f4\u65b0\u8a18\u9332', url: 'https://github.com/redchenk/tsukuyomi-space', avatar: '\u6708', external: true },
    { name: '\u8f1d\u591c\u59eb\u30d6\u30ed\u30b0', desc: '\u8a18\u4e8b\u3001\u304a\u77e5\u3089\u305b\u3001\u5275\u4f5c\u30ce\u30fc\u30c8', url: '/stage', avatar: '\u6587' },
    { name: '\u6708\u5149\u30d4\u30af\u30bb\u30eb\u5de5\u623f', desc: '\u30d4\u30af\u30bb\u30eb\u30a2\u30fc\u30c8\u3092\u63cf\u3044\u3066\u5171\u6709\u30ae\u30e3\u30e9\u30ea\u30fc\u3078', url: '/pixel/', avatar: '\u753b' }
  ];
  return builtIn;
});

const designCopy = computed(() => isEn.value ? {
  intro: 'Share a thought or catch up with the community.',
  composer: 'What’s on your mind?', composerNote: 'Greetings, feedback and inspiration are all welcome.',
  topics: 'Trending topics', sites: 'Around the plaza', info: 'About the plaza',
  directory: 'Partner sites', apply: 'Apply for a link exchange', clear: 'Clear search',
  topicCount: 'messages', search: 'Search messages, people or topics',
  refresh: 'Refresh messages', signIn: 'Sign in to join the conversation',
  guestHint: 'Sign in to post, reply or like a message.', allMessages: 'Show all messages'
} : isZh.value ? {
  intro: '聊聊近况，分享创作和灵感。',
  composer: '今天有什么想分享的？', composerNote: '问候、反馈、灵感，都可以留在这里。',
  topics: '热门话题', sites: '广场周边', info: '关于广场',
  directory: '浏览友链', apply: '申请友链', clear: '清除搜索',
  topicCount: '条留言', search: '搜索留言、用户或话题',
  refresh: '刷新留言', signIn: '登录，加入这场对话',
  guestHint: '登录后可以留言、回复和点赞。', allMessages: '查看全部留言'
} : {
  intro: '近況や作品、ひらめきを分かち合おう。',
  composer: '今日は何を話しましょう？', composerNote: '挨拶、フィードバック、アイデアを気軽に。',
  topics: '人気の話題', sites: '広場の周辺', info: '広場について',
  directory: '相互リンク一覧', apply: '相互リンクを申請', clear: '検索をクリア',
  topicCount: '件', search: 'メッセージ、ユーザー、話題を検索',
  refresh: '投稿を更新', signIn: 'ログインして会話に参加',
  guestHint: 'ログインすると投稿や返信、いいねができます。', allMessages: 'すべての投稿を表示'
});

const fallback = computed(() => isEn.value ? {
  anonymous: 'Anonymous guest',
  visitor: 'Visitor',
  justNow: 'just now',
  minutesAgo: 'minutes ago',
  hoursAgo: 'hours ago',
  daysAgo: 'days ago',
  posted: 'posted a message',
  replied: 'replied',
  showing: 'Showing',
  page: 'Page',
  pageSuffix: '',
  totalPages: 'of',
  prevPage: 'Previous',
  nextPage: 'Next',
  jumpToPage: 'Go to page',
  messageRangeUnit: 'messages',
  moreReplies: 'Show all {count} replies',
  fullReply: 'Read full reply',
  collapseReplies: 'Collapse replies'
} : isZh.value ? {
  anonymous: '\u533f\u540d\u8bbf\u5ba2',
  visitor: '\u8bbf\u5ba2',
  justNow: '\u521a\u521a',
  minutesAgo: '\u5206\u949f\u524d',
  hoursAgo: '\u5c0f\u65f6\u524d',
  daysAgo: '\u5929\u524d',
  posted: '\u53d1\u5e03\u4e86\u7559\u8a00',
  replied: '\u56de\u590d\u4e86\u7559\u8a00',
  showing: '\u5f53\u524d',
  page: '\u7b2c',
  pageSuffix: '\u9875',
  totalPages: '\u5171',
  prevPage: '\u4e0a\u4e00\u9875',
  nextPage: '\u4e0b\u4e00\u9875',
  jumpToPage: '\u8df3\u5230\u7b2c',
  messageRangeUnit: '\u6761',
  moreReplies: '\u5c55\u5f00\u5168\u90e8 {count} \u6761\u56de\u590d',
  fullReply: '\u5c55\u5f00\u5b8c\u6574\u56de\u590d',
  collapseReplies: '\u6536\u8d77\u56de\u590d'
} : {
  anonymous: '\u533f\u540d\u30b2\u30b9\u30c8',
  visitor: '\u8a2a\u554f\u8005',
  justNow: '\u305f\u3063\u305f\u4eca',
  minutesAgo: '\u5206\u524d',
  hoursAgo: '\u6642\u9593\u524d',
  daysAgo: '\u65e5\u524d',
  posted: '\u30e1\u30c3\u30bb\u30fc\u30b8\u3092\u6295\u7a3f',
  replied: '\u30e1\u30c3\u30bb\u30fc\u30b8\u306b\u8fd4\u4fe1',
  showing: '\u8868\u793a\u4e2d',
  page: '\u30da\u30fc\u30b8',
  pageSuffix: '',
  totalPages: '\u5168',
  prevPage: '\u524d\u3078',
  nextPage: '\u6b21\u3078',
  jumpToPage: '\u30da\u30fc\u30b8\u3078\u79fb\u52d5',
  messageRangeUnit: '\u4ef6',
  moreReplies: '\u8fd4\u4fe1 {count} \u4ef6\u3092\u3059\u3079\u3066\u8868\u793a',
  fullReply: '\u8fd4\u4fe1\u306e\u5168\u6587\u3092\u8868\u793a',
  collapseReplies: '\u8fd4\u4fe1\u3092\u6298\u308a\u305f\u305f\u3080'
});

const threads = computed(() => messageThreads(plaza.messages));
const replyLabels = computed(() => replyCopy(props.lang));
const plazaMessages = computed(() => threads.value.top.map(item => ({
  ...item,
  replies: [...(threads.value.replies.get(String(item.id)) || [])].sort((a, b) =>
    compareAppDate(b.created_at, a.created_at) || Number(b.id || 0) - Number(a.id || 0))
})));
const plazaMessageNumbers = computed(() => Object.fromEntries(threads.value.top.map(item => [item.id, item.floor_number])));
const plazaActivity = computed(() => plaza.activity);
const hasFilters = computed(() => Boolean(activeTag.value || plaza.query.trim() || plaza.category || plaza.filter !== 'latest'));
const sortOptions = computed(() => ({
  latest: props.t.filterLatest, hot: props.t.filterHot, replied: props.t.filterReplied, mine: props.t.filterMine, saved: uiText('已收藏')
}));
const categoryOptions = computed(() => ({ '': uiText('全部'), creative: uiText('创作'), chat: uiText('闲聊') }));
const suggested = computed(() => [...plazaMessages.value].sort((a, b) => (b.like_count || 0) - (a.like_count || 0)).slice(0,3));
const savePending = reactive({});
const saves = new Map();
const postTitle = msg => msg.has_title && msg.content.includes('\n') ? msg.content.split('\n')[0] : '';
const postBody = msg => postTitle(msg) ? msg.content.slice(msg.content.indexOf('\n') + 1) : msg.content;
function saved(msg) {
  return saves.get(msg.id) ?? msg.viewer_saved ?? (plaza.filter === 'saved');
}
async function savePost(message) {
  const owner = user.value?.id;
  if (!owner) return go('/login?redirect=%2Fplaza');
  const id = message.id;
  if (savePending[id]) return;
  savePending[id] = true;
  try {
    const response = await authFetch(`/api/messages/${id}/bookmark`, { method: saved(message) ? 'DELETE' : 'POST' });
    const result = await parseResponse(response);
    if (!result.success) throw new Error();
    if (owner !== user.value?.id) return;
    saves.set(id, result.data.bookmarked);
    patchPlazaMessage({ id, viewer_saved: result.data.bookmarked });
    clearPlazaMessageCache();
    if (plaza.filter === 'saved' && !result.data.bookmarked) await loadPlazaMessages({ force: true });
  } catch {
    if (owner === user.value?.id) showPlazaToast(uiText('保存失败，请重试'), 'error');
  } finally {
    if (owner === user.value?.id) delete savePending[id];
  }
}
const plazaTotalMessages = computed(() => plaza.pagination.total);
const plazaTotalPages = computed(() => Math.max(1, plaza.pagination.totalPages));
const plazaCurrentPage = computed(() => Math.min(Math.max(plaza.page, 1), plazaTotalPages.value));
const plazaPageStart = computed(() => plazaTotalMessages.value
  ? (plazaCurrentPage.value - 1) * PLAZA_PAGE_SIZE + 1
  : 0);
const plazaPageEnd = computed(() => Math.min(plazaCurrentPage.value * PLAZA_PAGE_SIZE, plazaTotalMessages.value));

const pagedPlazaMessages = computed(() => plazaMessages.value);

function plazaVisibleReplies(message) {
  return plaza.repliesExpanded[message.id] ? message.replies : message.replies.slice(0, 1);
}

function plazaRepliesToggleLabel(message) {
  if (plaza.repliesExpanded[message.id]) return fallback.value.collapseReplies;
  if (message.reply_count === 1) return fallback.value.fullReply;
  return fallback.value.moreReplies.replace('{count}', plazaFormatNumber(message.reply_count));
}

const plazaPageItems = computed(() => {
  const total = plazaTotalPages.value;
  const current = plazaCurrentPage.value;
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('gap-left');
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (end < total - 1) pages.push('gap-right');
  pages.push(total);
  return pages;
});

const plazaRangeSummary = computed(() => plazaTotalMessages.value
  ? `${fallback.value.showing} ${plazaFormatNumber(plazaPageStart.value)}-${plazaFormatNumber(plazaPageEnd.value)} ${fallback.value.messageRangeUnit}`
  : '');
const plazaPageSummary = computed(() => `${fallback.value.page} ${plazaFormatNumber(plazaCurrentPage.value)} ${fallback.value.pageSuffix} / ${fallback.value.totalPages} ${plazaFormatNumber(plazaTotalPages.value)} ${fallback.value.pageSuffix}`);

function go(path) {
  emit('go', path);
}

function showPlazaToast(text, type = 'success') {
  plazaToast.text = text;
  plazaToast.type = type;
  plazaToast.visible = true;
  clearTimeout(plazaToastTimer);
  plazaToastTimer = setTimeout(() => {
    plazaToast.visible = false;
  }, 2200);
}

function plazaSetPage(page, { scroll = true } = {}) {
  const numericPage = Number(page);
  if (!Number.isFinite(numericPage)) return;
  const nextPage = Math.min(Math.max(Math.trunc(numericPage), 1), plazaTotalPages.value);
  if (nextPage === plaza.page) return;
  plaza.page = nextPage;
  if (!scroll) return;
  nextTick(() => {
    document.querySelector('.plaza-message-region')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}

function isPlazaPageGap(item) {
  return typeof item === 'string';
}

async function plazaSyncPageWithHash() {
  if (!plazaMounted || route.name !== 'plaza') return;
  renderedHash = route.hash;
  const match = String(location.hash || '').match(/^#msg-(\d+)$/);
  if (!match) return;
  const anchorId = match[1];
  let target = plaza.messages.find(item => String(item.id) === anchorId);
  if (!target) {
    await loadPlazaMessages({ anchorId });
    target = plaza.messages.find(item => String(item.id) === anchorId);
  }
  if (!target) return;
  const rootId = threads.value.rootId(target.id);
  if (target.parent_id && rootId) {
    plaza.repliesExpanded[rootId] = true;
    if (!plaza.repliesLoaded[rootId]) await fetchPlazaReplies(rootId);
  }
  nextTick(() => document.getElementById(`msg-${anchorId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}

async function loadPlazaStats() {
  try {
    plaza.stats = await loadPublicStats({ force: true, maxAgeMs: 0, staleWhileRevalidate: false }) || {};
  } catch (_) {}
}

function keepLikeResults(messages) {
  return messages.map(item => {
    const local = pendingLikes[item.id] || successfulLikes.get(String(item.id));
    return local ? { ...item, ...local } : item;
  });
}

function hydratePlazaMessages(messages, revision = plazaRequestRevision) {
  hydrateUserLevels(messages.map(item => item.user_id)).catch(() => {});
  const owner = user.value?.id;
  const snapshot = messages.map(item => ({ ...item }));
  const sent = new Map(saves);
  if (owner) applyMessageLikeState(snapshot, true).then(() => {
    if (revision !== plazaRequestRevision || owner !== user.value?.id) return;
    const liked = new Map(snapshot.map(item => {
      if (sent.get(item.id) === saves.get(item.id)) saves.delete(item.id);
      return [String(item.id), { viewer_liked: item.viewer_liked, viewer_saved: saves.get(item.id) ?? item.viewer_saved }];
    }));
    plaza.messages = keepLikeResults(plaza.messages.map(item => liked.has(String(item.id))
      ? { ...item, ...liked.get(String(item.id)) } : item));
  }).catch(() => {});
}

function plazaRequestKey() {
  return JSON.stringify([plaza.page, plaza.filter, plaza.query, plaza.category, activeTag.value]);
}

async function loadPlazaMessages({ force = false, anchorId = null, background = false } = {}) {
  const revision = ++plazaRequestRevision;
  const atStart = new Map(successfulLikes);
  const owner = user.value?.id || '';
  if (!background) plaza.loading = true;
  if (!background) plaza.loadError = '';
  try {
    const result = await loadPlazaPage({ page: plaza.page, sort: plaza.filter, category: plaza.category, search: plaza.query, tag: activeTag.value, anchorId }, { force });
    if (revision !== plazaRequestRevision || owner !== (user.value?.id || '')) return;
    for (const item of result.messages || []) {
      const key = String(item.id);
      if (atStart.get(key) === successfulLikes.get(key)) successfulLikes.delete(key);
    }
    plaza.loadError = '';
    plaza.messages = keepLikeResults(result.messages || []);
    plaza.activity = result.activity || [];
    plaza.pagination = result.pagination;
    if (!background) plaza.repliesExpanded = {};
    plaza.repliesLoaded = {};
    plaza.repliesCursor = {};
    plaza.repliesError = {};
    plaza.repliesLoading = {};
    applyingPlazaPage = true;
    plaza.page = result.pagination.page;
    plazaLoadedAt = Date.now();
    plazaLoadedRequest = plazaRequestKey();
    nextTick(() => { applyingPlazaPage = false; });
    hydratePlazaMessages(plaza.messages, revision);
    if (background) {
      for (const message of result.messages || []) {
        if (!message.parent_id && plaza.repliesExpanded[message.id]) void fetchPlazaReplies(message.id);
      }
    }
    if (result.anchor_id) nextTick(plazaSyncPageWithHash);
  } catch (error) {
    if (revision !== plazaRequestRevision) return;
    if (background) return;
    plaza.messages = [];
    plaza.loadError = error.message || props.t.plazaLoadFailed;
  } finally {
    if (revision === plazaRequestRevision) plaza.loading = false;
  }
}

function schedulePlazaReload(delay = 0) {
  if (!plazaMounted) return;
  // Invalidate a response as soon as the filter changes, before debounce ends.
  ++plazaRequestRevision;
  reloadDelay.value = delay;
  reloadPlaza();
}

async function fetchPlazaReplies(rootId, more = false) {
  if (plaza.repliesLoading[rootId]) return;
  const revision = plazaRequestRevision;
  plaza.repliesLoading[rootId] = true;
  plaza.repliesError[rootId] = '';
  try {
    const result = await loadPlazaReplies(rootId, more ? plaza.repliesCursor[rootId] : null);
    if (revision !== plazaRequestRevision) return;
    const merged = new Map(plaza.messages.map(item => [String(item.id), item]));
    for (const reply of result.replies) merged.set(String(reply.id), { ...merged.get(String(reply.id)), ...reply });
    plaza.messages = keepLikeResults([...merged.values()]);
    plaza.repliesLoaded[rootId] = true;
    plaza.repliesCursor[rootId] = result.next_before_id;
    hydratePlazaMessages(plaza.messages, revision);
  } catch (error) {
    if (revision === plazaRequestRevision) plaza.repliesError[rootId] = error.message || props.t.plazaLoadFailed;
  } finally { if (revision === plazaRequestRevision) delete plaza.repliesLoading[rootId]; }
}

function plazaReplyTarget(reply) {
  const target = threads.value.target(reply);
  return { ...target, id: target.id || (target.name ? reply.reply_to_id : null) };
}

let topicsRequestRevision = 0;
async function loadTrendingTopics() {
  const revision = ++topicsRequestRevision;
  plaza.topicsLoading = true;
  plaza.topicsError = '';
  try {
    const response = await apiFetch('/api/messages/topics?limit=8');
    const result = await parseResponse(response);
    if (revision !== topicsRequestRevision) return;
    if (!result.success) throw new Error(result.message || props.t.plazaLoadFailed);
    plaza.topics = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    if (revision !== topicsRequestRevision) return;
    plaza.topics = [];
    plaza.topicsError = error.message || props.t.plazaLoadFailed;
  } finally {
    if (revision === topicsRequestRevision) plaza.topicsLoading = false;
  }
}

function upsertPlazaMessage(message) {
  if (!message?.id) return;
  const normalized = { ...message, article_id: message.article_id || null };
  const index = plaza.messages.findIndex((item) => item.id === normalized.id);
  if (index >= 0) {
    plaza.messages.splice(index, 1, { ...plaza.messages[index], ...normalized });
    return;
  }
  plaza.messages.unshift(normalized);
  if (normalized.user_id) hydrateUserLevels([normalized.user_id]).catch(() => {});
}

function patchPlazaMessage(message) {
  if (!message?.id) return;
  const index = plaza.messages.findIndex((item) => item.id === message.id);
  if (index >= 0) plaza.messages.splice(index, 1, { ...plaza.messages[index], ...message });
}

async function refreshPlaza({ force = true, background = false } = {}) {
  session.value = getSession();
  if (force) clearPlazaMessageCache();
  loadPlazaStats();
  loadTrendingTopics();
  const anchorId = String(location.hash || '').match(/^#msg-(\d+)$/)?.[1] || null;
  // Public messages never wait for session recovery, levels, likes or topics.
  const messages = loadPlazaMessages({ force, anchorId, background });
  if (!session.value) loadCurrentSession().then(() => {
    if (!plazaMounted) return;
    session.value = getSession();
    hydratePlazaMessages(plaza.messages);
    if (plaza.loading && session.value) loadPlazaMessages({ anchorId });
  }).catch(() => {});
  await messages;
}

async function plazaSubmitMessage(content, post = freshCard()) {
  if (composing.value) return false;
  const owner = user.value?.id;
  messageModeration.value = null;
  if (!isAuthed.value) {
    go('/login');
    return false;
  }
  if (!content.trim()) {
    showPlazaToast(props.t.contentRequired, 'error');
    return false;
  }
  composing.value = true;
  try {
    const response = await authFetch('/api/messages', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content: content.trim(), category: post.category || 'auto', title: post.title.trim(), gallery_id: post.asset?.id || null })
    });
    const result = await parseResponse(response);
    if (user.value?.id !== owner) return false;
    messageModeration.value = result.moderation || null;
    if (!result.success) throw new Error(result.message || props.t.publishFailed);
    if (result.growth) applyGrowthResult(result.growth);
    showPlazaToast(result.moderation?.status === 'pending' ? '已提交，等待人工审核。请查看原因提示。' : result.message || (isEn.value ? 'Message submitted.' : '留言已提交'));
    if (result.data?.id && (result.data.status || 'approved') === 'approved') {
      clearPlazaMessageCache();
      applyingPlazaPage = true;
      plaza.page = 1;
      nextTick(() => { applyingPlazaPage = false; });
      await loadPlazaMessages({ force: true });
      followPublication(result.data.id);
      loadTrendingTopics();
    }
    loadPlazaStats();
    if (post === card.value && content === composerDraft.value) {
      composerDraft.value = '';
      card.value = freshCard();
      if (result.moderation?.status !== 'pending') composeOpen.value = false;
    }
    return true;
  } catch (error) {
    showPlazaToast(messageModeration.value?.status === 'rejected' ? '未能提交，请查看原因提示。' : error.message || props.t.publishFailed, 'error');
    return false;
  } finally { composing.value = false; }
}

async function plazaSubmitReply(parentId, content) {
  replyModeration[parentId] = null;
  if (!isAuthed.value) {
    go('/login');
    return false;
  }
  if (!content.trim()) {
    showPlazaToast(props.t.replyContentRequired, 'error');
    return false;
  }
  try {
    const response = await authFetch(`/api/messages/${parentId}/reply`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content: content.trim() })
    });
    const result = await parseResponse(response);
    replyModeration[parentId] = result.moderation || null;
    if (!result.success) throw new Error(result.message || props.t.replyFailed);
    if (result.growth) applyGrowthResult(result.growth);
    showPlazaToast(result.moderation?.status === 'pending' ? '回复已提交，等待人工审核。请查看原因提示。' : result.message || (isEn.value ? 'Reply submitted.' : '回复已提交'));
    if (result.data?.id && (result.data.status || 'approved') === 'approved') {
      clearPlazaMessageCache();
      const rootId = threads.value.rootId(parentId);
      upsertPlazaMessage(result.data);
      const root = plaza.messages.find(item => String(item.id) === rootId);
      if (root) root.reply_count = Number(root.reply_count || 0) + 1;
      if (rootId) {
        plaza.repliesExpanded[rootId] = true;
        fetchPlazaReplies(rootId);
      }
      loadTrendingTopics();
    }
    delete replyDrafts[parentId];
    plaza.replyOpen = { ...plaza.replyOpen, [parentId]: false };
    const rootId = threads.value.rootId(parentId);
    if (rootId) plaza.repliesExpanded[rootId] = true;
    return true;
  } catch (error) {
    showPlazaToast(replyModeration[parentId]?.status === 'rejected' ? '未能提交，请查看原因提示。' : error.message || props.t.replyFailed, 'error');
    return false;
  }
}

async function plazaLikeMessage(id) {
  if (!isAuthed.value) {
    go('/login');
    return;
  }
  const current = plaza.messages.find((item) => item.id === id);
  if (!current || pendingLikes[id]) return;
  const liking = !current.viewer_liked;
  const owner = user.value?.id;
  const previous = { viewer_liked: Boolean(current.viewer_liked), like_count: Number(current.like_count || 0) };
  pendingLikes[id] = { viewer_liked: liking, like_count: Math.max(0, previous.like_count + (liking ? 1 : -1)) };
  patchPlazaMessage({ id, ...pendingLikes[id] });
  try {
    const response = await authFetch(`/api/messages/${id}/like`, {
      method: liking ? 'POST' : 'DELETE',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.likeFailed);
    if (owner !== user.value?.id) return;
    if (result.growth) applyGrowthResult(result.growth);
    clearPlazaMessageCache();
    const saved = { viewer_liked: result.data.viewer_liked, like_count: result.data.like_count };
    successfulLikes.set(String(id), saved);
    patchPlazaMessage({ id, ...saved });
    if (liking) showPlazaToast(props.t.likedToast);
    return liking && saved.viewer_liked;
  } catch (error) {
    if (owner !== user.value?.id) return;
    patchPlazaMessage({ id, ...previous });
    showPlazaToast(error.message || props.t.likeFailed, 'error');
  } finally {
    if (owner === user.value?.id) delete pendingLikes[id];
  }
}

async function plazaCopyLink(id) {
  const url = `${location.origin}/plaza#msg-${id}`;
  try {
    await navigator.clipboard.writeText(url);
    showPlazaToast(props.t.linkCopied);
  } catch (_) {
    location.hash = `msg-${id}`;
    showPlazaToast(props.t.linkCopied);
  }
}

function plazaToggleReply(id) {
  session.value = getSession();
  if (!isAuthed.value) {
    go('/login');
    return;
  }
  plaza.replyOpen = { ...plaza.replyOpen, [id]: !plaza.replyOpen[id] };
}

function plazaToggleReplies(id) {
  plaza.repliesExpanded[id] = !plaza.repliesExpanded[id];
  if (plaza.repliesExpanded[id] && !plaza.repliesLoaded[id]) fetchPlazaReplies(id);
}

function plazaOpenProfile(username) {
  const value = String(username || '').trim();
  if (!value) return;
  emit('go', `/users/${encodeURIComponent(value)}`);
}

function plazaSelectTopic(topic) {
  activeTag.value = '';
  const value = String(topic || '').trim();
  if (!value) return;
  plaza.query = `#${value}`;
  plaza.filter = 'latest';
  if (route.query.topic !== value) router.replace({ query: { ...route.query, topic: value }, hash: route.hash });
}

function clearPlazaSearch() {
  activeTag.value = '';
  plaza.query = '';
  plazaSearch.value?.focus({ preventScroll: true });
  if (route.query.topic) router.replace({ query: { ...route.query, topic: undefined }, hash: route.hash });
}

function startMessage() {
  if (!isAuthed.value) return go('/login?redirect=%2Fplaza');
  composeOpen.value = true;
}

function plazaOpenActivity(id) {
  activeTag.value = '';
  plaza.query = '';
  plaza.filter = 'latest';
  plaza.category = '';
  router.replace({ query: { ...route.query, topic: undefined }, hash: `#msg-${id}` })
    .then(plazaSyncPageWithHash);
}

function applyRouteTopic() {
  if (route.name !== 'plaza') return;
  const topic = Array.isArray(route.query.topic) ? route.query.topic[0] : route.query.topic;
  if ((topic || '') === appliedTopic) return;
  if (topic) plazaSelectTopic(topic);
  else if (appliedTopic) plaza.query = '';
  appliedTopic = topic || '';
}

function isPlazaMessageLiked(message) {
  return Boolean(message?.viewer_liked);
}

function plazaInitial(name) {
  return nameInitial(name, fallback.value.visitor);
}

function plazaAvatarAlt(name) {
  return `${name || fallback.value.anonymous} avatar`;
}

function plazaFormatDate(value) {
  if (!value) return '-';
  return formatDateTime(value, isEn.value ? 'en-US' : (isZh.value ? 'zh-CN' : 'ja-JP'));
}

function plazaFormatRelative(value) {
  const diff = Math.max(0, Date.now() - (parseAppDate(value)?.getTime() || Date.now()));
  const min = Math.floor(diff / 60000);
  if (min < 1) return fallback.value.justNow;
  if (min < 60) return `${min} ${fallback.value.minutesAgo}`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} ${fallback.value.hoursAgo}`;
  return `${Math.floor(hour / 24)} ${fallback.value.daysAgo}`;
}

function plazaFormatNumber(value) {
  return Number(value || 0).toLocaleString(isEn.value ? 'en-US' : (isZh.value ? 'zh-CN' : 'ja-JP'));
}

function plazaMessageNumber(id) {
  return plazaFormatNumber(plazaMessageNumbers.value[id] || id);
}

function plazaFormatUptime(seconds) {
  const total = Math.floor(Number(seconds || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  if (isEn.value) return days > 0 ? `${days}d ${hours}h` : `${hours}h`;
  if (isZh.value) return days > 0 ? `${days}\u5929${hours}\u65f6` : `${hours}\u65f6`;
  return days > 0 ? `${days}\u65e5${hours}\u6642\u9593` : `${hours}\u6642\u9593`;
}

watch(() => user.value?.id, (current, previous) => {
  if (current === previous) return;
  successfulLikes.clear();
  expandedTags.value.clear();
  saves.clear();
  for (const id of Object.keys(savePending)) delete savePending[id];
  card.value = freshCard();
  if (['mine','saved'].includes(plaza.filter)) {
    plaza.messages = [];
    plaza.filter = 'latest';
  }
  for (const id of Object.keys(pendingLikes)) delete pendingLikes[id];
  composerDraft.value = '';
  composeOpen.value = false;
  messageActions.value = null;
});
watch(() => [route.path, route.query.compose, isAuthed.value], ([path, intent, ready]) => {
  if (path !== '/plaza' || intent !== '1' || !ready) return;
  composeOpen.value = true;
  router.replace({ path, query: { ...route.query, compose: undefined }, hash: route.hash });
}, { immediate: true, flush: 'post' });
watch(() => [plaza.filter, plaza.query, plaza.category, activeTag.value], (current, previous) => {
  applyingPlazaPage = true;
  plaza.page = 1;
  nextTick(() => { applyingPlazaPage = false; });
  schedulePlazaReload(current[1] !== previous[1] ? 180 : 0);
});
watch(() => plaza.page, () => { if (!applyingPlazaPage) schedulePlazaReload(); });
watch(() => route.query.topic, applyRouteTopic, { immediate: true });
watch(() => route.hash, plazaSyncPageWithHash, { flush: 'post' });
onMounted(() => {
  plazaMounted = true;
  window.addEventListener('hashchange', plazaSyncPageWithHash);
  refreshPlaza({ force: false });
});
onActivated(() => {
  if (plazaMounted) return;
  plazaMounted = true;
  session.value = getSession();
  window.addEventListener('hashchange', plazaSyncPageWithHash);
  applyRouteTopic();
  reloadPlaza.cancel();
  const changed = plazaRequestKey() !== plazaLoadedRequest;
  if (!plaza.loading && (changed || Date.now() - plazaLoadedAt > 30000)) {
    loadPlazaMessages({ background: !changed });
    loadPlazaStats();
    loadTrendingTopics();
  }
  if (route.hash !== renderedHash) nextTick(plazaSyncPageWithHash);
});
function pausePlaza() {
  composeOpen.value = false;
  messageActions.value = null;
  plazaMounted = false;
  reloadPlaza.cancel();
  clearTimeout(plazaToastTimer);
  plazaToast.visible = false;
  window.removeEventListener('hashchange', plazaSyncPageWithHash);
}
onDeactivated(pausePlaza);
onUnmounted(() => {
  pausePlaza();
  ++plazaRequestRevision;
});
useContentTranslationRefresh(() => refreshPlaza({ background: true }));
function chooseFilter(value) {
  if (!value) return;
  if (['mine','saved'].includes(value) && !isAuthed.value) go('/login?redirect=%2Fplaza');
  else plaza.filter = value;
}
</script>

<template>
  <main data-ui-layout="content" class="page edition-page plaza-page">
    <header class="section-heading">
      <TsSectionHeading :title="t.plazaTitle" section="Plaza" />
      <div class="heading-tools">
        <TsButton v-if="isAuthed" ref="composeTrigger" variant="primary" class="plaza-compose-trigger"
          :aria-expanded="composeOpen" aria-haspopup="dialog" @click="startMessage">
          <TsIcon name="penLine" :size="16" />{{ uiText('发动态') }}
        </TsButton>
        <TsButtonLink v-else variant="primary" class="plaza-composer-locked" to="/login?redirect=%2Fplaza%3Fcompose%3D1" :title="designCopy.signIn">
          <TsIcon name="penLine" :size="16" />{{ uiText('发动态') }}
        </TsButtonLink>
      </div>
    </header>
    <div class="plaza-feed-controls">
      <ToggleGroupRoot class="plaza-filters edition-segment" type="single" :model-value="plaza.category"
        :aria-label="t.wallTitle" @update:model-value="value => { if (value !== undefined) { activeTag = ''; plaza.category = value } }">
        <ToggleGroupItem v-for="(label,value) in categoryOptions" :key="value" :value="value" data-ui="choice">{{ label }}</ToggleGroupItem>
      </ToggleGroupRoot>
      <div class="discovery-tools">
        <div class="plaza-search-wrap edition-search" :class="{ filled: plaza.query }" role="search">
          <TsIcon name="search" :size="16" />
          <input ref="plazaSearch" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other"
            data-lpignore="true" data-1p-ignore="true" name="plaza-page-plaza-query-query" v-model="plaza.query" @input="activeTag = ''" class="plaza-search" type="search"
            maxlength="120" :aria-label="designCopy.search" :placeholder="designCopy.search"
            @keydown.esc.prevent="plaza.query ? clearPlazaSearch() : $event.target.blur()" @keydown.enter.prevent="$event.target.blur()">
          <TsIconButton v-if="plaza.query" icon="x" :label="designCopy.clear" @click="clearPlazaSearch" />
        </div>
        <label class="edition-sort">
          <TsIcon name="listFilter" :size="15" />{{ plaza.filter === 'latest' ? uiText('默认排序') : sortOptions[plaza.filter] }}
          <select :value="plaza.filter" :aria-label="uiText('动态排序')" @change="chooseFilter($event.target.value)">
            <option v-for="(label,key) in sortOptions" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
      </div>
    </div>
    <TopicFilter ref="topicFilter" collection="plaza" :active="activeTag" @select="chooseTag" />
    <MobileSheet v-if="isAuthed && composeOpen" open :return-focus="composeTrigger" :title="designCopy.composer" @close="composeOpen = false">
      <PlazaComposer v-model="composerDraft" v-model:card="card" :t="t" :lang="lang" :on-submit="plazaSubmitMessage" />
      <ModerationNotice :feedback="messageModeration" />
      <div v-if="plazaToast.visible" class="ui-inline-message" :role="plazaToast.type === 'error' ? 'alert' : 'status'">{{ plazaToast.text }}</div>
    </MobileSheet>
    <MobileSheet v-if="mobileCompose" :open="Boolean(messageActions)" :return-focus="messageActions?.trigger"
      :title="isEn ? 'Message actions' : isZh ? '留言操作' : 'メッセージの操作'" @close="messageActions = null">
      <div class="sheet-options">
        <TsButton variant="ghost" @click="plazaCopyLink(messageActions.id); messageActions = null">
          <TsIcon name="copy" :size="20" />{{ t.copyLink }}
        </TsButton>
      </div>
    </MobileSheet>
    <section class="plaza-layout edition-columns">
      <section class="plaza-wall" :aria-busy="plaza.loading" :aria-label="t.wallTitle">
        <h2 class="sr-only">{{ t.wallTitle }} · <span class="plaza-count">{{ plazaTotalMessages }}</span></h2>
        <div v-if="plaza.query" class="plaza-active-query"><span>{{ plaza.query }}</span><TsButton variant="secondary" class="ghost-btn" type="button" :aria-label="designCopy.clear" @click="clearPlazaSearch"><TsIcon name="x" :size="14" />{{ designCopy.clear }}</TsButton></div>
        <div v-if="!plaza.loading && plazaMessages.length && (plazaTotalPages > 1 || plaza.query)" class="plaza-result-strip" role="status" aria-live="polite">
          <span>{{ plazaRangeSummary }}</span><span>{{ plazaPageSummary }}</span>
        </div>

        <LoadingSkeleton v-if="plaza.loading" variant="list" :count="PLAZA_PAGE_SIZE" :label="t.plazaConnecting" />
        <div v-else-if="plaza.loadError" class="plaza-empty ui-empty" role="alert">
          <TsIcon name="message" :size="28" />
          <h3>{{ t.loadFailed }}</h3>
          <p>{{ plaza.loadError }}</p>
          <TsButton @click="refreshPlaza()"><TsIcon name="refresh" :size="16" />{{ t.refresh }}</TsButton>
        </div>
        <div v-else-if="!plazaMessages.length" class="plaza-empty ui-empty" role="status">
          <TsIcon :name="hasFilters ? 'search' : 'message'" :size="28" />
          <template v-if="hasFilters">
            <h3>{{ t.noMessages }}</h3>
            <p>{{ isEn ? 'Try another keyword or clear the filters.' : isZh ? '换个关键词试试，或清除筛选条件。' : '別のキーワードを試すか、絞り込みを解除してください。' }}</p>
            <TsButton @click="clearPlazaSearch(); plaza.filter = 'latest'; plaza.category = ''">{{ designCopy.allMessages }}</TsButton>
          </template>
          <template v-else>
            <h3>{{ isEn ? 'No messages yet' : isZh ? '还没有留言' : 'まだ投稿はありません' }}</h3>
            <p>{{ designCopy.composerNote }}</p>
            <TsButton v-if="isAuthed" @click="startMessage">{{ t.publish }}</TsButton>
            <TsButtonLink v-else to="/login?redirect=%2Fplaza">{{ designCopy.signIn }}</TsButtonLink>
          </template>
        </div>
        <div v-else class="plaza-messages plaza-message-region">
          <article v-for="msg in pagedPlazaMessages" :id="'msg-' + msg.id" :key="msg.id" class="plaza-msg-card" data-scroll-reveal="off">
            <div class="edition-row plaza-entry" :class="{ 'has-media': msg.gallery_id }">
              <div class="entry-text">
                <div class="entry-byline">
                  <TsButton data-ui-part="row" class="journal-author plaza-author-link" @click="plazaOpenProfile(msg.author)">
                    <span class="journal-avatar">
                      <span>{{ plazaInitial(msg.author_nickname || msg.author) }}</span>
                      <img v-if="msg.avatar" :src="msg.avatar" alt="" width="26" height="26" loading="lazy" decoding="async" @error="$event.target.hidden = true">
                    </span>
                    <span>{{ msg.author_nickname || msg.author || fallback.anonymous }}</span>
                  </TsButton>
                  <span class="edition-topic" :data-hue="msg.category === 'creative' ? 'sea' : 'neutral'">{{ categoryOptions[msg.category] || uiText('闲聊') }}</span>
                  <UserLevelBadge v-if="msg.user_id" :level="userLevel(msg.user_id)" :lang="lang" compact :show-title="false" />
                  <time :datetime="msg.created_at" :title="plazaFormatDate(msg.created_at)">{{ plazaFormatRelative(msg.created_at) }} · #{{ plazaMessageNumber(msg.id) }}</time>
                </div>
                <h3 v-if="postTitle(msg)" class="plaza-post-title"><SocialText :content="postTitle(msg)" @mention="plazaOpenProfile" @topic="plazaSelectTopic" /></h3>
                <SocialText
                  class="plaza-msg-content" :class="{ 'single-thought': !postTitle(msg) && msg.content.length <= 44 }"
                  :content="postBody(msg)" @mention="plazaOpenProfile" @topic="plazaSelectTopic"
                />
                <div v-if="msg.ai_tags?.length" class="card-topics">
                  <TsButton v-for="tag in expandedTags.has(msg.id) ? msg.ai_tags : msg.ai_tags.slice(0,4)" :key="tag" size="sm" variant="quiet" @click="chooseTag(tag)">#{{ uiText(tag) }}</TsButton>
                  <TsButton v-if="msg.ai_tags.length > 4" variant="quiet" size="sm" class="toggle-topics"
                    :aria-expanded="expandedTags.has(msg.id)" :aria-label="expandedTags.has(msg.id) ? uiText('收起标签') : uiText('展开标签')"
                    @click="expandedTags.has(msg.id) ? expandedTags.delete(msg.id) : expandedTags.add(msg.id)">
                    {{ expandedTags.has(msg.id) ? uiText('收起') : '+' + (msg.ai_tags.length - 4) }}
                  </TsButton>
                </div>
              </div>
              <RouterLink v-if="msg.gallery_id" :to="'/gallery?image=' + encodeURIComponent(msg.gallery_id)"
                class="entry-cover" :aria-label="uiText('查看配图')">
                <TsArtwork :source="'/api/assets/proxy/' + encodeURIComponent(msg.gallery_id)" sizes="(max-width: 960px) 27vw, 228px" />
                <TsIcon name="image" :size="23" />
              </RouterLink>
              <div class="plaza-msg-footer entry-reactions">
                <LikeButton data-ui-part="row" class="like-btn" :class="{ liked: isPlazaMessageLiked(msg) }"
                  :pressed="isPlazaMessageLiked(msg)" :aria-label="t.like + ' ' + (msg.like_count || 0)"
                  :aria-busy="Boolean(pendingLikes[msg.id])" :disabled="Boolean(pendingLikes[msg.id])"
                  :icon-size="16" :toggle="() => plazaLikeMessage(msg.id)">{{ msg.like_count || 0 }}</LikeButton>
                <TsButton data-ui-part="row" :aria-label="t.reply + ' ' + (msg.reply_count || 0)" @click="plazaToggleReply(msg.id)">
                  <TsIcon name="message" :size="15" />{{ msg.reply_count || 0 }}
                </TsButton>
                <TsButton data-ui-part="row" v-if="mobileCompose" class="plaza-more-action" :aria-label="isEn ? 'More message actions' : '更多留言操作'"
                  @click="messageActions = { id: msg.id, trigger: $event.currentTarget }"><TsIcon name="ellipsis" :size="16" /></TsButton>
                <TsButton v-else data-ui-part="row" class="plaza-copy-action" :aria-label="t.copyLink" :title="t.copyLink" @click="plazaCopyLink(msg.id)">
                  <TsIcon name="copy" :size="15" />
                </TsButton>
                <TsToggle class="entry-save" data-ui-part="row" :pressed="!!saved(msg)" :disabled="Boolean(savePending[msg.id])"
                  :aria-label="saved(msg) ? uiText('取消收藏') : uiText('收藏动态')" @update:pressed="savePost(msg)">
                  <TsIcon :name="savePending[msg.id] ? 'loader' : 'bookmark'" :size="17" />
                </TsToggle>
              </div>
            </div>
            <div v-if="plaza.replyOpen[msg.id]" class="plaza-reply-form">
              <PlazaReplyForm v-model="replyDrafts[msg.id]" :t="t" :lang="lang" :target="msg" :msg-id="msg.id" :on-submit="plazaSubmitReply" @cancel="plazaToggleReply(msg.id)" />
            </div>
            <ModerationNotice :feedback="replyModeration[msg.id]" />
            <div v-if="(msg.replies || []).length" :id="'plaza-replies-' + msg.id" class="plaza-replies">
              <div v-for="reply in plazaVisibleReplies(msg)" :id="'msg-' + reply.id" :key="reply.id" class="plaza-reply-card" :class="{ 'is-preview': !plaza.repliesExpanded[msg.id] }">
                <div class="plaza-msg-meta" style="margin-bottom:0.45rem;">
                  <div class="plaza-msg-author">
                    <TsButton variant="quiet" class="plaza-author-link" type="button" @click="plazaOpenProfile(reply.author)">
                    <div class="plaza-avatar small">
                      <img v-if="reply.avatar" :src="reply.avatar" :alt="plazaAvatarAlt(reply.author_nickname || reply.author)" loading="lazy" decoding="async">
                      <span v-else>{{ plazaInitial(reply.author_nickname || reply.author) }}</span>
                    </div>
                    <div>
                      <div class="plaza-author-heading"><span class="plaza-author-name">{{ reply.author_nickname || reply.author || fallback.anonymous }}</span>
                      <UserLevelBadge v-if="reply.user_id" :level="userLevel(reply.user_id)" :lang="lang" compact :show-title="false" /></div>
                      <div class="plaza-msg-date">{{ plazaFormatDate(reply.created_at) }}</div>
                    </div>
                    </TsButton>
                  </div>
                </div>
                <ReplyRecipient :target="plazaReplyTarget(reply)" prefix="msg" :lang="lang" />
                <span v-if="!plaza.repliesExpanded[msg.id]" class="plaza-msg-content" style="margin-bottom:0;">{{ reply.content }}</span>
                <SocialText
                  v-else
                  class="plaza-msg-content"
                  style="margin-bottom:0;"
                  :content="reply.content"
                  @mention="plazaOpenProfile"
                  @topic="plazaSelectTopic"
                />
                <div class="plaza-msg-footer">
                  <TsButton variant="quiet" class="icon-btn" type="button" :aria-label="`${replyLabels.to} ${reply.author_nickname || reply.author || replyLabels.unknown}`" @click="plazaToggleReply(reply.id)"><TsIcon name="message" :size="15" /><span>{{ t.reply }}</span></TsButton>
                </div>
                <div v-if="plaza.replyOpen[reply.id]" class="plaza-reply-form">
                  <PlazaReplyForm v-model="replyDrafts[reply.id]" :t="t" :lang="lang" :target="reply" :msg-id="reply.id" :on-submit="plazaSubmitReply" @cancel="plazaToggleReply(reply.id)" />
                </div>
                <ModerationNotice :feedback="replyModeration[reply.id]" />
              </div>
            </div>
            <TsButton variant="secondary"
              v-if="(msg.replies || []).length"
              class="plaza-replies-toggle"
              type="button"
              :aria-expanded="Boolean(plaza.repliesExpanded[msg.id])"
              :aria-controls="'plaza-replies-' + msg.id"
              @click="plazaToggleReplies(msg.id)"
            >
              <span>{{ plazaRepliesToggleLabel(msg) }}</span>
              <TsIcon :name="plaza.repliesExpanded[msg.id] ? 'chevronUp' : 'chevronDown'" :size="16" />
            </TsButton>
            <p v-if="plaza.repliesError[msg.id]" class="ui-inline-message ui-actions" role="alert">{{ plaza.repliesError[msg.id] }}<TsButton @click="fetchPlazaReplies(msg.id, Boolean(plaza.repliesCursor[msg.id]))">{{ t.refresh }}</TsButton></p>
            <TsButton v-else-if="plaza.repliesExpanded[msg.id] && (plaza.repliesCursor[msg.id] || plaza.repliesLoading[msg.id])" class="ghost-btn plaza-replies-more" :loading="plaza.repliesLoading[msg.id]" @click="fetchPlazaReplies(msg.id, true)">{{ isEn ? 'Load more replies' : isZh ? '加载更多回复' : '返信をもっと見る' }}</TsButton>
          </article>
          <nav v-if="plazaTotalPages > 1" class="plaza-pagination" aria-label="Plaza messages pagination">
            <div class="plaza-pagination-info">{{ plazaPageSummary }}</div>
            <div class="plaza-pagination-controls">
              <TsButton variant="secondary"
                class="plaza-page-btn plaza-page-nav"
                type="button"
                :disabled="plazaCurrentPage <= 1"
                @click="plazaSetPage(plazaCurrentPage - 1)"
              >
                {{ fallback.prevPage }}
              </TsButton>
              <template v-for="item in plazaPageItems" :key="item">
                <span v-if="isPlazaPageGap(item)" class="plaza-page-gap">...</span>
                <TsButton variant="secondary"
                  v-else
                  class="plaza-page-btn"
                  :class="{ active: item === plazaCurrentPage }"
                  type="button"
                  :aria-current="item === plazaCurrentPage ? 'page' : undefined"
                  :aria-label="`${fallback.jumpToPage} ${item}`"
                  @click="plazaSetPage(item)"
                >
                  {{ item }}
                </TsButton>
              </template>
              <TsButton variant="secondary"
                class="plaza-page-btn plaza-page-nav"
                type="button"
                :disabled="plazaCurrentPage >= plazaTotalPages"
                @click="plazaSetPage(plazaCurrentPage + 1)"
              >
                {{ fallback.nextPage }}
              </TsButton>
            </div>
          </nav>
        </div>
      </section>

      <aside class="plaza-side" :aria-label="designCopy.info">
        <section class="plaza-trending">
          <header class="edition-bar">
            <TsSectionLabel icon="message" tone="sea">{{ uiText('热门话题') }}</TsSectionLabel>
            <TsIconButton class="plaza-refresh-btn" icon="refresh" :disabled="plaza.loading" :label="designCopy.refresh" @click="refreshPlaza()" />
          </header>
          <div class="plaza-topic-list" :aria-busy="plaza.topicsLoading">
            <LoadingSkeleton v-if="plaza.topicsLoading" variant="topics" :count="3" :label="t.syncing" />
            <div v-else-if="plaza.topicsError" class="plaza-topic-empty ui-inline-message ui-actions" role="alert">
              {{ plaza.topicsError }}<TsButton size="sm" @click="loadTrendingTopics">{{ t.refresh }}</TsButton>
            </div>
            <template v-else>
              <ToggleGroupRoot v-if="plaza.topics.length" class="edition-panel edition-ranking" type="single" orientation="vertical" :aria-label="designCopy.topics"
                :model-value="plaza.query?.startsWith('#') ? plaza.query.slice(1) : null" @update:model-value="plazaSelectTopic">
                <ToggleGroupItem v-for="(topic,i) in plaza.topics" :key="topic.topic" :value="topic.topic" class="plaza-topic-chip" data-ui-part="row">
                  <b>{{ String(i+1).padStart(2,'0') }}</b><span>#{{ topic.topic }} · {{ plazaFormatNumber(topic.count) }} {{ designCopy.topicCount }}</span><TsIcon name="arrowUpRight" :size="15" />
                </ToggleGroupItem>
              </ToggleGroupRoot>
              <div v-else-if="suggested.length" class="edition-ranking edition-panel">
                <a v-for="(item,i) in suggested" :key="item.id" :href="'#msg-'+item.id" @click.prevent="plazaOpenActivity(item.id)">
                  <b>{{ String(i+1).padStart(2,'0') }}</b><span>{{ postTitle(item) || item.content }}</span><TsIcon name="arrowUpRight" :size="15" />
                </a>
              </div>
              <div v-else class="plaza-topic-empty">{{ isEn ? 'No topics yet. Try posting #TsukuyomiTea#' : isZh ? '还没有话题，试试发布 #月读茶会#' : '最初の #話題# を投稿してみましょう。' }}</div>
            </template>
          </div>
        </section>
        <RouterLink class="edition-invite" to="/room">
          <img :src="siteArt.galleryCover" width="432" height="184" alt="" loading="lazy" decoding="async">
          <div><span lang="en">Yachiyo Room</span><h3>{{ uiText('与八千代聊天') }}</h3></div>
          <TsIcon name="arrowUpRight" :size="18" />
        </RouterLink>
        <TsButtonLink class="plaza-chatroom-link" to="/chatroom"><TsIcon name="message" :size="17" />{{ uiText('月读聊天室') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        <details class="panel plaza-discovery">
          <summary class="plaza-disclosure-heading"><span><TsIcon name="compass" :size="18" />{{ designCopy.sites }}</span><TsIcon name="chevronDown" :size="16" /></summary>
          <div class="plaza-friends">
            <a v-for="f in friends" :key="f.url" class="plaza-friend-card" :href="f.url" :target="f.external ? '_blank' : undefined" :rel="f.external ? 'noopener noreferrer' : undefined" @click="f.url.startsWith('/') && !f.external && ($event.preventDefault(), go(f.url))">
              <TsIcon :name="f.external ? 'code' : f.url === '/stage' ? 'book' : 'image'" :size="22" />
              <div><div class="plaza-friend-name">{{ f.name }}</div><div class="plaza-friend-desc">{{ f.desc }}</div></div>
              <TsIcon name="chevronRight" :size="16" />
            </a>
          </div>
          <div class="plaza-friend-actions ui-actions"><TsButtonLink variant="secondary" class="ghost-btn" href="/friend-links" @click.prevent="go('/friend-links')">{{ designCopy.directory }}</TsButtonLink><TsButtonLink variant="secondary" class="ghost-btn" href="/friend-links/apply" @click.prevent="go('/friend-links/apply')"><TsIcon name="plus" :size="14" />{{ designCopy.apply }}</TsButtonLink></div>
        </details>
        <details class="panel plaza-info">
          <summary class="plaza-disclosure-heading"><span><TsIcon name="info" :size="18" />{{ designCopy.info }}</span><TsIcon name="chevronDown" :size="16" /></summary>
          <div class="plaza-info-content">
            <section><h3>{{ t.activity }}</h3><div class="plaza-activities">
              <p v-if="!plazaActivity.length" class="plaza-topic-empty">{{ plaza.loading ? t.syncing : plaza.loadError || t.plazaJustOpened }}</p>
              <a v-for="item in plazaActivity" :key="item.id" class="plaza-activity-item" :href="'#msg-' + item.id" @click.prevent="plazaOpenActivity(item.id)"><TsIcon name="message" :size="14" /><span>{{ item.author_nickname || item.author || fallback.visitor }} {{ item.parent_id ? fallback.replied : fallback.posted }}<small>{{ plazaFormatRelative(item.created_at) }}</small></span></a>
            </div></section>
            <section><h3>{{ t.rulesTitle }}</h3><div class="plaza-rules"><p>{{ t.rule1 }}</p><p>{{ plazaCopy.friendRule }}</p><p>{{ t.rule3 }}</p></div></section>
            <section class="plaza-stats" :aria-label="t.plazaStatusLabel">
              <div class="plaza-stat-card"><div class="plaza-stat-label">{{ t.statsArticles }}</div><div class="plaza-stat-value">{{ plazaFormatNumber(plaza.stats?.articles) }}</div></div>
              <div class="plaza-stat-card"><div class="plaza-stat-label">{{ t.statsUsers }}</div><div class="plaza-stat-value">{{ plazaFormatNumber(plaza.stats?.users) }}</div></div>
              <div class="plaza-stat-card"><div class="plaza-stat-label">{{ t.statsMessages }}</div><div class="plaza-stat-value">{{ plazaFormatNumber(plaza.stats?.messages) }}</div></div>
              <div class="plaza-stat-card"><div class="plaza-stat-label">{{ t.statsUptime }}</div><div class="plaza-stat-value">{{ plazaFormatUptime(plaza.stats?.uptime) }}</div></div>
            </section>
            <div class="plaza-status-line"><span>{{ t.plazaStatusLabel }}</span><span class="plaza-status-value">{{ plaza.loading ? t.syncing : plaza.loadError ? t.plazaLoadFailed : t.online }}</span></div>
          </div>
        </details>
      </aside>
    </section>

    <div v-if="plazaToast.visible && !composeOpen" class="plaza-toast show" :class="plazaToast.type" :role="plazaToast.type === 'error' ? 'alert' : 'status'">{{ plazaToast.text }}</div>
  </main>
</template>
