import { onDeactivated, onMounted, onUnmounted, shallowRef } from 'vue';
import { useTimeoutFn } from '@vueuse/core';
import { readPublicJson } from '../api/client';

let availability;
let expires = 0;

export function analysisAvailable() {
  if (!availability || expires < Date.now()) {
    expires = Date.now() + 30000;
    availability = readPublicJson('/api/content-analysis/status', { timeout: 1800 })
      .then(result => result.success && typeof result.data?.enabled === 'boolean' ? result.data.enabled : null)
      .catch(() => { expires = 0; return null; });
  }
  return availability;
}

export function useAutomaticCategories() {
  const available = shallowRef(null);
  onMounted(async () => { available.value = await analysisAvailable(); });
  return available;
}

export async function analysisItem(kind, id, timeout = 4000) {
  if (!id) return null;
  const response = await readPublicJson(`/api/content-analysis/items/${kind}/${encodeURIComponent(id)}`, { timeout });
  return response.data;
}

// Follow only a freshly published item. Don't poll the entire feed, mutate
// unrelated posts, or reuse a delayed response after changing accounts.
export function usePublishedTopics(kind, owner, ready) {
  let pending = null;
  const { start, stop } = useTimeoutFn(async () => {
    const task = pending;
    if (!task || owner() !== task.owner) return;
    const result = await analysisItem(kind, task.id).catch(() => null);
    if (task !== pending || owner() !== task.owner) return;
    if (result?.state === 'ready') {
      pending = null;
      ready(task.id, result);
    } else if (result && ++task.tries < 7) start();
  }, () => Math.min(6000, 1300 + (pending?.tries || 0) * 650), { immediate: false });
  function clear() { pending = null; stop(); }
  onDeactivated(clear);
  onUnmounted(clear);
  return id => {
    pending = { id, owner: owner(), tries: 0 };
    start();
  };
}
