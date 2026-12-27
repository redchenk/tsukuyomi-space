import { createPageCache } from './pageCache.mjs';
import { apiFetch, apiUrl, getSession, parseResponse } from '../api/client';
import { contentTranslationMode } from './contentTranslation';

export const PLAZA_PAGE_SIZE = 8;
const cache = createPageCache();

function copy(payload) {
  return { ...payload, messages: payload.messages?.map(item => ({ ...item })),
    activity: payload.activity?.map(item => ({ ...item })), replies: payload.replies?.map(item => ({ ...item })),
    pagination: payload.pagination ? { ...payload.pagination } : undefined };
}

async function read(path, privateRead = false, force = false) {
  const owner = getSession()?.user?.id || 'guest';
  const key = `${owner}:${privateRead ? 'private' : contentTranslationMode()}:${path}`;
  const data = await cache.read(key, async () => {
    // Personal filters stay on the authenticated API, never the translation proxy.
    const headers = { Accept: 'application/json' };
    const response = await (privateRead
      ? fetch(apiUrl(path), { credentials: 'include', cache: 'no-store', headers })
      : apiFetch(path, { headers }));
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || 'Unable to load messages');
    return result.data;
  }, { force });
  return copy(data);
}

export function loadPlazaPage(options = {}, { force = false } = {}) {
  const sort = ['hot', 'replied', 'mine','saved'].includes(options.sort) ? options.sort : 'latest';
  const params = new URLSearchParams({ view: 'plaza', limit: String(PLAZA_PAGE_SIZE),
    page: String(Math.max(1, Number.parseInt(options.page, 10) || 1)), sort });
  const search = String(options.search || '').trim().slice(0, 120);
  if (['creative','chat'].includes(options.category)) params.set('category', options.category);
  if (search) params.set('q', search);
  if (options.tag) params.set('tag', options.tag);
  if (/^[1-9]\d*$/.test(String(options.anchorId || ''))) params.set('anchor_id', String(options.anchorId));
  return read(`/api/messages?${params}`, sort === 'mine' || sort === 'saved', force);
}

export function loadPlazaReplies(rootId, beforeId = null) {
  const params = new URLSearchParams({ view: 'thread', thread_id: String(rootId), limit: '20' });
  if (beforeId) params.set('before_id', String(beforeId));
  return read(`/api/messages?${params}`);
}

export function prefetchPlazaMessages(options = {}) {
  return loadPlazaPage(options).catch(() => null);
}

export function clearPlazaMessageCache() {
  cache.clear();
}
