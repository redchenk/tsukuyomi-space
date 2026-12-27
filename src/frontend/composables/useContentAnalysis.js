import { onMounted, shallowRef } from 'vue';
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
