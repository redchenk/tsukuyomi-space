<script setup>
import AccountFrame from '../components/AccountFrame.vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import accountCover from '../assets/walk/town.webp?banner';
import { useUploadPicker } from '../composables/useUploadPicker';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsField from '../components/TsField.vue';
import TwoFactorSettings from '../components/TwoFactorSettings.vue';
import UploadProgress from '../components/UploadProgress.vue';
import { useUploadProgress } from '../composables/useUploadProgress';

import { encodedAvatarInitial } from '../utils/userName.mjs';
import ModerationNotice from '../components/ModerationNotice.vue';
import PaymentEntry from '../components/PaymentEntry.vue';
import { computed, inject, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { apiUrl, authFetch, authHeaders, githubOAuthStartUrl, googleOAuthStartUrl, loadCurrentSession, logoutSession, noStoreUrl, parseResponse, updateStoredUser } from '../api/client';
import PixelCanvasCells from '../components/PixelCanvasCells.vue';
import TsIcon from '../components/TsIcon.vue';
import googleIconUrl from '../assets/icons/google-login.png?provider-icon';
import { useGoogleOAuthEnabled } from '../services/googleOAuth';
const googleOAuthEnabled = useGoogleOAuthEnabled();
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { loadGrowth } from '../services/userGrowth';
import { uploadJson } from '../api/upload-json.mjs';
import { compressImage } from '../utils/image';
import { formatDateOnly } from '../utils/time';

const props = defineProps({
  lang: { type: String, required: true },
  t: { type: Object, required: true },
  user: { type: Object, default: null }
});

const emit = defineEmits(['auth-changed', 'go']);
const selectAvatar = useUploadPicker('ucAvatarInput', 'image/*', ucUploadAvatar);
const avatarUpload = useUploadProgress();
const ucUser = ref(props.user || null);
const ucGrowth = ref(null);
const ucNavigationQuery = ref('');
const ucContentPanel = ref(null);
const sessionChecking = ref(!props.user);
const ucToast = reactive({ text: '', type: 'success', visible: false });
let ucToastTimer = 0;
let loadedUserId = '';
const profileDraft = inject('account-profile-draft', ref(null));
onBeforeRouteLeave(to => {
  if (to.name === 'mine' && loadedUserId && ucProfileDirty.value && !uc.profileLoading && !uc.profileSaving) {
    profileDraft.value = { id: loadedUserId, bio: uc.profileBio, nickname: uc.profileNickname };
  }
});
let profileLoadSequence = 0;
let articleLoadSequence = 0;
let articleLoadUserId = '';
let lastArticleRefreshAt = 0;
const pixelFallbackPalette = ['#0b1020', '#ffffff', '#aef2ff', '#7b8cf6', '#ff9aba', '#f1d98e'];
const decodedPixelPreviews = new WeakMap();

const uc = reactive({
  tab: 'profile',
  profileMsg: '',
  profileMsgType: 'error',
  passwordMsg: '',
  passwordMsgType: 'error',
  profileSaving: false,
  profileLoading: false,
  profileError: '',
  passwordChanging: false,
  githubUnlinking: false,
  githubUnlinkOpen: false,
  githubPassword: '',
  githubMsg: '',
  githubMsgType: 'error',
  githubStarting: false,
  googleUnlinking: false,
  googleUnlinkOpen: false,
  googlePassword: '',
  googleMsg: '',
  googleMsgType: 'error',
  googleStarting: false,
  qqUnlinking: false,
  qqUnlinkOpen: false,
  qqPassword: '',
  qqMsg: '',
  qqMsgType: 'error',
  articles: [],
  messages: [],
  bookmarks: [],
  pixelArtworks: [],
  articleQuery: '',
  messageQuery: '',
  bookmarkQuery: '',
  pixelQuery: '',
  articleLoading: true,
  articleError: '',
  messageLoading: true,
  messageError: '',
  bookmarkLoading: true,
  bookmarkError: '',
  pixelLoading: true,
  pixelError: '',
  pixelDeleting: '',
  messageEditing: '',
  messageSaving: '',
  messageDeleting: '',
  messageDrafts: {},
  avatarUploading: false,
  profileBio: '',
  profileNickname: '',
  password: {
    current: '',
    next: '',
    confirm: ''
  }
});

const isAuthed = computed(() => Boolean(ucUser.value));
const ucRefreshing = computed(() => uc.profileLoading || uc.articleLoading || uc.messageLoading || uc.bookmarkLoading || uc.pixelLoading);
const isAdminUser = computed(() => ['admin', 'super_admin'].includes(ucUser.value?.role) || ucUser.value?.scope === 'admin');
const locale = computed(() => props.lang === 'en' ? 'en-US' : (props.lang === 'zh' ? 'zh-CN' : 'ja-JP'));
const ucAvatarSrc = computed(() => ucUser.value?.avatar || ucDefaultAvatar(ucUser.value?.nickname || ucUser.value?.username));
const ucRoleText = computed(() => {
  if (!ucUser.value) return '';
  return isAdminUser.value ? props.t.ucAdmin : props.t.ucUser;
});
const ucEmailText = computed(() => ucUser.value?.email || (props.lang === 'en' ? 'No email linked' : (props.lang === 'zh' ? '未绑定邮箱' : 'メール未連携')));
const ucArticlesCount = computed(() => uc.articles.length.toLocaleString(locale.value));
const ucTotalViews = computed(() => {
  const total = uc.articles.reduce((sum, article) => sum + Number(article.view_count || 0), 0);
  return total.toLocaleString(locale.value);
});
const ucJoinDate = computed(() => {
  if (!ucUser.value?.created_at) return '-';
  return formatDateOnly(ucUser.value.created_at, locale.value);
});
const ucCopy = computed(() => props.lang === 'en' ? {
  account: 'My account', creative: 'Create & connect', materials: 'My materials',
  search: 'Find a section', noSections: 'No matching sections', clearSearch: 'Clear search', refreshArticles: 'Refresh articles',
  messages: 'My messages', bookmarks: 'Bookmarks', pixels: 'Pixel art', gallery: 'Gallery', attachments: 'Attachments',
  publicProfile: 'Public profile', accountInfo: 'View account information',
  profileHint: 'Choose the name and introduction people see.', avatarHint: 'Update your avatar',
  discard: 'Reset changes', unsaved: 'Unsaved changes', saved: 'Your profile is up to date',
  growth: 'Moon Bond', growthHint: 'A little connection, every day.', growthOpen: 'Check in & view tasks',
  growthUnavailable: 'Growth is unavailable right now.', maxLevel: 'Max level', xp: 'XP',
  security: 'Account security', email: 'Email', qq: 'QQ login', linked: 'Linked', unlinked: 'Not linked',
  securityOpen: 'Manage account security', room: 'Yachiyo is here', roomHint: 'Take a moment, make yourself at home.',
  roomOpen: 'Enter room', navigation: 'User center sections', refresh: 'Refresh account data', noMatches: 'No matching results', searchHint: 'Try another keyword or clear the search.'
} : props.lang === 'ja' ? {
  account: 'マイアカウント', creative: '創作と交流', materials: 'マイ素材',
  search: '機能を探す', noSections: '該当する機能はありません', clearSearch: '検索を解除', refreshArticles: '記事を更新',
  messages: '自分の投稿', bookmarks: 'ブックマーク', pixels: 'ピクセルアート', gallery: 'ギャラリー', attachments: '添付ファイル',
  publicProfile: '公開プロフィール', accountInfo: 'アカウント情報を見る',
  profileHint: '表示する名前と自己紹介を編集できます。', avatarHint: 'アバターを変更',
  discard: '変更を戻す', unsaved: '未保存の変更', saved: 'プロフィールは保存されています',
  growth: '月契成長', growthHint: '毎日の小さなつながり。', growthOpen: 'チェックインとタスク',
  growthUnavailable: '成長記録を読み込めません。', maxLevel: '最高レベル', xp: 'EXP',
  security: 'アカウント安全', email: 'メール', qq: 'QQ ログイン', linked: '連携済み', unlinked: '未連携',
  securityOpen: '安全設定へ', room: '八千代はここにいます', roomHint: 'ひと息ついて、ゆっくり過ごしましょう。',
  roomOpen: '部屋へ', navigation: 'ユーザーセンターの機能', refresh: 'アカウント情報を更新', noMatches: '該当する結果はありません', searchHint: '別のキーワードを試すか、検索を解除してください。'
} : {
  account: '我的账号', creative: '创作与互动', materials: '我的素材',
  search: '搜索功能', noSections: '没有找到相关功能', clearSearch: '清除搜索', refreshArticles: '刷新文章',
  messages: '我的留言', bookmarks: '我的收藏', pixels: '像素画', gallery: '图库管理', attachments: '附件库',
  publicProfile: '公开主页', accountInfo: '查看账号信息',
  profileHint: '让大家通过昵称和简介认识你。', avatarHint: '更换头像',
  discard: '还原修改', unsaved: '有尚未保存的修改', saved: '资料已保存',
  growth: '月契成长', growthHint: '每天一点相伴，慢慢积累。', growthOpen: '签到与查看任务',
  growthUnavailable: '暂时无法读取成长记录。', maxLevel: '已到最高等级', xp: '经验',
  security: '账号安全', email: '邮箱', qq: 'QQ 登录', linked: '已绑定', unlinked: '未绑定',
  securityOpen: '管理账号安全', room: '八千代在这里', roomHint: '和八千代一起，把时间慢下来。',
  roomOpen: '进入房间', navigation: '用户中心功能', refresh: '刷新账号资料', noMatches: '没有匹配的内容', searchHint: '换一个关键词，或清除搜索查看全部。'
});
const ucNavigationGroups = computed(() => [
  { label: ucCopy.value.account, entries: [
    { key: 'profile', icon: 'user', label: props.t.ucProfile, keywords: 'profile nickname 资料 昵称' },
    { key: 'security', icon: 'shield', label: props.t.ucSecurity, keywords: 'security password email 安全 密码 邮箱 QQ' }
  ] },
  { label: ucCopy.value.creative, entries: [
    { key: 'articles', icon: 'fileText', label: props.t.ucArticlesTab, count: uc.articles.length, keywords: 'articles posts 文章' },
    { key: 'messages', icon: 'message', label: ucCopy.value.messages, count: uc.messages.length, keywords: 'messages replies 留言 评论 回复' },
    { key: 'bookmarks', icon: 'bookmark', label: ucCopy.value.bookmarks, count: uc.bookmarks.length, keywords: 'bookmarks 收藏' },
    { key: 'pixelArt', icon: 'palette', label: ucCopy.value.pixels, count: uc.pixelArtworks.length, keywords: 'pixel art 像素画' }
  ] },
  { label: ucCopy.value.materials, entries: [
    { key: 'gallery', icon: 'image', label: ucCopy.value.gallery, path: '/gallery/manage', keywords: 'gallery 图库 图片' },
    { key: 'attachments', icon: 'paperclip', label: ucCopy.value.attachments, path: '/attachments', keywords: 'attachments files 附件 文件' }
  ] }
]);
const ucFilteredNavigation = computed(() => {
  const query = ucNavigationQuery.value.trim().toLowerCase();
  return ucNavigationGroups.value.map(group => ({ ...group, entries: group.entries.filter(entry =>
    !query || `${group.label} ${entry.label} ${entry.keywords}`.toLowerCase().includes(query)
  ) })).filter(group => group.entries.length);
});
const ucProfileDirty = computed(() => uc.profileNickname !== (ucUser.value?.nickname || ucUser.value?.username || '')
  || uc.profileBio !== (ucUser.value?.bio || ''));
const ucProfileValid = computed(() => Boolean(uc.profileNickname.trim()) && [...uc.profileNickname.trim()].length <= 32);
const ucGrowthProgress = computed(() => Math.min(100, Math.max(0, Number(ucGrowth.value?.level?.progressPercent) || 0)));
function ucResetProfile() {
  uc.profileNickname = ucUser.value?.nickname || ucUser.value?.username || '';
  uc.profileBio = ucUser.value?.bio || '';
  uc.profileMsg = '';
}
async function ucOpenSecurity() {
  chooseTab('security');
  await nextTick();
  ucContentPanel.value?.scrollIntoView({ block: 'start', behavior: 'auto' });
  ucContentPanel.value?.focus({ preventScroll: true });
}
const ucOAuthAccounts = computed(() => Array.isArray(ucUser.value?.oauth_accounts) ? ucUser.value.oauth_accounts : []);
const ucQQAccount = computed(() => ucOAuthAccounts.value.find((account) => account?.provider === 'qq') || null);
const ucQQSyncing = computed(() => uc.profileLoading && !Array.isArray(ucUser.value?.oauth_accounts));
const ucQQBound = computed(() => Boolean(ucQQAccount.value));
const ucQQBoundDate = computed(() => {
  if (!ucQQAccount.value?.created_at) return '';
  return formatDateOnly(ucQQAccount.value.created_at, locale.value);
});
const ucQQDisplayName = computed(() => ucQQAccount.value?.nickname || ucUser.value?.username || 'QQ');
const ucQQStatusText = computed(() => {
  if (ucQQSyncing.value) return '同步中';
  return ucQQBound.value ? '已绑定' : '未绑定';
});
const ucQQDescription = computed(() => {
  if (ucQQSyncing.value) return '正在同步最新账号绑定状态，请稍候。';
  return ucQQBound.value
    ? `已连接 ${ucQQDisplayName.value}，可使用 QQ 或邮箱登录同一账号。`
    : '未连接 QQ。登录页使用 QQ 授权后，可绑定到当前账号。';
});
const ucGitHubAccount = computed(() => ucOAuthAccounts.value.find(account => account?.provider === 'github') || null);
const ucGitHubCopy = computed(() => props.lang === 'en' ? { title: 'GitHub login', bind: 'Link GitHub', unlink: 'Unlink GitHub', hint: 'Link your GitHub account to sign in to this account.', linked: 'GitHub and email sign in to the same account.', password: 'Current password', confirm: 'Confirm unlink', cancel: 'Cancel', unavailable: 'Unable to connect to GitHub. Please try again.' } : props.lang === 'ja' ? { title: 'GitHub ログイン', bind: 'GitHub を連携', unlink: 'GitHub の連携を解除', hint: 'GitHub を連携すると、このアカウントにログインできます。', linked: 'GitHub とメールで同じアカウントにログインできます。', password: '現在のパスワード', confirm: '連携解除を確認', cancel: 'キャンセル', unavailable: 'GitHub に接続できません。再試行してください。' } : { title: 'GitHub 登录', bind: '绑定 GitHub', unlink: '解绑 GitHub', hint: '手动连接 GitHub，之后可一键登录当前账号。', linked: '已连接 GitHub，可使用 GitHub 或邮箱登录同一账号。', password: '当前密码', confirm: '确认解绑', cancel: '取消', unavailable: 'GitHub 暂时无法连接，请稍后重试' });
async function ucBindGitHub() {
  uc.githubStarting = true;
  uc.githubMsg = '';
  try { window.location.href = await githubOAuthStartUrl('/user-center', 'bind'); }
  catch (_) { ucShowMessage('github', ucGitHubCopy.value.unavailable); uc.githubStarting = false; }
}
function ucToggleGitHubUnlink() {
  uc.githubUnlinkOpen = !uc.githubUnlinkOpen;
  uc.githubPassword = '';
  uc.githubMsg = '';
}
async function ucUnlinkGitHub() {
  uc.githubUnlinking = true;
  uc.githubMsg = '';
  try {
    const response = await authFetch('/api/auth/oauth/github/unlink', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword: uc.githubPassword })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || ucGitHubCopy.value.unavailable);
    ucUser.value = result.data.user;
    updateStoredUser(result.data.user);
    uc.githubPassword = '';
    uc.githubUnlinkOpen = false;
    emit('auth-changed');
    ucShowToast(result.message);
  } catch (error) { ucShowMessage('github', error.message); }
  finally { uc.githubUnlinking = false; }
}
const ucGoogleAccount = computed(() => ucOAuthAccounts.value.find(account => account?.provider === 'google') || null);
const ucGoogleCopy = computed(() => props.lang === 'en' ? { title: 'Google login', bind: 'Link Google', unlink: 'Unlink Google', hint: 'Link your Google account to sign in to this account.', linked: 'Google and email sign in to the same account.', password: 'Current password', confirm: 'Confirm unlink', cancel: 'Cancel', unavailable: 'Unable to connect to Google. Please try again.' } : props.lang === 'ja' ? { title: 'Google ログイン', bind: 'Google を連携', unlink: 'Google の連携を解除', hint: 'Google を連携すると、このアカウントにログインできます。', linked: 'Google とメールで同じアカウントにログインできます。', password: '現在のパスワード', confirm: '連携解除を確認', cancel: 'キャンセル', unavailable: 'Google に接続できません。再試行してください。' } : { title: 'Google 登录', bind: '绑定 Google', unlink: '解绑 Google', hint: '手动连接 Google，之后可一键登录当前账号。', linked: '已连接 Google，可使用 Google 或邮箱登录同一账号。', password: '当前密码', confirm: '确认解绑', cancel: '取消', unavailable: 'Google 暂时无法连接，请稍后重试' });
async function ucBindGoogle() {
  uc.googleStarting = true;
  uc.googleMsg = '';
  try { window.location.href = await googleOAuthStartUrl('/user-center', 'bind'); }
  catch (_) { ucShowMessage('google', ucGoogleCopy.value.unavailable); uc.googleStarting = false; }
}
function ucToggleGoogleUnlink() {
  uc.googleUnlinkOpen = !uc.googleUnlinkOpen;
  uc.googlePassword = '';
  uc.googleMsg = '';
}
async function ucUnlinkGoogle() {
  uc.googleUnlinking = true;
  uc.googleMsg = '';
  try {
    const response = await authFetch('/api/auth/oauth/google/unlink', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword: uc.googlePassword })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || ucGoogleCopy.value.unavailable);
    ucUser.value = result.data.user;
    updateStoredUser(result.data.user);
    uc.googlePassword = '';
    uc.googleUnlinkOpen = false;
    emit('auth-changed');
    ucShowToast(result.message);
  } catch (error) { ucShowMessage('google', error.message); }
  finally { uc.googleUnlinking = false; }
}
const ucFilteredArticles = computed(() => {
  if (!uc.articleQuery) return uc.articles;
  const q = uc.articleQuery.toLowerCase();
  return uc.articles.filter((article) => `${article.title || ''} ${article.category || ''}`.toLowerCase().includes(q));
});
const ucFilteredMessages = computed(() => {
  if (!uc.messageQuery) return uc.messages;
  const q = uc.messageQuery.toLowerCase();
  return uc.messages.filter((message) => `${message.content || ''} ${message.article_title || ''} ${message.status || ''}`.toLowerCase().includes(q));
});
const ucFilteredBookmarks = computed(() => {
  if (!uc.bookmarkQuery) return uc.bookmarks;
  const q = uc.bookmarkQuery.toLowerCase();
  return uc.bookmarks.filter((article) => `${article.title || ''} ${article.category || ''} ${article.author_nickname || article.author_username || ''}`.toLowerCase().includes(q));
});
const ucFilteredPixelArtworks = computed(() => {
  if (!uc.pixelQuery) return uc.pixelArtworks;
  const q = uc.pixelQuery.toLowerCase();
  return uc.pixelArtworks.filter((artwork) => `${artwork.title || ''} ${artwork.description || ''} ${artwork.author || ''}`.toLowerCase().includes(q));
});

