import { apiUrl, authHeaders, getSession, noStoreUrl, parseResponse } from '../api/client';

async function messageReactions(ids, details = false) {
  if (!getSession()?.user?.id) return { liked: new Set(), saved: new Set() };
  const path = noStoreUrl(`/api/messages/liked${ids ? `?ids=${encodeURIComponent(ids.join(','))}${details ? '&details=1' : ''}` : ''}`);
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    headers: authHeaders({ Accept: 'application/json' }),
    cache: 'no-store'
  });
  const result = await parseResponse(response);
  if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
  return {
    liked: new Set((Array.isArray(result.data) ? result.data : []).map(String)),
    saved: new Set((Array.isArray(result.saved) ? result.saved : []).map(String))
  };
}

export async function loadMessageLikeIds(ids = null) {
  return (await messageReactions(ids)).liked;
}

export async function applyMessageLikeState(messages, details = false) {
  const snapshot = Array.from(messages || []);
  const ids = [...new Set(snapshot.map(item => String(item.id)))];
  if (!ids.length) return messages;
  const { liked, saved } = await messageReactions(ids.length <= 64 ? ids : null, details);
  for (const message of snapshot) {
    message.viewer_liked = liked.has(String(message.id));
    if (details && ids.length <= 64) message.viewer_saved = saved.has(String(message.id));
  }
  return messages;
}
