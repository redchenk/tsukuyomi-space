<script setup>
import TsButton from '../components/TsButton.vue';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import { computed, onMounted, reactive } from 'vue';
import { apiFetch, noStoreUrl, parseResponse } from '../api/client';
import TsIcon from '../components/TsIcon.vue';
import { formatDateTime } from '../utils/time';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsIconButton from '../components/TsIconButton.vue';
import FriendSiteCard from '../components/FriendSiteCard.vue';

const props = defineProps({
  lang: { type: String, required: true }
});

const state = reactive({
  links: [],
  loading: true,
  error: '',
  query: ''
});
const found = computed(() => {
  const words = state.query.trim().toLowerCase().split(/\s+/);
  return state.links.filter(link => {
    const text = [link.name, link.url, link.description].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
});
const isZh = computed(() => props.lang === 'zh');
const copy = computed(() => props.lang === 'en' ? {
  eyebrow: 'Partner Sites',
  title: 'Partner Sites',
  subtitle: 'A collection of sites worth visiting along the way.',
  back: 'Back to Plaza',
  apply: 'Apply for a link exchange',
  directory: 'Site directory',
  count: 'sites',
  visit: 'Visit site',
  loading: 'Loading partner sites',
  loadFailed: 'Unable to load partner sites',
  retry: 'Try again',
  empty: 'No public partner sites yet',
  emptyAction: 'Send the first application',
  online: 'Online',
  slow: 'Slow',
  restricted: 'Protected',
  offline: 'Offline',
  unchecked: 'Pending check',
  backlink: 'Backlink found',
  noBacklink: 'No backlink',
  checked: 'Checked'
} : isZh.value ? {
  eyebrow: 'Friend Links',
  title: '友情链接',
  subtitle: '一些值得顺路拜访的站点。',
  back: '返回广场',
  apply: '申请友链',
  directory: '站点目录',
  count: '个站点',
  visit: '访问站点',
  loading: '正在读取友链',
  loadFailed: '友链读取失败',
  retry: '重新加载',
  empty: '暂时还没有公开友链',
  emptyAction: '成为第一个友邻',
  online: '在线',
  slow: '响应较慢',
  restricted: '访问受限',
  offline: '暂时离线',
  unchecked: '等待检测',
  backlink: '已发现回链',
  noBacklink: '未发现回链',
  checked: '检测于'
} : {
  eyebrow: 'Friend Links',
  title: '相互リンク',
  subtitle: '寄り道したくなるサイトを集めました。',
  back: '広場へ戻る',
  apply: '相互リンクを申請',
  directory: 'サイト一覧',
  count: 'サイト',
  visit: 'サイトを開く',
  loading: '相互リンクを読み込み中',
  loadFailed: '相互リンクを読み込めませんでした',
  retry: '再読み込み',
  empty: '公開中の相互リンクはまだありません',
  emptyAction: '最初の申請を送る',
  online: 'オンライン',
  slow: '応答が遅い',
  restricted: 'アクセス制限',
  offline: 'オフライン',
  unchecked: '確認待ち',
  backlink: '相互リンク確認済み',
  noBacklink: '相互リンク未確認',
  checked: '確認日時'
});

function monitorStatus(link) {
  return ['online', 'slow', 'restricted', 'offline'].includes(link.monitor_status)
    ? link.monitor_status
    : 'unchecked';
}

function monitorLabel(link) {
  const status = monitorStatus(link);
  const latency = Number(link.response_time_ms) || 0;
  return `${copy.value[status]}${latency && status !== 'offline' ? ` · ${latency}ms` : ''}`;
}

function checkedLabel(link) {
  if (!link.last_checked_at) return '';
  const locale = props.lang === 'en' ? 'en-US' : (isZh.value ? 'zh-CN' : 'ja-JP');
  return `${copy.value.checked} ${formatDateTime(link.last_checked_at, locale)}`;
}

let linksRequestRevision = 0;
async function loadLinks() {
  const revision = ++linksRequestRevision;
  state.loading = true;
  state.error = '';
  try {
    const response = await apiFetch(noStoreUrl('/api/friend-links'), { cache: 'no-store' });
    const result = await parseResponse(response);
    if (revision !== linksRequestRevision) return;
    if (!response.ok || !result.success) throw new Error(result.message || copy.value.loadFailed);
    state.links = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    if (revision !== linksRequestRevision) return;
    state.links = [];
    state.error = error.message || copy.value.loadFailed;
  } finally {
    if (revision === linksRequestRevision) state.loading = false;
  }
}

onMounted(loadLinks);
useContentTranslationRefresh(loadLinks);
</script>
<template>
  <main data-ui-layout="content" class="page edition-page friends-view friend-links-page">
    <RouterLink class="inner-return" to="/plaza"><TsIcon name="arrowLeft" :size="16" />{{ copy.back }}</RouterLink>
    <header class="section-heading">
      <TsSectionHeading :title="copy.title" prefix="Moon" section="Friends" />
      <div class="heading-tools"><TsButtonLink to="/friend-links/apply" variant="primary">
        <TsIcon name="link" :size="16" />{{ copy.apply }}
      </TsButtonLink></div>
    </header>
    <section :aria-busy="state.loading" aria-labelledby="friend-directory">
      <div class="neighbor-directory">
        <h2 id="friend-directory">{{ copy.directory }} <small aria-live="polite">{{ found.length }} {{ copy.count }}</small></h2>
        <div class="neighbor-search edition-search full-search" role="search">
          <TsIcon name="search" :size="16" />
          <input v-model="state.query" type="search" maxlength="120" :aria-label="$ui('查找站点')" :placeholder="$ui('查找站点')" autocomplete="off" @keydown.esc.prevent="state.query = ''">
          <TsIconButton v-if="state.query" icon="x" :label="$ui('清除搜索')" @click="state.query = ''" />
        </div>
      </div>
      <LoadingSkeleton v-if="state.loading" variant="gallery" class="artwork-grid" :count="3" :label="copy.loading" />
      <div v-else-if="state.error" class="neighbor-notice" role="alert">
        <strong>{{ state.error }}</strong><TsButton @click="loadLinks"><TsIcon name="refresh" :size="16" />{{ copy.retry }}</TsButton>
      </div>
      <div v-else-if="!state.links.length" class="neighbor-notice">
        <TsIcon name="link" :size="28" /><strong>{{ copy.empty }}</strong>
        <TsButtonLink variant="primary" to="/friend-links/apply">{{ copy.emptyAction }}</TsButtonLink>
      </div>
      <div v-else-if="!found.length" class="neighbor-notice" role="status">
        <TsIcon name="search" :size="28" /><strong>找不到这个站点</strong><TsButton @click="state.query = ''">清除搜索</TsButton>
      </div>
      <div v-else class="friend-links-grid">
        <FriendSiteCard v-for="(link, i) in found" :key="link.id" :link="link" :priority="i === 0" :label="copy.visit + ' ' + link.name">
          <span class="friend-links-monitor">{{ monitorLabel(link) }}</span>
          <template v-if="link.last_checked_at">
            <span>{{ link.has_backlink ? copy.backlink : copy.noBacklink }}</span>
            <span>{{ checkedLabel(link) }}</span>
          </template>
        </FriendSiteCard>
      </div>
      <div v-if="found.length && !state.error" class="neighbor-update">
        <span>收录自月读空间公开友链</span>
        <TsButton size="sm" variant="ghost" :disabled="state.loading" @click="loadLinks">刷新目录<TsIcon name="refresh" :size="14" /></TsButton>
      </div>
    </section>
  </main>
</template>
