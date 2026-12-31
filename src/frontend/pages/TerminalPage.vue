<script setup>
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { applyNewYearSetting } from '../composables/useSeasonTheme';
import { useResizeObserver } from '@vueuse/core';
import TwoFactorField from '../components/TwoFactorField.vue';
import TsButton from '../components/TsButton.vue';
import TerminalOverview from '../components/terminal/TerminalOverview.vue';
import ContentAnalysisOverview from '../components/terminal/ContentAnalysisOverview.vue';
import GrowthReportPanel from '../components/GrowthReportPanel.vue';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { apiFetch, noStoreUrl, saveUserSession } from '../api/client';
import TsIcon from '../components/TsIcon.vue';
import NoticeMarkdown from '../components/NoticeMarkdown.vue';
import TerminalPagination from '../components/terminal/TerminalPagination.vue';
import ArticleCategoryManager from '../components/terminal/ArticleCategoryManager.vue';
import PaymentManager from '../components/terminal/PaymentManager.vue';
import MailCampaignManager from '../components/terminal/MailCampaignManager.vue';
import OfficialServicesManager from '../components/terminal/OfficialServicesManager.vue';
import OfficialUsagePanel from '../components/terminal/OfficialUsagePanel.vue';
import { formatDateTime } from '../utils/time';
import { uiText } from '../i18n/runtime';
import { terminalSettingsPayload } from '../services/terminalSettings.mjs';

const emit = defineEmits(['go', 'auth-changed', 'logout']);

const period = ref(7);
const panels = [
  { id: 'dashboard', label: '总览', icon: 'dashboard', code: '01', group: '巡检', desc: '关键指标和常用入口' },
  { id: 'analytics', label: '统计', icon: 'chart', code: '02', group: '巡检', desc: '访问趋势和站点热度' },
  { id: 'articles', label: '文章', icon: 'fileText', code: '03', group: '内容', desc: '发布、置顶和状态管理' },
  { id: 'messages', label: '留言', icon: 'message', code: '04', group: '内容', desc: '留言墙与文章评论审核' },
  { id: 'links', label: '友链审核', icon: 'external', code: '05', group: '内容', desc: '处理友链申请与收录状态' },
  { id: 'users', label: '用户', icon: 'users', code: '06', group: '系统', desc: '用户检索、角色和密码' },
  { id: 'account', label: '账号安全', icon: 'shield', code: '07', group: '系统', desc: '当前管理员安全设置' },
  { id: 'notifications', label: '通知设置', icon: 'bell', code: '08', group: '系统', desc: '审核提醒与邮件通知偏好' },
  { id: 'settings', label: '设置', icon: 'settings', code: '09', group: '系统', desc: '站点、备案和对象存储' },
  { id: 'official-services', label: '官方 AI 服务', icon: 'audioLines', code: '12', group: '系统', desc: '管理站内语言模型、语音合成和调用记录' },
  { id: 'payments', label: '支付与订单', icon: 'shield', code: '10', group: '系统', desc: '收款开关、商品和支付宝订单' },
  { id: 'site-messages', label: '发送站内信', icon: 'mail', code: '13', group: '系统', desc: '以系统通知的形式发送到用户的站内信箱' },
  { id: 'mail', label: '发送邮件', icon: 'send', code: '11', group: '系统', desc: '自定义邮件、筛选收件人和查看群发进度' }
];

const terminal = reactive({
  admin: null,
  siteSession: false,
  sessionChecking: true,
  sessionError: false,
  activePanel: 'dashboard',
  loading: false,
  loginMessage: '',
  message: '',
  messageType: 'success',
  loadError: '',
  notificationSaving: false,
  paymentsRevision: 0,
  servicesRevision: 0,
  mailRevision: 0,
  messageRecipient: null,
  analyticsRevision: 0,
  mailConfigured: false,
  ossCredentialsConfigured: false,
  ossCredentialsEditing: false,
  moderationPreference: { emailNotifyModeration: false, email: '', canReceive: false },
  clock: '',
  login: { username: '', password: '', twoFactorCode: '' },
  needsFactor: false,
  stats: { articles: 0, pendingMessages: 0, todayViews: 0, users: 0 },
  analytics: { todayViews: 0, weekViews: 0, monthViews: 0, totalViews: 0 },
  articles: [],
  articleSearch: '',
  articleStatusFilter: 'all',
  articlePage: 1,
  articlePageSize: 10,
  messages: [],
  messageSearch: '',
  messageStatusFilter: 'all',
  messageSourceFilter: 'all',
  messagePage: 1,
  messagePageSize: 10,
  users: [],
  userTotal: 0,
  usersLoaded: false,
  userSearch: '',
  userPage: 1,
  userPageSize: 8,
  nicknameDrafts: {},
  userNicknameSaving: {},
  roleDrafts: {},
  userRoleSaving: {},
  passwordDrafts: {},
  adminPassword: { currentPassword: '', newPassword: '', confirmPassword: '' },
  links: [],
  newLink: { name: '', url: '', description: '', avatar_url: '', backlink_url: '' },
  linkCreating: false,
  linkAvatarLoading: {},
  linkCheckLoading: {},
  linkStatusSaving: {},
  linkReviewFilter: 'pending',
  linkPage: 1,
  linkPageSize: 10,
  newYearEnabled: null,
  newYearSaving: false,
  settings: {
    siteTitle: '',
    siteAnnouncement: '',
    sakuraEffect: true,
    scanlineEffect: true,
    visitPopupEnabled: false,
    visitPopupTitle: '欢迎来到月读空间',
    visitPopupContent: '',
    visitPopupButton: '我知道了',
    messageReviewKeywords: '',
    emailNotifyReplies: false,
    emailNotifyLikes: false,
    emailNotifyUnusualLogin: false,
    beianText: '',
    beianUrl: '',
    mpsBeianText: '',
    mpsBeianUrl: '',
    mpsBeianIcon: '',
    ossEnabled: false,
    ossProvider: 'aliyun',
    ossEndpoint: '',
    ossRegion: '',
    ossBucket: '',
    ossAccessKeyId: '',
    ossAccessKeySecret: '',
    ossPublicBaseUrl: '',
    ossPrefix: '',
    ossUploadPath: 'articles/${year}/${month}/${role}',
    ossDefaultStorage: 'auto',
    ossFileNameMode: 'uuid',
    ossForcePathStyle: false
  },
  ossTest: {
    loading: false,
    message: '',
    type: '',
    detail: ''
  },
  ossImport: {
    objectKey: '',
    title: '',
    assetType: 'auto',
    mimeType: '',
    size: '',
    visibility: 'public',
    description: '',
    loading: false,
    message: '',
    type: '',
    scanPrefix: '',
    scanLimit: 100,
    scanning: false,
    scanMessage: '',
    scanType: ''
  }
});

let clockTimer = 0;
let panelLoadSequence = 0;
let panelController = null;
let userSearchTimer = 0;
let loadedUserQuery = '';
const TERMINAL_USER_PAGE_SIZES = [8, 12, 20];
const SITE_SETTING_KEYS = [
  'siteTitle',
  'siteAnnouncement',
  'sakuraEffect',
  'scanlineEffect',
  'visitPopupEnabled',
  'visitPopupTitle',
  'visitPopupContent',
  'visitPopupButton',
  'messageReviewKeywords',
  'beianText',
  'beianUrl',
  'mpsBeianText',
  'mpsBeianUrl',
  'mpsBeianIcon'
];
const authed = computed(() => Boolean(terminal.admin));
const canManageAccounts = computed(() => terminal.admin?.role === 'super_admin' && !terminal.siteSession);
const visiblePanels = computed(() => terminal.siteSession
  ? panels.filter((panel) => ['articles', 'messages', 'notifications'].includes(panel.id))
  : panels.filter(panel => !['payments', 'mail', 'site-messages', 'official-services'].includes(panel.id) || canManageAccounts.value));
const groupedPanels = computed(() => ['巡检', '内容', '系统']
  .map((group) => ({ group, items: visiblePanels.value.filter((panel) => panel.group === group) }))
  .filter((entry) => entry.items.length));
const activePanelMeta = computed(() => panels.find((panel) => panel.id === terminal.activePanel) || panels[0]);
const filteredArticles = computed(() => {
  const keyword = terminal.articleSearch.trim().toLowerCase();
  return terminal.articles.filter((item) => {
    const statusMatches = terminal.articleStatusFilter === 'all' || item.status === terminal.articleStatusFilter;
    const keywordMatches = !keyword || [item.id, item.title, item.category, item.slug]
      .some((value) => String(value || '').toLowerCase().includes(keyword));
    return statusMatches && keywordMatches;
  });
});
const articleTotalPages = computed(() => Math.max(1, Math.ceil(filteredArticles.value.length / terminal.articlePageSize)));
const articleCurrentPage = computed(() => Math.min(Math.max(terminal.articlePage, 1), articleTotalPages.value));
const pagedArticles = computed(() => {
  const start = (articleCurrentPage.value - 1) * terminal.articlePageSize;
  return filteredArticles.value.slice(start, start + terminal.articlePageSize);
});
const filteredMessages = computed(() => {
  const keyword = terminal.messageSearch.trim().toLowerCase();
  return terminal.messages.filter((item) => {
    const statusMatches = terminal.messageStatusFilter === 'all'
      || (terminal.messageStatusFilter === 'approved' ? item.status === 'approved' : item.status !== 'approved');
    const sourceMatches = terminal.messageSourceFilter === 'all'
      || (terminal.messageSourceFilter === 'articles' ? Boolean(item.article_id) : !item.article_id);
    const keywordMatches = !keyword || [item.id, item.nickname, item.username, item.author, item.content, item.article_title]
      .some((value) => String(value || '').toLowerCase().includes(keyword));
    return statusMatches && sourceMatches && keywordMatches;
  });
});
const messageTotalPages = computed(() => Math.max(1, Math.ceil(filteredMessages.value.length / terminal.messagePageSize)));
const messageCurrentPage = computed(() => Math.min(Math.max(terminal.messagePage, 1), messageTotalPages.value));
const pagedMessages = computed(() => {
  const start = (messageCurrentPage.value - 1) * terminal.messagePageSize;
  return filteredMessages.value.slice(start, start + terminal.messagePageSize);
});
const userTotalPages = computed(() => Math.max(1, Math.ceil(terminal.userTotal / Number(terminal.userPageSize || 8))));
const userCurrentPage = computed(() => Math.min(Math.max(Number(terminal.userPage) || 1, 1), userTotalPages.value));
const userPageStart = computed(() => terminal.userTotal ? (userCurrentPage.value - 1) * Number(terminal.userPageSize || 8) + 1 : 0);
const userPageEnd = computed(() => Math.min(userCurrentPage.value * Number(terminal.userPageSize || 8), terminal.userTotal));
const pagedUsers = computed(() => terminal.users);
const pendingMessageCount = computed(() => terminal.messages.filter((item) => item.status !== 'approved').length);
const plazaMessageCount = computed(() => terminal.messages.filter((item) => !item.article_id).length);
const articleMessageCount = computed(() => terminal.messages.filter((item) => item.article_id).length);
const publishedArticleCount = computed(() => terminal.articles.filter((item) => item.status === 'published').length);
const pinnedArticleCount = computed(() => terminal.articles.filter((item) => item.pinned_at).length);
const linkReviewCounts = computed(() => ({
  all: terminal.links.length,
  pending: terminal.links.filter((item) => item.status === 'pending').length,
  active: terminal.links.filter((item) => item.status === 'active').length,
  rejected: terminal.links.filter((item) => item.status === 'rejected').length
}));
const filteredReviewLinks = computed(() => terminal.linkReviewFilter === 'all'
  ? terminal.links
  : terminal.links.filter((item) => item.status === terminal.linkReviewFilter));
