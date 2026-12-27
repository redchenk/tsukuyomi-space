<script setup>
import OperationsFrame from '../components/OperationsFrame.vue';
import TsArtwork from '../components/TsArtwork.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../components/TsButton.vue';
import { computed, onMounted, onUnmounted, reactive, watch } from 'vue';
import { authFetch, authHeaders, getSession, noStoreUrl, parseResponse } from '../api/client';
import { useRoute, useRouter } from 'vue-router';
import TsIcon from '../components/TsIcon.vue';
import { driftCopy } from '../data/driftCopy';
import { formatDateTime } from '../utils/time';

const props = defineProps({
  lang: { type: String, default: 'zh' },
  user: { type: Object, default: null }
});

const emit = defineEmits(['go']);
const route = useRoute();
const router = useRouter();

const tabs = [
  { id: 'articles', label: '文章', icon: 'fileText' },
  { id: 'messages', label: '留言', icon: 'message' },
  { id: 'galleryComments', label: '图片评论', icon: 'message' },
  { id: 'gallery', label: '图库', icon: 'image' },
  { id: 'attachments', label: '附件', icon: 'paperclip' },
  { id: 'drift', label: '星海来信', icon: 'moonStar' }
];
const contentTabs = tabs.filter(tab => tab.id !== 'drift');
const activeLabel = computed(() => tabs.find(item => item.id === state.active)?.label);
const messageFilters = [
  { id: 'all', label: '全部' },
  { id: 'pending', label: '待审核' },
  { id: 'approved', label: '已通过' }
];

const state = reactive({
  checking: true,
  loading: false,
  access: 'checking',
  admin: null,
  active: tabs.some(tab => tab.id === route.query.tab) ? route.query.tab : 'articles',
  drift: [],
  driftCount: null,
  search: '',
  messageFilter: 'all',
  articleFilter: '',
  message: '',
  messageType: 'success',
  error: '',
  busyKey: '',
  articles: [],
  messages: [],
  gallery: [],
  attachments: [],
  summary: {
    articles: 0,
    galleryComments: { all: 0, pending: 0, approved: 0 },
    messages: { all: 0, pending: 0, approved: 0 },
    gallery: 0,
    attachments: 0
  },
  pagination: {
    articles: { page: 1, limit: 10, total: 0, totalPages: 1 },
    galleryComments: { page: 1, limit: 10, total: 0, totalPages: 1 },
    messages: { page: 1, limit: 10, total: 0, totalPages: 1 },
    gallery: { page: 1, limit: 12, total: 0, totalPages: 1 },
    attachments: { page: 1, limit: 12, total: 0, totalPages: 1 },
    drift: { page: 1, limit: 10, total: 0, totalPages: 1 }
  }
});

let searchTimer = 0;
let listRequestId = 0;

const sessionUser = computed(() => props.user || getSession()?.user || null);
const isAllowedRole = computed(() => ['admin', 'super_admin'].includes(state.admin?.role || sessionUser.value?.role));
const tabCounts = computed(() => ({
  articles: state.summary.articles,
  messages: state.summary.messages.all,
  galleryComments: state.summary.galleryComments.all,
  gallery: state.summary.gallery,
  attachments: state.summary.attachments,
  drift: state.driftCount
}));
const currentPagination = computed(() => state.pagination[state.active]);
const pageNumbers = computed(() => {
  const total = currentPagination.value.totalPages;
  if (total <= 1) return [1];
  const start = Math.max(1, Math.min(currentPagination.value.page - 2, total - 4));
  const end = Math.min(total, start + 4);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
});

function showMessage(message, type = 'success') {
  state.message = message;
  state.messageType = type;
}

