import { onActivated, onDeactivated, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { authFetch, noStoreUrl, parseResponse } from '../api/client';
import { applyGrowthResult } from '../services/userGrowth';
import { uiText } from '../i18n/runtime';

// State belongs to the current list and user. Keep it out of the public
// article cache shared by the Hub, Stage, and translated editions.
export function useStoryActions(stories, account) {
  const router = useRouter();
  const states = reactive(new Map());
  const active = ref(true);
  let revision = 0;
  function entry(story) {
    const id = String(story.id);
    if (!states.has(id)) states.set(id, {
      likes: Number(story.like_count || 0), liked: false, bookmarked: false,
      pending: '', ready: false, error: '', syncing: false
    });
    return states.get(id);
  }

  async function refresh() {
    const owner = account();
    if (!active.value || !owner) return;
    const run = ++revision;
    const ids = [...new Set(stories().filter(Boolean).map(a => String(a.id)).filter(id => /^[1-9]\d*$/.test(id)))];
    for (let start = 0; start < ids.length; start += 48) {
      const group = ids.slice(start, start + 48);
      const targets = group.map(id => entry({ id }));
      targets.forEach(state => { state.syncing = true; });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const result = await parseResponse(await authFetch(noStoreUrl('/api/user/article-reactions?ids=' + group.join(',')), {
          cache: 'no-store', signal: controller.signal
        }));
        if (!result.success || run !== revision || owner !== account()) return;
        for (const row of result.data) {
          const state = states.get(String(row.id));
          if (!state || state.pending) continue;
          Object.assign(state, { ready: true, liked: row.liked, bookmarked: row.bookmarked, likes: row.like_count });
        }
      } catch { /* Retry the private read on intent. Story links stay usable. */ }
      finally {
        clearTimeout(timer);
        if (run === revision) targets.forEach(state => { state.syncing = false; });
      }
    }
  }

  watch(account, () => { states.clear(); revision++; });
  watch([account, active, () => stories().map(story => story.id).join(',')], () => {
    for (const story of stories()) entry(story);
    void refresh();
  }, { immediate: true });
  onDeactivated(() => { active.value = false; });
  onActivated(() => { active.value = true; });

  async function toggle(story, action, to) {
    const owner = account();
    if (!owner) { router.push({ path: '/login', query: { redirect: to } }); return; }
    const state = entry(story);
    if (state.pending || state.syncing) return;
    state.error = '';
    if (!state.ready) await refresh();
    if (owner !== account() || state.pending) return;
    if (!state.ready) { state.error = uiText('状态读取失败，请重试'); return; }
    const adding = !state[action];
    const liking = action === 'liked';
    state.pending = action;
    try {
      const path = liking ? 'article-likes' : 'bookmarks';
      const result = await parseResponse(await authFetch(`/api/user/${path}/${encodeURIComponent(story.id)}`, {
        method: adding ? 'POST' : 'DELETE'
      }));
      if (owner !== account()) return;
      if (!result.success) throw new Error(result.message || uiText('操作失败，请稍后重试'));
      state[action] = Boolean(result.data[action]);
      if (liking) state.likes = Number(result.data.count || 0);
      if (result.growth) applyGrowthResult(result.growth);
      return adding && state[action] && result.changed !== false;
    } catch (error) {
      state.error = error.message;
      state.ready = false;
    } finally { state.pending = ''; }
  }

  return { entry, toggle };
}