function go(path) {
  emit('go', path);
}

function articlePath(article) {
  return `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}`;
}

function messagePath(message) {
  const anchorId = message.parent_id || message.id;
  if (!message.article_id) return `/plaza#msg-${encodeURIComponent(anchorId)}`;
  const slug = message.article_slug ? `/${encodeURIComponent(message.article_slug)}` : '';
  return `/articles/${encodeURIComponent(message.article_id)}${slug}#comment-${encodeURIComponent(anchorId)}`;
}

function messageSource(message) {
  return message.article_id ? (message.article_title || `文章 #${message.article_id}`) : '留言墙';
}

function pixelArtworkPath(artwork) {
  return `/pixel?art=${encodeURIComponent(artwork.id)}#pixel-art-${encodeURIComponent(artwork.id)}`;
}

function pixelArtworkEditPath(artwork) {
  return `/pixel?edit=${encodeURIComponent(artwork.id)}`;
}

async function logout() {
  await logoutSession();
  ucUser.value = null;
  emit('auth-changed');
  emit('go', '/access');
}

function ucShowToast(text, type = 'success') {
  ucToast.text = text;
  ucToast.type = type;
  ucToast.visible = true;
  clearTimeout(ucToastTimer);
  ucToastTimer = setTimeout(() => {
    ucToast.visible = false;
  }, 2200);
}