async function adminApi(path, options = {}) {
  const response = await authFetch(path, {
    ...options,
    headers: authHeaders({
      Accept: 'application/json',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }),
    cache: String(options.method || 'GET').toUpperCase() === 'GET' ? 'no-store' : options.cache
  });
  const result = await parseResponse(response);
  if (!response.ok || !result.success) {
    const error = new Error(result.message || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return result.data;
}

function normalizedAssets(payload) {
  return Array.isArray(payload?.assets) ? payload.assets : [];
}

function applyPagination(tab, pagination = {}) {
  const current = state.pagination[tab];
  current.page = Number(pagination.page || current.page);
  current.limit = Number(pagination.limit || current.limit);
  current.total = Number(pagination.total || 0);
  current.totalPages = Math.max(1, Number(pagination.totalPages || 1));
}

function activeEndpoint(tab, page) {
  if (tab === 'drift') return '/api/moderation/drift';
  const pagination = state.pagination[tab];
  const query = new URLSearchParams({
    page: String(page),
    limit: String(pagination.limit)
  });
  if (state.search.trim()) query.set('search', state.search.trim());

  if (tab === 'articles' && state.articleFilter) query.set('status', state.articleFilter);
  if (tab === 'articles') return `/api/moderation/articles?${query}`;
  if (tab === 'messages' || tab === 'galleryComments') {
    query.set('status', state.messageFilter);
    return `${discussionEndpoint(tab === 'galleryComments')}?${query}`;
  }
  query.set('scope', 'all');
  if (tab === 'gallery') return `/api/assets/gallery?${query}`;
  query.set('collection', 'attachments');
  return `/api/assets?${query}`;
}

function assignPage(tab, payload) {
  if (tab === 'articles') state.articles = Array.isArray(payload?.items) ? payload.items : [];
  if (tab === 'messages' || tab === 'galleryComments') state.messages = Array.isArray(payload?.items) ? payload.items : [];
  if (tab === 'gallery') state.gallery = normalizedAssets(payload);
  if (tab === 'attachments') state.attachments = normalizedAssets(payload);
  if (tab === 'drift') {
    const rows = ['bottles', 'replies'].flatMap(kind => (payload?.[kind] || []).map(row => ({ ...row, kind })));
    state.driftCount = rows.length;
    const query = state.search.trim().toLowerCase();
    const filtered = rows.filter(row => `${row.content} ${row.user_id} ${row.id}`.toLowerCase().includes(query));
    const pagination = state.pagination.drift;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pagination.limit));
    pagination.page = Math.min(pagination.page, totalPages);
    state.drift = filtered.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);
    applyPagination(tab, { page: pagination.page, limit: pagination.limit, total: filtered.length, totalPages });
    return;
  }
  applyPagination(tab, payload?.pagination);
}

async function loadSummary() {
  try {
    const summary = await adminApi(noStoreUrl('/api/moderation/summary'));
    state.summary.articles = Number(summary?.articles || 0);
    state.summary.messages.all = Number(summary?.messages?.all || 0);
    state.summary.messages.pending = Number(summary?.messages?.pending || 0);
    state.summary.messages.approved = Number(summary?.messages?.approved || 0);
    for (const { id } of messageFilters) state.summary.galleryComments[id] = Number(summary?.galleryComments?.[id] || 0);
    state.summary.gallery = Number(summary?.gallery || 0);
    state.summary.attachments = Number(summary?.attachments || 0);
  } catch (error) {
    state.error = error.message || '管理统计读取失败';
  }
}

async function loadActivePage() {
  const requestId = ++listRequestId;
  const tab = state.active;
  state.loading = true;
  state.error = '';
  try {
    let requestedPage = state.pagination[tab].page;
    let payload = await adminApi(noStoreUrl(activeEndpoint(tab, requestedPage)));
    if (requestId !== listRequestId || tab !== state.active) return;

    const totalPages = Math.max(1, Number(payload?.pagination?.totalPages || 1));
    if (tab !== 'drift' && requestedPage > totalPages) {
      requestedPage = totalPages;
      state.pagination[tab].page = requestedPage;
      payload = await adminApi(noStoreUrl(activeEndpoint(tab, requestedPage)));
      if (requestId !== listRequestId || tab !== state.active) return;
    }
    assignPage(tab, payload);
  } catch (error) {
    if (requestId === listRequestId && tab === state.active) {
      state.error = error.message || '管理数据读取失败';
    }
  } finally {
    if (requestId === listRequestId) state.loading = false;
  }
}

