import { readPreference, writePreference } from '../services/preferences.mjs';
import { visitHeader } from '../services/visitHeader.mjs';
import { isEnglishSite } from '../utils/siteVariant';
import { contentTranslationEnabled } from '../services/contentTranslation';
import { translateFeedback, uiText } from '../i18n/runtime';

export async function parseResponse(response) {
  const text = await response.text();
  try {
    const result = text ? JSON.parse(text) : { success: false, message: `HTTP ${response.status}` };
    return translateResponseMessage(result);
  } catch (_) {
    return {
      success: false,
      message: uiText('请求失败 (HTTP {0})', [response.status])
    };
  }
}
const FORCED_ENGLISH_SITE = isEnglishSite();

async function translateResponseMessage(result) {
  if (!result || typeof result !== 'object' || typeof result.message !== 'string') return result;
  return { ...result, message: translateFeedback(result.message) };
}

export function apiUrl(url) {
  const value = String(url || '');
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith('/api')) return value;
  if (typeof window === 'undefined') return value;

  const isLocalDevelopment = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  const override = isLocalDevelopment ? readPreference('tsukuyomi_api_base_url') || '' : '';
  const base = override.trim().replace(/\/+$/, '');
  return base ? `${base}${value}` : value;
}

export async function oauthStartUrl(provider, redirect = '/hub', action = 'login') {
  if (!['qq', 'github', 'google'].includes(provider)) throw new Error('不支持的登录方式');
  const query = new URLSearchParams({ redirect, ...(action === 'bind' ? { action } : {}) });
  const pathname = `/api/auth/oauth/${provider}/start?${query}`;
  if (['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) return apiUrl(pathname);
  // OAuth must start on its registered callback origin so the browser-binding
  // cookie survives the provider round trip, including from the overseas site.
  const settings = await loadPublicSettings();
  const preferred = provider !== 'qq' && Array.isArray(settings[`${provider}OAuthStartUrls`])
    ? settings[`${provider}OAuthStartUrls`].find(value => { try { return new URL(value).origin === window.location.origin; } catch (_) { return false; } }) : '';
  const endpoint = new URL(preferred || settings[`${provider}OAuthStartUrl`]);
  if (provider !== 'qq') query.set('site', endpoint.origin);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password
      || endpoint.pathname !== `/api/auth/oauth/${provider}/start`) throw new Error('登录入口配置无效');
  endpoint.search = query.toString();
  endpoint.hash = '';
  return endpoint.toString();
}

export function qqOAuthStartUrl(redirect = '/hub') {
  return oauthStartUrl('qq', redirect);
}

export function githubOAuthStartUrl(redirect = '/hub', action = 'login') {
  return oauthStartUrl('github', redirect, action);
}

export function googleOAuthStartUrl(redirect = '/hub', action = 'login') {
  return oauthStartUrl('google', redirect, action);
}

export function getAuthToken() {
  return getSession() ? 'cookie-session' : '';
}

let sessionRequest = null;
let sessionRequestCanClear = true;
let sessionRevision = 0;
let trustedSessionUntil = 0;
let publicStatsRequest = null;
let publicStatsCache = null;
const publicSettingsRequests = new Map();
const publicSettingsCaches = new Map();
let liveReadSequence = 0;

const PUBLIC_STATS_CACHE_KEY = 'tsukuyomi_public_stats_cache';

// Storage is a convenience for initial rendering. Only the server cookie
// authenticates requests, even when private browsing denies all storage.
function dropLegacyTokens() {
  writePreference('tsukuyomi_token');
  writePreference('admin_token');
}

function isPrivatePlaceholderEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  return normalized.endsWith('@oauth.yachiyo.local')
    || normalized.endsWith('@admin.yachiyo.local');
}

function sanitizeUser(user) {
  if (!user || typeof user !== 'object') return user;
  const next = { ...user };
  if (isPrivatePlaceholderEmail(next.email)) {
    next.email = '';
    next.has_real_email = false;
  }
  return next;
}

export function getSession() {
  dropLegacyTokens();
  let userStr = readPreference('tsukuyomi_user');
  let admin = false;

  if (!userStr) {
    userStr = readPreference('admin_user');
    admin = true;
  }

  if (!userStr) return null;

  try {
    return { token: '', user: sanitizeUser(JSON.parse(userStr)), admin };
  } catch (_) {
    return null;
  }
}

function saveAdminSession(user) {
  dropLegacyTokens();
  writePreference('admin_user', JSON.stringify(user));
  trustedSessionUntil = Date.now() + 8000;
  sessionRevision += 1;
  sessionRequest = null;
}

export function saveUserSession(token, user, { preserveAdmin = false } = {}) {
  dropLegacyTokens();
  if (!preserveAdmin) writePreference('admin_user');
  writePreference('tsukuyomi_user', JSON.stringify(sanitizeUser(user)));
  trustedSessionUntil = Date.now() + 8000;
  sessionRevision += 1;
  sessionRequest = null;
}

