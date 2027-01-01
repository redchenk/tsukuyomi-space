<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { useEventListener, useIntervalFn, useMediaQuery, useWindowScroll, watchDebounced } from '@vueuse/core';
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue';
import { authFetch, authHeaders, noStoreUrl, parseResponse } from '../api/client';
import { NOTIFICATION_BADGE_EVENT, inboxVisitKey, lastInboxVisit, normalizeNotificationCount, publishNotificationBadge } from '../services/notificationBadge';
import { editorialLinks, navigationCopy } from '../services/siteNavigation';
import { warmRoutePath } from '../router';
import { useMobileKeyboard } from '../composables/useMobileKeyboard';
import { isNewYear } from '../composables/useSeasonTheme';
import PaymentCenterLink from '../components/PaymentCenterLink.vue';
import TsIcon from '../components/TsIcon.vue';
import NotificationIcon from '../components/NotificationIcon.vue';
import recordArt from '../assets/room/spring-avatar.webp';
import visitorAvatar from '../assets/portraits/fushi.webp';
import TsIconButton from '../components/TsIconButton.vue';
import BeianLink from '../components/BeianLink.vue';
import brandLogo from '../assets/sakura/sakura-moon-logo.webp';
const CreationSheet = defineAsyncComponent(() => import('../components/MobileSheet.vue'));
const SiteNavigationSheet = defineAsyncComponent(() => import('../components/SiteNavigationSheet.vue'));
const SiteSearch = defineAsyncComponent(() => import('../components/SiteSearch.vue'));
const SiteMusicPlayer = defineAsyncComponent(() => import('../components/SiteMusicPlayer.vue'));
const SiteMusicDrawer = defineAsyncComponent(() => import('../components/SiteMusicDrawer.vue'));
const props = defineProps({ isAuthed: Boolean, lang: { type: String, default: 'zh' }, routeName: String, showChrome: Boolean, music: Object, t: Object, theme: String, user: Object });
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
const { y: scrollY } = useWindowScroll();
const scrolled = computed(() => scrollY.value > 24);
const { keyboardOpen, viewportStyle } = useMobileKeyboard();
const unreadNotifications = ref(0);
const latestUnreadId = ref(0);
const viewedId = ref(0);
const accountId = computed(() => props.isAuthed ? props.user?.id : null);
const showNotificationDot = computed(() => Boolean(accountId.value && unreadNotifications.value && latestUnreadId.value > viewedId.value));
const newNotificationLabel = computed(() => tr('有新通知', 'New notifications', '新しい通知あり'));
const UNREAD_POLL_INTERVAL_MS = 60000;
let navigationTrigger = null;
const unreadPolling = useIntervalFn(refreshUnreadWhenVisible, UNREAD_POLL_INTERVAL_MS, { immediate: false });
let unreadRequest = null, lastScrollY = 0;
const dockHidden = ref(false);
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
    stage: [tr('主舞台', 'Stage', 'ステージ')],
    plaza: [tr('月读广场', 'Plaza', '月読広場'), tr('广场', 'Plaza', '広場')],
    gallery: [tr('画廊', 'Gallery', '画廊')],
    wiki: [tr('百科', 'Wiki', '百科')]
  };
  const icons = { hub: 'home', stage: 'book', plaza: 'message', gallery: 'image', wiki: 'book' };
  return { ...item, icon: icons[key], label: labels[key][0], dockLabel: labels[key][1] || labels[key][0] };
}));
// Full-screen tools reserve the bottom edge for commands (undo, save, etc.).
// Their navigation menu still opens the shared player and its music library.
const floatingMusic = computed(() => props.showChrome && !['pixel', 'editor', 'terminal', 'kaguyaRun', 'live2d'].includes(props.routeName));
const compactMusic = useMediaQuery('(max-width: 767px)');
const miniPlayer = computed(() => compactMusic.value && floatingMusic.value && props.music?.playing.value && !props.music.drawer.open);
const useDock = computed(() => floatingMusic.value && !readingPage.value);
const dockIndex = computed(() => primaryItems.value.findIndex(item => item.active));
const tileItems = computed(() => ['stage', 'gallery', 'wiki', 'plaza', 'chatroom', 'drift', 'pixel', 'game', 'room'].map(key => navItems.value.find(item => item.key === key)));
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
const exploreGroups = computed(() => [
  { title: tr('阅读与发现', 'Discover'), keys: ['stage', 'gallery', 'wiki', 'plaza'] },
  { title: tr('创作与陪伴', 'Create & connect'), keys: ['room', 'chatroom', 'drift', 'pixel', 'game'] },
  { title: tr('更多空间', 'More spaces'), keys: ['pages', 'editor', 'roomSettings', 'download', 'roam', 'opening', 'agentOs', 'friendLinks', 'about', 'rss'] }
].map(group => ({ ...group, items: group.keys.map(key => navItems.value.find(item => item.key === key)).filter(Boolean) })));
function navigate(event, item) {
  if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0)) return;
  overlay.value = null;
  if (item.spa !== false) { event?.preventDefault(); emit('go', item.path); }
}
function openNavigation(mode, event) {
  navigationTrigger = event?.currentTarget || document.activeElement;
  overlay.value = mode;
  dockHidden.value = false;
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
watch(scrollY, y => {
  const delta = y - lastScrollY;
  if (Math.abs(delta) > 10 || y < 80) {
    dockHidden.value = delta > 0 && y > 120 && !navOpen.value && !document.activeElement?.closest('.mobile-dock');
    lastScrollY = y;
  }
});
// An anchor or keyboard focus can scroll down without a reverse gesture.
// Always return the dock once reading settles, including after programmatic scroll.
watchDebounced(scrollY, () => { dockHidden.value = false; }, { debounce: 650 });
watch(() => props.routeName, () => {
  dockHidden.value = false;
  lastScrollY = 0;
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
  <div class="app-shell" :class="{ 'content-shell': showChrome, 'site-background-shell': showChrome || ['login', 'register'].includes(routeName), 'room-shell': isRoom, 'chatroom-shell': routeName === 'chatroom', 'pixel-shell': routeName === 'pixel', 'writing-shell': routeName === 'editor', 'drift-scene-shell': routeName === 'drift', 'hub-shell': routeName === 'hub', 'is-keyboard-open': keyboardOpen, 'has-mini-player': miniPlayer, 'reading-shell': readingPage }" :style="viewportStyle">
    <TsButtonLink v-if="showChrome" class="ts-skip-link" data-native-navigation href="#site-content">{{ tr('跳至主要内容', 'Skip to main content', 'メインコンテンツへ移動') }}</TsButtonLink>
    <header v-if="showChrome || (['room','chatroom'].includes(routeName) && !keyboardOpen)" class="site-header" :class="{ 'is-scrolled': scrolled, 'over-room': routeName === 'room' }">
      <div class="mast-row">
        <a href="/hub" class="site-brand" @click="navigate($event, { path: '/hub' })">
          <img :src="brandLogo" width="43" height="43" alt="" data-image-bloom="off">
          <span class="site-wordmark">{{ t.brand }}</span>
          <span v-if="isNewYear" class="new-year-seal" aria-hidden="true">{{ tr('元旦', '27', '元旦') }}</span>
        </a>
        <nav class="desktop-nav" :aria-label="t.navigation">
          <a v-for="item in primaryItems" :key="item.key" :href="item.path" :aria-current="item.active ? 'page' : undefined"
            @pointerenter="warmRoutePath(item.path)" @focus="warmRoutePath(item.path)" @click="navigate($event,item)">{{ item.label }}</a>
          <button data-ui-part="navigation" type="button" :aria-expanded="navOpen && menuMode === 'explore'" aria-haspopup="dialog"
            :aria-controls="navOpen && menuMode === 'explore' ? 'site-navigation' : undefined"
            @click="openNavigation('explore', $event)">{{ tr('更多', 'More', 'もっと') }}<TsIcon name="chevronDown" :size="14" /></button>
        </nav>
        <div class="header-actions">
          <TsButton variant="icon" class="site-tool-button header-theme" :aria-label="themeLabel" @click="$emit('toggle-theme', $event)">
            <TsIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="18" />
          </TsButton>
          <button data-ui-part="navigation" class="header-search" aria-haspopup="dialog" :aria-controls="searchOpen ? 'site-search' : undefined"
            :aria-expanded="searchOpen" :aria-label="copy.search" @click="openSearch">
            <TsIcon name="search" :size="16" /><span>{{ tr('搜索', 'Search', '検索') }}</span><kbd>⌘K</kbd>
          </button>
          <TsButton class="header-compose" variant="primary" size="sm" aria-haspopup="dialog" :aria-expanded="overlay === 'create'"
            :aria-label="tr('创作', 'Create', '創作')" @click="openNavigation('create', $event)">
            <TsIcon name="penLine" :size="16" /><span>{{ tr('创作', 'Create', '創作') }}</span><TsIcon name="chevronDown" :size="13" />
          </TsButton>
          <TsButton variant="icon" class="site-tool-button header-account" aria-haspopup="dialog"
            :aria-label="copy.account" :aria-describedby="showNotificationDot ? 'account-unread-status' : undefined"
            :aria-controls="navOpen && menuMode === 'account' ? 'site-navigation' : undefined" :aria-expanded="navOpen && menuMode === 'account'" @click="openNavigation('account', $event)">
            <span v-if="showNotificationDot" id="account-unread-status" class="sr-only">{{ newNotificationLabel }}</span>
            <NotificationIcon :active="showNotificationDot">
              <img :src="(isAuthed && user?.avatar) || visitorAvatar" :class="{ visitor: !user?.avatar }" alt="" width="34" height="34" decoding="async">
            </NotificationIcon>
          </TsButton>
          <button class="header-more" data-ui-part="navigation" type="button" :aria-expanded="navOpen && menuMode === 'explore'"
            aria-haspopup="dialog" :aria-label="copy.explore" :aria-controls="navOpen && menuMode === 'explore' ? 'site-navigation' : undefined"
            @click="openNavigation('explore', $event)"><TsIcon name="menu" :size="20" /></button>
        </div>
      </div>
    </header>
    <CreationSheet v-if="overlay === 'create'" open :return-focus="navigationTrigger" :close-label="t.closeNavigation" :title="createTitle" @close="overlay = null">
      <nav class="creation-choices" :aria-label="createTitle">
        <TsButtonLink v-for="item in destinations" :key="item.path" :href="item.path" variant="ghost"
          @click="navigate($event, item)" @pointerenter="warmRoutePath(item.path.split('?')[0])">
          <TsIcon :name="item.icon" :size="20" /><strong>{{ item.label }}</strong><small>{{ item.place }}</small><TsIcon name="chevronRight" :size="16" />
        </TsButtonLink>
      </nav>
    </CreationSheet>
    <SiteNavigationSheet v-if="navOpen" :return-focus="navigationTrigger" :mode="menuMode" :lang="lang"
      :title="menuMode === 'account' ? (user?.nickname || copy.account) : copy.exploreTitle"
      :close-label="t.closeNavigation" @close="overlay = null" @set-lang="emit('set-lang', $event)">
      <template v-if="menuMode === 'account'" #title><span class="shelf-identity"><img :src="(isAuthed && user?.avatar) || brandLogo" alt="" width="44" height="44"><span>{{ user?.nickname || copy.account }}</span></span></template>
      <template v-if="menuMode === 'explore'">
        <div data-menu-item class="explore-mobile">
          <button data-ui-part="navigation" class="sheet-search" type="button" @click="openSearch"><TsIcon name="search" :size="19" />{{ tr('搜索文章、人物和空间', 'Search stories and spaces', '記事と空間を検索') }}</button>
          <nav class="explore-tiles" :aria-label="copy.explore"><a v-for="item in tileItems" :key="item.key" :href="item.path" :aria-current="item.active ? 'page' : undefined" @click="navigate($event, item)"><TsIcon :name="item.icon" :size="25" /><span>{{ item.label }}</span></a></nav>
          <div class="explore-more"><a v-for="item in exploreGroups[2].items" :key="item.key" :href="item.path" class="menu-link" :aria-current="item.active ? 'page' : undefined" @click="navigate($event, item)"><TsIcon :name="item.icon" :size="20" /><span>{{ item.label }}</span><TsIcon name="arrowUpRight" :size="16" /></a></div>
        </div>
        <div class="explore-groups"><section data-menu-item v-for="group in exploreGroups" :key="group.title"><h3>{{ group.title }}</h3><a v-for="item in group.items" :key="item.key" :href="item.path" class="menu-link" :aria-current="item.active ? 'page' : undefined" @click="navigate($event, item)"><TsIcon :name="item.icon" :size="20" /><span><strong>{{ item.label }}</strong><small>{{ copy.descriptions[item.key] }}</small></span><TsIcon name="arrowRight" :size="15" /></a></section></div>
      </template>
      <div data-menu-item v-else class="account-menu">
        <TsButtonLink v-for="item in accountItems" :key="item.key" :href="item.path" class="menu-link"
          :aria-label="item.key === 'notifications' && showNotificationDot ? item.label + ', ' + newNotificationLabel : undefined"
          :variant="item.key === 'login' ? 'primary' : 'secondary'" @click="navigate($event, item)">
          <NotificationIcon v-if="item.key === 'notifications'" :active="showNotificationDot" />
          <TsIcon v-else :name="item.icon" :size="18" />
          <span>{{ item.label }}</span>
          <small v-if="item.key === 'notifications' && showNotificationDot">{{ unreadNotifications }}</small>
        </TsButtonLink>
        <TsButton v-if="isAuthed" variant="ghost" type="button" class="menu-link" @click="overlay = null; emit('logout')">
          <TsIcon name="logOut" :size="18" />{{ t.logout }}
        </TsButton>
      </div>
      <div data-menu-item class="menu-utilities">
        <PaymentCenterLink :lang="lang" variant="ghost" @click="overlay = null" />
        <button data-ui-part="navigation" v-if="music" class="menu-link menu-music" type="button" @click="openMusic"><TsIcon name="audioLines" :size="20" /><span>{{ tr('站内音乐', 'Music', '音楽') }}</span><TsIcon name="arrowRight" :size="15" /></button>
        <button data-ui-part="navigation" class="menu-link" type="button" @click="overlay = null; emit('open-guide')"><TsIcon name="helpCircle" :size="20" /><span>{{ tr('八千代使用向导', 'Yachiyo guide', '八千代ガイド') }}</span><TsIcon name="arrowRight" :size="15" /></button>
      </div>
    </SiteNavigationSheet>
    <SiteSearch v-if="searchOpen" :items="searchItems" :lang="lang" @close="overlay = null" @go="emit('go', $event)" />
    <SiteMusicPlayer ref="recordPlayer" v-if="music && floatingMusic" v-show="!keyboardOpen"
      :music="music" :lang="lang" :compact="compactMusic" :route-name="routeName" @library="openMusic" />
    <SiteMusicDrawer v-if="music?.drawer.open" :music="music" :lang="lang" />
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
      <button data-ui-part="navigation" class="mini-player-open" type="button" :aria-label="tr('打开站内音乐', 'Open music', '音楽を開く')" @click="recordPlayer ? recordPlayer.togglePlayer() : openMusic()"><span class="mini-player-cover" :style="{ backgroundImage: `url(${JSON.stringify(music.coverUrl.value || recordArt)})` }"></span><span class="mini-player-copy"><strong>{{ music.currentTrack.value?.title || 'Music' }}</strong><small>{{ music.currentLabel.value }} · {{ tr('正在播放', 'Now playing') }}</small></span></button>
      <TsButton variant="icon" class="icon-button" type="button" :aria-label="tr('暂停音乐', 'Pause music')" @click="music.togglePlay"><TsIcon name="pause" :size="20" /></TsButton>
    </div>
    <nav v-if="useDock && !keyboardOpen" class="mobile-dock" :class="{ 'is-hidden': dockHidden }"
      :style="{ '--dock-index': dockIndex, '--dock-count': primaryItems.length }" :aria-label="t.mobilePrimaryNavigation">
      <span v-if="dockIndex >= 0" class="dock-indicator" aria-hidden="true"></span>
      <a v-for="item in primaryItems" :key="item.key" :href="item.path"
        :aria-current="item.active ? 'page' : undefined" @click="navigate($event, item)">
        <span class="dock-icon"><TsIcon :name="item.icon" :size="19" :stroke-width="1.7" /></span>
        <span class="dock-label">{{ item.dockLabel }}</span>
      </a>
    </nav>
  </div>
</template>