const linkTotalPages = computed(() => Math.max(1, Math.ceil(filteredReviewLinks.value.length / terminal.linkPageSize)));
const linkCurrentPage = computed(() => Math.min(Math.max(terminal.linkPage, 1), linkTotalPages.value));
const pagedReviewLinks = computed(() => {
  const start = (linkCurrentPage.value - 1) * terminal.linkPageSize;
  return filteredReviewLinks.value.slice(start, start + terminal.linkPageSize);
});

function formatDate(value) {
  if (!value) return '未记录';
  return formatDateTime(value, 'zh-CN');
}

function articlePath(article) {
  return `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}`;
}

function messageSourceLabel(item) {
  return item.article_id ? '文章评论' : '留言墙';
}

function messageArticlePath(item) {
  if (!item.article_id) return '';
  return `/articles/${encodeURIComponent(item.article_id)}${item.article_slug ? `/${encodeURIComponent(item.article_slug)}` : ''}`;
}

function messageRiskHosts(item) {
  return Array.isArray(item?.moderation?.externalHosts) ? item.moderation.externalHosts : [];
}

function showMessage(text, type = 'success') {
  terminal.message = text;
  terminal.messageType = type;
}

function setUserPage(page) {
  const numericPage = Number(page);
  if (!Number.isFinite(numericPage)) return;
  terminal.userPage = Math.min(Math.max(Math.trunc(numericPage), 1), userTotalPages.value);
}

function userQuery() {
  return new URLSearchParams({ page: String(terminal.userPage), limit: String(terminal.userPageSize), search: terminal.userSearch.trim() }).toString();
}

function userPageResult(result) {
  if (!Array.isArray(result)) return result;
  // During a rolling release an older API process can still return the array.
  const keyword = terminal.userSearch.trim().toLowerCase();
  const matching = keyword ? result.filter(user => [user.nickname, user.username, user.email, user.role, user.id]
    .some(value => String(value || '').toLowerCase().includes(keyword))) : result;
  const total = matching.length;
  const limit = terminal.userPageSize;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(terminal.userPage, totalPages);
  return { items: matching.slice((page - 1) * limit, page * limit), pagination: { page, limit, total, totalPages } };
}

function scheduleUserLoad(delay = 0) {
  if (!authed.value || terminal.activePanel !== 'users') return;
  window.clearTimeout(userSearchTimer);
  panelLoadSequence += 1;
  panelController?.abort();
  userSearchTimer = window.setTimeout(() => {
    userSearchTimer = 0;
    loadPanel('users');
  }, delay);
}

async function parseJsonResponse(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : { success: false, message: `HTTP ${response.status}` };
  } catch (_) {
    return { success: false, message: `请求失败 (HTTP ${response.status})` };
  }
}

async function adminApi(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  let method = String(options.method || 'GET').toUpperCase();
  if (terminal.siteSession && method === 'DELETE' && /^\/(?:articles|messages)\/\d+$/.test(path)) {
    path += '/delete';
    method = 'POST';
  }
  const base = terminal.siteSession ? '/api/moderation' : '/api/admin';
  const url = method === 'GET' ? noStoreUrl(`${base}${path}`) : `${base}${path}`;
  const response = await apiFetch(url, { ...options, method, headers, credentials: 'include', cache: method === 'GET' ? 'no-store' : options.cache });
  const result = await parseJsonResponse(response);
  if (!response.ok || !result.success) throw new Error(uiText(result.message || `HTTP ${response.status}`));
  return result.data;
}

const sessionController = new AbortController();
async function verifySession() {
  terminal.sessionChecking = true;
  terminal.sessionError = false;
  try {
    const response = await apiFetch('/api/auth/terminal-session', {
      method: 'POST', credentials: 'include', cache: 'no-store', signal: sessionController.signal
    });
    const result = await parseJsonResponse(response);
    if (response.status === 401 || (response.status === 403 && result.code)) return;
    if (!response.ok || !result.success || !['admin', 'moderation'].includes(result.data?.scope)) {
      throw new Error('管理会话验证失败');
    }
    terminal.siteSession = result.data.scope === 'moderation';
    terminal.admin = result.data;
    await loadPanel(initialPanel(terminal.siteSession ? 'articles' : 'dashboard'));
  } catch (error) {
    if (error.name !== 'AbortError') terminal.sessionError = true;
  } finally {
    terminal.sessionChecking = false;
  }
}

async function login() {
  terminal.siteSession = false;
  terminal.loading = true;
  terminal.loginMessage = '';
  try {
    const response = await apiFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ...terminal.login, twoFactorCode: terminal.login.twoFactorCode || undefined })
    });
    const result = await parseJsonResponse(response);
    if (response.status === 428) {
      terminal.needsFactor = true;
      terminal.login.twoFactorCode = '';
    }
    if (!response.ok || !result.success) throw new Error(result.message || '登录失败');
    terminal.needsFactor = false;
    terminal.login.twoFactorCode = '';
    terminal.admin = result.data.admin;
    terminal.login.password = '';
    saveUserSession('', result.data.user);
    emit('auth-changed', result.data.user);
    await loadPanel(initialPanel('dashboard'));
  } catch (error) {
    terminal.loginMessage = error.message;
  } finally {
    terminal.loading = false;
  }
}

function composeForUser({ id, username, nickname }) {
  terminal.messageRecipient = { id, username, nickname };
  loadPanel('site-messages');
}

function initialPanel(fallback) {
  const panel = new URLSearchParams(window.location.search).get('panel');
  return visiblePanels.value.some(item => item.id === panel) ? panel : fallback;
}

async function loadPanel(panel = terminal.activePanel) {
  if (terminal.siteSession && !['articles', 'messages', 'notifications'].includes(panel)) panel = 'articles';
  window.clearTimeout(userSearchTimer);
  userSearchTimer = 0;
  panelController?.abort();
  const controller = new AbortController();
  panelController = controller;
  const sequence = ++panelLoadSequence;
  const read = async (path) => {
    const data = await adminApi(path, { signal: controller.signal });
    if (sequence !== panelLoadSequence || controller.signal.aborted) throw new DOMException('Superseded panel request', 'AbortError');
    return data;
  };
  terminal.activePanel = panel;
  if (panel !== 'site-messages') terminal.messageRecipient = null;
  if (panel === 'official-services') terminal.servicesRevision += 1;
  if (panel === 'payments') terminal.paymentsRevision += 1;
  if (panel === 'mail' || panel === 'site-messages') terminal.mailRevision += 1;
  if (panel === 'analytics') terminal.analyticsRevision += 1;
  terminal.loading = true;
  terminal.message = '';
  terminal.loadError = '';
  try {
    if (panel === 'dashboard') terminal.stats = await read('/stats?trend=1');
    if (panel === 'articles') terminal.articles = await readTerminalArticles(read);
    if (panel === 'messages') {
      if (terminal.siteSession) {
        const messages = [];
        let page = 1;
        let totalPages = 1;
        do {
          const result = await read(`/messages?limit=40&page=${page}`);
          messages.push(...(result?.items || []));
          totalPages = result?.pagination?.totalPages || 1;
          page += 1;
        } while (page <= totalPages);
        terminal.messages = messages;
      } else terminal.messages = await read('/messages') || [];
      const reviewId = new URLSearchParams(window.location.search).get('review');
      if (/^\d+$/.test(reviewId || '')) terminal.messageSearch = reviewId;
    }
    if (panel === 'users') {
      const result = userPageResult(await read(`/users?${userQuery()}`));
      if (!Array.isArray(result?.items) || !Number.isSafeInteger(result?.pagination?.total)) throw new Error('用户列表响应无效，请刷新重试');
      terminal.users = result?.items || [];
      terminal.userTotal = result?.pagination?.total || 0;
      terminal.userPage = result?.pagination?.page || 1;
      terminal.usersLoaded = true;
      loadedUserQuery = userQuery();
      terminal.nicknameDrafts = Object.fromEntries(terminal.users.map((user) => [user.id, user.nickname || user.username || '']));
      terminal.roleDrafts = Object.fromEntries(terminal.users.map((user) => [user.id, user.role || 'user']));
      terminal.passwordDrafts = Object.fromEntries(terminal.users.map((user) => [user.id, '']));
    }
    if (panel === 'links') terminal.links = await read('/links') || [];
    if (panel === 'analytics') terminal.analytics = { ...terminal.analytics, ...(await read('/analytics') || {}) };
    if (panel === 'settings' || (panel === 'notifications' && canManageAccounts.value)) {
      const { mailConfigured, ossCredentialsConfigured, newYear2027Enabled, ...settings } = await read('/settings') || {};
      terminal.mailConfigured = mailConfigured === true;
      terminal.newYearEnabled = typeof newYear2027Enabled === 'boolean' ? newYear2027Enabled : null;
      terminal.ossCredentialsConfigured = ossCredentialsConfigured === true;
      terminal.ossCredentialsEditing = false;
      terminal.settings = { ...terminal.settings, ...settings, ossAccessKeySecret: '' };
    }
    if (panel === 'notifications') {
      const { mailConfigured, ...preference } = await read('/notification-preferences');
      terminal.moderationPreference = preference;
      terminal.mailConfigured = mailConfigured === true;
    }
  } catch (error) {
    if (sequence === panelLoadSequence && error.name !== 'AbortError') terminal.loadError = error.message || '后台数据读取失败';
  } finally {
    if (sequence === panelLoadSequence) terminal.loading = false;
  }
}

async function toggleArticle(id) {
  await adminApi(`/articles/${id}/toggle-status`, { method: 'POST' });
  showMessage('文章状态已更新');
  await loadPanel('articles');
}

async function readTerminalArticles(read = adminApi) {
  if (!terminal.siteSession) return await read('/articles') || [];
  const articles = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = await read(`/articles?limit=40&page=${page}`);
    articles.push(...(result?.items || []));
    totalPages = result?.pagination?.totalPages || 1;
    page += 1;
  } while (page <= totalPages);
  return articles;
}

async function refreshCategoryArticles() {
  try { terminal.articles = await readTerminalArticles(); }
  catch (error) { showMessage(error.message, 'error'); }
}

async function toggleArticlePin(item) {
  await adminApi(`/articles/${item.id}/toggle-pin`, { method: 'POST' });
  showMessage(item.pinned_at ? '文章已取消置顶' : '文章已置顶');
  await loadPanel('articles');
}