export function updateStoredUser(user) {
  writePreference('tsukuyomi_user', JSON.stringify(sanitizeUser(user)));
  trustedSessionUntil = Date.now() + 8000;
  sessionRevision += 1;
  sessionRequest = null;
}

export function clearSession() {
  dropLegacyTokens();
  writePreference('tsukuyomi_user');
  writePreference('admin_user');
  trustedSessionUntil = 0;
  sessionRevision += 1;
  sessionRequest = null;
}

export function authHeaders(extra = {}) {
  return { ...extra };
}

function secureApiOptions(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method) || !String(url || '').startsWith('/api')) return options;
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (/^\/api\/(?:stats\/journey|articles(?:[/?]|$)|pixel-art(?:[/?]|$)|assets(?:[/?]|$)|room\/chat\/turn|chatroom\/[^/]+\/messages)/.test(url)) {
    const visit = visitHeader();
    if (visit) headers.set('X-Site-Visit', visit);
  }
  return { ...options, headers };
}

function liveContentUrl(url, options = {}) {
  const value = String(url || '');
  const method = String(options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD'].includes(method)) return value;
  if (!/^\/api\/(?:articles|messages|assets\/gallery|pixel-art|friend-links)(?:[/?#]|$)/.test(value)) return value;

  liveReadSequence = (liveReadSequence + 1) % Number.MAX_SAFE_INTEGER;
  const nonce = `${Date.now().toString(36)}-${liveReadSequence.toString(36)}`;
  return `/api/live/${nonce}${value.slice('/api'.length)}`;
}

function englishContentUrl(url, options = {}) {
  const value = liveContentUrl(url, options);
  const method = String(options.method || 'GET').toUpperCase();
  if (!FORCED_ENGLISH_SITE || !contentTranslationEnabled.value || !['GET', 'HEAD'].includes(method)) return value;
  if (!/^\/api\/(?:live\/[^/]+\/)?(?:settings|hub-preview|articles|messages|assets\/gallery|pixel-art|friend-links)(?:[/?#]|$)/.test(value)) {
    return value;
  }
  return `/en-api${value.slice('/api'.length)}`;
}

export function authFetch(url, options = {}) {
  return fetch(apiUrl(englishContentUrl(url, options)), {
    ...secureApiOptions(url, options),
    credentials: options.credentials || 'include'
  });
}

export function apiFetch(url, options = {}) {
  return fetch(apiUrl(englishContentUrl(url, options)), secureApiOptions(url, options));
}

// Bound the whole read, including a response whose headers arrive but whose
// body stalls. The deadline belongs to the shared read, never to one caller.
export async function readPublicJson(url, { timeout = 15000, anonymous = false } = {}) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), timeout);
  try {
    const options = { headers: { Accept: 'application/json' }, signal: controller.signal };
    if (anonymous) options.credentials = 'omit';
    const response = await apiFetch(url, options);
    const result = await parseResponse(response);
    if (!result?.success) {
      const status = response.status || result?.status || 0;
      throw Object.assign(new Error(result?.message || uiText('请求失败 (HTTP {0})', [status])), { status });
    }
    return result;
  } finally {
    clearTimeout(deadline);
  }
}

export function apiBeacon(url, data) {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return false;
  return navigator.sendBeacon(apiUrl(url), data);
}

function isAuthFailure(response, result) {
  const status = Number(response?.status || 0);
  const code = String(result?.code || '').toUpperCase();
  return status === 401
    || status === 403
    || ['UNAUTHORIZED', 'TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_REVOKED', 'FORBIDDEN'].includes(code);
}

function readPublicStatsCache() {
  if (publicStatsCache) return publicStatsCache;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(PUBLIC_STATS_CACHE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
    publicStatsCache = {
      data: parsed.data,
      cachedAt: Number(parsed.cachedAt || 0)
    };
    return publicStatsCache;
  } catch (_) {
    return null;
  }
}

export function setPublicStatsCache(data) {
  if (!data || typeof data !== 'object') return null;
  publicStatsCache = {
    data,
    cachedAt: Date.now()
  };

  try { sessionStorage.setItem(PUBLIC_STATS_CACHE_KEY, JSON.stringify(publicStatsCache)); } catch { /* Optional. */ }

  return publicStatsCache.data;
}

export async function loadPublicStats(options = {}) {
  const maxAgeMs = Number(options.maxAgeMs ?? 5000);
  const cached = readPublicStatsCache();
  const fresh = cached?.cachedAt && Date.now() - cached.cachedAt < maxAgeMs;

  if (!options.force && fresh) return cached.data;
  if (publicStatsRequest) {
    return cached && options.staleWhileRevalidate !== false
      ? cached.data
      : publicStatsRequest;
  }

  const statsPath = options.live === false
    ? noStoreUrl('/api/stats')
    : `/api/stats/live/${Date.now().toString(36)}`;

  publicStatsRequest = fetch(apiUrl(statsPath), {
    headers: { Accept: 'application/json' },
    cache: options.cache || 'no-store',
    signal: options.signal
  })
    .then(parseResponse)
    .then((result) => {
      if (!result.success) throw new Error(result.message || 'Stats unavailable');
      return setPublicStatsCache(result.data || {});
    })
    .finally(() => {
      publicStatsRequest = null;
    });

  if (cached && options.staleWhileRevalidate !== false) {
    publicStatsRequest.catch(() => {});
    return cached.data;
  }

  return publicStatsRequest;
}

export async function loadPublicSettings(options = {}) {
  const mode = FORCED_ENGLISH_SITE && contentTranslationEnabled.value ? 'en' : 'original';
  const maxAgeMs = Math.max(0, Number(options.maxAgeMs ?? 30000));
  const cached = publicSettingsCaches.get(mode);
  if (!options.force && cached && Date.now() - cached.at < maxAgeMs) return cached.data;
  if (publicSettingsRequests.has(mode)) return publicSettingsRequests.get(mode);

  const request = apiFetch(noStoreUrl('/api/settings'), {
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  })
    .then(parseResponse)
    .then((result) => {
      if (!result.success) throw new Error(result.message || 'Settings unavailable');
      const data = result.data || {};
      publicSettingsCaches.set(mode, { data, at: Date.now() });
      return data;
    })
    .finally(() => publicSettingsRequests.delete(mode));
  publicSettingsRequests.set(mode, request);
  return request;
}

async function resolveCurrentSession({ allowClear = true } = {}) {
  dropLegacyTokens();
  const startedRevision = sessionRevision;
  const cachedSession = getSession();
  const hadAdminHint = Boolean(readPreference('admin_user'));
  const canClearSession = () => typeof allowClear === 'function' ? allowClear() : allowClear;
  let sawAuthFailure = false;
  let sawSoftFailure = false;

  try {
    const response = await authFetch(noStoreUrl('/api/auth/me'), {
      headers: authHeaders({ Accept: 'application/json' }),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (startedRevision !== sessionRevision) return getSession();
    if (result.success && result.data) {
      saveUserSession('', result.data, { preserveAdmin: hadAdminHint });
      return { user: result.data, admin: false };
    }
    sawAuthFailure = isAuthFailure(response, result);
    sawSoftFailure = !sawAuthFailure;
  } catch (_) {
    sawSoftFailure = true;
  }

  if (startedRevision !== sessionRevision) return getSession();
  if (hadAdminHint) {
    try {
      const response = await authFetch(noStoreUrl('/api/admin/me'), {
        headers: authHeaders({ Accept: 'application/json' }),
        cache: 'no-store'
      });
      const result = await parseResponse(response);
      if (startedRevision !== sessionRevision) return getSession();
      if (result.success && result.data) {
        saveAdminSession(result.data);
        return { user: result.data, admin: true };
      }
      sawAuthFailure = isAuthFailure(response, result);
      sawSoftFailure = !sawAuthFailure;
    } catch (_) {
      sawSoftFailure = true;
    }
  }

  if (startedRevision !== sessionRevision) return getSession();
  if (sawSoftFailure && cachedSession?.user) return cachedSession;

  const recentlyTrusted = Date.now() < trustedSessionUntil;
  if (recentlyTrusted && cachedSession?.user) return cachedSession;
  if (!canClearSession() && cachedSession?.user) return cachedSession;

  if (canClearSession() && !recentlyTrusted && startedRevision === sessionRevision && (sawAuthFailure || !cachedSession?.user)) {
    clearSession();
  }
  return null;
}

export async function loadCurrentSession(options = {}) {
  const allowClear = options.allowClear !== false;
  if (!sessionRequest) {
    sessionRequestCanClear = allowClear;
    const request = resolveCurrentSession({
      ...options,
      allowClear: () => sessionRequestCanClear
    }).finally(() => {
      if (sessionRequest !== request) return;
      sessionRequest = null;
      sessionRequestCanClear = true;
    });
    sessionRequest = request;
  } else if (!allowClear) {
    sessionRequestCanClear = false;
  }
  return sessionRequest;
}

export async function logoutSession() {
  try {
    await authFetch('/api/auth/logout', { method: 'POST' });
  } catch (_) {
    // Client-side cleanup still matters if the network request fails.
  }
  clearSession();
}

export function noStoreUrl(url) {
  const value = String(url || '');
  const hashIndex = value.indexOf('#');
  const base = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : '';
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}_=${Date.now()}${hash}`;
}

export function countdown(target, resetLabel) {
  let left = 60;
  target.loading = true;
  const timer = setInterval(() => {
    left -= 1;
    target.label = `${left}s`;
    if (left <= 0) {
      clearInterval(timer);
      target.loading = false;
      target.label = resetLabel;
    }
  }, 1000);
}