async function refreshWorkspace() {
  state.message = '';
  await Promise.all([loadSummary(), loadActivePage()]);
}

async function verifyAccess() {
  state.checking = true;
  state.access = 'checking';
  try {
    state.admin = await adminApi(noStoreUrl('/api/moderation/me'));
    state.access = isAllowedRole.value ? 'allowed' : 'forbidden';
    if (state.access === 'allowed') await refreshWorkspace();
  } catch (error) {
    state.access = error.status === 401 ? 'login' : 'forbidden';
  } finally {
    state.checking = false;
  }
}

function selectTab(tab, updateUrl = true) {
  if (!tabs.some(item => item.id === tab) || tab === state.active) return;
  if (updateUrl && route.query.tab !== tab) router.replace({ query: { ...route.query, tab } });
  window.clearTimeout(searchTimer);
  state.active = tab;
  state.articleFilter = '';
  state.search = '';
  state.message = '';
  state.error = '';
  state.pagination[tab].page = 1;
  if (state.access === 'allowed') loadActivePage();
}

function scheduleSearch() {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    state.pagination[state.active].page = 1;
    loadActivePage();
  }, 320);
}

function setMessageFilter(filter) {
  if (filter === state.messageFilter) return;
  state.messageFilter = filter;
  state.pagination[state.active].page = 1;
  loadActivePage();
}