function ucShowMessage(scope, msg, variant = 'error') {
  const msgKey = `${scope}Msg`;
  const typeKey = `${scope}MsgType`;
  uc[msgKey] = msg;
  uc[typeKey] = variant;
  clearTimeout(uc[`_${scope}Timer`]);
  uc[`_${scope}Timer`] = setTimeout(() => {
    uc[msgKey] = '';
    uc[typeKey] = 'error';
  }, 3200);
}

function ucDefaultAvatar(name) {
  const initial = encodedAvatarInitial(name);
  return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop stop-color='%23ffb7c5'/%3E%3Cstop offset='1' stop-color='%23ff6b9d'/%3E%3C/linearGradient%3E%3C/defs%3E%3Ccircle cx='50' cy='50' r='50' fill='url(%23g)'/%3E%3Ctext x='50' y='62' text-anchor='middle' font-size='42' font-family='Arial' fill='%231a1025'%3E${initial}%3C/text%3E%3C/svg%3E`;
}

function ucFormatDate(value) {
  if (!value) return '-';
  return formatDateOnly(value, locale.value);
}

function pixelArtworkDimension(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function pixelArtworkWidth(artwork) {
  return pixelArtworkDimension(artwork?.width ?? artwork?.size, 96);
}

function pixelArtworkHeight(artwork) {
  return pixelArtworkDimension(artwork?.height ?? artwork?.size, 54);
}

function pixelArtworkPreviewWidth(artwork) {
  return pixelArtworkDimension(artwork?.preview_width, pixelArtworkWidth(artwork));
}

function pixelArtworkPreviewHeight(artwork) {
  return pixelArtworkDimension(artwork?.preview_height, pixelArtworkHeight(artwork));
}

function pixelArtworkPalette(artwork) {
  return Array.isArray(artwork?.palette) && artwork.palette.length ? artwork.palette : pixelFallbackPalette;
}

function pixelArtworkPixels(artwork) {
  if (Array.isArray(artwork?.pixels)) return artwork.pixels;
  if (!artwork || typeof artwork.pixels_base64 !== 'string' || !artwork.pixels_base64) return [];
  if (decodedPixelPreviews.has(artwork)) return decodedPixelPreviews.get(artwork);
  try {
    const bytes = atob(artwork.pixels_base64);
    const pixels = Array.from(bytes, value => value.charCodeAt(0) - 1);
    decodedPixelPreviews.set(artwork, pixels);
    return pixels;
  } catch (_) {
    return [];
  }
}

function pixelArtworkBackground(artwork) {
  return artwork?.background_color || artwork?.backgroundColor || '#0b1020';
}

// Returning to the account refreshes the session object. Never replace a live
// form with that snapshot, or carry drafts over to a different account.
function applyProfile(user) {
  const editing = user.id && user.id === loadedUserId && user.id === ucUser.value?.id && ucProfileDirty.value;
  ucUser.value = user;
  if (!editing) {
    uc.profileBio = user.bio || '';
    uc.profileNickname = user.nickname || user.username || '';
  }
}

async function ucLoadProfile() {
  const run = ++profileLoadSequence;
  const accountId = ucUser.value?.id;
  const current = () => run === profileLoadSequence && accountId === ucUser.value?.id;
  uc.profileLoading = true;
  uc.profileError = '';
  if (!isAuthed.value) {
    uc.profileLoading = false;
    return;
  }
  try {
    const response = await authFetch(noStoreUrl('/api/user/profile'), {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!current()) return;
    if (!result.success || result.data?.id !== accountId) throw new Error(result.message || props.t.ucProfileLoadFailed);
    applyProfile(result.data);
    loadedUserId = result.data?.id || '';
    if (loadedUserId && profileDraft.value?.id === loadedUserId) {
      uc.profileNickname = profileDraft.value.nickname;
      uc.profileBio = profileDraft.value.bio;
      profileDraft.value = null;
    }
    updateStoredUser(result.data);
  } catch (error) {
    if (!current()) return;
    uc.profileError = error.message || props.t.ucProfileLoadFailed;
    ucShowToast(error.message || props.t.ucProfileLoadFailed, 'error');
  } finally {
    if (current()) uc.profileLoading = false;
  }
}

async function ucLoadArticles() {
  const accountId = ucUser.value?.id || '';
  if (!accountId) {
    uc.articleLoading = false;
    return;
  }
  if (uc.articleLoading && articleLoadUserId === accountId) return;
  const sequence = ++articleLoadSequence;
  articleLoadUserId = accountId;
  lastArticleRefreshAt = Date.now();
  uc.articleLoading = true;
  uc.articleError = '';
  const isCurrent = () => sequence === articleLoadSequence && ucUser.value?.id === accountId;
  try {
    const response = await authFetch(`/api/user/articles/live/${Date.now()}`, {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.ucArticleLoadFailed);
    if (isCurrent()) uc.articles = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    if (!isCurrent()) return;
    uc.articleError = error.message || props.t.ucArticleLoadFailed;
    ucShowToast(error.message || props.t.ucArticleLoadFailed, 'error');
  } finally {
    if (isCurrent()) {
      uc.articleLoading = false;
      articleLoadUserId = '';
    }
  }
}

function ucReloadVisibleArticles(event) {
  if (event?.type === 'pageshow' && !event.persisted) return;
  if (document.visibilityState !== 'visible' || uc.tab !== 'articles' || !isAuthed.value) return;
  if (Date.now() - lastArticleRefreshAt < 1500) return;
  ucLoadArticles();
}

async function ucLoadBookmarks() {
  uc.bookmarkLoading = true;
  uc.bookmarkError = '';
  if (!isAuthed.value) {
    uc.bookmarkLoading = false;
    return;
  }
  try {
    const response = await authFetch(`/api/user/bookmarks?limit=80&_=${Date.now()}`, {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '收藏列表读取失败');
    uc.bookmarks = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    uc.bookmarks = [];
    uc.bookmarkError = error.message || '收藏列表读取失败';
    ucShowToast(error.message || '收藏列表读取失败', 'error');
  } finally {
    uc.bookmarkLoading = false;
  }
}

async function ucLoadMessages() {
  uc.messageLoading = true;
  uc.messageError = '';
  if (!isAuthed.value) {
    uc.messageLoading = false;
    return;
  }
  try {
    const response = await authFetch(`/api/messages/mine?limit=100&_=${Date.now()}`, {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '留言列表读取失败');
    uc.messages = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    uc.messages = [];
    uc.messageError = error.message || '留言列表读取失败';
    ucShowToast(error.message || '留言列表读取失败', 'error');
  } finally {
    uc.messageLoading = false;
  }
}

async function ucLoadPixelArtworks() {
  uc.pixelLoading = true;
  uc.pixelError = '';
  if (!isAuthed.value) {
    uc.pixelLoading = false;
    return;
  }
  try {
    const response = await authFetch(`/api/pixel-art/manage?limit=100&_=${Date.now()}`, {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '像素画列表读取失败');
    uc.pixelArtworks = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    uc.pixelArtworks = [];
    uc.pixelError = error.message || '像素画列表读取失败';
    ucShowToast(error.message || '像素画列表读取失败', 'error');
  } finally {
    uc.pixelLoading = false;
  }
}

async function ucLoadGrowth() {
  try {
    ucGrowth.value = await loadGrowth({ force: true });
  } catch (_) {
    ucGrowth.value = null;
  }
}

async function ucRefresh() {
  await Promise.all([ucLoadProfile(), ucLoadArticles(), ucLoadMessages(), ucLoadBookmarks(), ucLoadPixelArtworks(), ucLoadGrowth()]);
}

async function ucEnsureSession() {
  if (props.user) {
    ucUser.value = props.user;
    sessionChecking.value = false;
    return true;
  }

  sessionChecking.value = true;
  try {
    const currentSession = await loadCurrentSession();
    if (currentSession?.user) {
      ucUser.value = currentSession.user;
      return true;
    }
  } catch (_) {
    // The login notice below is the right fallback for an invalid session.
  } finally {
    sessionChecking.value = false;
  }

  ucUser.value = null;
  profileLoadSequence += 1;
  uc.profileLoading = false;
  articleLoadSequence += 1;
  articleLoadUserId = '';
  loadedUserId = '';
  uc.profileBio = '';
  uc.profileNickname = '';
  uc.articles = [];
  uc.messages = [];
  uc.bookmarks = [];
  uc.pixelArtworks = [];
  uc.profileError = '';
  uc.articleError = '';
  uc.messageError = '';
  uc.bookmarkError = '';
  uc.pixelError = '';
  uc.articleLoading = false;
  uc.messageLoading = false;
  uc.bookmarkLoading = false;
  uc.pixelLoading = false;
  return false;
}

async function ucSaveProfile() {
  if (uc.profileSaving) return;
  const bio = uc.profileBio.trim();
  const nickname = uc.profileNickname.trim();
  if (!nickname || [...nickname].length > 32) {
    ucShowMessage('profile', props.t.ucNicknameHint);
    return;
  }
  uc.profileSaving = true;
  try {
    const response = await authFetch('/api/user/profile', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ bio, nickname })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.ucProfileSaveFailed);
    ucUser.value = { ...ucUser.value, ...result.data };
    uc.profileNickname = result.data.nickname;
    updateStoredUser(ucUser.value);
    emit('auth-changed', ucUser.value);
    ucShowMessage('profile', props.t.ucProfileSaved, 'success');
    ucShowToast(props.t.ucProfileSaved);
  } catch (error) {
    ucShowMessage('profile', error.message || props.t.ucProfileSaveFailed);
  } finally {
    uc.profileSaving = false;
  }
}

async function ucUploadAvatar(file) {
  if (!file || uc.avatarUploading) return;
  if (!file.type.startsWith('image/')) {
    ucShowToast(props.t.ucSelectImage, 'error');
    return;
  }
  if (file.size > 6 * 1024 * 1024) {
    ucShowToast(props.t.ucAvatarTooBig, 'error');
    return;
  }

  uc.avatarUploading = true;
  avatarUpload.start(file, '正在压缩图片…');
  try {
    const avatar = await compressImage(file, { maxWidth: 420, maxHeight: 420, quality: 0.82 });
    const response = await uploadJson(apiUrl, '/api/user/avatar', { avatar }, { headers: authHeaders(), onProgress: avatarUpload.update });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.ucAvatarUploadFailed);
    if (ucUser.value) ucUser.value.avatar = avatar;
    updateStoredUser(ucUser.value);
    emit('auth-changed');
    avatarUpload.complete(props.t.ucAvatarUpdated);
    ucShowToast(props.t.ucAvatarUpdated);
  } catch (error) {
    avatarUpload.fail(error);
    ucShowToast(error.message || props.t.ucAvatarUploadFailed, 'error');
  } finally {
    uc.avatarUploading = false;
  }
}

async function ucChangePassword() {
  const currentPassword = uc.password.current;
  const newPassword = uc.password.next;
  const confirmPassword = uc.password.confirm;
  if (!currentPassword || !newPassword || !confirmPassword) {
    ucShowMessage('password', props.t.ucFillAllPasswordFields);
    return;
  }
  if (newPassword !== confirmPassword) {
    ucShowMessage('password', props.t.ucPasswordMismatch);
    return;
  }
  if (newPassword.length < 8) {
    ucShowMessage('password', props.t.ucPasswordTooShort);
    return;
  }

  uc.passwordChanging = true;
  try {
    const response = await authFetch('/api/user/password', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword, newPassword })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.ucPasswordChangeFailed);
    uc.password.current = '';
    uc.password.next = '';
    uc.password.confirm = '';
    ucShowMessage('password', props.t.ucPasswordChanged, 'success');
    ucShowToast(props.t.ucPasswordChanged);
  } catch (error) {
    ucShowMessage('password', error.message || props.t.ucPasswordChangeFailed);
  } finally {
    uc.passwordChanging = false;
  }
}

function ucToggleQQUnlink() {
  uc.qqUnlinkOpen = !uc.qqUnlinkOpen;
  uc.qqPassword = '';
  uc.qqMsg = '';
}

async function ucUnlinkQQ() {
  const currentPassword = uc.qqPassword;
  if (!currentPassword) {
    ucShowMessage('qq', '请输入当前密码');
    return;
  }

  uc.qqUnlinking = true;
  try {
    const response = await authFetch('/api/auth/oauth/qq/unlink', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || 'QQ 解绑失败');

    if (result.data?.user) {
      ucUser.value = result.data.user;
      updateStoredUser(result.data.user);
    } else {
      await ucLoadProfile();
    }
    uc.qqPassword = '';
    uc.qqUnlinkOpen = false;
    emit('auth-changed');
    ucShowToast(result.message || 'QQ 已解绑');
  } catch (error) {
    ucShowMessage('qq', error.message || 'QQ 解绑失败');
  } finally {
    uc.qqUnlinking = false;
  }
}

async function ucDeleteArticle(id) {
  if (!confirm(props.t.ucDeleteConfirm)) return;
  try {
    const response = await authFetch(`/api/user/articles/${id}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.ucArticleDeleteFailed);
    ucShowToast(props.t.ucArticleDeleted);
    await ucLoadArticles();
  } catch (error) {
    ucShowToast(error.message || props.t.ucArticleDeleteFailed, 'error');
  }
}

