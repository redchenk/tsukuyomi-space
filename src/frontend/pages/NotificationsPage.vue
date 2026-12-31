<script setup>
import AccountFrame from '../components/AccountFrame.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { nameInitial } from '../utils/userName.mjs';
import { computed, onMounted, reactive } from 'vue';
import { authFetch, authHeaders, noStoreUrl, parseResponse } from '../api/client';
import { useRoute } from 'vue-router';
import { uiText } from '../i18n/runtime';
import { formatDateTime } from '../utils/time';
import TsIcon from '../components/TsIcon.vue';
import { publishNotificationBadge, rememberInboxVisit } from '../services/notificationBadge';
import { notificationTitle, notificationContent } from '../services/systemText';

const props = defineProps({
  lang: { type: String, default: 'zh' }
});

const emit = defineEmits(['go']);
const route = useRoute();
const NOTIFICATIONS_PAGE_SIZE = 12;

const inbox = reactive({
  loading: true,
  working: false,
  actionError: '',
  scope: 'all',
  initialized: false,
  attempted: false,
  message: '',
  access: 0,
  unread: 0,
  items: [],
  page: 1,
  requestedPage: 1,
  pageSize: NOTIFICATIONS_PAGE_SIZE,
  total: 0,
  totalPages: 1
});