async function deleteArticle(id) {
  if (!confirm('确定删除这篇文章吗？')) return;
  await adminApi(`/articles/${id}`, { method: 'DELETE' });
  showMessage('文章已删除');
  await loadPanel('articles');
}

async function approveMessage(item) {
  const externalHosts = messageRiskHosts(item);
  if (externalHosts.length && !confirm(`这条留言包含外部链接：${externalHosts.join('、')}。确认已核对域名并继续通过吗？`)) return;
  try {
    await adminApi(`/messages/${item.id}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        reviewDigest: item.moderation?.reviewDigest || '',
        confirmExternalLink: externalHosts.length > 0
      })
    });
    showMessage('留言已通过');
    await loadPanel('messages');
  } catch (error) {
    showMessage(error.message || '留言审核失败', 'error');
  }
}

async function deleteMessage(id) {
  if (!confirm('确定删除这条留言吗？')) return;
  try {
    await adminApi(`/messages/${id}`, { method: 'DELETE' });
    terminal.messages = terminal.messages.filter((item) => item.id !== id && item.parent_id !== id);
    showMessage('留言已删除');
    await loadPanel('messages');
  } catch (error) {
    showMessage(error.message || '留言删除失败', 'error');
  }
}

async function deleteUser(id) {
  if (!confirm('确定删除这个用户吗？')) return;
  await adminApi(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  showMessage('用户已删除');
  await loadPanel('users');
}

async function changeUserRole(user) {
  const role = terminal.roleDrafts[user.id] || 'user';
  if (terminal.userRoleSaving[user.id] || role === user.role) return;
  terminal.userRoleSaving[user.id] = true;
  try {
    const result = await adminApi(`/users/${encodeURIComponent(user.id)}/role`, {
      method: 'POST',
      body: JSON.stringify({ role })
    });
    user.role = result?.role || role;
    terminal.roleDrafts[user.id] = user.role;
    showMessage(`用户 ${user.username} 的角色已更新为 ${user.role}`);
  } catch (error) {
    showMessage(error.message || '用户角色保存失败', 'error');
  } finally {
    terminal.userRoleSaving[user.id] = false;
  }
}

async function changeUserNickname(user) {
  if (!canManageAccounts.value || terminal.userNicknameSaving[user.id]) return;
  const nickname = String(terminal.nicknameDrafts[user.id] || '').trim();
  if (!nickname) {
    showMessage('请输入昵称', 'error');
    return;
  }
  if ([...nickname].length > 32) {
    showMessage('昵称不能超过 32 个字符', 'error');
    return;
  }
  if (nickname === (user.nickname || user.username)) return;
  const previousNickname = user.nickname || user.username;
  terminal.userNicknameSaving[user.id] = true;
  terminal.message = '';
  try {
    const result = await adminApi(`/users/${encodeURIComponent(user.id)}/nickname`, {
      method: 'POST',
      body: JSON.stringify({ nickname })
    });
    user.nickname = result?.nickname || nickname;
    terminal.nicknameDrafts[user.id] = user.nickname;
    showMessage(`用户 ${previousNickname} 的昵称已更新为 ${user.nickname}`);
  } catch (error) {
    showMessage(error.message || '用户昵称保存失败，请重试', 'error');
  } finally {
    terminal.userNicknameSaving[user.id] = false;
  }
}

async function resetUserPassword(user) {
  const password = terminal.passwordDrafts[user.id] || '';
  if (password.length < 8) {
    showMessage('用户新密码至少 8 位', 'error');
    return;
  }
  if (!confirm(`确定重置 ${user.username} 的登录密码吗？`)) return;
  await adminApi(`/users/${encodeURIComponent(user.id)}/password`, {
    method: 'POST',
    body: JSON.stringify({ password })
  });
  terminal.passwordDrafts[user.id] = '';
  showMessage(`用户 ${user.username} 的密码已重置`);
}

async function saveAdminPassword() {
  if (terminal.adminPassword.newPassword !== terminal.adminPassword.confirmPassword) {
    showMessage('两次输入的新密码不一致', 'error');
    return;
  }
  await adminApi('/password', {
    method: 'POST',
    body: JSON.stringify({
      currentPassword: terminal.adminPassword.currentPassword,
      newPassword: terminal.adminPassword.newPassword
    })
  });
  terminal.adminPassword.currentPassword = '';
  terminal.adminPassword.newPassword = '';
  terminal.adminPassword.confirmPassword = '';
  showMessage('管理员密码已更新，请妥善保存新密码');
}

async function createLink() {
  terminal.linkCreating = true;
  try {
    await adminApi('/links', {
      method: 'POST',
      body: JSON.stringify(terminal.newLink)
    });
    terminal.newLink = { name: '', url: '', description: '', avatar_url: '', backlink_url: '' };
    terminal.linkReviewFilter = 'active';
    showMessage('友链已添加并公开');
    await loadPanel('links');
  } catch (error) {
    showMessage(error.message || '友链添加失败', 'error');
  } finally {
    terminal.linkCreating = false;
  }
}

async function refreshLinkAvatar(id) {
  if (terminal.linkAvatarLoading[id]) return;
  terminal.linkAvatarLoading[id] = true;
  try {
    await adminApi(`/links/${id}/avatar`, { method: 'POST', body: '{}' });
    showMessage('站点头像已自动更新');
    await loadPanel('links');
  } catch (error) {
    showMessage(error.message || '站点头像获取失败', 'error');
  } finally {
    terminal.linkAvatarLoading[id] = false;
  }
}

function linkMonitorLabel(item) {
  const labels = {
    online: '在线',
    slow: '较慢',
    restricted: '受限',
    offline: '离线',
    unchecked: '未检测'
  };
  const status = labels[item.monitor_status] ? item.monitor_status : 'unchecked';
  const latency = Number(item.response_time_ms) || 0;
  return `${uiText(labels[status])}${latency && status !== 'offline' ? ` · ${latency}ms` : ''}`;
}

async function checkLink(id) {
  if (terminal.linkCheckLoading[id]) return;
  terminal.linkCheckLoading[id] = true;
  try {
    await adminApi(`/links/${id}/check`, { method: 'POST', body: '{}' });
    showMessage('可达性与回链检测完成');
    await loadPanel('links');
  } catch (error) {
    showMessage(error.message || '友链检测失败', 'error');
  } finally {
    delete terminal.linkCheckLoading[id];
  }
}

async function updateLinkStatus(id, status) {
  if (terminal.linkStatusSaving[id]) return;
  terminal.linkStatusSaving[id] = true;
  try {
    await adminApi(`/links/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status })
    });
    await loadPanel('links');
    showMessage(status === 'active' ? '友链申请已通过' : '友链已移出公开目录');
  } catch (error) {
    showMessage(error.message || '友链审核失败', 'error');
  } finally {
    delete terminal.linkStatusSaving[id];
  }
}

async function deleteLink(id) {
  if (!confirm('确定删除这条友链申请记录吗？')) return;
  await adminApi(`/links/${id}`, { method: 'DELETE' });
  showMessage('友链已删除');
  await loadPanel('links');
}

// Save only the edition key. Other settings forms must never replay a stale switch.
async function toggleNewYear() {
  if (terminal.newYearSaving || terminal.newYearEnabled === null) return;
  const enabled = !terminal.newYearEnabled;
  terminal.newYearSaving = true;
  try {
    await adminApi('/settings', { method: 'POST', body: JSON.stringify({ newYear2027Enabled: enabled }) });
    terminal.newYearEnabled = enabled;
    applyNewYearSetting(enabled);
    showMessage(uiText(enabled ? '元旦特别版已上线' : '元旦特别版已下架'));
  } catch (error) { showMessage(error.message, 'error'); }
  finally { terminal.newYearSaving = false; }
}

async function saveSettings() {
  try {
    const settings = canManageAccounts.value
      ? terminalSettingsPayload(terminal.settings, terminal.ossCredentialsEditing)
      : Object.fromEntries(SITE_SETTING_KEYS.map((key) => [key, terminal.settings[key]]));
    await adminApi('/settings', { method: 'POST', body: JSON.stringify(settings) });
    if (terminal.ossCredentialsEditing) terminal.ossCredentialsConfigured = true;
    terminal.ossCredentialsEditing = false;
    terminal.settings.ossAccessKeySecret = '';
    showMessage('配置已保存');
  } catch (error) { showMessage(error.message, 'error'); }
}

async function saveNotificationSettings() {
  if (terminal.notificationSaving) return;
  terminal.notificationSaving = true;
  try {
    terminal.moderationPreference = await adminApi('/notification-preferences', {
      method: 'POST',
      body: JSON.stringify({ emailNotifyModeration: terminal.moderationPreference.emailNotifyModeration })
    });
    if (canManageAccounts.value) await adminApi('/settings', {
      method: 'POST',
      body: JSON.stringify({
        emailNotifyReplies: terminal.settings.emailNotifyReplies,
        emailNotifyLikes: terminal.settings.emailNotifyLikes,
        emailNotifyUnusualLogin: terminal.settings.emailNotifyUnusualLogin
      })
    });
    showMessage('通知设置已保存');
  } catch (error) {
    showMessage(error.message || '邮件通知设置保存失败', 'error');
  } finally {
    terminal.notificationSaving = false;
  }
}

async function testOssSettings() {
  terminal.ossTest.loading = true;
  terminal.ossTest.message = '';
  terminal.ossTest.type = '';
  terminal.ossTest.detail = '';
  try {
    const result = await adminApi('/settings/oss-test', {
      method: 'POST',
      body: JSON.stringify(terminalSettingsPayload(terminal.settings, terminal.ossCredentialsEditing))
    });
    terminal.ossTest.type = result?.usable ? 'success' : 'error';
    terminal.ossTest.message = result?.usable ? '测试通过：对象存储配置可用' : '测试完成：请查看对象存储检查结果';
    terminal.ossTest.detail = Array.isArray(result?.checks) && result.checks.length
      ? result.checks.map((item) => {
        const marker = item.status === 'passed' ? '通过' : (item.status === 'skipped' ? '跳过' : '异常');
        const extra = [
          item.status ? `状态：${marker}` : '',
          item.status ? item.message : '',
          item.status && item.status !== 'skipped' && item.elapsedMs ? `耗时：${item.elapsedMs}ms` : ''
        ].filter(Boolean).join('，');
        return `${item.name}：${extra}`;
      }).join('；')
      : [
        result?.publicBaseUrl ? `地址：${result.publicBaseUrl}` : '',
        result?.status ? `HTTP：${result.status} ${result.statusText || ''}` : '',
        result?.elapsedMs ? `耗时：${result.elapsedMs}ms` : '',
        result?.error ? `错误：${result.error}` : ''
      ].filter(Boolean).join(' / ');
    showMessage(terminal.ossTest.message, result?.usable ? 'success' : 'error');
  } catch (error) {
    terminal.ossTest.type = 'error';
    terminal.ossTest.message = '测试失败：无法完成对象存储检测';
    terminal.ossTest.detail = error.message || '';
    showMessage(terminal.ossTest.message, 'error');
  } finally {
    terminal.ossTest.loading = false;
  }
}

