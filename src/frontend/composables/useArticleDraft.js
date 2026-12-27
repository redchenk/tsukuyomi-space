import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDebounceFn, useEventListener } from '@vueuse/core';

const fields = ['title', 'category', 'readTime', 'excerpt', 'content'];
const safeCover = value => !value || /^data:image\/(?:webp|png|jpeg);base64,[a-z0-9+/=]+$/i.test(value)
  || (typeof value === 'string' && (/^\/(?![/\\])/.test(value) || /^https:\/\//i.test(value)));

// Snapshot only the writing fields. Never store identity objects, auth
// headers, the attachment library or moderation responses in a draft.
export function useArticleDraft(editor) {
  const state = ref('idle');
  const canUndo = ref(false), canRedo = ref(false);
  const snapshot = computed(() => ({
    ...editor.form, cover: editor.coverImageBase64, asset: editor.coverImageAssetId
  }));
  let key = '', expected = null, baseline = null, current = null, changed = false;
  let applying = false, stamp = 0, previousField = '';
  const past = [], future = [];
  function syncHistory() {
    canUndo.value = past.length > 0;
    canRedo.value = future.length > 0;
  }
  function apply(next) {
    applying = true;
    try {
      for (const field of fields) editor.form[field] = next[field];
      editor.coverImageBase64 = next.cover || null;
      editor.coverImageAssetId = next.asset || null;
      editor.coverImageSize = next.cover?.startsWith('data:') ? Math.round(next.cover.length * .75) : 0;
      current = snapshot.value;
      previousField = '';
      stamp = 0;
    } finally { applying = false; }
  }
  function save() {
    if (!key || !changed) return;
    try {
      if (localStorage.getItem(key) !== expected) { state.value = 'conflict'; return; }
      const next = JSON.stringify(current);
      if (next === baseline) {
        localStorage.removeItem(key);
        expected = null;
        state.value = 'idle';
      } else {
        localStorage.setItem(key, next);
        expected = next;
        state.value = 'saved';
      }
      changed = false;
    } catch { state.value = 'failed'; }
  }
  const schedule = useDebounceFn(save, 460, { maxWait: 2000 });
  function queue() {
    if (!key) return;
    state.value = 'saving';
    changed = true;
    schedule();
  }
  watch(snapshot, next => {
    if (applying || !current) return;
    const field = Object.keys(next).find(k => next[k] !== current[k]);
    if (!field) return;
    const now = Date.now();
    if (now - stamp > 650 || field !== previousField) {
      past.push(current);
      if (past.length > 40) past.shift();
    }
    current = next;
    previousField = field;
    stamp = now;
    future.length = 0;
    syncHistory();
    queue();
  }, { flush: 'sync' });
  function move(redo = false) {
    const target = (redo ? future : past).pop();
    if (!target) return;
    (redo ? past : future).push(current);
    apply(target);
    syncHistory();
    queue();
  }
  function replace(next) {
    if (!current) return;
    past.push(current);
    if (past.length > 40) past.shift();
    future.length = 0;
    apply({ ...current, ...next });
    syncHistory();
    queue();
  }
  function close(published = false) {
    schedule.cancel();
    if (published && key) {
      try { if (localStorage.getItem(key) === expected) localStorage.removeItem(key); } catch { /* storage unavailable */ }
    } else save();
    key = '';
    expected = baseline = current = null;
    changed = false;
    stamp = 0;
    past.length = future.length = 0;
    syncHistory();
    state.value = 'idle';
  }
  function start(user, id, categories) {
    current = snapshot.value;
    // Server-backed edits start from the current revision. They still have
    // undo, redo and explicit export without shadowing a newer remote edit.
    if (id || !user?.id) { state.value = 'session'; return; }
    key = 'tsukuyomi_article_draft_v1:' + encodeURIComponent(user.id);
    baseline = JSON.stringify(current);
    try {
      expected = localStorage.getItem(key);
      if (!expected) return;
      const note = JSON.parse(expected);
      if (!note || !fields.every(name => typeof note[name] === 'string') || !safeCover(note.cover)
        || (note.asset != null && !/^[a-z0-9_-]{1,128}$/i.test(String(note.asset)))) {
        state.value = 'failed';
        return;
      }
      if (note.category !== '' && !categories.some(item => item.name === note.category)) note.category = current.category;
      apply(note);
      state.value = 'saved';
    } catch { state.value = 'failed'; }
  }
  useEventListener(window, 'pagehide', save);
  useEventListener(document, 'visibilitychange', () => { if (document.hidden) save(); });
  onBeforeUnmount(() => close());
  return { state, canUndo, canRedo, save, start, close, move, replace };
}
