<script setup>
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { useEventListener, useIntervalFn, useMediaQuery, usePreferredReducedMotion } from '@vueuse/core';
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue';
import { authFetch, authHeaders, noStoreUrl, parseResponse } from '../api/client';
import { NOTIFICATION_BADGE_EVENT, inboxVisitKey, lastInboxVisit, normalizeNotificationCount, publishNotificationBadge } from '../services/notificationBadge';
import { editorialLinks, navigationCopy } from '../services/siteNavigation';
import { warmRoutePath } from '../router';
import { useMobileKeyboard } from '../composables/useMobileKeyboard';
import PaymentCenterLink from '../components/PaymentCenterLink.vue';
import FushiGuide from '../components/FushiGuide.vue';
import TsIcon from '../components/TsIcon.vue';
import NotificationIcon from '../components/NotificationIcon.vue';
import recordArt from '../assets/room/spring-avatar.webp';
import TsIconButton from '../components/TsIconButton.vue';
import BeianLink from '../components/BeianLink.vue';
import brandLogo from '../assets/sakura/sakura-moon-logo.webp';
const CreationSheet = defineAsyncComponent(() => import('../components/MobileSheet.vue'));
const loadNavigation = () => import('../components/SiteNavigationSheet.vue');
const SiteNavigationSheet = defineAsyncComponent(loadNavigation);
const SiteSearch = defineAsyncComponent(() => import('../components/SiteSearch.vue'));
const SiteMusicPlayer = defineAsyncComponent(() => import('../components/SiteMusicPlayer.vue'));
const SiteMusicDrawer = defineAsyncComponent(() => import('../components/SiteMusicDrawer.vue'));
const props = defineProps({ isAuthed: Boolean, lang: { type: String, default: 'zh' }, routeName: String, showChrome: Boolean, accessGate: Object, music: Object, t: Object, theme: String, user: Object });
const emit = defineEmits(['go', 'logout', 'set-lang', 'toggle-theme', 'open-guide']);
const tr = (zh, en, ja = zh) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const copy = computed(() => navigationCopy(props.lang));
watch(() => props.routeName, name => { document.documentElement.dataset.route = name || ''; }, { immediate: true });
onUnmounted(() => { delete document.documentElement.dataset.route; });
const isRoom = computed(() => ['room', 'roomShared'].includes(props.routeName));
const growthLabel = computed(() => tr('月契成长', 'Bond growth', '月契成長'));
const themeLabel = computed(() => props.theme === 'dark' ? props.t.switchLightTheme : props.t.switchDarkTheme);
// Search and the two navigation modes are mutually exclusive. Keep this UI
// state local to the shell; the router remains the source of page selection.
const overlay = ref(null);
const searchOpen = computed(() => overlay.value === 'search');
const navOpen = computed(() => overlay.value === 'account' || overlay.value === 'explore');
const menuMode = computed(() => overlay.value === 'account' ? 'account' : 'explore');
function toTop() {
  document.querySelector('#site-content')?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
const { keyboardOpen, viewportStyle } = useMobileKeyboard();
const unreadNotifications = ref(0);
const latestUnreadId = ref(0);
const viewedId = ref(0);
const accountId = computed(() => props.isAuthed ? props.user?.id : null);
const showNotificationDot = computed(() => Boolean(accountId.value && unreadNotifications.value && latestUnreadId.value > viewedId.value));
const newNotificationLabel = computed(() => tr('有新通知', 'New notifications', '新しい通知あり'));
const UNREAD_POLL_INTERVAL_MS = 60000;
const navigationTrigger = ref(null);
const unreadPolling = useIntervalFn(refreshUnreadWhenVisible, UNREAD_POLL_INTERVAL_MS, { immediate: false });
let unreadRequest = null;
const recordPlayer = ref(null);
const readingPage = computed(() => ['article', 'articleDetail'].includes(props.routeName));
const navItems = computed(() => [
  { path: '/hub', key: 'hub', label: tr('首页', 'Home', 'ホーム'), icon: 'home', active: props.routeName === 'hub', spa: true },
  { path: '/room', key: 'room', label: props.t.room, dockLabel: tr('八千代', 'Yachiyo'), icon: 'moon', active: isRoom.value || props.routeName === 'roomSettings', spa: true },
  ...editorialLinks(props.lang, props.t, props.routeName),
  { path: '/chatroom', key: 'chatroom', label: tr('月读聊天室', 'Moon Chat', '月読チャット'), dockLabel: tr('聊天室', 'Chat', 'チャット'), icon: 'message', active: props.routeName === 'chatroom', spa: true },
  { path: '/drift', key: 'drift', label: props.lang === 'en' ? 'Starlit Letters' : props.lang === 'ja' ? '星の海からの手紙' : '星海来信', icon: 'moonStar', active: props.routeName === 'drift', spa: true },
  { path: '/editor', key: 'editor', label: tr('文章编辑器', 'Article editor', '記事エディター'), icon: 'penLine', active: props.routeName === 'editor', spa: true },
  { path: '/room/settings', key: 'roomSettings', label: tr('房间设置', 'Room settings', 'ルーム設定'), icon: 'settings', active: props.routeName === 'roomSettings', spa: true },
  { path: '/pixel', key: 'pixel', label: props.t.arena, icon: 'palette', active: props.routeName === 'pixel', spa: true },
  { path: '/game', key: 'game', label: tr('游戏', 'Play', 'ゲーム'), icon: 'gamepad', active: ['game', 'gomoku', 'kaguyaRun'].includes(props.routeName), spa: true },
  ...(props.isAuthed ? [{ path: '/growth', key: 'growth', label: growthLabel.value, icon: 'sparkles', active: props.routeName === 'growth', spa: true }] : []),
  { path: '/friend-links', key: 'friendLinks', label: copy.value.friendLinks, icon: 'external', active: ['friendLinks', 'friendLinkApply'].includes(props.routeName), spa: true },
  { path: '/payments', key: 'payments', label: copy.value.payments, icon: 'creditCard', active: props.routeName === 'payments', spa: true },
  { path: '/download', key: 'download', label: copy.value.download, icon: 'download', active: props.routeName === 'download', spa: true },
  { path: '/pages', key: 'pages', label: tr('全部页面', 'All pages', 'すべてのページ'), icon: 'grid', active: props.routeName === 'pages', spa: true },
  { path: '/picks', key: 'picks', label: tr('月下精选', 'Moonlit picks', '月下のおすすめ'), icon: 'sparkles', active: props.routeName === 'picks', spa: true },
  { path: '/about', key: 'about', label: tr('关于月读', 'About', '月読について'), icon: 'info', active: props.routeName === 'about', spa: true },
  { path: '/', key: 'opening', label: tr('重看开场', 'Revisit the entrance', 'オープニングを見る'), icon: 'play', active: false, spa: true },
  ...(import.meta.env.VITE_SITE_LANGUAGE === 'en' ? [] : [
    { path: '/roam/', key: 'roam', label: tr('潮镜漫游', 'Tide Mirror', '潮鏡散策'), icon: 'compass', active: false, spa: false }
  ]),
  { path: '/agent-os', key: 'agentOs', label: props.t.agentOs, icon: 'bot', active: false, spa: false },
  { path: '/rss.xml', key: 'rss', label: copy.value.rss, icon: 'rss', active: false, spa: false }
]);


const primaryItems = computed(() => ['hub', 'stage', 'plaza', 'gallery', 'wiki'].map(key => {
  const item = navItems.value.find(entry => entry.key === key);
  const labels = {
    hub: [tr('中枢大厅', 'Home', '中央広場'), tr('大厅', 'Home', 'ホーム')],
    stage: [tr('主舞台', 'Stage', 'ステージ'), tr('舞台', 'Stage', '舞台')],
    plaza: [tr('月读广场', 'Plaza', '月読広場'), tr('广场', 'Plaza', '広場')],
    gallery: [tr('画廊', 'Gallery', '画廊')],
    wiki: [tr('百科', 'Wiki', '百科')]
  };
  const icons = { hub: 'home', stage: 'book', plaza: 'message', gallery: 'image', wiki: 'layers' };
  return { ...item, icon: icons[key], label: labels[key][0], dockLabel: labels[key][1] || labels[key][0] };
}));
// Reuse the same player across routes, leaving the bottom of editing workspaces clear.
const playerPort = ref(null);
const atGate = computed(() => ['access', 'accessAlias'].includes(props.routeName));
const workspace = computed(() => isRoom.value || ['chatroom', 'pixel', 'editor', 'terminal', 'kaguyaRun', 'live2d'].includes(props.routeName));
const compactMusic = useMediaQuery('(max-width: 767px)');
const allowMini = computed(() => props.showChrome && !workspace.value && !readingPage.value);
const headerRecord = computed(() => (workspace.value && !isRoom.value) || (readingPage.value && compactMusic.value));
const miniPlayer = computed(() => compactMusic.value && allowMini.value && props.music?.playing.value && !props.music.drawer.open);
const motion = usePreferredReducedMotion();
const guideName = computed(() => 'Fushi · ' + copy.value.explore);
const entries = keys => keys.map(key => navItems.value.find(item => item.key === key)).filter(Boolean);
const destinationsGrid = computed(() => entries(['room', 'chatroom', 'drift', 'pixel', 'game', 'picks', 'download', 'about']));
const secondaryItems = computed(() => entries(['pages', 'editor', 'roomSettings', 'roam', 'opening', 'agentOs', 'friendLinks', 'rss']));
const footerLinks = computed(() => [
  { path: '/pages', label: tr('全部页面', 'All pages', 'すべてのページ') },
  { path: '/download', label: tr('下载应用', 'Get the app', 'アプリ') },
  { path: '/', label: tr('回到入口', 'Entrance', '入口') },
  { path: '/about', label: tr('关于与致谢', 'About & credits', 'このサイトについて') },
  { path: '/privacy', label: tr('隐私政策', 'Privacy', 'プライバシー') },
  { path: '/delete-account', label: tr('账号注销', 'Delete account', '退会') },
  { path: '/rss.xml', label: 'RSS', spa: false }
]);
const accountItems = computed(() => props.isAuthed ? [
  { key: 'account', path: '/user-center', label: props.t.ucTitle, icon: 'user' },
  { key: 'mine', path: '/mine', label: tr('我的月读', 'My library', 'マイライブラリ'), icon: 'bookmark' },
  { key: 'notifications', path: '/notifications', label: props.t.notifications, icon: 'bell' },
  { key: 'attachments', path: '/attachments', label: props.t.attachments, icon: 'image' },
  { key: 'growth', path: '/growth', label: growthLabel.value, icon: 'sparkles' }
] : [
  { key: 'login', path: '/login', label: props.t.login, icon: 'user' },
  { key: 'register', path: '/register', label: props.t.register, icon: 'badge' }
]);
const publishPath = path => props.isAuthed ? path : '/login?redirect=' + encodeURIComponent(path);
const createTitle = computed(() => tr('选择创作方式', 'What would you like to share?', '投稿先を選ぶ'));
const destinations = computed(() => [
  { path: publishPath('/editor'), icon: 'penLine', label: tr('写文章', 'Write an article', '記事を書く'), place: tr('主舞台', 'Stage', 'メインステージ') },
  { path: publishPath('/plaza?compose=1'), icon: 'message', label: tr('发留言', 'Post a message', 'メッセージを書く'), place: tr('月读广场', 'Plaza', '月読広場') },
  { path: publishPath('/gallery?upload=1'), icon: 'image', label: tr('上传图片', 'Upload an image', '画像を投稿'), place: tr('月读画廊', 'Gallery', 'ギャラリー') },
  { path: '/pixel', icon: 'palette', label: tr('画像素画', 'Draw pixel art', 'ドット絵を描く'), place: tr('像素画工坊', 'Studio', 'アトリエ') },
  { path: '/drift', icon: 'mail', label: tr('写一封信', 'Write a letter', '手紙を書く'), place: tr('星海来信', 'Letters', '星の便り') }
]);
const searchItems = computed(() => [...navItems.value, ...accountItems.value.filter(item => !navItems.value.some(nav => nav.key === item.key))]);
function navigate(event, item) {
  if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0)) return;
  overlay.value = null;
  if (item.spa !== false) { event?.preventDefault(); emit('go', item.path); }
}
function openSearch() { overlay.value = 'search'; }
function shortcut(event) {
  if ((props.showChrome || props.routeName === 'room') && !event.isComposing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openSearch(); }
}
async function openMusic() {
  overlay.value = null;
  await nextTick();
  if (props.music && !props.music.drawer.open) props.music.toggleShell();
}
watch(() => props.routeName, () => {
  overlay.value = null;
  loadUnreadNotifications();
});
watch(accountId, id => {
  unreadRequest?.abort();
  unreadRequest = null;
  unreadNotifications.value = 0;
  latestUnreadId.value = 0;
  viewedId.value = id ? lastInboxVisit(id) : 0;
  loadUnreadNotifications();
  if (id) unreadPolling.resume();
  else unreadPolling.pause();
}, { immediate: true });
async function loadUnreadNotifications() {
  if (!accountId.value) {
    unreadNotifications.value = publishNotificationBadge(0);
    return;
  }

  if (unreadRequest) return;
  const request = new AbortController();
  unreadRequest = request;
  try {
    const response = await authFetch(noStoreUrl('/api/user/notifications/unread-count'), {
      headers: authHeaders(),
      cache: 'no-store',
      signal: request.signal
    });
    const result = await parseResponse(response);
    if (request.signal.aborted) return;
    if (response.status === 401) {
      unreadNotifications.value = publishNotificationBadge(0);
    } else if (result.success) {
      latestUnreadId.value = normalizeNotificationCount(result.data?.latestUnreadId);
      unreadNotifications.value = publishNotificationBadge(result.data?.count);
    }
  } catch {
    // Preserve the last known count during transient network failures.
  } finally {
    if (unreadRequest === request) unreadRequest = null;
  }
}