function goToPage(page) {
  const pagination = currentPagination.value;
  const nextPage = Math.max(1, Math.min(Number(page) || 1, pagination.totalPages));
  if (nextPage === pagination.page || state.loading) return;
  pagination.page = nextPage;
  loadActivePage();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function runAction(key, action) {
  if (state.busyKey) return;
  state.busyKey = key;
  state.message = '';
  try {
    await action();
  } catch (error) {
    showMessage(error.message || '操作失败', 'error');
  } finally {
    state.busyKey = '';
  }
}

function isBusy(key) {
  return state.busyKey === key;
}

async function reloadAfterAction(message) {
  await Promise.all([loadSummary(), loadActivePage()]);
  showMessage(message);
}

function editArticle(item) {
  emit('go', `/editor?id=${encodeURIComponent(item.id)}`);
}

function toggleArticleStatus(item) {
  return runAction(`article-status-${item.id}`, async () => {
    const data = await adminApi(`/api/moderation/articles/${encodeURIComponent(item.id)}/toggle-status`, { method: 'POST', body: '{}' });
    await reloadAfterAction(data?.status === 'published' ? '文章已发布' : '文章已下架');
  });
}

function toggleArticlePin(item) {
  return runAction(`article-pin-${item.id}`, async () => {
    const data = await adminApi(`/api/moderation/articles/${encodeURIComponent(item.id)}/toggle-pin`, { method: 'POST', body: '{}' });
    await reloadAfterAction(data?.pinned_at ? '文章已置顶' : '文章已取消置顶');
  });
}

function deleteArticle(item) {
  if (!confirm(`删除文章“${item.title}”？`)) return;
  return runAction(`article-delete-${item.id}`, async () => {
    await adminApi(`/api/moderation/articles/${encodeURIComponent(item.id)}/delete`, { method: 'POST', body: '{}' });
    await reloadAfterAction('文章已删除');
  });
}

function messageRiskHosts(item) {
  return Array.isArray(item?.moderation?.externalHosts) ? item.moderation.externalHosts : [];
}

function discussionEndpoint(photoComment) {
  return photoComment ? '/api/moderation/gallery-comments' : '/api/moderation/messages';
}

function approveMessage(item) {
  const externalHosts = messageRiskHosts(item);
  if (externalHosts.length && !confirm(`留言包含外部链接：${externalHosts.join('、')}。确认通过？`)) return;
  return runAction(`message-approve-${item.id}`, async () => {
    await adminApi(`${discussionEndpoint(item.asset_id)}/${encodeURIComponent(item.id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        reviewDigest: item.moderation?.reviewDigest || '',
        confirmExternalLink: externalHosts.length > 0
      })
    });
    await reloadAfterAction('留言已通过');
  });
}

function deleteMessage(item) {
  if (!confirm(item.asset_id ? '删除这条图片评论？其他人的回复会保留。' : '删除这条留言及其回复？')) return;
  return runAction(`message-delete-${item.id}`, async () => {
    await adminApi(`${discussionEndpoint(item.asset_id)}/${encodeURIComponent(item.id)}/delete`, { method: 'POST', body: JSON.stringify({ asset_id: item.asset_id }) });
    await reloadAfterAction(item.asset_id ? '评论已删除' : '留言已删除');
  });
}

function driftReview(row) {
  try { return JSON.parse(row.review || '{}'); } catch { return {}; }
}

function moderateDrift(row, status) {
  const hosts = driftReview(row).externalHosts || [];
  if (status === 'approved' && hosts.length && !confirm(`内容包含外部链接：${hosts.join('、')}。确认通过？`)) return;
  return runAction(`drift-${row.kind}-${row.id}`, async () => {
    await adminApi(`/api/moderation/drift/${row.kind}/${row.id}`, {
      method: 'POST', body: JSON.stringify({ status })
    });
    await reloadAfterAction(status === 'approved' ? '漂流瓶内容已通过' : '漂流瓶内容已拒绝');
  });
}

function assetName(asset) {
  return asset.metadata?.title || asset.metadata?.fileName || asset.metadata?.alt || asset.storage_key?.split('/').pop() || asset.id;
}

function assetUrl(asset) {
  return asset.access_url || asset.display_url || asset.url || '';
}

function isImage(asset) {
  return String(asset.mime_type || '').startsWith('image/');
}

function deleteAsset(asset, collection) {
  if (!confirm(`删除“${assetName(asset)}”？`)) return;
  return runAction(`asset-delete-${asset.id}`, async () => {
    await adminApi(`/api/assets/${encodeURIComponent(asset.id)}/delete`, { method: 'POST', body: '{}' });
    await reloadAfterAction(collection === 'gallery' ? '图片已删除' : '附件已删除');
  });
}

function formatDate(value) {
  return formatDateTime(value, 'zh-CN');
}

watch(() => route.query.tab, tab => {
  selectTab(tabs.some(item => item.id === tab) ? tab : 'articles', false);
});
onMounted(verifyAccess);
onUnmounted(() => {
  window.clearTimeout(searchTimer);
  listRequestId += 1;
});
</script>

<template>
  <main data-ui-layout="workspace" class="page edition-page ops-page admin-page" :aria-busy="state.checking || state.loading">
    <section v-if="state.checking" class="admin-access-state" aria-busy="true">
      <StatusLoader label="正在验证管理权限" compact />
    </section>

    <section v-else-if="state.access !== 'allowed'" class="admin-access-state" role="alert">
      <TsIcon :name="state.access === 'login' ? 'lock' : 'shield'" :size="28" />
      <h1 class="ui-page-title">{{ state.access === 'login' ? '请先登录' : '无管理权限' }}</h1>
      <TsButton variant="primary" class="primary-btn" type="button" @click="$emit('go', state.access === 'login' ? `/login?redirect=${encodeURIComponent(route.fullPath)}` : '/hub')">
        {{ state.access === 'login' ? '登录' : '返回大厅' }}
      </TsButton>
    </section>

    <OperationsFrame v-else :section="state.active === 'drift' ? 'drift' : 'content'" :limited="state.admin?.role !== 'super_admin'">
      <div class="ops-notice">
        <TsIcon name="shield" :size="16" />
        <span>{{ state.admin?.role === 'super_admin' ? $ui('超级管理员') : $ui('管理员') }} · {{ state.admin?.username }}</span>
        <TsButton variant="ghost" size="sm" :disabled="state.loading" @click="refreshWorkspace">
          <TsIcon name="refresh" :size="16" />刷新
        </TsButton>
      </div>
      <div v-if="state.active !== 'drift'" class="ops-line">
        <nav class="admin-tabs edition-segment" aria-label="内容类型">
          <TsButton v-for="tab in contentTabs" :key="tab.id" variant="choice"
            :data-state="state.active === tab.id ? 'on' : 'off'"
            :aria-current="state.active === tab.id ? 'page' : undefined"
            @click="selectTab(tab.id)">
            {{ tab.label }} <b v-if="tabCounts[tab.id] !== null">{{ tabCounts[tab.id] }}</b>
          </TsButton>
        </nav>
        <TsButton v-if="state.active === 'articles'" variant="ghost" @click="$emit('go', '/editor')"><TsIcon name="plus" :size="16" />新建文章</TsButton>
        <TsButton v-else-if="state.active === 'gallery'" variant="ghost" @click="$emit('go', '/gallery/manage?scope=all')"><TsIcon name="image" :size="16" />图库管理</TsButton>
        <TsButton v-else-if="state.active === 'attachments'" variant="ghost" @click="$emit('go', '/attachments?scope=all')"><TsIcon name="paperclip" :size="16" />附件库</TsButton>
      </div>
      <section class="ops-sheet">
        <header class="ops-line">
          <h2>{{ activeLabel }} <small>{{ currentPagination.total }} {{ $ui('条') }}</small></h2>
          <div class="admin-toolbar">
            <label class="admin-search">
              <TsIcon name="search" :size="16" />
              <input autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="admin-page-state-search-query" v-model="state.search" type="search" autocomplete="off" placeholder="搜索当前内容" aria-label="搜索当前内容" @input="scheduleSearch">
            </label>
            <select v-if="state.active === 'articles'" v-model="state.articleFilter" :aria-label="$ui('文章状态')" @change="state.pagination.articles.page = 1; loadActivePage()">
              <option value="">全部</option>
              <option value="published">已发布</option>
              <option value="draft">草稿</option>
            </select>
            <template v-else-if="state.active === 'messages' || state.active === 'galleryComments'">
                <ToggleGroupRoot class="admin-filter-group edition-segment" :aria-label="$ui('审核状态')" type="single" :model-value="state.messageFilter"
                  @update:model-value="value => { if (value !== undefined) setMessageFilter(value) }">
                  <ToggleGroupItem data-ui="choice" :value="filter.id" v-for="filter in messageFilters" :key="filter.id" class="admin-filter-btn" :class="{ active: state.messageFilter === filter.id }">
                    {{ filter.label }} <b>{{ state.summary[state.active][filter.id] }}</b>
                  </ToggleGroupItem>
                </ToggleGroupRoot>
            </template>
          </div>
        </header>
        <div v-if="state.message" class="form-message admin-message" :class="state.messageType" role="status">{{ state.message }}</div>
        <div v-if="state.error" class="form-message error admin-message" role="alert">{{ state.error }}</div>

        <LoadingSkeleton v-if="state.loading" :variant="state.active === 'gallery' ? 'gallery' : 'list'" :count="8" label="正在读取管理数据" />

        <section v-else-if="state.active === 'articles'" class="admin-list" aria-label="文章管理">
          <article v-for="item in state.articles" :key="item.id" class="admin-row">
            <div class="admin-row-main">
              <strong>{{ item.title }}</strong>
              <span>{{ item.category }} · {{ formatDate(item.published_at || item.created_at) }}</span>
            </div>
            <div class="admin-row-state">
              <span class="admin-badge" :class="item.status === 'published' ? 'ok' : 'warn'">{{ item.status === 'published' ? '已发布' : '草稿' }}</span>
              <span v-if="item.pinned_at" class="admin-badge hot">置顶</span>
            </div>
            <div class="admin-row-actions">
              <TsButton variant="icon" class="icon-btn" type="button" title="编辑" @click="editArticle(item)"><TsIcon name="penLine" :size="17" /></TsButton>
              <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="isBusy(`article-status-${item.id}`)" @click="toggleArticleStatus(item)">{{ item.status === 'published' ? '下架' : '发布' }}</TsButton>
              <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="isBusy(`article-pin-${item.id}`)" @click="toggleArticlePin(item)">{{ item.pinned_at ? '取消置顶' : '置顶' }}</TsButton>
              <TsButton variant="danger" class="danger-btn compact" type="button" title="删除文章" :aria-label="`删除文章 ${item.title}`" :disabled="isBusy(`article-delete-${item.id}`)" @click="deleteArticle(item)"><TsIcon name="trash" :size="16" /></TsButton>
            </div>
          </article>
          <div v-if="!state.articles.length" class="admin-empty">暂无文章</div>
        </section>

        <section v-else-if="state.active === 'messages' || state.active === 'galleryComments'" class="admin-list" aria-label="留言审核">
          <article v-for="item in state.messages" :key="item.id" class="admin-row admin-message-row">
            <div class="admin-row-main">
              <strong>{{ item.nickname || item.username }}</strong>
              <p>{{ item.content }}</p>
              <span v-if="item.asset_id">
                <TsButtonLink variant="ghost" size="sm" :to="{ path: '/gallery', query: { image: item.asset_id } }">查看原图</TsButtonLink>
                {{ formatDate(item.created_at) }}
              </span>
              <span v-else>{{ item.article_title || '留言板' }} · {{ formatDate(item.created_at) }}</span>
              <div v-if="messageRiskHosts(item).length" class="admin-risk" role="alert">外链：{{ messageRiskHosts(item).join('、') }}</div>
              <div v-if="item.moderation?.blocked" class="admin-risk" role="alert">{{ item.moderation?.reasons?.join('、') || '内容未通过安全检查' }}</div>
            </div>
            <div class="admin-row-state">
              <span class="admin-badge" :class="item.status === 'approved' ? 'ok' : 'warn'">{{ item.status === 'approved' ? '已通过' : '待审核' }}</span>
            </div>
            <div class="admin-row-actions">
              <TsButton variant="primary" v-if="item.status !== 'approved' && !item.moderation?.blocked" class="primary-btn compact" type="button" :disabled="isBusy(`message-approve-${item.id}`)" @click="approveMessage(item)"><TsIcon name="userCheck" :size="16" />通过</TsButton>
              <TsButton variant="danger" class="danger-btn compact" type="button" title="删除留言" :aria-label="`删除 ${item.nickname || item.username} 的留言`" :disabled="isBusy(`message-delete-${item.id}`)" @click="deleteMessage(item)"><TsIcon name="trash" :size="16" /></TsButton>
            </div>
          </article>
          <div v-if="!state.messages.length" class="admin-empty">{{ state.messageFilter === 'all' ? '暂无留言' : '当前状态暂无留言' }}</div>
        </section>

        <section v-else-if="state.active === 'drift'" class="admin-list" aria-label="漂流瓶审核">
          <p class="admin-queue-note">审核待处理的瓶子和回信。命中关键词不代表内容违规。</p>
          <article v-for="row in state.drift" :key="`${row.kind}-${row.id}`" class="admin-row admin-message-row">
            <div class="admin-row-main">
              <strong>{{ row.kind === 'bottles' ? '漂流瓶' : '回信' }} #{{ row.id }}</strong>
              <p v-if="row.dailyPrompt">{{ (driftCopy[lang] || driftCopy.zh).dailyResponse }}</p>
              <p translate="no">{{ row.content }}</p>
              <span>{{ row.user_id }} · {{ formatDate(row.created_at) }}<template v-if="row.bottle_id"> · 所属瓶子 #{{ row.bottle_id }}</template></span>
              <div v-if="driftReview(row).matchedKeywords?.length" class="admin-risk">关键词：{{ driftReview(row).matchedKeywords.join('、') }}</div>
              <div v-if="driftReview(row).externalHosts?.length" class="admin-risk">外链：{{ driftReview(row).externalHosts.join('、') }}</div>
              <div v-if="driftReview(row).reason === 'user_report'" class="admin-risk">用户举报，原对话已关闭</div>
            </div>
            <div class="admin-row-state"><span class="admin-badge warn">待审核</span></div>
            <div class="admin-row-actions">
              <TsButton variant="primary" class="primary-btn compact" type="button" :disabled="Boolean(state.busyKey)" @click="moderateDrift(row, 'approved')"><TsIcon name="userCheck" :size="16" />通过</TsButton>
              <TsButton variant="danger" class="danger-btn compact" type="button" :disabled="Boolean(state.busyKey)" @click="moderateDrift(row, 'rejected')">拒绝</TsButton>
            </div>
          </article>
          <div v-if="!state.drift.length" class="admin-empty">{{ state.search ? '没有匹配的待审内容' : '暂无待审核的漂流瓶或回信' }}</div>
        </section>

        <section v-else-if="state.active === 'gallery'" class="admin-media-grid" aria-label="图库管理">
          <article v-for="(asset, index) in state.gallery" :key="asset.id" class="admin-media-card">
            <TsArtwork :source="asset" :alt="assetName(asset)" :priority="index === 0" sizes="(max-width: 660px) 42vw, 270px" />
            <div>
              <strong>{{ assetName(asset) }}</strong>
              <span>{{ asset.owner_nickname || asset.owner_username || '站点资源' }} · {{ formatDate(asset.created_at) }}</span>
            </div>
            <div class="admin-media-actions">
              <TsButtonLink variant="icon" class="icon-btn" :href="assetUrl(asset)" target="_blank" rel="noopener noreferrer" title="预览"><TsIcon name="eye" :size="17" /></TsButtonLink>
              <TsButton variant="danger" class="danger-btn compact" type="button" title="删除图片" :aria-label="`删除图片 ${assetName(asset)}`" :disabled="isBusy(`asset-delete-${asset.id}`)" @click="deleteAsset(asset, 'gallery')"><TsIcon name="trash" :size="16" /></TsButton>
            </div>
          </article>
          <div v-if="!state.gallery.length" class="admin-empty">暂无图片</div>
        </section>

        <section v-else class="admin-list" aria-label="附件管理">
          <article v-for="asset in state.attachments" :key="asset.id" class="admin-row admin-asset-row">
            <div class="admin-asset-icon">
              <TsArtwork v-if="isImage(asset)" :source="asset" alt="" sizes="48px" />
              <TsIcon v-else name="paperclip" :size="20" />
            </div>
            <div class="admin-row-main">
              <strong>{{ assetName(asset) }}</strong>
              <span>{{ asset.owner_nickname || asset.owner_username || '站点资源' }} · {{ asset.mime_type || asset.asset_type }} · {{ formatDate(asset.created_at) }}</span>
            </div>
            <div class="admin-row-actions">
              <TsButtonLink variant="icon" class="icon-btn" :href="assetUrl(asset)" target="_blank" rel="noopener noreferrer" title="打开"><TsIcon name="external" :size="17" /></TsButtonLink>
              <TsButton variant="danger" class="danger-btn compact" type="button" title="删除附件" :aria-label="`删除附件 ${assetName(asset)}`" :disabled="isBusy(`asset-delete-${asset.id}`)" @click="deleteAsset(asset, 'attachments')"><TsIcon name="trash" :size="16" /></TsButton>
            </div>
          </article>
          <div v-if="!state.attachments.length" class="admin-empty">暂无附件</div>
        </section>

        <nav v-if="!state.loading && currentPagination.totalPages > 1" class="admin-pagination" aria-label="内容分页">
          <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="currentPagination.page <= 1" @click="goToPage(currentPagination.page - 1)">
            <TsIcon name="arrowLeft" :size="16" />上一页
          </TsButton>
          <div class="admin-page-numbers">
            <TsButton variant="secondary" v-for="page in pageNumbers" :key="page" type="button" :class="{ active: page === currentPagination.page }" :aria-current="page === currentPagination.page ? 'page' : undefined" @click="goToPage(page)">{{ page }}</TsButton>
          </div>
          <span>共 {{ currentPagination.total }} 条</span>
          <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="currentPagination.page >= currentPagination.totalPages" @click="goToPage(currentPagination.page + 1)">
            下一页<TsIcon name="arrowRight" :size="16" />
          </TsButton>
        </nav>
      </section>
    </OperationsFrame>
  </main>
</template>