function resetOssImport() {
  terminal.ossImport.objectKey = '';
  terminal.ossImport.title = '';
  terminal.ossImport.assetType = 'auto';
  terminal.ossImport.mimeType = '';
  terminal.ossImport.size = '';
  terminal.ossImport.visibility = 'public';
  terminal.ossImport.description = '';
}

async function registerOssAsset() {
  terminal.ossImport.message = '';
  terminal.ossImport.type = '';
  const objectKey = terminal.ossImport.objectKey.trim();
  if (!objectKey) {
    terminal.ossImport.message = '请填写 OSS Object Key';
    terminal.ossImport.type = 'error';
    return;
  }
  terminal.ossImport.loading = true;
  try {
    const response = await apiFetch('/api/assets/oss-register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include',
      body: JSON.stringify({
        objectKey,
        title: terminal.ossImport.title.trim(),
        assetType: terminal.ossImport.assetType,
        mimeType: terminal.ossImport.mimeType.trim(),
        size: terminal.ossImport.size,
        visibility: terminal.ossImport.visibility,
        description: terminal.ossImport.description.trim()
      })
    });
    const result = await parseJsonResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || 'OSS 资源登记失败');
    terminal.ossImport.message = 'OSS 资源已登记，只保存索引，不同步到本地';
    terminal.ossImport.type = 'success';
    resetOssImport();
  } catch (error) {
    terminal.ossImport.message = error.message || 'OSS 资源登记失败';
    terminal.ossImport.type = 'error';
  } finally {
    terminal.ossImport.loading = false;
  }
}

async function scanOssAssets() {
  terminal.ossImport.scanMessage = '';
  terminal.ossImport.scanType = '';
  terminal.ossImport.scanning = true;
  try {
    const response = await apiFetch('/api/assets/oss-scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'include',
      body: JSON.stringify({
        prefix: terminal.ossImport.scanPrefix.trim(),
        maxKeys: terminal.ossImport.scanLimit || 100,
        visibility: terminal.ossImport.visibility,
        assetType: terminal.ossImport.assetType
      })
    });
    const result = await parseJsonResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || 'OSS 扫描失败');
    terminal.ossImport.scanType = 'success';
    terminal.ossImport.scanMessage = `扫描 ${result.data.scannedCount || 0} 个，登记 ${result.data.importedCount || 0} 个，跳过 ${result.data.skippedCount || 0} 个`;
  } catch (error) {
    terminal.ossImport.scanType = 'error';
    terminal.ossImport.scanMessage = error.message || 'OSS 扫描失败';
  } finally {
    terminal.ossImport.scanning = false;
  }
}

function updateClock() {
  terminal.clock = formatDateTime(new Date(), 'zh-CN');
}

onMounted(() => {
  updateClock();
  clockTimer = window.setInterval(updateClock, 1000);
  verifySession();
});

// Dashboard shortcuts can select a tab outside the horizontal navigation viewport.
function panTable(event) {
  // Safari on touch devices does not consistently pan focused regions with
  // the arrow keys. Leave keystrokes inside table fields and menus untouched.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const box = event.currentTarget;
  if (box.scrollWidth <= box.clientWidth) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  const step = Math.max(48, Math.round(box.clientWidth / 4));
  box.scrollLeft += event.key === 'ArrowLeft' ? -step : step;
}

const panelNav = ref(null);
function revealActivePanel() {
  const nav = panelNav.value;
  if (!nav) return;
  const active = nav.querySelector('[aria-current="page"]');
  if (!active) return;
  const bounds = nav.getBoundingClientRect();
  const item = active.getBoundingClientRect();
  if (nav.scrollWidth > nav.clientWidth && (item.left < bounds.left || item.right > bounds.right)) {
    nav.scrollLeft += (item.left + item.right - bounds.left - bounds.right) / 2;
  }
  if (nav.scrollHeight > nav.clientHeight && (item.top < bounds.top || item.bottom > bounds.bottom)) {
    nav.scrollTop += (item.top + item.bottom - bounds.top - bounds.bottom) / 2;
  }
}
watch(() => terminal.activePanel, revealActivePanel, { flush: 'post' });
useResizeObserver(panelNav, revealActivePanel);

watch(() => terminal.userSearch, () => {
  terminal.userPage = 1;
  scheduleUserLoad(250);
});

watch(() => terminal.userPageSize, () => {
  terminal.userPage = 1;
  scheduleUserLoad();
});

watch(() => terminal.userPage, () => {
  if (!userSearchTimer && userQuery() !== loadedUserQuery) scheduleUserLoad();
});

watch([() => terminal.articleSearch, () => terminal.articleStatusFilter], () => {
  terminal.articlePage = 1;
});

watch(articleTotalPages, (total) => {
  if (terminal.articlePage > total) terminal.articlePage = total;
});

watch([
  () => terminal.messageSearch,
  () => terminal.messageStatusFilter,
  () => terminal.messageSourceFilter
], () => {
  terminal.messagePage = 1;
});

watch(messageTotalPages, (total) => {
  if (terminal.messagePage > total) terminal.messagePage = total;
});

watch(() => terminal.linkReviewFilter, () => {
  terminal.linkPage = 1;
});

watch(linkTotalPages, (total) => {
  if (terminal.linkPage > total) terminal.linkPage = total;
});

onUnmounted(() => {
  sessionController.abort();
  window.clearInterval(clockTimer);
  window.clearTimeout(userSearchTimer);
  panelLoadSequence += 1;
  panelController?.abort();
});
</script>