function handleNotificationBadge({ detail }) {
  if (detail?.userId && detail.userId !== accountId.value) return;
  unreadNotifications.value = normalizeNotificationCount(detail?.count);
  const displayedId = normalizeNotificationCount(detail?.viewedId);
  if (displayedId) viewedId.value = Math.max(viewedId.value, displayedId);
}

function syncInboxVisit(event) {
  if (accountId.value && event.key === inboxVisitKey(accountId.value)) {
    viewedId.value = Math.max(viewedId.value, normalizeNotificationCount(event.newValue));
  }
}

function refreshUnreadWhenVisible() {
  if (!document.hidden) loadUnreadNotifications();
}

useEventListener(window, 'tsukuyomi:music-open', openMusic);
useEventListener(document, 'keydown', shortcut);
useEventListener(document, 'visibilitychange', refreshUnreadWhenVisible);
useEventListener(window, NOTIFICATION_BADGE_EVENT, handleNotificationBadge);
useEventListener(window, 'storage', syncInboxVisit);
onUnmounted(() => unreadRequest?.abort());
</script>

<template>
  <div class="app-shell" :class="{ 'content-shell': showChrome, 'tools-shell': headerRecord, 'site-background-shell': showChrome || ['login', 'register'].includes(routeName), 'room-shell': isRoom, 'chatroom-shell': routeName === 'chatroom', 'pixel-shell': routeName === 'pixel', 'writing-shell': routeName === 'editor', 'drift-scene-shell': routeName === 'drift', 'hub-shell': routeName === 'hub', 'is-keyboard-open': keyboardOpen, 'has-mini-player': miniPlayer, 'reading-shell': readingPage }" :style="viewportStyle">
    <TsButtonLink v-if="showChrome" class="ts-skip-link" data-native-navigation href="#site-content">{{ tr('跳至主要内容', 'Skip to main content', 'メインコンテンツへ移動') }}</TsButtonLink>
    <a v-if="routeName && !atGate && !keyboardOpen" class="site-emblem" href="/hub"
      :aria-label="t.brand" :title="t.brand" @click="navigate($event, { path: '/hub' })">
      <img :src="brandLogo" width="44" height="44" alt="" data-image-bloom="off">
    </a>
    <div v-if="headerRecord && !keyboardOpen" ref="playerPort" class="record-port"></div>
    <button v-if="routeName && !atGate && !keyboardOpen" ref="navigationTrigger" type="button" class="fushi-pull"
      data-ui-part="navigation" aria-haspopup="dialog" :aria-label="guideName"
      :aria-describedby="showNotificationDot ? 'account-unread-status' : undefined"
      :aria-expanded="navOpen" :aria-controls="navOpen ? 'site-navigation' : undefined"
      @focus="loadNavigation" @pointerenter="loadNavigation" @click="overlay = 'explore'">
      <FushiGuide />
      <template v-if="showNotificationDot">
        <NotificationIcon active class="fushi-alert"><span></span></NotificationIcon>
        <span id="account-unread-status" class="sr-only">{{ newNotificationLabel }}</span>
      </template>
    </button>
    <CreationSheet v-if="overlay === 'create'" open :return-focus="navigationTrigger" :close-label="t.closeNavigation" :title="createTitle" @close="overlay = null">
      <nav class="creation-choices" :aria-label="createTitle">
        <TsButtonLink v-for="item in destinations" :key="item.path" :href="item.path" variant="ghost"
          @click="navigate($event, item)" @pointerenter="warmRoutePath(item.path.split('?')[0])">
          <TsIcon :name="item.icon" :size="20" /><strong>{{ item.label }}</strong><small>{{ item.place }}</small><TsIcon name="chevronRight" :size="16" />
        </TsButtonLink>
      </nav>
    </CreationSheet>
    <!-- Explicit tab stops let WebKit traverse links and buttons with plain Tab inside the focus loop. -->
    <SiteNavigationSheet v-if="navOpen" :key="menuMode" :return-focus="navigationTrigger" :mode="menuMode" :lang="lang"
      :title="menuMode === 'account' ? (user?.nickname || copy.account) : copy.exploreTitle"
      :close-label="t.closeNavigation" @close="overlay = null" @set-lang="emit('set-lang', $event)">
      <template v-if="menuMode === 'account'" #title><span class="shelf-identity"><img :src="(isAuthed && user?.avatar) || brandLogo" alt="" width="44" height="44"><span>{{ user?.nickname || copy.account }}</span></span></template>
      <template v-else #title>
        <span class="island-main">
          <a tabindex="0" v-for="item in primaryItems" :key="item.key" :href="item.path" :aria-label="item.label"
            :aria-current="item.active ? 'page' : undefined" :title="item.label"
            @pointerenter="warmRoutePath(item.path)" @focus="warmRoutePath(item.path)" @click="navigate($event,item)">
            <TsIcon :name="item.icon" :size="17" /><span>{{ item.dockLabel }}</span>
          </a>
        </span>
      </template>
      <template #tools>
        <TsIconButton tabindex="0" class="header-compose" icon="penLine" :label="tr('创作', 'Create', '創作')" @click="overlay = 'create'" />
        <TsIconButton tabindex="0" class="header-search" icon="search" :label="copy.search" @click="openSearch" />
      </template>
      <template v-if="menuMode === 'explore'">
        <nav v-if="routeName === 'about'" class="about-shortcuts" data-menu-item aria-label="地图指南" @click="overlay = null">
          <RouterLink tabindex="0" v-if="motion !== 'reduce'" to="/about#puzzle" :aria-current-value="$route.hash === '#puzzle' ? 'location' : 'false'"><TsIcon name="grid" :size="16" />拼图</RouterLink>
          <RouterLink tabindex="0" v-if="motion !== 'reduce'" to="/about#album" :aria-current-value="$route.hash === '#album' ? 'location' : 'false'"><TsIcon name="image" :size="16" />月读四季</RouterLink>
          <RouterLink tabindex="0" to="/about#map" :aria-current-value="$route.hash === '#map' ? 'location' : 'false'"><TsIcon name="compass" :size="16" />地图指南</RouterLink>
          <RouterLink tabindex="0" v-if="motion !== 'reduce'" to="/about#journey" :aria-current-value="$route.hash === '#journey' ? 'location' : 'false'"><TsIcon name="book" :size="16" />四季行记</RouterLink>
          <RouterLink tabindex="0" to="/about#guide" :aria-current-value="$route.hash === '#guide' ? 'location' : 'false'"><TsIcon name="info" :size="16" />关于月读</RouterLink>
        </nav>
        <div class="island-contents" data-menu-item>
          <div class="island-profile">
            <button tabindex="0" data-ui-part="navigation" class="header-account" type="button" :aria-label="copy.account"
              aria-haspopup="dialog" @click="overlay = 'account'">
              <NotificationIcon :active="showNotificationDot">
                <img :src="(isAuthed && user?.avatar) || recordArt" alt="" width="64" height="64" decoding="async">
              </NotificationIcon>
              <strong>{{ user?.nickname || t.brand }}</strong>
              <small>{{ isAuthed ? copy.account : t.login + ' / ' + t.register }}</small>
            </button>
            <div class="island-utilities">
              <TsIconButton tabindex="0" v-if="music" class="menu-music" icon="audioLines" :label="tr('站内音乐', 'Music', '音楽')" @click="openMusic" />
              <TsIconButton tabindex="0" class="header-theme" :icon="theme === 'dark' ? 'sun' : 'moon'" :label="themeLabel" @click="$emit('toggle-theme', $event)" />
            </div>
          </div>
          <div class="island-routes">
            <nav class="island-grid" :aria-label="copy.explore">
              <a tabindex="0" v-for="item in destinationsGrid" :key="item.key" :href="item.path" :aria-current="item.active ? 'page' : undefined"
                @pointerenter="warmRoutePath(item.path)" @click="navigate($event,item)">
                <TsIcon :name="item.icon" :size="21" /><span>{{ item.dockLabel || item.label }}</span>
              </a>
            </nav>
            <CollapsibleRoot class="island-more">
              <CollapsibleTrigger as-child>
                <TsButton tabindex="0" variant="ghost" class="island-more-trigger">{{ copy.spaces }}<TsIcon name="chevronDown" :size="16" /></TsButton>
              </CollapsibleTrigger>
              <CollapsibleContent as-child>
                <nav :aria-label="copy.spaces">
                  <a tabindex="0" v-for="item in secondaryItems" :key="item.key" :href="item.path" :aria-current="item.active ? 'page' : undefined"
                    @click="navigate($event,item)"><TsIcon :name="item.icon" :size="17" />{{ item.label }}</a>
                  <PaymentCenterLink tabindex="0" :lang="lang" variant="ghost" @click="overlay = null" />
                  <TsButton tabindex="0" variant="ghost" @click="overlay = null; emit('open-guide')">
                    <TsIcon name="helpCircle" :size="17" />{{ tr('八千代使用向导', 'Yachiyo guide', '八千代ガイド') }}
                  </TsButton>
                </nav>
              </CollapsibleContent>
            </CollapsibleRoot>
          </div>
        </div>
      </template>
      <div data-menu-item v-else class="account-menu">
        <TsButtonLink tabindex="0" v-for="item in accountItems" :key="item.key" :href="item.path" class="menu-link"
          :aria-label="item.key === 'notifications' && showNotificationDot ? item.label + ', ' + newNotificationLabel : undefined"
          :variant="item.key === 'login' ? 'primary' : 'secondary'" @click="navigate($event, item)">
          <NotificationIcon v-if="item.key === 'notifications'" :active="showNotificationDot" />
          <TsIcon v-else :name="item.icon" :size="18" />
          <span>{{ item.label }}</span>
          <small v-if="item.key === 'notifications' && showNotificationDot">{{ unreadNotifications }}</small>
        </TsButtonLink>
        <TsButton tabindex="0" v-if="isAuthed" variant="ghost" type="button" class="menu-link" @click="overlay = null; emit('logout')">
          <TsIcon name="logOut" :size="18" />{{ t.logout }}
        </TsButton>
      </div>
      <div v-if="menuMode === 'account'" data-menu-item class="menu-utilities">
        <PaymentCenterLink tabindex="0" :lang="lang" variant="ghost" @click="overlay = null" />
      </div>
    </SiteNavigationSheet>
    <SiteSearch v-if="searchOpen" :items="searchItems" :lang="lang" @close="overlay = null" @go="emit('go', $event)" />
    <Teleport :to="accessGate || 'body'" :disabled="!accessGate">
      <SiteMusicPlayer ref="recordPlayer" v-if="music && routeName" :keyboard-open="keyboardOpen" :port="playerPort" :in-room="isRoom"
        :music="music" :lang="lang" :compact="compactMusic" :route-name="routeName" @library="openMusic" />
      <SiteMusicDrawer v-if="music?.drawer.open" :music="music" :lang="lang" />
    </Teleport>
    <slot />
    <footer v-if="showChrome && !['pixel','editor'].includes(routeName)" class="site-footer">
      <div class="footer-inner">
        <a href="/hub" class="footer-brand" @click="navigate($event, { path: '/hub' })">
          <img :src="brandLogo" width="36" height="36" alt="" loading="lazy" decoding="async" data-image-bloom="off">
          <span class="site-wordmark">{{ t.brand }}</span>
        </a>
        <p>{{ tr('《超时空辉夜姬！》非官方同人社区', 'An unofficial Cosmic Princess Kaguya! fan community', '「超かぐや姫！」非公式ファンコミュニティ') }}</p>
        <nav :aria-label="tr('页脚导航', 'Footer', 'フッター')">
          <a v-for="item in footerLinks" :key="item.path" :href="item.path" @click="navigate($event, item)">{{ item.label }}</a>
          <TsIconButton icon="arrowUp" :label="tr('回到顶部', 'Back to top', 'ページの先頭へ')" @click="toTop" />
        </nav>
        <BeianLink />
      </div>
    </footer>
    <BeianLink v-if="showChrome && routeName === 'pixel'" class="site-beian-footer" />
    <div v-if="miniPlayer && !keyboardOpen" class="mini-player">
      <button data-ui-part="navigation" class="mini-player-open" type="button" :aria-label="tr('打开站内音乐', 'Open music', '音楽を開く')" @click="recordPlayer ? recordPlayer.togglePlayer() : openMusic()">
        <span class="mini-player-cover"><img :src="music.coverUrl.value || recordArt" alt="" data-image-bloom="off"></span>
        <span class="mini-player-copy">
          <strong>{{ music.currentTrack.value?.title || 'Music' }}</strong>
          <small>{{ music.currentLabel.value }} · {{ tr('正在播放', 'Now playing') }}</small>
        </span>
      </button>
      <TsButton variant="icon" class="icon-button" type="button" :aria-label="tr('暂停音乐', 'Pause music')" @click="music.togglePlay"><TsIcon name="pause" :size="20" /></TsButton>
    </div>
  </div>
</template>