const filters = computed(() => [
  ['all', uiText('全部')], ['unread', uiText('未读')], ['social', uiText('互动')], ['system', uiText('系统')], ['works', uiText('作品')]
]);
function filterInbox(value) {
  if (!value || value === inbox.scope || inbox.working || inbox.loading) return;
  inbox.scope = value;
  return loadNotifications(1);
}
const unreadLabel = computed(() => inbox.unread > 99 ? '99+' : String(inbox.unread || 0));
const paginationCopy = computed(() => {
  if (props.lang === 'en') {
    return { label: 'Inbox pagination', previous: 'Previous', next: 'Next', jump: 'Go to page' };
  }
  if (props.lang === 'ja') {
    return {
      label: '\u901a\u77e5\u306e\u30da\u30fc\u30b8\u5207\u308a\u66ff\u3048',
      previous: '\u524d\u306e\u30da\u30fc\u30b8',
      next: '\u6b21\u306e\u30da\u30fc\u30b8',
      jump: '\u30da\u30fc\u30b8\u3078\u79fb\u52d5'
    };
  }
  return {
    label: '\u7ad9\u5185\u4fe1\u5206\u9875',
    previous: '\u4e0a\u4e00\u9875',
    next: '\u4e0b\u4e00\u9875',
    jump: '\u8df3\u5230\u7b2c'
  };
});
const paginationItems = computed(() => {
  const total = inbox.totalPages;
  const current = inbox.page;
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
const pageSummary = computed(() => {
  const start = inbox.total ? (inbox.page - 1) * inbox.pageSize + 1 : 0;
  const end = Math.min(inbox.page * inbox.pageSize, inbox.total);
  if (props.lang === 'en') return `${start}-${end} of ${inbox.total}`;
  if (props.lang === 'ja') return `${inbox.total}\u4ef6\u4e2d ${start}-${end}\u4ef6`;
  return `\u7b2c ${start}-${end} \u6761\uff0c\u5171 ${inbox.total} \u6761`;
});

function setUnreadCount(value, details) {
  inbox.unread = publishNotificationBadge(value, details);
}

function formatDate(value) {
  return formatDateTime(value, 'zh-CN');
}

function notificationIcon(type) {
  const icons = {
    site_message: 'mail',
    like: 'heart',
    comment: 'message',
    reply: 'message',
    mention: 'mail',
    follow: 'userPlus',
    bookmark: 'bookmark'
  };
  return icons[type] || 'bell';
}

function actorInitial(item) {
  return nameInitial(item.actor_nickname || item.actor_username || item.metadata?.actorName);
}

async function loadNotifications(page = inbox.requestedPage) {
  const numericPage = Number(page);
  const requestedPage = Number.isFinite(numericPage) ? Math.max(1, Math.trunc(numericPage)) : inbox.page;
  inbox.requestedPage = requestedPage;
  inbox.loading = true;
  inbox.message = '';
  inbox.actionError = '';
  inbox.access = 0;
  try {
    const params = new URLSearchParams({
      page: String(requestedPage),
      limit: String(NOTIFICATIONS_PAGE_SIZE)
    });
    if (inbox.scope !== 'all') params.set('scope', inbox.scope);
    const response = await authFetch(noStoreUrl(`/api/user/notifications?${params.toString()}`), {
      headers: authHeaders(),
      cache: 'no-store'
    });
    if ([401, 403].includes(response.status)) {
      inbox.access = response.status;
      inbox.initialized = false;
      inbox.items = [];
      return;
    }
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || '站内信加载失败');
    inbox.initialized = true;
    inbox.items = Array.isArray(result.data) ? result.data : [];
    inbox.page = Math.max(1, Number.parseInt(result.pagination?.page, 10) || requestedPage);
    inbox.requestedPage = inbox.page;
    inbox.pageSize = Math.max(1, Number.parseInt(result.pagination?.limit, 10) || NOTIFICATIONS_PAGE_SIZE);
    inbox.total = Math.max(0, Number.parseInt(result.pagination?.total, 10) || inbox.items.length);
    inbox.totalPages = Math.max(1, Number.parseInt(result.pagination?.totalPages, 10) || Math.ceil(inbox.total / inbox.pageSize));
    if (route.name === 'notifications') {
      const first = inbox.items[0];
      setUnreadCount(result.unread, {
        userId: first?.user_id,
        viewedId: inbox.page === 1 && inbox.scope === 'all' && first ? rememberInboxVisit(first.user_id, first.id) : undefined
      });
    }
  } catch {
    inbox.message = uiText('站内信加载失败');
  } finally {
    inbox.attempted = true;
    inbox.loading = false;
  }
}

async function changePage(page) {
  const nextPage = Math.min(Math.max(Number(page) || 1, 1), inbox.totalPages);
  if (inbox.loading || inbox.working || nextPage === inbox.page) return;
  await loadNotifications(nextPage);
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  document.querySelector('.notifications-list')?.scrollIntoView({
    block: 'start',
    behavior: reduceMotion ? 'auto' : 'smooth'
  });
}

function isPageGap(item) {
  return typeof item === 'string';
}

async function readAction(item) {
  if (inbox.working || inbox.loading || (item && !item.unread)) return;
  inbox.working = true;
  inbox.actionError = '';
  try {
    const path = item ? '/api/user/notifications/' + item.id + '/read' : '/api/user/notifications/read-all';
    const response = await authFetch(path, { method: 'POST', headers: authHeaders() });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error('Unable to mark as read');
    if (item) {
      item.unread = false;
      item.read_at = result.data?.read_at || new Date().toISOString();
      setUnreadCount(result.unread ?? Math.max(0, inbox.unread - 1));
    } else {
      inbox.items = inbox.items.map(entry => ({ ...entry, unread: false, read_at: entry.read_at || new Date().toISOString() }));
      setUnreadCount(result.data?.count);
    }
    if (inbox.scope === 'unread') await loadNotifications(item ? inbox.page : 1);
  } catch {
    inbox.actionError = uiText('未能标为已读，请重试。');
  } finally {
    inbox.working = false;
  }
}
function markRead(item) { return readAction(item); }
function markAllRead() { return readAction(null); }

async function openNotification(item) {
  await markRead(item);
  if (item.link) emit('go', item.link);
}

onMounted(loadNotifications);
</script>

<template>
  <main data-ui-layout="content" class="page edition-page notifications-page account-page">
    <AccountFrame section="inbox">
    <section class="notifications-shell" :aria-busy="inbox.loading">
      <header class="notifications-hero">
        <ToggleGroupRoot v-if="inbox.initialized && !inbox.access" class="edition-segment inbox-filter" :model-value="inbox.scope" type="single"
          :aria-label="$ui('消息分类')" :disabled="inbox.loading || inbox.working" @update:model-value="filterInbox">
          <ToggleGroupItem v-for="entry in filters" :key="entry[0]" :value="entry[0]" as-child><TsButton variant="choice">{{ entry[1] }}</TsButton></ToggleGroupItem>
        </ToggleGroupRoot>
        <div v-if="inbox.attempted && !inbox.access" class="notifications-actions ui-actions">
          <span v-if="inbox.initialized" class="notifications-count">{{ unreadLabel }}</span>
          <TsButton variant="secondary" v-if="inbox.initialized" class="ghost-btn" type="button" :disabled="!inbox.unread || inbox.loading || inbox.working" @click="markAllRead">全部已读</TsButton>
          <TsButton variant="primary" class="primary-btn" type="button" :disabled="inbox.loading || inbox.working" :aria-busy="inbox.loading" @click="loadNotifications()">
            <TsIcon name="refresh" :size="16" />
            {{ inbox.message ? $ui('重试') : $ui('刷新') }}
          </TsButton>
        </div>
      </header>

      <p v-if="inbox.actionError" class="form-message error" role="alert">{{ inbox.actionError }}</p>
      <LoadingSkeleton v-if="inbox.loading" variant="list" :count="5" label="正在加载站内信" />
      <div v-else-if="inbox.access" class="notifications-empty ui-empty" role="status">
        <TsIcon name="mail" :size="28" />
        <h2>{{ inbox.access === 401 ? $ui('登录后查看站内信') : $ui('当前账号无法查看站内信') }}</h2>
        <TsButtonLink variant="primary" v-if="inbox.access === 401" class="primary-btn" to="/login?redirect=/notifications">前往登录</TsButtonLink>
        <TsButtonLink variant="secondary" v-else class="ghost-btn" to="/hub">返回大厅</TsButtonLink>
      </div>
      <div v-else-if="inbox.message" class="notifications-status error ui-empty" role="alert">
        <p>{{ inbox.message }}</p>
      </div>
      <div v-else-if="!inbox.items.length" class="notifications-empty ui-empty" role="status">
        <TsIcon name="mail" :size="28" />
        <h2>{{ inbox.scope === 'unread' ? $ui('消息都读完了') : inbox.scope === 'all' ? $ui('还没有站内信') : $ui('这里暂时没有消息') }}</h2>
        <p v-if="inbox.scope === 'all'">暂时没有新消息。等有人回应你的文字时，这里会亮起来。</p>
        <TsButton v-if="inbox.scope !== 'all'" variant="secondary" @click="filterInbox('all')">查看全部消息</TsButton>
        <RouterLink v-else class="text-link" to="/plaza">前往广场</RouterLink>
      </div>

      <div v-else class="notifications-list">
        <article
          v-for="item in inbox.items"
          :key="item.id"
          class="notification-card"
          :class="{ unread: item.unread }"
        >
          <div class="notification-avatar">
            <img v-if="item.actor_avatar" :src="item.actor_avatar" alt="" loading="lazy" decoding="async">
            <TsIcon v-else-if="item.type === 'site_message'" name="bell" :size="20" />
            <span v-else>{{ actorInitial(item) }}</span>
          </div>
          <div class="notification-main">
            <div class="notification-head">
              <strong><span class="notification-type-icon" aria-hidden="true"><TsIcon :name="notificationIcon(item.type)" :size="16" /></span> {{ notificationTitle(item) }}</strong>
              <time>{{ formatDate(item.created_at) }}</time>
            </div>
            <p :class="{ 'site-message-body': item.type === 'site_message' }">{{ notificationContent(item) }}</p>
            <div class="notification-tools">
              <TsButton variant="primary" v-if="item.link" class="primary-btn compact" type="button" @click="openNotification(item)">查看</TsButton>
              <TsButton variant="secondary" v-if="item.unread" class="ghost-btn compact" type="button" :disabled="inbox.working" @click="markRead(item)">标为已读</TsButton>
              <span v-else>已读</span>
            </div>
          </div>
        </article>
      </div>

      <nav
        v-if="!inbox.loading && !inbox.message && inbox.items.length && inbox.totalPages > 1"
        class="notifications-pagination"
        :aria-label="paginationCopy.label"
      >
        <span class="notifications-page-summary">{{ pageSummary }}</span>
        <div class="notifications-page-controls">
          <TsButton variant="secondary"
            class="notifications-page-button notifications-page-nav"
            type="button"
            :disabled="inbox.page <= 1"
            :aria-label="paginationCopy.previous"
            @click="changePage(inbox.page - 1)"
          >
            <TsIcon name="arrowLeft" :size="16" />
            <span>{{ paginationCopy.previous }}</span>
          </TsButton>
          <template v-for="item in paginationItems" :key="item">
            <span v-if="isPageGap(item)" class="notifications-page-gap" aria-hidden="true">...</span>
            <TsButton variant="secondary"
              v-else
              class="notifications-page-button"
              :class="{ active: item === inbox.page }"
              type="button"
              :aria-current="item === inbox.page ? 'page' : undefined"
              :aria-label="`${paginationCopy.jump} ${item}`"
              @click="changePage(item)"
            >
              {{ item }}
            </TsButton>
          </template>
          <TsButton variant="secondary"
            class="notifications-page-button notifications-page-nav"
            type="button"
            :disabled="inbox.page >= inbox.totalPages"
            :aria-label="paginationCopy.next"
            @click="changePage(inbox.page + 1)"
          >
            <span>{{ paginationCopy.next }}</span>
            <TsIcon name="arrowRight" :size="16" />
          </TsButton>
        </div>
      </nav>
    </section>
    </AccountFrame>
  </main>
</template>