<template>
  <main data-ui-layout="workspace" class="page terminal-page console-page" :aria-busy="terminal.sessionChecking || terminal.loading">
    <section v-if="terminal.sessionChecking" class="terminal-auth" aria-busy="true">
      <div class="ts-loader-region">
        <StatusLoader label="正在验证管理会话" />
      </div>
    </section>

    <section v-else-if="terminal.sessionError" class="terminal-auth">
      <div class="terminal-card ui-stack">
        <h1 class="ui-page-title">数据终端</h1>
        <p role="alert">暂时无法验证登录状态，请重试。</p>
        <TsButton variant="primary" @click="verifySession">重试</TsButton>
      </div>
    </section>

    <section v-else-if="!authed" class="terminal-auth">
      <form class="terminal-card terminal-login-card" :aria-busy="terminal.loading" @submit.prevent="login">
        <div class="terminal-login-mark" aria-hidden="true"><TsIcon name="shield" :size="24" /></div>
        <div class="terminal-login-heading">
          <h1 class="ui-page-title">数据终端</h1>
          <p>管理员安全工作区</p>
        </div>
        <div v-if="terminal.loginMessage" class="form-message error" role="alert">{{ terminal.loginMessage }}</div>
        <label>管理员账号<input name="terminal-login-username" v-model="terminal.login.username" autocomplete="username" required></label>
        <label>密码<input name="terminal-login-password" v-model="terminal.login.password" type="password" autocomplete="current-password" required></label>
        <TwoFactorField v-if="terminal.needsFactor" v-model="terminal.login.twoFactorCode" />
        <TsButton variant="primary" class="primary-btn" type="submit" :disabled="terminal.loading" :aria-busy="terminal.loading">{{ terminal.loading ? '连接中...' : '连接终端' }}</TsButton>
        <StatusLoader v-if="terminal.loading" label="正在连接终端" compact />
      </form>
    </section>

    <section v-else class="terminal-shell">
      <div class="terminal-layout" :class="{ 'terminal-layout-analytics': terminal.activePanel === 'analytics' }">
        <aside ref="panelNav" class="terminal-sidebar">
          <div class="terminal-sidebar-head">
            <TsIcon name="dashboard" :size="20" /><strong>数据终端</strong>
          </div>
          <div v-for="group in groupedPanels" :key="group.group" class="terminal-nav-group">
            <span class="terminal-nav-group-label">{{ uiText(group.group) }}</span>
            <button data-ui-part="navigation"
              v-for="panel in group.items"
              :key="panel.id"
              class="terminal-nav-btn"
              :class="{ active: terminal.activePanel === panel.id }"
              type="button"
              :title="panel.desc"
              :aria-current="terminal.activePanel === panel.id ? 'page' : undefined"
              @click="loadPanel(panel.id)"
            >
              <span class="terminal-nav-icon"><TsIcon :name="panel.icon" :size="17" /></span>
              <span class="terminal-nav-copy">
                <strong>{{ panel.label }}</strong>
              </span>
              <span v-if="panel.id === 'messages' && pendingMessageCount" class="terminal-nav-badge">{{ pendingMessageCount }}</span>
              <span v-else-if="panel.id === 'links' && linkReviewCounts.pending" class="terminal-nav-badge">{{ linkReviewCounts.pending }}</span>
            </button>
          </div>
          <div class="terminal-sidebar-foot">
            <span>当前会话</span>
            <strong>{{ terminal.loading ? '同步中' : '已连接' }}</strong>
          </div>
        </aside>

        <section class="terminal-panel" :aria-busy="terminal.loading">
          <div class="terminal-context-bar">
            <div>
              <h1 class="ui-page-title">{{ activePanelMeta.label }}</h1>
              <p v-if="terminal.activePanel !== 'dashboard'">{{ activePanelMeta.desc }}</p>
            </div>
            <div class="terminal-context-actions">
              <select v-if="terminal.activePanel === 'dashboard'" v-model.number="period" class="console-period" :aria-label="$ui('统计时段')">
                <option :value="7">近 7 天</option>
                <option :value="28">近 28 天</option>
              </select>
              <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="terminal.loading" :aria-busy="terminal.loading" @click="loadPanel(terminal.activePanel)">
                <TsIcon :name="terminal.loading ? 'loader' : 'refresh'" :class="{ 'ts-status-loader-icon': terminal.loading }" :size="16" />
                {{ terminal.loading ? '同步中' : '刷新' }}
              </TsButton>
              <TsButton variant="primary" v-if="terminal.activePanel === 'articles'" class="primary-btn" type="button" @click="$emit('go', '/editor')"><TsIcon name="plus" :size="16" />新建文章</TsButton>
              <TsButton variant="primary" v-if="terminal.activePanel === 'settings'" class="primary-btn" type="button" @click="saveSettings"><TsIcon name="bookmark" :size="16" />保存配置</TsButton>
              <TsButton variant="primary" v-if="terminal.activePanel === 'notifications'" class="primary-btn" type="button" :disabled="terminal.notificationSaving" @click="saveNotificationSettings"><TsIcon name="bookmark" :size="16" />{{ terminal.notificationSaving ? '保存中' : '保存通知设置' }}</TsButton>
            </div>
          </div>
          <OfficialServicesManager v-if="terminal.activePanel === 'official-services' && canManageAccounts" :request="adminApi" :revision="terminal.servicesRevision" />
          <PaymentManager v-if="terminal.activePanel === 'payments' && canManageAccounts" :key="terminal.paymentsRevision" />
          <p v-if="terminal.activePanel === 'mail' && canManageAccounts"><RouterLink to="/admin/play-testing">Google Play 测试申请 · 查看名单与导出</RouterLink> · <RouterLink to="/apply">报名页 /apply（可用于邮件按钮）</RouterLink></p>
          <MailCampaignManager v-if="terminal.activePanel === 'mail' && canManageAccounts" :request="adminApi" :revision="terminal.mailRevision" />
          <MailCampaignManager v-if="terminal.activePanel === 'site-messages' && canManageAccounts" inbox :request="adminApi" :revision="terminal.mailRevision" :recipient="terminal.messageRecipient" />
          <div v-if="terminal.message" class="form-message terminal-alert" :class="terminal.messageType" role="status">
            <TsIcon :name="terminal.messageType === 'error' ? 'shield' : 'userCheck'" :size="17" />
            <span>{{ terminal.message }}</span>
          </div>
          <LoadingSkeleton v-if="terminal.loading && (terminal.activePanel !== 'users' || !terminal.usersLoaded)" variant="list" :count="6" label="正在同步后台数据" />
          <div v-else-if="terminal.loadError && (terminal.activePanel !== 'users' || !terminal.usersLoaded)" class="terminal-empty error" role="alert">{{ terminal.loadError }}</div>

          <TerminalOverview v-if="!terminal.loading && !terminal.loadError && terminal.activePanel === 'dashboard'"
            :stats="terminal.stats" :period="period" :super-admin="canManageAccounts" @open="loadPanel" />
          <ContentAnalysisOverview v-if="authed && !terminal.loading && !terminal.loadError && terminal.activePanel === 'dashboard'"
            :request="adminApi" />

          <div v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'articles'">
            <ArticleCategoryManager v-if="authed && terminal.activePanel === 'articles'" :management-base="terminal.siteSession ? '/api/moderation' : '/api/admin'" @changed="refreshCategoryArticles" />
            <div class="terminal-summary-row">
              <span>已发布 {{ publishedArticleCount }}</span>
              <span>草稿 {{ terminal.articles.length - publishedArticleCount }}</span>
              <span>置顶 {{ pinnedArticleCount }}</span>
              <span>总阅读 {{ terminal.articles.reduce((sum, item) => sum + Number(item.view_count || 0), 0) }}</span>
            </div>
            <div class="terminal-toolbar terminal-filter-toolbar">
              <form id="terminal-articles-search-form" class="terminal-search-field" role="search" autocomplete="off" @submit.prevent>
                <TsIcon name="search" :size="16" aria-hidden="true" />
                <input autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="terminal-page-terminal-articlesearch-query" v-model="terminal.articleSearch" type="search" autocomplete="off" placeholder="搜索标题、分类或 ID">
              </form>
              <ToggleGroupRoot class="terminal-segmented" aria-label="文章状态" type="single" :model-value="terminal.articleStatusFilter"
                @update:model-value="value => { if (value !== undefined) terminal.articleStatusFilter = value }">
                <ToggleGroupItem data-ui="choice" value="all" :class="{ active: terminal.articleStatusFilter === 'all' }">全部</ToggleGroupItem>
                <ToggleGroupItem data-ui="choice" value="published" :class="{ active: terminal.articleStatusFilter === 'published' }">已发布</ToggleGroupItem>
                <ToggleGroupItem data-ui="choice" value="draft" :class="{ active: terminal.articleStatusFilter === 'draft' }">草稿</ToggleGroupItem>
              </ToggleGroupRoot>
              <span class="terminal-toolbar-count">{{ filteredArticles.length }} 篇</span>
            </div>
            <div class="terminal-table-wrap terminal-article-table" tabindex="0" role="region" @keydown.self="panTable" aria-label="文章列表，可横向滚动"><table><thead><tr><th>ID</th><th>标题</th><th>分类</th><th>阅读</th><th>状态</th><th>置顶</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
              <tr v-for="item in pagedArticles" :key="item.id">
                <td>{{ item.id }}</td><td><a href="#" @click.prevent="$emit('go', articlePath(item))">{{ item.title }}</a></td><td>{{ item.category || '未分类' }}</td><td>{{ item.view_count || 0 }}</td>
                <td><span class="terminal-badge" :class="item.status === 'published' ? 'ok' : 'warn'">{{ item.status === 'published' ? '已发布' : '草稿' }}</span></td>
                <td><span class="terminal-badge" :class="item.pinned_at ? 'hot' : ''">{{ item.pinned_at ? '已置顶' : '普通' }}</span></td>
                <td>{{ formatDate(item.updated_at || item.created_at) }}</td>
                <td><div class="terminal-actions ui-actions"><TsButton variant="secondary" class="ghost-btn" type="button" @click="$emit('go', `/editor?id=${item.id}`)">编辑</TsButton><TsButton variant="secondary" class="ghost-btn" type="button" @click="toggleArticle(item.id)">切换</TsButton><TsButton variant="secondary" class="ghost-btn" type="button" @click="toggleArticlePin(item)">{{ item.pinned_at ? '取消置顶' : '置顶' }}</TsButton><TsButton variant="danger" class="danger-btn" type="button" @click="deleteArticle(item.id)">删除</TsButton></div></td>
              </tr>
              <tr v-if="!pagedArticles.length"><td colspan="8"><div class="terminal-empty">没有符合条件的文章</div></td></tr>
            </tbody></table></div>
            <TerminalPagination
              :current="articleCurrentPage"
              :total-pages="articleTotalPages"
              :total-items="filteredArticles.length"
              :page-size="terminal.articlePageSize"
              item-label="篇文章"
              aria-label="文章分页"
              @change="terminal.articlePage = $event"
            />
          </div>

          <div v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'messages'">
            <div class="terminal-summary-row">
              <span>待审核 {{ pendingMessageCount }}</span>
              <span>已通过 {{ terminal.messages.length - pendingMessageCount }}</span>
              <span>留言墙 {{ plazaMessageCount }}</span>
              <span>文章评论 {{ articleMessageCount }}</span>
              <span>总留言 {{ terminal.messages.length }}</span>
            </div>
            <div class="terminal-toolbar terminal-filter-toolbar terminal-message-toolbar">
              <form id="terminal-messages-search-form" class="terminal-search-field" role="search" autocomplete="off" @submit.prevent>
                <TsIcon name="search" :size="16" aria-hidden="true" />
                <input autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="terminal-page-terminal-messagesearch-query" v-model="terminal.messageSearch" type="search" autocomplete="off" placeholder="搜索作者、内容或文章">
              </form>
              <ToggleGroupRoot class="terminal-segmented" aria-label="留言状态" type="single" :model-value="terminal.messageStatusFilter"
                @update:model-value="value => { if (value !== undefined) terminal.messageStatusFilter = value }">
                <ToggleGroupItem data-ui="choice" value="all" :class="{ active: terminal.messageStatusFilter === 'all' }">全部状态</ToggleGroupItem>
                <ToggleGroupItem data-ui="choice" value="pending" :class="{ active: terminal.messageStatusFilter === 'pending' }">待审核</ToggleGroupItem>
                <ToggleGroupItem data-ui="choice" value="approved" :class="{ active: terminal.messageStatusFilter === 'approved' }">已通过</ToggleGroupItem>
              </ToggleGroupRoot>
              <select v-model="terminal.messageSourceFilter" aria-label="留言来源">
                <option value="all">全部来源</option>
                <option value="plaza">留言墙</option>
                <option value="articles">文章评论</option>
              </select>
              <span class="terminal-toolbar-count">{{ filteredMessages.length }} 条</span>
            </div>
            <div class="terminal-table-wrap terminal-message-table" tabindex="0" role="region" @keydown.self="panTable" aria-label="留言列表，可横向滚动"><table><thead><tr><th>作者</th><th>来源</th><th>内容</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody>
              <tr v-for="item in pagedMessages" :key="item.id">
                <td>{{ item.nickname || item.username || item.author }}</td>
                <td>
                  <span class="terminal-badge" :class="item.article_id ? 'hot' : 'ok'">{{ messageSourceLabel(item) }}</span>
                  <a v-if="item.article_id" class="terminal-source-link" href="#" @click.prevent="$emit('go', messageArticlePath(item))">{{ item.article_title || `文章 #${item.article_id}` }}</a>
                  <small v-else>月读广场留言墙</small>
                </td>
                <td>
                  <div class="terminal-message-content">{{ item.content }}</div>
                  <div v-if="item.moderation?.blocked" class="terminal-message-risk" role="alert">
                    <TsIcon name="shield" :size="15" />
                    <span>禁止内容 {{ item.moderation.code }}</span>
                  </div>
                  <div v-if="messageRiskHosts(item).length" class="terminal-message-risk" role="alert">
                    <TsIcon name="shield" :size="15" />
                    <span>外链风险</span>
                    <code v-for="host in messageRiskHosts(item)" :key="host">{{ host }}</code>
                  </div>
                  <div v-if="item.moderation?.matchedKeywords?.length" class="terminal-message-keywords">
                    <span>命中关键词</span>
                    <code v-for="keyword in item.moderation.matchedKeywords" :key="keyword">{{ keyword }}</code>
                  </div>
                </td>
                <td><span class="terminal-badge" :class="item.status === 'approved' ? 'ok' : 'warn'">{{ item.status === 'approved' ? '已通过' : '待审核' }}</span></td>
                <td>{{ formatDate(item.created_at) }}</td>
                <td>
                  <div class="terminal-actions terminal-message-actions ui-actions">
                    <TsButton variant="primary" v-if="item.status !== 'approved' && !item.moderation?.blocked" class="primary-btn compact" type="button" title="通过留言" :aria-label="`通过留言 ${item.id}`" @click="approveMessage(item)">
                      <TsIcon name="userCheck" :size="16" />
                      <span>通过</span>
                    </TsButton>
                    <TsButton variant="danger" class="danger-btn compact" type="button" title="删除留言" :aria-label="`删除留言 ${item.id}`" @click="deleteMessage(item.id)">
                      <TsIcon name="trash" :size="16" />
                      <span>删除</span>
                    </TsButton>
                  </div>
                </td>
              </tr>
              <tr v-if="!pagedMessages.length"><td colspan="6"><div class="terminal-empty">没有符合条件的留言</div></td></tr>
            </tbody></table></div>
            <TerminalPagination
              :current="messageCurrentPage"
              :total-pages="messageTotalPages"
              :total-items="filteredMessages.length"
              :page-size="terminal.messagePageSize"
              item-label="条留言"
              aria-label="留言分页"
              @change="terminal.messagePage = $event"
            />
          </div>

          <div v-show="terminal.activePanel === 'users' && (terminal.usersLoaded || (!terminal.loading && !terminal.loadError))">
            <div class="terminal-toolbar terminal-users-toolbar">
              <form id="terminal-users-search-form" class="terminal-search-field" role="search" autocomplete="off" @submit.prevent>
                <TsIcon name="search" :size="16" aria-hidden="true" />
                <input
                  v-model="terminal.userSearch"
                  type="search"
                  name="terminal-filter-q"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  data-form-type="other"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  placeholder="搜索用户名、邮箱、角色或 ID"
                >
              </form>
              <label class="terminal-page-size">
                <span>每页</span>
                <select v-model.number="terminal.userPageSize">
                  <option v-for="size in TERMINAL_USER_PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
                </select>
              </label>
              <span class="terminal-toolbar-note">仅 super_admin 可修改角色或重置密码</span>
              <span class="terminal-toolbar-count">{{ userPageStart }}-{{ userPageEnd }} / {{ terminal.userTotal }}</span>
            </div>
            <LoadingSkeleton v-if="terminal.loading && terminal.usersLoaded" variant="list" :count="terminal.userPageSize" label="正在读取用户" />
            <div v-else-if="terminal.loadError && terminal.usersLoaded" class="terminal-empty error" role="alert">{{ terminal.loadError }}</div>
            <div v-else-if="!terminal.users.length" class="terminal-empty">没有匹配的用户，试试更换搜索条件。</div>
            <div v-else class="terminal-table-wrap" tabindex="0" role="region" @keydown.self="panTable" aria-label="用户列表，可横向滚动"><table><thead><tr><th>ID</th><th>用户</th><th>邮箱</th><th>角色</th><th>注册时间</th><th>权限</th><th>密码</th><th>操作</th></tr></thead><tbody>
              <tr v-for="item in pagedUsers" :key="item.id">
                <td>{{ String(item.id).slice(0, 8) }}</td>
                <td>
                  <strong>{{ item.nickname || item.username }}</strong>
                  <small>登录账号：{{ item.username }}</small>
                  <small>{{ item.bio || '未填写简介' }}</small>
                  <div v-if="canManageAccounts" class="terminal-inline-edit">
                    <input
                      v-model="terminal.nicknameDrafts[item.id]"
                      type="text"
                      name="terminal-display-name"
                      autocomplete="off"
                      data-form-type="other"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      placeholder="编辑昵称"
                      :aria-label="`编辑 ${item.nickname || item.username} 的昵称`"
                      :disabled="terminal.userNicknameSaving[item.id]"
                    >
                    <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="terminal.userNicknameSaving[item.id] || !String(terminal.nicknameDrafts[item.id] || '').trim() || String(terminal.nicknameDrafts[item.id] || '').trim() === (item.nickname || item.username)" :aria-busy="Boolean(terminal.userNicknameSaving[item.id])" @click="changeUserNickname(item)">{{ terminal.userNicknameSaving[item.id] ? '保存中' : '保存昵称' }}</TsButton>
                  </div>
                </td>
                <td>
                  <div>{{ item.email || '未绑定邮箱' }}</div>
                  <TsButton v-if="canManageAccounts && item.role !== 'banned'" variant="secondary" size="sm"
                    :aria-label="`给 ${item.username} 发站内信`" @click="composeForUser(item)"><TsIcon name="mail" :size="16" />发站内信</TsButton>
                </td>
                <td><span class="terminal-badge hot">{{ item.role || 'user' }}</span></td>
                <td>{{ formatDate(item.created_at) }}</td>
                <td>
                  <select v-model="terminal.roleDrafts[item.id]" :disabled="!canManageAccounts || item.username === 'admin'">
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                    <option value="banned">banned</option>
                  </select>
                  <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="!canManageAccounts || terminal.userRoleSaving[item.id] || terminal.roleDrafts[item.id] === item.role || item.username === 'admin'" :aria-busy="Boolean(terminal.userRoleSaving[item.id])" @click="changeUserRole(item)">{{ terminal.userRoleSaving[item.id] ? '保存中' : '保存' }}</TsButton>
                </td>
                <td>
                  <input
                    v-model="terminal.passwordDrafts[item.id]"
                    type="password"
                    name="terminal-reset-password"
                    autocomplete="new-password"
                    data-form-type="other"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    placeholder="新密码"
                  >
                  <TsButton variant="secondary" class="ghost-btn compact" type="button" :disabled="!canManageAccounts || !terminal.passwordDrafts[item.id]" @click="resetUserPassword(item)">重置</TsButton>
                </td>
                <td><TsButton variant="danger" class="danger-btn" type="button" :disabled="!canManageAccounts || item.role === 'admin' || item.username === 'admin'" @click="deleteUser(item.id)">删除</TsButton></td>
              </tr>
            </tbody></table></div>
            <TerminalPagination
              v-if="!terminal.loading && !terminal.loadError"
              :current="userCurrentPage"
              :total-pages="userTotalPages"
              :total-items="terminal.userTotal"
              :page-size="terminal.userPageSize"
              item-label="名用户"
              aria-label="用户分页"
              @change="setUserPage"
            />
          </div>

          <div v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'account'">
            <div class="terminal-account-grid">
              <article class="terminal-card terminal-account-card">
                <span class="terminal-account-icon"><TsIcon name="shield" :size="20" /></span>
                <small>当前管理员</small>
                <strong>{{ terminal.admin?.username }}</strong>
                <span class="terminal-badge ok">{{ terminal.admin?.role }}</span>
              </article>
              <form class="terminal-card terminal-password-card" autocomplete="on" @submit.prevent="saveAdminPassword">
                <input type="hidden" name="username" :value="terminal.admin?.username" autocomplete="username">
                <strong>修改管理员密码</strong>
                <label>当前密码<input name="terminal-adminpassword-currentpassword" v-model="terminal.adminPassword.currentPassword" type="password" autocomplete="current-password" required></label>
                <label>新密码<input name="terminal-adminpassword-newpassword" v-model="terminal.adminPassword.newPassword" type="password" autocomplete="new-password" required></label>
                <label>确认新密码<input name="terminal-adminpassword-confirmpassword" v-model="terminal.adminPassword.confirmPassword" type="password" autocomplete="new-password" required></label>
                <TsButton variant="primary" class="primary-btn" type="submit">更新密码</TsButton>
              </form>
            </div>
          </div>

          <div v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'links'">
            <div class="terminal-panel-head terminal-review-head">
              <div><h2>审核队列</h2><p>核对站点信息与回链后决定是否收录</p></div>
              <TsButton variant="secondary" class="ghost-btn" type="button" @click="$emit('go', '/friend-links')"><TsIcon name="external" :size="16" />查看公开页</TsButton>
            </div>
            <form class="terminal-link-create" :aria-busy="terminal.linkCreating" @submit.prevent="createLink">
              <div class="terminal-link-create-title">
                <span><TsIcon name="plus" :size="16" />手动添加</span>
                <small>提交后直接公开</small>
              </div>
              <div class="terminal-link-create-fields">
                <label>站点名称<input v-model.trim="terminal.newLink.name" type="text" minlength="2" maxlength="40" autocomplete="off" required></label>
                <label>站点链接<input name="terminal-newlink-url" v-model.trim="terminal.newLink.url" type="url" maxlength="2048" inputmode="url" placeholder="https://" autocomplete="url" required></label>
                <label>头像链接<input name="terminal-newlink-avatar-url" v-model.trim="terminal.newLink.avatar_url" type="url" maxlength="2048" inputmode="url" placeholder="留空自动获取" autocomplete="url"></label>
                <label>站点描述<input v-model.trim="terminal.newLink.description" type="text" minlength="6" maxlength="160" autocomplete="off" required></label>
                <label>友链页<input name="terminal-newlink-backlink-url" v-model.trim="terminal.newLink.backlink_url" type="url" maxlength="2048" inputmode="url" placeholder="用于自动检查回链" autocomplete="url"></label>
                <TsButton variant="primary" class="primary-btn" type="submit" :disabled="terminal.linkCreating">
                  <TsIcon :name="terminal.linkCreating ? 'loader' : 'plus'" :size="16" />
                  {{ terminal.linkCreating ? '添加中' : '添加友链' }}
                </TsButton>
              </div>
            </form>
            <ToggleGroupRoot class="terminal-review-filters" aria-label="友链审核状态" type="single" :model-value="terminal.linkReviewFilter"
              @update:model-value="value => { if (value !== undefined) terminal.linkReviewFilter = value }">
              <ToggleGroupItem data-ui="choice" value="pending" :class="{ active: terminal.linkReviewFilter === 'pending' }">待审核 <span>{{ linkReviewCounts.pending }}</span></ToggleGroupItem>
              <ToggleGroupItem data-ui="choice" value="active" :class="{ active: terminal.linkReviewFilter === 'active' }">已通过 <span>{{ linkReviewCounts.active }}</span></ToggleGroupItem>
              <ToggleGroupItem data-ui="choice" value="rejected" :class="{ active: terminal.linkReviewFilter === 'rejected' }">未通过 <span>{{ linkReviewCounts.rejected }}</span></ToggleGroupItem>
              <ToggleGroupItem data-ui="choice" value="all" :class="{ active: terminal.linkReviewFilter === 'all' }">全部 <span>{{ linkReviewCounts.all }}</span></ToggleGroupItem>
            </ToggleGroupRoot>
            <div class="terminal-table-wrap terminal-review-table" tabindex="0" role="region" @keydown.self="panTable" aria-label="友链列表，可横向滚动"><table><thead><tr><th>站点</th><th>申请人</th><th>简介</th><th>状态</th><th>时间</th><th>操作</th></tr></thead><tbody>
              <tr v-for="item in pagedReviewLinks" :key="item.id">
                <td><div class="terminal-link-site"><span class="terminal-link-avatar" aria-hidden="true"><span>{{ item.name?.slice(0, 1) || '?' }}</span><img v-if="item.avatar_url" :src="item.avatar_url" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="$event.currentTarget.hidden = true"></span><div><strong>{{ item.name }}</strong><a :href="item.url" :title="item.url" target="_blank" rel="noopener noreferrer">{{ item.url }}</a></div></div></td>
                <td>{{ item.applicant_nickname || item.applicant_username || '管理员' }}<br><small v-if="item.applicant_email">{{ item.applicant_email }}</small></td>
                <td>{{ item.description || '—' }}<br><a v-if="item.backlink_url" :href="item.backlink_url" target="_blank" rel="noopener noreferrer">检查回链</a><small v-if="item.note" class="terminal-review-note">{{ item.note }}</small></td>
                <td><span class="terminal-badge" :class="{ ok: item.status === 'active', warn: item.status === 'pending', hot: item.status === 'rejected' }">{{ item.status === 'pending' ? '待审核' : (item.status === 'active' ? '已通过' : '未通过') }}</span><small v-if="item.status === 'active'" class="terminal-link-monitor" :class="`is-${item.monitor_status || 'unchecked'}`">{{ linkMonitorLabel(item) }} · {{ item.has_backlink ? '有回链' : '无回链' }}</small></td>
                <td>{{ formatDate(item.updated_at || item.created_at) }}</td>
                <td><div class="terminal-row-actions"><TsButton variant="secondary" class="ghost-btn terminal-icon-action" type="button" :disabled="terminal.linkAvatarLoading[item.id] || terminal.linkStatusSaving[item.id]" title="自动获取头像" aria-label="自动获取头像" @click="refreshLinkAvatar(item.id)"><TsIcon :name="terminal.linkAvatarLoading[item.id] ? 'loader' : 'refresh'" :size="15" /></TsButton><TsButton variant="secondary" v-if="item.status === 'active'" class="ghost-btn terminal-icon-action" type="button" :disabled="terminal.linkCheckLoading[item.id] || terminal.linkStatusSaving[item.id]" title="立即检测可达性与回链" aria-label="立即检测可达性与回链" @click="checkLink(item.id)"><TsIcon :name="terminal.linkCheckLoading[item.id] ? 'loader' : 'eye'" :size="15" /></TsButton><TsButton variant="primary" v-if="item.status !== 'active'" class="primary-btn" type="button" :disabled="terminal.linkStatusSaving[item.id]" :aria-busy="Boolean(terminal.linkStatusSaving[item.id])" @click="updateLinkStatus(item.id, 'active')"><TsIcon v-if="terminal.linkStatusSaving[item.id]" name="loader" :size="15" />{{ terminal.linkStatusSaving[item.id] ? '处理中' : '通过' }}</TsButton><TsButton variant="secondary" v-if="item.status !== 'rejected'" class="ghost-btn" type="button" :disabled="terminal.linkStatusSaving[item.id]" @click="updateLinkStatus(item.id, 'rejected')">{{ item.status === 'active' ? '撤下' : '拒绝' }}</TsButton><TsButton variant="danger" class="danger-btn" type="button" :disabled="terminal.linkStatusSaving[item.id]" @click="deleteLink(item.id)">删除</TsButton></div></td>
              </tr>
              <tr v-if="!filteredReviewLinks.length"><td colspan="6"><div class="terminal-empty">当前筛选下没有友链申请</div></td></tr>
            </tbody></table></div>
            <TerminalPagination
              :current="linkCurrentPage"
              :total-pages="linkTotalPages"
              :total-items="filteredReviewLinks.length"
              :page-size="terminal.linkPageSize"
              item-label="条友链"
              aria-label="友链分页"
              @change="terminal.linkPage = $event"
            />
          </div>

          <div v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'analytics'">
            <GrowthReportPanel v-if="authed && terminal.activePanel === 'analytics'" :request="adminApi" :revision="terminal.analyticsRevision" />
            <details class="analytics-supplement"><summary>历史访问人天</summary>
            <div class="terminal-cards">
              <div class="terminal-card terminal-stat-card terminal-stat-static"><span class="terminal-stat-icon success"><TsIcon name="eye" :size="18" /></span><span class="terminal-stat-copy"><small>今日访问</small><strong>{{ terminal.analytics.todayViews || 0 }}</strong></span></div>
              <div class="terminal-card terminal-stat-card terminal-stat-static"><span class="terminal-stat-icon"><TsIcon name="calendar" :size="18" /></span><span class="terminal-stat-copy"><small>7 日访问人天</small><strong>{{ terminal.analytics.weekViews || 0 }}</strong></span></div>
              <div class="terminal-card terminal-stat-card terminal-stat-static"><span class="terminal-stat-icon purple"><TsIcon name="layers" :size="18" /></span><span class="terminal-stat-copy"><small>30 日访问人天</small><strong>{{ terminal.analytics.monthViews || 0 }}</strong></span></div>
              <div class="terminal-card terminal-stat-card terminal-stat-static"><span class="terminal-stat-icon warning"><TsIcon name="sparkles" :size="18" /></span><span class="terminal-stat-copy"><small>累计访问人天</small><strong>{{ terminal.analytics.totalViews || 0 }}</strong></span></div>
            </div>
            </details>
            <details class="analytics-supplement"><summary>官方服务用量</summary>
            <OfficialUsagePanel v-if="authed && terminal.activePanel === 'analytics'" :request="adminApi" :revision="terminal.analyticsRevision" />
            </details>
          </div>

          <form v-if="!terminal.loading && !terminal.loadError && terminal.activePanel === 'notifications'" class="terminal-settings terminal-notification-settings" :aria-busy="terminal.notificationSaving" @submit.prevent="saveNotificationSettings">
            <div class="terminal-settings-block">
              <div class="terminal-settings-title">
                <strong>我的审核提醒</strong>
                <span>仅影响当前管理员账号，其他管理员可以自行选择是否接收。</span>
              </div>
              <p class="terminal-mail-status" :class="terminal.mailConfigured ? 'ready' : 'missing'" role="status">
                <TsIcon :name="terminal.mailConfigured ? 'userCheck' : 'shield'" :size="16" />
                {{ terminal.mailConfigured ? '邮件通道已配置' : '邮件通道未配置，请联系超级管理员配置邮件服务；配置完成后才会发送提醒。' }}
              </p>
              <label class="terminal-notification-option">
                <span class="terminal-notification-icon" aria-hidden="true"><TsIcon name="message" :size="20" /></span>
                <span class="terminal-notification-copy"><strong>待审核留言邮件提醒</strong><small>留言、文章评论或回复进入人工审核时，向我的邮箱发送审核原因和处理入口。</small></span>
                <input v-model="terminal.moderationPreference.emailNotifyModeration" type="checkbox" aria-label="待审核留言邮件提醒" :disabled="!terminal.moderationPreference.canReceive && !terminal.moderationPreference.emailNotifyModeration">
              </label>
              <p class="terminal-setting-note">{{ terminal.moderationPreference.email ? `接收邮箱：${terminal.moderationPreference.email}` : '当前账号未绑定可接收邮件的真实邮箱，请先绑定邮箱。' }}</p>
              <p class="terminal-setting-note">邮件默认关闭；待审核内容始终通过站内信通知管理员。邮件保存后对新进入审核的内容生效，不补发历史积压。</p>
            </div>
            <div v-if="canManageAccounts" class="terminal-settings-block">
              <div class="terminal-settings-title">
                <strong>全站邮件通知</strong>
                <span>选择哪些站内事件同时发送邮件给相关用户。站内通知仍会正常保留。</span>
              </div>
              <p class="terminal-mail-status" :class="terminal.mailConfigured ? 'ready' : 'missing'" role="status">
                <TsIcon :name="terminal.mailConfigured ? 'userCheck' : 'shield'" :size="16" />
                {{ terminal.mailConfigured ? '邮件通道已配置' : '邮件通道未配置：请先在服务器设置 SMTP_USER 和 SMTP_PASS' }}
              </p>
              <div class="terminal-notification-options">
                <label class="terminal-notification-option">
                  <span class="terminal-notification-icon" aria-hidden="true"><TsIcon name="message" :size="20" /></span>
                  <span class="terminal-notification-copy"><strong>新评论与回复</strong><small>文章收到评论、留言或评论收到回复时，在内容公开后向作者发送邮件。</small></span>
                  <input v-model="terminal.settings.emailNotifyReplies" type="checkbox" aria-label="新评论与回复邮件通知">
                </label>
                <label class="terminal-notification-option">
                  <span class="terminal-notification-icon" aria-hidden="true"><TsIcon name="heart" :size="20" /></span>
                  <span class="terminal-notification-copy"><strong>新点赞</strong><small>文章、留言、评论或像素画收到新点赞时，向内容作者发送邮件。</small></span>
                  <input v-model="terminal.settings.emailNotifyLikes" type="checkbox" aria-label="新点赞邮件通知">
                </label>
                <label class="terminal-notification-option">
                  <span class="terminal-notification-icon" aria-hidden="true"><TsIcon name="shield" :size="20" /></span>
                  <span class="terminal-notification-copy"><strong>异地登录提醒</strong><small>识别到与上次成功登录不同的可靠地点时，向账户邮箱发送安全提醒。</small></span>
                  <input v-model="terminal.settings.emailNotifyUnusualLogin" type="checkbox" aria-label="异地登录邮件提醒">
                </label>
              </div>
              <p class="terminal-setting-note">邮件只会发送到用户已绑定的真实邮箱；异地判断依据 IP 定位，首次登录只建立基线。此处控制全站邮件范围，不会关闭站内信。</p>
            </div>
            <div class="terminal-notification-actions"><TsButton variant="primary" class="primary-btn" type="submit" :disabled="terminal.notificationSaving">{{ terminal.notificationSaving ? '保存中…' : '保存通知设置' }}</TsButton></div>
          </form>

          <form v-show="!terminal.loading && !terminal.loadError && terminal.activePanel === 'settings'" class="terminal-settings" autocomplete="off" :aria-busy="terminal.ossTest.loading || terminal.ossImport.loading || terminal.ossImport.scanning" @submit.prevent="saveSettings">
            <div v-if="terminal.newYearEnabled !== null" class="terminal-settings-block terminal-settings-grid">
              <div class="terminal-settings-title">
                <strong>{{ $ui('2027 元旦特别版') }}</strong>
                <span role="status">{{ $ui(terminal.newYearEnabled ? '已上线' : '已下架') }}</span>
              </div>
              <p class="terminal-setting-note">{{ $ui('全站皮肤与开场动画同步启停，立即保存。下架后恢复访客原有的季节主题。') }}</p>
              <TsButton :variant="terminal.newYearEnabled ? 'secondary' : 'primary'" :loading="terminal.newYearSaving" @click="toggleNewYear">
                {{ $ui(terminal.newYearEnabled ? '下架元旦特别版' : '上线元旦特别版') }}
              </TsButton>
            </div>
            <div class="terminal-settings-block terminal-settings-grid">
              <div class="terminal-settings-title">
                <strong>基础信息</strong>
                <span>站点标题、公告和轻量展示设置</span>
              </div>
              <label>站点标题<input v-model="terminal.settings.siteTitle"></label>
              <label class="terminal-wide-field">公告内容<textarea v-model="terminal.settings.siteAnnouncement" class="terminal-notice-input" rows="6" maxlength="20000" placeholder="支持基础 Markdown，例如：**最新公告** [前往主舞台](/stage)" aria-describedby="announcement-markdown-help"></textarea></label>
              <p id="announcement-markdown-help" class="terminal-setting-note">支持标题、加粗、斜体、列表、引用、代码和链接。站内快速跳转：<code>[前往主舞台](/stage)</code> 或 <code>[进入房间](/room)</code>。留空时首页继续显示首次访问弹窗内容。</p>
              <div v-if="terminal.settings.siteAnnouncement.trim()" class="terminal-wide-field terminal-notice-preview">
                <span class="terminal-setting-note">实时预览 · 预览中的链接不会跳转</span>
                <NoticeMarkdown :content="terminal.settings.siteAnnouncement" preview />
              </div>
            </div>
            <div class="terminal-settings-block terminal-settings-grid">
              <div class="terminal-settings-title">
                <strong>首次访问弹窗</strong>
                <span>用于提示访客进入站点时需要第一时间看到的信息</span>
              </div>
              <label class="terminal-check"><input v-model="terminal.settings.visitPopupEnabled" type="checkbox"> 启用访问弹窗</label>
              <label>弹窗标题<input v-model="terminal.settings.visitPopupTitle" placeholder="欢迎来到月读空间"></label>
              <label class="terminal-wide-field">弹窗内容<textarea v-model="terminal.settings.visitPopupContent" class="terminal-notice-input" rows="6" maxlength="20000" placeholder="输入访客进入网站时看到的内容，支持基础 Markdown 和站内链接" aria-describedby="popup-markdown-help"></textarea></label>
              <p id="popup-markdown-help" class="terminal-setting-note">支持与公告相同的 Markdown 格式；访客点击弹窗中的站内链接后会关闭弹窗并进入对应页面。</p>
              <div v-if="terminal.settings.visitPopupContent.trim()" class="terminal-wide-field terminal-notice-preview">
                <span class="terminal-setting-note">实时预览 · 预览中的链接不会跳转</span>
                <NoticeMarkdown :content="terminal.settings.visitPopupContent" preview />
              </div>
              <label>按钮文字<input v-model="terminal.settings.visitPopupButton" placeholder="我知道了"></label>
            </div>
            <div class="terminal-settings-block">
              <div class="terminal-settings-title">
                <strong>留言审核</strong>
                <span>关键词命中后进入人工审核，未命中自动通过</span>
              </div>
              <label>附加文字审核关键词<textarea v-model="terminal.settings.messageReviewKeywords" rows="5" placeholder="每行一个或用逗号分隔。附加规则始终叠加系统基础规则；留言命中后进入待审，其他公开文字需修改后再发布。"></textarea></label>
              <p class="terminal-setting-note">用于阅读广场、文章评论和回复。普通友好留言会自动公开；涉及安全、违法、广告等关键词的内容进入人工审核。</p>
            </div>
            <div class="terminal-settings-block terminal-settings-grid">
              <div class="terminal-settings-title">
                <strong>备案信息</strong>
                <span>ICP 与公安联网备案会同步展示在站点底部</span>
              </div>
              <label>ICP备案号<input v-model="terminal.settings.beianText" placeholder="苏ICP备2026030780号-1"></label>
              <label>ICP备案链接<input v-model="terminal.settings.beianUrl" placeholder="https://beian.miit.gov.cn/"></label>
              <label>公安联网备案号<input v-model="terminal.settings.mpsBeianText" placeholder="苏公网安备32058502011868号"></label>
              <label>公安联网备案链接<input v-model="terminal.settings.mpsBeianUrl" placeholder="https://beian.mps.gov.cn/#/query/webSearch?code=32058502011868"></label>
              <label>公安备案图标路径<input v-model="terminal.settings.mpsBeianIcon" placeholder="/assets/images/beian-mps.png"></label>
              <p class="terminal-setting-note">公安备案会显示在 ICP 备案号下方。图标文件建议放在服务器本地 /assets/images/beian-mps.png，并用 .gitignore 排除。</p>
            </div>
            <div v-if="canManageAccounts" class="terminal-settings-block terminal-oss-settings">
              <div class="terminal-settings-title">
                <strong>对象存储</strong>
                <span>上传策略、CDN 域名、连接测试和 OSS 大文件登记</span>
              </div>
              <label class="terminal-check"><input v-model="terminal.settings.ossEnabled" type="checkbox"> 自动优先使用对象存储上传</label>
              <label>服务商
                <select v-model="terminal.settings.ossProvider">
                  <option value="aliyun">阿里云 OSS</option>
                  <option value="tencent">腾讯云 COS</option>
                  <option value="qiniu">七牛云 Kodo</option>
                  <option value="aws-s3">AWS S3 / 兼容 S3</option>
                  <option value="cloudflare-r2">Cloudflare R2</option>
                  <option value="custom">自定义</option>
                </select>
              </label>
              <label>公开访问域名 / CDN 域名<input v-model="terminal.settings.ossPublicBaseUrl" placeholder="https://static.example.com"></label>
              <label>Endpoint<input v-model="terminal.settings.ossEndpoint" placeholder="https://oss-cn-hangzhou.aliyuncs.com 或 127.0.0.1:9000"></label>
              <label>Region<input v-model="terminal.settings.ossRegion" placeholder="oss-cn-hangzhou"></label>
              <label>Bucket<input v-model="terminal.settings.ossBucket" placeholder="tsukuyomi-assets"></label>
              <label>资源前缀<input v-model="terminal.settings.ossPrefix" placeholder="public/"></label>
              <label>上传目录<input v-model="terminal.settings.ossUploadPath" placeholder="articles/${year}/${month}/${role}"></label>
              <p class="form-hint">启用并配置 OSS 后，所有附件统一保存到对象存储；未启用时使用本地存储。</p>
              <label>文件名策略
                <select v-model="terminal.settings.ossFileNameMode">
                  <option value="uuid">UUID</option>
                  <option value="timestamp">时间戳 + UUID</option>
                </select>
              </label>
              <label class="terminal-check"><input v-model="terminal.ossCredentialsEditing" type="checkbox" @change="terminal.settings.ossAccessKeySecret = ''"> 更换访问密钥</label>
              <p class="terminal-setting-note">{{ terminal.ossCredentialsConfigured ? '访问密钥已配置。保存其他设置会保留现有密钥；需要更换时再勾选并填写。' : '尚未配置访问密钥，请勾选“更换访问密钥”后填写。' }}</p>
              <label>AccessKey ID<input :readonly="!terminal.ossCredentialsEditing" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="oss-access-key-id" v-model="terminal.settings.ossAccessKeyId" autocomplete="off"></label>
              <label v-if="terminal.ossCredentialsEditing">新的 AccessKey Secret<input autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="oss-replacement-secret" v-model="terminal.settings.ossAccessKeySecret" type="password" autocomplete="new-password" placeholder="填写阿里云 AccessKey Secret，不是网站登录密码"></label>
              <label class="terminal-check"><input v-model="terminal.settings.ossForcePathStyle" type="checkbox"> 使用路径风格访问</label>
              <div class="terminal-oss-actions">
                <TsButton variant="primary" class="primary-btn" type="submit">保存对象存储设置</TsButton>
                <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="terminal.ossTest.loading" :aria-busy="terminal.ossTest.loading" @click="testOssSettings">
                  {{ terminal.ossTest.loading ? '测试中...' : '测试对象存储' }}
                </TsButton>
                <StatusLoader v-if="terminal.ossTest.loading" label="正在测试对象存储" compact />
                <span v-else-if="terminal.ossTest.message" class="terminal-oss-result" :class="terminal.ossTest.type" :role="terminal.ossTest.type === 'error' ? 'alert' : 'status'">
                  {{ terminal.ossTest.message }}
                </span>
              </div>
              <p v-if="terminal.ossTest.detail" class="terminal-setting-note terminal-oss-detail">{{ terminal.ossTest.detail }}</p>
              <p class="terminal-setting-note">公开访问域名会下发给前端用于 /assets、/models、/lib 等静态资源；AccessKey 仅保存在后台配置接口中。</p>
              <div class="terminal-oss-import">
                <div class="terminal-oss-import-head">
                  <strong>登记 OSS 大文件</strong>
                  <span>适合电影、长视频、音频包等已手动上传到 OSS 的资源；只登记 Object Key，不同步到本地。</span>
                </div>
                <label>Object Key<input v-model="terminal.ossImport.objectKey" placeholder="movies/example.mp4"></label>
                <label>扫描前缀<input v-model="terminal.ossImport.scanPrefix" placeholder="movies/ 或留空扫描根目录"></label>
                <label>扫描数量<input v-model.number="terminal.ossImport.scanLimit" type="number" min="1" max="1000" placeholder="100"></label>
                <label>显示名称<input v-model="terminal.ossImport.title" placeholder="留空则使用文件名"></label>
                <label>资源类型
                  <select v-model="terminal.ossImport.assetType">
                    <option value="auto">自动识别</option>
                    <option value="video">视频</option>
                    <option value="audio">音频</option>
                    <option value="image">图片</option>
                    <option value="document">文档</option>
                    <option value="file">文件</option>
                    <option value="live2d">Live2D</option>
                  </select>
                </label>
                <label>MIME 类型<input v-model="terminal.ossImport.mimeType" placeholder="可选，例如 video/mp4"></label>
                <label>大小（字节）<input v-model="terminal.ossImport.size" type="number" min="0" placeholder="可选"></label>
                <label>可见性
                  <select v-model="terminal.ossImport.visibility">
                    <option value="public">公共资源</option>
                    <option value="private">仅管理员账号可见</option>
                  </select>
                </label>
                <label class="terminal-oss-import-note">备注<textarea v-model="terminal.ossImport.description" rows="2" placeholder="可选"></textarea></label>
                <div class="terminal-oss-actions">
                  <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="terminal.ossImport.loading" :aria-busy="terminal.ossImport.loading" @click="registerOssAsset">
                    {{ terminal.ossImport.loading ? '登记中...' : '登记 OSS 资源' }}
                  </TsButton>
                  <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="terminal.ossImport.scanning" :aria-busy="terminal.ossImport.scanning" @click="scanOssAssets">
                    {{ terminal.ossImport.scanning ? '扫描中...' : '扫描并登记' }}
                  </TsButton>
                  <StatusLoader v-if="terminal.ossImport.loading" label="正在登记 OSS 资源" compact />
                  <StatusLoader v-else-if="terminal.ossImport.scanning" label="正在扫描 OSS 资源" compact />
                  <span v-else-if="terminal.ossImport.message" class="terminal-oss-result" :class="terminal.ossImport.type" :role="terminal.ossImport.type === 'error' ? 'alert' : 'status'">
                    {{ terminal.ossImport.message }}
                  </span>
                  <span v-if="terminal.ossImport.scanMessage" class="terminal-oss-result" :class="terminal.ossImport.scanType">
                    {{ terminal.ossImport.scanMessage }}
                  </span>
                </div>
              </div>
            </div>
            <label class="terminal-check"><input v-model="terminal.settings.sakuraEffect" type="checkbox"> 启用环境动效</label>
            <label class="terminal-check"><input v-model="terminal.settings.scanlineEffect" type="checkbox"> 启用扫描线效果</label>
          </form>
          <footer class="terminal-topbar">
            <div class="terminal-brand">
              <span class="terminal-brand-mark" aria-hidden="true"><TsIcon name="moonStar" :size="20" /></span>
              <span class="terminal-brand-copy">
                <strong>Tsukuyomi Terminal</strong>
                <small>{{ terminal.clock }}</small>
              </span>
            </div>
            <div class="terminal-session">
              <span class="terminal-user-pill">
                <span class="terminal-status-dot" :class="{ busy: terminal.loading }"></span>
                {{ terminal.admin?.username }} / {{ terminal.admin?.role }}
              </span>
              <TsButton variant="secondary" class="ghost-btn" type="button" @click="$emit('go', '/gallery/manage')"><TsIcon name="image" :size="16" />图库</TsButton>
              <TsButton variant="secondary" class="ghost-btn" type="button" @click="$emit('go', '/attachments')"><TsIcon name="paperclip" :size="16" />附件</TsButton>
              <TsButton variant="secondary" class="ghost-btn" type="button" @click="$emit('go', '/hub')"><TsIcon name="home" :size="16" />大厅</TsButton>
              <TsButton variant="danger" class="danger-btn" type="button" @click="$emit('logout')"><TsIcon name="logOut" :size="16" />退出</TsButton>
            </div>
          </footer>
        </section>
      </div>
    </section>
  </main>
</template>

<style scoped>
@media (max-width: 760px) { .terminal-layout.terminal-layout-analytics .terminal-sidebar { position: static; } }
.analytics-supplement { margin-top: 14px; border-top: 1px solid var(--terminal-border); padding-top: 8px; }
.analytics-supplement > summary { width: fit-content; padding: 8px 0; cursor: pointer; font-weight: 600; }
</style>