function ucEditArticle(id) {
  emit('go', `/editor?id=${id}`);
}

function ucStartMessageEdit(message) {
  uc.messageEditing = message.id;
  uc.messageDrafts[message.id] = message.content || '';
}

function ucCancelMessageEdit(id) {
  uc.messageEditing = '';
  delete uc.messageDrafts[id];
}

async function ucSaveMessage(message) {
  message.moderation = null;
  const content = String(uc.messageDrafts[message.id] || '').trim();
  if (!content) {
    ucShowToast('留言内容不能为空', 'error');
    return;
  }
  uc.messageSaving = message.id;
  try {
    const response = await authFetch(`/api/messages/${encodeURIComponent(message.id)}`, {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content })
    });
    const result = await parseResponse(response);
    message.moderation = result.moderation || null;
    if (!result.success) throw new Error(result.message || '留言更新失败');
    const index = uc.messages.findIndex(item => item.id === message.id);
    if (index >= 0) uc.messages.splice(index, 1, { ...uc.messages[index], ...result.data });
    ucCancelMessageEdit(message.id);
    ucShowToast(result.moderation?.status === 'pending' ? '内容已更新，等待人工审核。请查看原因提示。' : result.message || '留言已更新');
  } catch (error) {
    ucShowToast(error.message || '留言更新失败', 'error');
  } finally {
    uc.messageSaving = '';
  }
}

async function ucDeleteMessage(message) {
  if (!confirm('确定删除这条留言吗？删除后不可恢复。')) return;
  uc.messageDeleting = message.id;
  try {
    const response = await authFetch(`/api/messages/${encodeURIComponent(message.id)}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '留言删除失败');
    uc.messages = uc.messages.filter(item => item.id !== message.id);
    ucShowToast(result.message || '留言已删除');
  } catch (error) {
    ucShowToast(error.message || '留言删除失败', 'error');
  } finally {
    uc.messageDeleting = '';
  }
}

function ucEditPixelArtwork(artwork) {
  emit('go', pixelArtworkEditPath(artwork));
}

async function ucDeletePixelArtwork(artwork) {
  if (!artwork?.id) return;
  const label = artwork.title ? `《${artwork.title}》` : '这幅像素画';
  if (!confirm(`确定删除${label}吗？删除后不可恢复。`)) return;
  uc.pixelDeleting = artwork.id;
  try {
    const response = await authFetch(`/api/pixel-art/${encodeURIComponent(artwork.id)}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '像素画删除失败');
    uc.pixelArtworks = uc.pixelArtworks.filter(item => item.id !== artwork.id);
    ucShowToast(result.message || '像素画已删除');
  } catch (error) {
    ucShowToast(error.message || '像素画删除失败', 'error');
  } finally {
    uc.pixelDeleting = '';
  }
}

const accountRoute = useRoute();
const accountRouter = useRouter();
const libraryTabs = ['bookmarks', 'articles', 'messages', 'pixelArt'];
watch(() => accountRoute.query.tab, value => {
  if (libraryTabs.includes(value) || value === 'security') uc.tab = value;
  else uc.tab = 'profile';
}, { immediate: true });
function chooseTab(tab) {
  uc.tab = tab;
  const query = { ...accountRoute.query, tab: tab === 'profile' ? undefined : tab };
  accountRouter.replace({ path: accountRoute.path, query });
}
function editAccount() {
  chooseTab('profile');
  nextTick(() => {
    ucContentPanel.value?.scrollIntoView({ block: 'start' });
    ucContentPanel.value?.querySelector('input:not([type=hidden])')?.focus({ preventScroll: true });
  });
}

watch(() => uc.tab, (tab) => {
  if (tab === 'articles') ucLoadArticles();
});

watch(() => props.user, (nextUser) => {
  if (!nextUser) {
    ucEnsureSession();
    return;
  }
  sessionChecking.value = false;
  // The session also refreshes on window focus. Its smaller public user
  // record does not carry the profile's complete provider bindings.
  applyProfile(nextUser.id === loadedUserId && ucUser.value?.id === nextUser.id
    ? { ...ucUser.value, ...nextUser } : nextUser);
  const nextUserId = nextUser.id || '';
  if (nextUserId && nextUserId !== loadedUserId) ucRefresh();
});

onMounted(async () => {
  const oauthParams = new URLSearchParams(window.location.search);
  if (oauthParams.get('oauth_linked') === 'qq' || oauthParams.get('oauth_error')?.startsWith('qq_')) {
    uc.tab = 'security';
    if (oauthParams.has('oauth_error')) ucShowMessage('qq', oauthParams.get('oauth_error') === 'qq_already_bound'
      ? '该 QQ 或当前账号已有其他绑定，请检查后重试' : 'QQ 绑定未完成，请重新授权');
    else ucShowToast('QQ 已绑定');
  }
  if (oauthParams.get('oauth_linked') === 'github' || oauthParams.get('oauth_error')?.startsWith('github_')) {
    uc.tab = 'security';
    if (oauthParams.has('oauth_error')) ucShowMessage('github', oauthParams.get('oauth_error') === 'github_already_bound' ? (props.lang === 'en' ? 'This GitHub is already linked to another account.' : '该 GitHub 或当前账号已有其他绑定，请检查后重试') : ucGitHubCopy.value.unavailable);
    else ucShowToast(props.lang === 'en' ? 'GitHub linked' : props.lang === 'ja' ? 'GitHub を連携しました' : 'GitHub 已绑定');
  }
  if (oauthParams.get('oauth_linked') === 'google' || oauthParams.get('oauth_error')?.startsWith('google_')) {
    uc.tab = 'security';
    if (oauthParams.has('oauth_error')) ucShowMessage('google', oauthParams.get('oauth_error') === 'google_already_bound' ? (props.lang === 'en' ? 'This Google is already linked to another account.' : '该 Google 或当前账号已有其他绑定，请检查后重试') : ucGoogleCopy.value.unavailable);
    else ucShowToast(props.lang === 'en' ? 'Google linked' : props.lang === 'ja' ? 'Google を連携しました' : 'Google 已绑定');
  }

  window.addEventListener('focus', ucReloadVisibleArticles);
  window.addEventListener('pageshow', ucReloadVisibleArticles);
  document.addEventListener('visibilitychange', ucReloadVisibleArticles);
  if (await ucEnsureSession()) await ucRefresh();
});

onUnmounted(() => {
  articleLoadSequence += 1;
  clearTimeout(ucToastTimer);
  window.removeEventListener('focus', ucReloadVisibleArticles);
  window.removeEventListener('pageshow', ucReloadVisibleArticles);
  document.removeEventListener('visibilitychange', ucReloadVisibleArticles);
});
</script>

<template>
  <main data-ui-layout="content" class="page edition-page account-page uc-page" :aria-busy="sessionChecking">
    <AccountFrame section="account">
      <template v-if="isAuthed && !sessionChecking" #actions>
        <TsButton variant="secondary" class="uc-nav-logout" type="button" @click="logout"><TsIcon name="logOut" :size="16" />{{ t.ucLogout }}</TsButton>
      </template>
      <template #navigation v-if="isAuthed && !sessionChecking">
        <aside class="panel uc-tabs-panel">
          <form id="uc-search-form" class="uc-navigation-search" role="search" autocomplete="off" @submit.prevent><TsIcon name="search" :size="16" /><input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="user-center-page-ucnavigationquery-query" v-model="ucNavigationQuery" type="search" :aria-label="ucCopy.search" :placeholder="ucCopy.search"></form>
          <nav class="uc-tabs" :aria-label="ucCopy.navigation">
            <section v-for="group in ucFilteredNavigation" :key="group.label" class="uc-nav-group">
              <h2>{{ group.label }}</h2>
              <template v-for="entry in group.entries" :key="entry.key">
                <TsButtonLink variant="choice" v-if="entry.path" class="tab-btn uc-asset-tab" :href="entry.path" @click.prevent="go(entry.path)"><span><TsIcon :name="entry.icon" :size="18" />{{ entry.label }}</span><TsIcon name="chevronRight" :size="14" /></TsButtonLink>
                <TsButton variant="choice" v-else class="tab-btn" :class="{active: uc.tab === entry.key}" type="button" :aria-current="uc.tab === entry.key ? 'page' : undefined" @click="chooseTab(entry.key)"><span><TsIcon :name="entry.icon" :size="18" />{{ entry.label }}</span><small v-if="entry.count !== undefined">{{ entry.count }}</small></TsButton>
              </template>
            </section>
            <div v-if="!ucFilteredNavigation.length" class="uc-nav-empty"><p>{{ ucCopy.noSections }}</p><TsButton variant="secondary" class="ghost-btn" type="button" @click="ucNavigationQuery = ''">{{ ucCopy.clearSearch }}</TsButton></div>
          </nav>
        </aside>
      </template>
    <LoadingSkeleton v-if="sessionChecking" variant="profile" :count="1" :label="t.ucLoadingArticles" />

    <div v-else-if="!isAuthed" class="panel uc-login-notice">
      <div class="uc-login-notice-body">
        <div class="uc-eyebrow">User Center</div>
        <h2 class="ui-page-title">{{ t.ucNeedLogin }}</h2>
        <p>{{ t.ucLoginPrompt }}</p>
        <TsButtonLink variant="primary" class="primary-btn" href="/login" @click.prevent="go('/login')">{{ t.ucGoLogin }}</TsButtonLink>
      </div>
    </div>

    <template v-else>
      <LoadingSkeleton v-if="uc.profileLoading" variant="profile" :count="1" label="正在同步个人资料" />
      <div v-else-if="uc.profileError" class="uc-empty" role="alert">{{ uc.profileError }}</div>
      <template v-else>
      <UploadProgress :state="avatarUpload.state" @dismiss="avatarUpload.clear" />
      <section class="uc-hero" :aria-busy="uc.avatarUploading">
        <img class="profile-scenery" :src="accountCover" fetchpriority="high" width="832" height="180" alt="" decoding="async" data-image-bloom="off">
        <div class="uc-avatar-block">
          <TsButton variant="secondary" class="uc-avatar-upload" type="button" :disabled="uc.avatarUploading" :aria-label="ucCopy.avatarHint" :title="ucCopy.avatarHint" @click="selectAvatar()">
            <img :src="ucAvatarSrc" alt="">
            <span class="uc-avatar-edit" aria-hidden="true"><TsIcon :name="uc.avatarUploading ? 'loader' : 'penLine'" :size="14" /></span>
          </TsButton>
          <input ref="ucAvatarInput" type="file" hidden>
        </div>
        <div class="uc-hero-info ui-heading">
          <div class="uc-identity-line">
            <h2 class="uc-username ui-page-title">{{ ucUser?.nickname || ucUser?.username || '-' }}</h2>
            <a v-if="ucGrowth?.level" class="uc-level-link" href="/growth" @click.prevent="go('/growth')"><UserLevelBadge :level="ucGrowth.level" :lang="lang" /></a>
          </div>
          <p class="uc-bio-preview">{{ ucUser?.bio || t.ucNoBio }}</p>
          <dl class="uc-inline-stats">
            <div><dt>{{ t.ucMyArticles }}</dt><dd>{{ ucArticlesCount }}</dd></div>
            <div><dt>{{ t.ucTotalViews }}</dt><dd>{{ ucTotalViews }}</dd></div>
            <div><dt>{{ ucCopy.bookmarks }}</dt><dd>{{ uc.bookmarks.length.toLocaleString(locale) }}</dd></div>
          </dl>
        </div>
        <div class="uc-hero-actions ui-actions">
          <TsButton variant="secondary" class="uc-edit" @click="editAccount"><TsIcon name="penLine" :size="16" />编辑资料</TsButton>
          <TsButtonLink variant="secondary" class="ghost-btn uc-icon-action" :href="`/users/${encodeURIComponent(ucUser?.username || '')}`" @click.prevent="go(`/users/${encodeURIComponent(ucUser?.username || '')}`)"><TsIcon name="user" :size="17" /><span>{{ ucCopy.publicProfile }}</span></TsButtonLink>
          <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/editor" @click.prevent="go('/editor')"><TsIcon name="penLine" :size="17" /><span>{{ t.ucNewPost }}</span></TsButtonLink>
          <TsButton variant="secondary" class="ghost-btn uc-refresh-action" type="button" :disabled="ucRefreshing || ucProfileDirty" :aria-busy="ucRefreshing" :aria-label="ucCopy.refresh" :title="ucCopy.refresh" @click="ucRefresh"><TsIcon :name="ucRefreshing ? 'loader' : 'refresh'" :size="17" /></TsButton>
        </div>
      </section>
      </template>

      <section class="uc-layout">
        <div class="uc-mobile-navigation">
          <label for="ucSection">{{ ucCopy.navigation }}</label>
          <select id="ucSection" :value="uc.tab" @change="chooseTab($event.target.value)">
            <optgroup v-for="group in ucNavigationGroups.slice(0, 2)" :key="group.label" :label="group.label"><option v-for="entry in group.entries" :key="entry.key" :value="entry.key">{{ entry.label }}</option></optgroup>
          </select>
          <details v-menu-details class="uc-mobile-more"><summary>{{ ucCopy.materials }}<TsIcon name="chevronDown" :size="15" /></summary><div><a href="/gallery/manage" @click.prevent="go('/gallery/manage')"><TsIcon name="image" :size="17" />{{ ucCopy.gallery }}</a><a href="/attachments" @click.prevent="go('/attachments')"><TsIcon name="paperclip" :size="17" />{{ ucCopy.attachments }}</a><TsButton variant="secondary" type="button" @click="logout"><TsIcon name="logOut" :size="17" />{{ t.ucLogout }}</TsButton></div></details>
        </div>

        <section ref="ucContentPanel" class="panel uc-content-panel ui-panel" tabindex="-1">
          <form v-if="uc.tab === 'profile'" :aria-busy="uc.profileSaving" @submit.prevent="ucSaveProfile">
            <div class="uc-section-head"><div><h2 class="uc-section-title">{{ t.ucProfile }}</h2><p class="uc-section-intro">{{ ucCopy.profileHint }}</p></div><TsIcon name="user" :size="24" /></div>
            <div v-if="uc.profileMsg" class="form-message ui-inline-message" :class="uc.profileMsgType" :role="uc.profileMsgType === 'error' ? 'alert' : 'status'">{{ uc.profileMsg }}</div>
            <div class="form-grid">
              <TsField id="ucNickname" name="nickname" v-model="uc.profileNickname" :label="t.ucNickname" :hint="t.ucNicknameHint" type="text" autocomplete="nickname" :disabled="uc.profileSaving || uc.profileLoading" required />
              <div class="form-group ui-field-group">
                <label for="ucBio">{{ t.ucBio }}</label>
                <textarea id="ucBio" v-model="uc.profileBio" class="uc-profile-bio ui-field" autocomplete="off" maxlength="300" :disabled="uc.profileSaving || uc.profileLoading" :placeholder="t.ucBioPlaceholder" aria-describedby="ucBioCount"></textarea>
                <div id="ucBioCount" class="help-text uc-character-count">{{ uc.profileBio.length || 0 }} / 300</div>
              </div>
              <div class="uc-profile-footer">
                <span class="uc-save-status"><TsIcon :name="ucProfileDirty ? 'penLine' : 'check'" :size="15" />{{ ucProfileDirty ? ucCopy.unsaved : ucCopy.saved }}</span>
                <div class="uc-profile-buttons"><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="!ucProfileDirty || uc.profileSaving" @click="ucResetProfile">{{ ucCopy.discard }}</TsButton><TsButton variant="primary" class="uc-icon-action uc-save-btn" type="submit" :disabled="!ucProfileDirty || !ucProfileValid || uc.profileSaving"><TsIcon :name="uc.profileSaving ? 'loader' : 'check'" :size="17" /><span>{{ t.ucSaveProfile }}</span></TsButton></div>
              </div>
              <StatusLoader v-if="uc.profileSaving" :label="t.ucSaveProfile" compact />
            </div>
            <details class="uc-account-information">
              <summary>{{ ucCopy.accountInfo }}<TsIcon name="chevronDown" :size="16" /></summary>
              <dl>
                <div><dt>{{ t.ucUsername }}</dt><dd>{{ ucUser?.username || '-' }}<small>{{ t.ucUsernameHint }}</small></dd></div>
                <div><dt>{{ t.ucUserId }}</dt><dd>{{ ucUser?.id || '-' }}</dd></div>
                <div><dt>{{ t.ucEmail }}</dt><dd>{{ ucEmailText }}</dd></div>
                <div><dt>{{ t.ucJoinDate }}</dt><dd>{{ ucJoinDate }}</dd></div>
                <div><dt>{{ t.ucAccountRole }}</dt><dd>{{ ucRoleText }}</dd></div>
              </dl>
            </details>
          </form>

          <div v-if="uc.tab === 'articles'" :aria-busy="uc.articleLoading">
            <div class="uc-section-head">
              <h2 class="uc-section-title">{{ t.ucArticlesTab }}</h2>
              <div class="uc-article-tools">
                <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="user-center-page-uc-articlequery-query" form="uc-search-form" v-model="uc.articleQuery" class="uc-search" type="search" :aria-label="t.ucSearchArticles" :placeholder="t.ucSearchArticles">
                <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" :disabled="uc.articleLoading" :aria-busy="uc.articleLoading" @click="ucLoadArticles">
                  <TsIcon name="refresh" :size="17" />
                  <span>{{ ucCopy.refreshArticles }}</span>
                </TsButton>
                <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/editor" @click.prevent="go('/editor')">
                  <TsIcon name="penLine" :size="17" />
                  <span>{{ t.ucWriteNew }}</span>
                </TsButtonLink>
              </div>
            </div>
            <div v-if="uc.articleError && uc.articles.length" class="form-message error" role="alert">{{ uc.articleError }}</div>
            <LoadingSkeleton v-if="uc.articleLoading && !uc.articles.length" variant="list" :count="5" :label="t.ucLoadingArticles" />
            <div v-else-if="uc.articleError && !uc.articles.length" class="uc-empty error" role="alert">{{ uc.articleError }}</div>
            <div v-else-if="uc.articles.length && !ucFilteredArticles.length" class="uc-empty">
              <div class="ts-empty-title">{{ ucCopy.noMatches }}</div><div class="ts-empty-desc">{{ ucCopy.searchHint }}</div><TsButton variant="secondary" class="ghost-btn" type="button" @click="uc.articleQuery = ''">{{ ucCopy.clearSearch }}</TsButton>
            </div>
            <div v-else-if="!ucFilteredArticles.length" class="uc-empty">
              <div class="ts-empty-title">{{ t.ucNoArticles }}</div>
              <div class="ts-empty-desc">{{ t.ucNoArticlesHint }}</div>
              <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/editor" @click.prevent="go('/editor')">
                <TsIcon name="penLine" :size="17" />
                <span>{{ t.ucNewPost }}</span>
              </TsButtonLink>
            </div>
            <div v-else class="uc-article-list">
              <article v-for="article in ucFilteredArticles" :key="article.id" class="uc-article-item">
                <div>
                  <div class="uc-article-title">{{ article.title || t.ucUntitled }}</div>
                  <div class="uc-article-meta">
                    <span class="uc-status-pill">{{ article.status || 'published' }}</span>
                    <span>{{ article.category || '' }}</span>
                    <span>{{ t.ucReading }} {{ (article.view_count || 0).toLocaleString() }}</span>
                    <span>{{ ucFormatDate(article.created_at) }}</span>
                  </div>
                </div>
                <div class="uc-article-actions">
                  <TsButtonLink variant="quiet" class="icon-btn uc-icon-action" :href="articlePath(article)" @click.prevent="go(articlePath(article))">
                    <TsIcon name="eye" :size="16" />
                    <span>{{ t.ucView }}</span>
                  </TsButtonLink>
                  <TsButton variant="quiet" class="icon-btn uc-icon-action" type="button" @click="ucEditArticle(article.id)">
                    <TsIcon name="penLine" :size="16" />
                    <span>{{ t.ucEdit }}</span>
                  </TsButton>
                  <TsButton variant="danger" class="danger-btn uc-icon-action" type="button" @click="ucDeleteArticle(article.id)">
                    <TsIcon name="trash" :size="16" />
                    <span>{{ t.ucDelete }}</span>
                  </TsButton>
                </div>
              </article>
            </div>
          </div>

          <div v-if="uc.tab === 'bookmarks'" :aria-busy="uc.bookmarkLoading">
            <div class="uc-section-head">
              <h2 class="uc-section-title">{{ ucCopy.bookmarks }}</h2>
              <div class="uc-article-tools">
                <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="user-center-page-uc-bookmarkquery-query" form="uc-search-form" v-model="uc.bookmarkQuery" class="uc-search" type="search" :aria-label="ucCopy.bookmarks" placeholder="搜索收藏文章">
                <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" :disabled="uc.bookmarkLoading" :aria-busy="uc.bookmarkLoading" @click="ucLoadBookmarks">
                  <TsIcon name="refresh" :size="17" />
                  <span>&#21047;&#26032;</span>
                </TsButton>
              </div>
            </div>
            <LoadingSkeleton v-if="uc.bookmarkLoading" variant="list" :count="5" label="正在加载收藏列表" />
            <div v-else-if="uc.bookmarkError" class="uc-empty error" role="alert">{{ uc.bookmarkError }}</div>
            <div v-else-if="uc.bookmarks.length && !ucFilteredBookmarks.length" class="uc-empty">
              <div class="ts-empty-title">{{ ucCopy.noMatches }}</div><div class="ts-empty-desc">{{ ucCopy.searchHint }}</div><TsButton variant="secondary" class="ghost-btn" type="button" @click="uc.bookmarkQuery = ''">{{ ucCopy.clearSearch }}</TsButton>
            </div>
            <div v-else-if="!ucFilteredBookmarks.length" class="uc-empty">
              <div class="ts-empty-title">还没有收藏文章</div>
              <div class="ts-empty-desc">在文章页点击收藏后，会在这里形成你的阅读清单。</div>
              <TsButtonLink variant="primary" class="primary-btn" href="/stage" @click.prevent="go('/stage')">去主舞台看看</TsButtonLink>
            </div>
            <div v-else class="uc-article-list">
              <article v-for="article in ucFilteredBookmarks" :key="article.id" class="uc-article-item">
                <div>
                  <div class="uc-article-title">{{ article.title || t.ucUntitled }}</div>
                  <div class="uc-article-meta">
                    <span class="uc-status-pill">bookmarked</span>
                    <span>{{ article.category || '' }}</span>
                    <span>{{ article.author_nickname || article.author_username || 'admin' }}</span>
                    <span>{{ ucFormatDate(article.bookmarked_at) }}</span>
                  </div>
                </div>
                <div class="uc-article-actions">
                  <TsButtonLink variant="quiet" class="icon-btn uc-icon-action" :href="articlePath(article)" @click.prevent="go(articlePath(article))">
                    <TsIcon name="eye" :size="16" />
                    <span>&#38405;&#35835;</span>
                  </TsButtonLink>
                </div>
              </article>
            </div>
          </div>

          <div v-if="uc.tab === 'messages'" :aria-busy="uc.messageLoading">
            <div class="uc-section-head">
              <h2 class="uc-section-title">{{ ucCopy.messages }}</h2>
              <div class="uc-article-tools">
                <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="user-center-page-uc-messagequery-query" form="uc-search-form" v-model="uc.messageQuery" class="uc-search" type="search" :aria-label="ucCopy.messages" placeholder="搜索留言">
                <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" :disabled="uc.messageLoading" :aria-busy="uc.messageLoading" @click="ucLoadMessages">
                  <TsIcon name="refresh" :size="17" />
                  <span>刷新</span>
                </TsButton>
              </div>
            </div>
            <LoadingSkeleton v-if="uc.messageLoading" variant="list" :count="5" label="正在加载留言列表" />
            <div v-else-if="uc.messageError" class="uc-empty error" role="alert">{{ uc.messageError }}</div>
            <div v-else-if="uc.messages.length && !ucFilteredMessages.length" class="uc-empty">
              <div class="ts-empty-title">{{ ucCopy.noMatches }}</div><div class="ts-empty-desc">{{ ucCopy.searchHint }}</div><TsButton variant="secondary" class="ghost-btn" type="button" @click="uc.messageQuery = ''">{{ ucCopy.clearSearch }}</TsButton>
            </div>
            <div v-else-if="!ucFilteredMessages.length" class="uc-empty">
              <div class="ts-empty-title">还没有留言</div>
              <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/plaza" @click.prevent="go('/plaza')">
                <TsIcon name="message" :size="17" />
                <span>去留言墙</span>
              </TsButtonLink>
            </div>
            <div v-else class="uc-article-list uc-message-list">
              <article v-for="message in ucFilteredMessages" :id="`uc-message-${message.id}`" :key="message.id" class="uc-article-item uc-message-item" :aria-busy="uc.messageSaving === message.id || uc.messageDeleting === message.id">
                <div>
                  <textarea
                    v-if="uc.messageEditing === message.id"
                    v-model="uc.messageDrafts[message.id]"
                    class="uc-message-editor"
                    maxlength="2000"
                    aria-label="编辑留言"
                  ></textarea>
                  <div v-else class="uc-article-title uc-message-content">{{ message.content }}</div>
                  <div class="uc-article-meta">
                    <span class="uc-status-pill">{{ message.status === 'approved' ? '已通过' : '待审核' }}</span>
                    <span>{{ messageSource(message) }}</span>
                    <span v-if="message.reply_count">{{ message.reply_count }} 回复</span>
                    <span>{{ ucFormatDate(message.updated_at || message.created_at) }}</span>
                  </div>
                  <ModerationNotice :feedback="message.moderation" />
                </div>
                <div class="uc-article-actions">
                  <template v-if="uc.messageEditing === message.id">
                    <TsButton variant="primary" class="primary-btn uc-icon-action" type="button" :disabled="uc.messageSaving === message.id" :aria-busy="uc.messageSaving === message.id" @click="ucSaveMessage(message)">
                      <TsIcon name="userCheck" :size="16" />
                      <span :role="uc.messageSaving === message.id ? 'status' : undefined">{{ uc.messageSaving === message.id ? '保存中' : '保存' }}</span>
                    </TsButton>
                    <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" :disabled="uc.messageSaving === message.id" @click="ucCancelMessageEdit(message.id)">
                      <TsIcon name="x" :size="16" />
                      <span>取消</span>
                    </TsButton>
                  </template>
                  <template v-else>
                    <TsButtonLink variant="quiet" class="icon-btn uc-icon-action" :href="messagePath(message)" @click.prevent="go(messagePath(message))">
                      <TsIcon name="eye" :size="16" />
                      <span>查看</span>
                    </TsButtonLink>
                    <TsButton variant="quiet" class="icon-btn uc-icon-action" type="button" @click="ucStartMessageEdit(message)">
                      <TsIcon name="penLine" :size="16" />
                      <span>编辑</span>
                    </TsButton>
                    <TsButton variant="danger" class="danger-btn uc-icon-action" type="button" :disabled="uc.messageDeleting === message.id" :aria-busy="uc.messageDeleting === message.id" @click="ucDeleteMessage(message)">
                      <TsIcon name="trash" :size="16" />
                      <span :role="uc.messageDeleting === message.id ? 'status' : undefined">{{ uc.messageDeleting === message.id ? '删除中' : '删除' }}</span>
                    </TsButton>
                  </template>
                </div>
              </article>
            </div>
          </div>

          <div v-if="uc.tab === 'pixelArt'" :aria-busy="uc.pixelLoading">
            <div class="uc-section-head">
              <h2 class="uc-section-title">{{ isAdminUser ? '全站像素画管理' : '我的像素画' }}</h2>
              <div class="uc-article-tools">
                <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="user-center-page-uc-pixelquery-query" form="uc-search-form" v-model="uc.pixelQuery" class="uc-search" type="search" :aria-label="ucCopy.pixels" placeholder="搜索像素画">
                <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/pixel" @click.prevent="go('/pixel')">
                  <TsIcon name="palette" :size="17" />
                  <span>新建像素画</span>
                </TsButtonLink>
                <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" :disabled="uc.pixelLoading" :aria-busy="uc.pixelLoading" @click="ucLoadPixelArtworks">
                  <TsIcon name="refresh" :size="17" />
                  <span>刷新</span>
                </TsButton>
              </div>
            </div>
            <LoadingSkeleton v-if="uc.pixelLoading" variant="pixel" :count="4" label="正在加载像素画列表" />
            <div v-else-if="uc.pixelError" class="uc-empty error" role="alert">{{ uc.pixelError }}</div>
            <div v-else-if="uc.pixelArtworks.length && !ucFilteredPixelArtworks.length" class="uc-empty">
              <div class="ts-empty-title">{{ ucCopy.noMatches }}</div><div class="ts-empty-desc">{{ ucCopy.searchHint }}</div><TsButton variant="secondary" class="ghost-btn" type="button" @click="uc.pixelQuery = ''">{{ ucCopy.clearSearch }}</TsButton>
            </div>
            <div v-else-if="!ucFilteredPixelArtworks.length" class="uc-empty">
              <div class="ts-empty-title">还没有像素画</div>
              <div class="ts-empty-desc">从月光像素工坊开始新建作品，发布后会在这里管理。</div>
              <TsButtonLink variant="primary" class="primary-btn uc-icon-action" href="/pixel" @click.prevent="go('/pixel')">
                <TsIcon name="palette" :size="17" />
                <span>去新建像素画</span>
              </TsButtonLink>
            </div>
            <div v-else class="uc-pixel-grid">
              <article v-for="artwork in ucFilteredPixelArtworks" :key="artwork.id" class="uc-pixel-card" :aria-busy="uc.pixelDeleting === artwork.id">
                <div class="uc-pixel-preview" :style="{ '--pixel-bg': pixelArtworkBackground(artwork) }">
                  <PixelCanvasCells
                    :pixels="pixelArtworkPixels(artwork)"
                    :palette="pixelArtworkPalette(artwork)"
                    :width="pixelArtworkPreviewWidth(artwork)"
                    :height="pixelArtworkPreviewHeight(artwork)"
                    :cell-size="1"
                    :background-color="pixelArtworkBackground(artwork)"
                    :show-grid="false"
                    :interactive="false"
                    :aria-label="artwork.title || '像素画'"
                  />
                </div>
                <div class="uc-pixel-body">
                  <div class="uc-pixel-title-row">
                    <h3>{{ artwork.title || '未命名像素画' }}</h3>
                    <span>#{{ artwork.id }}</span>
                  </div>
                  <p v-if="artwork.description">{{ artwork.description }}</p>
                  <div class="uc-article-meta">
                    <span class="uc-status-pill">{{ pixelArtworkWidth(artwork) }}x{{ pixelArtworkHeight(artwork) }}</span>
                    <span v-if="isAdminUser">{{ artwork.author_nickname || artwork.author || '未知作者' }}</span>
                    <span>{{ (artwork.like_count || 0).toLocaleString(locale) }} 喜欢</span>
                    <span>{{ ucFormatDate(artwork.created_at) }}</span>
                  </div>
                </div>
                <div class="uc-article-actions uc-pixel-actions">
                  <TsButtonLink variant="quiet" class="icon-btn uc-icon-action" :href="pixelArtworkPath(artwork)" @click.prevent="go(pixelArtworkPath(artwork))">
                    <TsIcon name="eye" :size="16" />
                    <span>查看</span>
                  </TsButtonLink>
                  <TsButton variant="quiet" class="icon-btn uc-icon-action" type="button" @click="ucEditPixelArtwork(artwork)">
                    <TsIcon name="penLine" :size="16" />
                    <span>编辑</span>
                  </TsButton>
                  <TsButton variant="danger" class="danger-btn uc-icon-action" type="button" :disabled="uc.pixelDeleting === artwork.id" :aria-busy="uc.pixelDeleting === artwork.id" @click="ucDeletePixelArtwork(artwork)">
                    <TsIcon name="trash" :size="16" />
                    <span :role="uc.pixelDeleting === artwork.id ? 'status' : undefined">{{ uc.pixelDeleting === artwork.id ? '删除中' : '删除' }}</span>
                  </TsButton>
                </div>
              </article>
            </div>
          </div>

          <div v-if="uc.tab === 'security'" :aria-busy="uc.passwordChanging">
            <div class="panel-links" style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:24px"><RouterLink to="/privacy">{{ lang === 'zh' ? '隐私政策' : 'Privacy policy' }}</RouterLink><RouterLink to="/delete-account">{{ lang === 'zh' ? '申请注销账号' : 'Request account deletion' }}</RouterLink></div>
            <div class="uc-section-head">
              <h2 class="uc-section-title">{{ t.ucSecurity }}</h2>
              <TsButton variant="secondary" type="button" class="ghost-btn" @click="go('/oauth/connections')">{{ lang === 'en' ? 'Authorized apps' : lang === 'ja' ? '連携アプリ' : '已授权应用' }}</TsButton>
            </div>
            <div v-if="uc.passwordMsg" class="form-message" :class="uc.passwordMsgType">{{ uc.passwordMsg }}</div>
            <div class="uc-security-grid">
              <TwoFactorSettings :key="ucUser?.id" />
              <form id="uc-password-form" autocomplete="on" @submit.prevent="ucChangePassword">
                <input type="hidden" name="username" :value="ucUser?.username" autocomplete="username">
                <div class="form-grid">
                  <div class="form-group ui-field-group">
                    <label for="ucCurrentPassword">{{ t.ucCurrentPassword }}</label>
                    <input class="ui-field" id="ucCurrentPassword" name="current-password" v-model="uc.password.current" type="password" autocomplete="current-password" :placeholder="t.ucCurrentPasswordPh">
                    <TsButton variant="quiet" v-if="ucUser?.has_real_email" class="uc-password-reset-link" type="button" @click="go('/login?forgot=1&redirect=%2Fuser-center')">
                      <TsIcon name="mail" :size="14" />
                      <span>没有当前密码？使用邮箱验证</span>
                    </TsButton>
                  </div>
                  <div class="form-group ui-field-group">
                    <label for="ucNewPassword">{{ t.ucNewPassword }}</label>
                    <input class="ui-field" id="ucNewPassword" name="new-password" v-model="uc.password.next" type="password" autocomplete="new-password" :placeholder="t.ucNewPasswordPh">
                  </div>
                  <div class="form-group ui-field-group">
                    <label for="ucConfirmNewPassword">{{ t.ucConfirmNewPassword }}</label>
                    <input class="ui-field" id="ucConfirmNewPassword" name="confirm-password" v-model="uc.password.confirm" type="password" autocomplete="new-password" :placeholder="t.ucConfirmNewPasswordPh">
                  </div>
                  <div>
                    <TsButton variant="primary" class="primary-btn uc-icon-action" type="submit" :disabled="uc.passwordChanging" :aria-busy="uc.passwordChanging">
                      <TsIcon name="lock" :size="17" />
                      <span>{{ t.ucChangePassword }}</span>
                    </TsButton>
                    <StatusLoader v-if="uc.passwordChanging" label="正在更新密码" compact />
                  </div>
                </div>
              </form>
              <aside class="uc-security-card">
                <div class="uc-oauth-status" :class="{ bound: ucQQBound }">
                  <div class="uc-oauth-icon">
                    <TsIcon name="shield" :size="20" />
                  </div>
                  <div class="uc-oauth-main">
                    <div class="uc-oauth-title">
                      <span>QQ 登录</span>
                      <strong>{{ ucQQStatusText }}</strong>
                    </div>
                    <p>{{ ucQQDescription }}</p>
                    <small v-if="ucQQBoundDate">绑定于 {{ ucQQBoundDate }}</small>
                    <div v-if="ucQQBound" class="uc-oauth-actions">
                      <TsButton variant="danger" v-if="!uc.qqUnlinkOpen" class="danger-btn uc-icon-action" type="button" @click="ucToggleQQUnlink">
                        <TsIcon name="x" :size="16" />
                        <span>解绑 QQ</span>
                      </TsButton>
                      <form v-else class="uc-oauth-unlink-form" autocomplete="on" :aria-busy="uc.qqUnlinking" @submit.prevent="ucUnlinkQQ">
                        <input type="hidden" name="username" :value="ucUser?.username" autocomplete="username">
                        <label for="ucQqUnlinkPassword">输入当前密码确认解绑</label>
                        <input
                          id="ucQqUnlinkPassword"
                          name="current-password"
                          v-model="uc.qqPassword"
                          type="password"
                          maxlength="128"
                          autocomplete="current-password"
                          placeholder="当前密码"
                        >
                        <div class="uc-oauth-unlink-buttons">
                          <TsButton variant="danger" class="danger-btn uc-icon-action" type="submit" :disabled="uc.qqUnlinking">
                            <TsIcon name="x" :size="16" />
                            <span>{{ uc.qqUnlinking ? '正在解绑' : '确认解绑' }}</span>
                          </TsButton>
                          <TsButton variant="quiet" class="icon-btn uc-icon-action" type="button" :disabled="uc.qqUnlinking" @click="ucToggleQQUnlink">
                            取消
                          </TsButton>
                        </div>
                      </form>
                    </div>
                    <div v-if="uc.qqMsg" class="form-message" :class="uc.qqMsgType" role="status">{{ uc.qqMsg }}</div>
                  </div>
                </div>
                <div class="uc-oauth-status uc-github-status" :class="{ bound: ucGitHubAccount }">
                  <div class="uc-oauth-icon"><TsIcon name="github" :size="20" /></div>
                  <div class="uc-oauth-main">
                    <div class="uc-oauth-title"><span>{{ ucGitHubCopy.title }}</span><strong>{{ ucGitHubAccount ? ucCopy.linked : ucCopy.unlinked }}</strong></div>
                    <p>{{ ucGitHubAccount ? ucGitHubCopy.linked : ucGitHubCopy.hint }}</p>
                    <small v-if="ucGitHubAccount?.nickname">{{ ucGitHubAccount.nickname }}</small>
                    <div class="uc-oauth-actions">
                      <TsButton variant="quiet" v-if="!ucGitHubAccount" class="icon-btn uc-icon-action" type="button" :disabled="uc.githubStarting || uc.profileLoading" @click="ucBindGitHub"><TsIcon name="link" :size="16" /><span>{{ ucGitHubCopy.bind }}</span></TsButton>
                      <TsButton variant="danger" v-else-if="!uc.githubUnlinkOpen" class="danger-btn uc-icon-action" type="button" @click="ucToggleGitHubUnlink"><TsIcon name="x" :size="16" /><span>{{ ucGitHubCopy.unlink }}</span></TsButton>
                      <form v-else class="uc-oauth-unlink-form" :aria-busy="uc.githubUnlinking" @submit.prevent="ucUnlinkGitHub">
                        <input type="hidden" name="username" :value="ucUser?.username" autocomplete="username">
                        <label for="ucGitHubUnlinkPassword">{{ ucGitHubCopy.password }}</label>
                        <input id="ucGitHubUnlinkPassword" v-model="uc.githubPassword" name="current-password" type="password" required maxlength="128" autocomplete="current-password">
                        <div class="uc-oauth-unlink-buttons">
                          <TsButton variant="danger" class="danger-btn" type="submit" :disabled="uc.githubUnlinking">{{ ucGitHubCopy.confirm }}</TsButton>
                          <TsButton variant="quiet" class="icon-btn" type="button" :disabled="uc.githubUnlinking" @click="ucToggleGitHubUnlink">{{ ucGitHubCopy.cancel }}</TsButton>
                        </div>
                      </form>
                    </div>
                    <div v-if="uc.githubMsg" class="form-message" :class="uc.githubMsgType" role="status">{{ uc.githubMsg }}</div>
                  </div>
                </div>
                <div v-if="googleOAuthEnabled || ucGoogleAccount" class="uc-oauth-status uc-google-status" :class="{ bound: ucGoogleAccount }">
                  <div class="uc-oauth-icon"><img :src="googleIconUrl" alt="" width="20" height="20"></div>
                  <div class="uc-oauth-main">
                    <div class="uc-oauth-title"><span>{{ ucGoogleCopy.title }}</span><strong>{{ ucGoogleAccount ? ucCopy.linked : ucCopy.unlinked }}</strong></div>
                    <p>{{ ucGoogleAccount ? ucGoogleCopy.linked : ucGoogleCopy.hint }}</p>
                    <small v-if="ucGoogleAccount?.nickname">{{ ucGoogleAccount.nickname }}</small>
                    <div class="uc-oauth-actions">
                      <TsButton variant="quiet" v-if="!ucGoogleAccount" class="icon-btn uc-icon-action" type="button" :disabled="uc.googleStarting || uc.profileLoading" @click="ucBindGoogle"><TsIcon name="link" :size="16" /><span>{{ ucGoogleCopy.bind }}</span></TsButton>
                      <TsButton variant="danger" v-else-if="!uc.googleUnlinkOpen" class="danger-btn uc-icon-action" type="button" @click="ucToggleGoogleUnlink"><TsIcon name="x" :size="16" /><span>{{ ucGoogleCopy.unlink }}</span></TsButton>
                      <form v-else class="uc-oauth-unlink-form" :aria-busy="uc.googleUnlinking" @submit.prevent="ucUnlinkGoogle">
                        <input type="hidden" name="username" :value="ucUser?.username" autocomplete="username">
                        <label for="ucGoogleUnlinkPassword">{{ ucGoogleCopy.password }}</label>
                        <input id="ucGoogleUnlinkPassword" v-model="uc.googlePassword" name="current-password" type="password" required maxlength="128" autocomplete="current-password">
                        <div class="uc-oauth-unlink-buttons">
                          <TsButton variant="danger" class="danger-btn" type="submit" :disabled="uc.googleUnlinking">{{ ucGoogleCopy.confirm }}</TsButton>
                          <TsButton variant="quiet" class="icon-btn" type="button" :disabled="uc.googleUnlinking" @click="ucToggleGoogleUnlink">{{ ucGoogleCopy.cancel }}</TsButton>
                        </div>
                      </form>
                    </div>
                    <div v-if="uc.googleMsg" class="form-message" :class="uc.googleMsgType" role="status">{{ uc.googleMsg }}</div>
                  </div>
                </div>
                <h3>{{ t.ucSecurityTip }}</h3>
                <p>{{ t.ucSecurityTipText }}</p>
                <div style="margin-top:1rem;">
                  <TsButton variant="danger" class="danger-btn uc-icon-action" type="button" @click="logout">
                    <TsIcon name="logOut" :size="17" />
                    <span>{{ t.ucExitLogin }}</span>
                  </TsButton>
                </div>
              </aside>
            </div>
          </div>
        </section>
        <aside class="uc-support" :aria-label="ucCopy.account">
          <PaymentEntry />
          <section class="panel uc-support-card ui-panel">
            <h2><TsIcon name="sparkles" :size="19" />{{ ucCopy.growth }}</h2>
            <template v-if="ucGrowth?.level">
              <UserLevelBadge :level="ucGrowth.level" :lang="lang" />
              <div class="uc-growth-progress" role="progressbar" :aria-label="ucCopy.growth" :aria-valuenow="ucGrowthProgress" aria-valuemin="0" aria-valuemax="100"><span :style="{width: `${ucGrowthProgress}%`}"></span></div>
              <p class="uc-growth-value">{{ ucGrowth.level.nextLevel ? `${ucGrowth.level.progressXp} / ${ucGrowth.level.requiredXp} ${ucCopy.xp}` : ucCopy.maxLevel }}</p>
            </template>
            <p v-else>{{ ucCopy.growthUnavailable }}</p>
            <TsButtonLink variant="secondary" class="ghost-btn uc-icon-action" href="/growth" @click.prevent="go('/growth')"><span>{{ ucCopy.growthOpen }}</span><TsIcon name="arrowRight" :size="16" /></TsButtonLink>
          </section>
          <section class="panel uc-support-card ui-panel">
            <h2><TsIcon name="shield" :size="19" />{{ ucCopy.security }}</h2>
            <dl class="uc-binding-status"><div><dt>{{ ucCopy.email }}</dt><dd>{{ ucUser?.has_real_email ? ucCopy.linked : ucCopy.unlinked }}</dd></div><div><dt>{{ ucCopy.qq }}</dt><dd>{{ ucQQBound ? ucCopy.linked : ucCopy.unlinked }}</dd></div></dl>
            <TsButton variant="secondary" class="ghost-btn uc-icon-action" type="button" @click="ucOpenSecurity"><span>{{ ucCopy.securityOpen }}</span><TsIcon name="arrowRight" :size="16" /></TsButton>
          </section>
          <a class="panel uc-room-link" href="/room" @click.prevent="go('/room')"><TsIcon name="moonStar" :size="24" /><div><strong>{{ ucCopy.room }}</strong><p>{{ ucCopy.roomHint }}</p><span>{{ ucCopy.roomOpen }}<TsIcon name="arrowRight" :size="15" /></span></div></a>
        </aside>
      </section>
    </template>

    </AccountFrame>
    <div v-if="ucToast.visible" class="plaza-toast show" :class="ucToast.type" :role="ucToast.type === 'error' ? 'alert' : 'status'">{{ ucToast.text }}</div>
  </main>
</template>
