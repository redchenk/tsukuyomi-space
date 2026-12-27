<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { apiUrl, authFetch, noStoreUrl, parseResponse } from '../api/client';
import { uiText } from '../i18n/runtime';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';
import LikeButton from './LikeButton.vue';
import { nameInitial } from '../utils/userName.mjs';

const props = defineProps({
  assetId: { type: [Number, String], required: true },
  userId: { type: [Number, String], default: '' },
  admin: Boolean,
  draft: { type: Object, required: true },
  anchor: { type: String, default: '' },
});
const emit = defineEmits(['count', 'login', 'profile']);
const endpoint = `/api/assets/gallery/${encodeURIComponent(props.assetId)}/comments`;
const rows = ref([]);
const more = ref(null);
const loading = ref(false);
const readError = ref('');
const actionError = ref('');
const confirming = ref(null);
const status = ref('');
const input = ref(null);
const panel = ref(null);
const body = computed(() => props.draft.text.trim());
const length = computed(() => Array.from(props.draft.text).length);
const canSend = computed(() => !props.draft.sending && !loading.value && body.value && length.value <= 500);
let disposed = false;
let read;
onBeforeUnmount(() => { disposed = true; read?.abort(); });

function focusInput() {
  if (input.value) input.value.focus({ preventScroll: true });
  const target = input.value?.closest('form') || panel.value?.querySelector('.note-login');
  target?.scrollIntoView({ block: 'nearest' });
}
defineExpose({ focusInput });

async function load() {
  if (loading.value) return;
  read = new AbortController();
  const timeout = setTimeout(() => read.abort(), 12000);
  const query = new URLSearchParams();
  if (more.value) query.set('before', more.value);
  else if (props.anchor) query.set('anchor', props.anchor);
  loading.value = true;
  readError.value = '';
  try {
    // Includes private, unreviewed comments. Avoid the public translation cache.
    const result = await parseResponse(await fetch(apiUrl(noStoreUrl(`${endpoint}?${query}`)), {
      signal: read.signal, credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' }
    }));
    if (!result.success) throw new Error(result.message);
    if (disposed) return;
    const { items, next, total, anchor } = result.data;
    const unique = new Map(rows.value.map(row => [row.id, row]));
    if (anchor) unique.set(anchor.id, anchor);
    if (anchor === null) status.value = uiText('这条评论已删除或暂未公开');
    for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
    rows.value = [...unique.values()];
    more.value = next;
    emit('count', total);
  } catch {
    if (!disposed) readError.value = uiText('评论暂时没有加载成功');
  } finally {
    clearTimeout(timeout);
    loading.value = false;
  }
}

async function write(path, method, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const result = await parseResponse(await authFetch(endpoint + path, {
      method, signal: controller.signal,
      ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {})
    }));
    if (!result.success) {
      if (result.code === 'PARENT_NOT_FOUND') props.draft.reply = null;
      throw new Error(result.message || uiText('操作失败，请稍后重试'));
    }
    return result.data;
  } finally { clearTimeout(timer); }
}

function replyTo(item) {
  if (!props.userId) { emit('login'); return; }
  props.draft.reply = { id: item.id, name: item.nickname };
  focusInput();
}

async function submit() {
  if (!props.userId) { emit('login'); return; }
  if (!canSend.value) return;
  const draft = props.draft;
  const payload = { content: body.value, reply_to_id: draft.reply?.id ?? null };
  const signature = JSON.stringify(payload);
  // A lost response can be retried, including after switching pictures.
  if (draft.last?.signature !== signature) draft.last = { signature, id: crypto.randomUUID?.() || crypto.getRandomValues(new Uint32Array(4)).join('-') };
  draft.sending = true;
  status.value = actionError.value = '';
  try {
    const { item, total } = await write('', 'POST', { ...payload, request_id: draft.last.id });
    draft.text = '';
    draft.reply = draft.last = null;
    draft.published = { item, total };
  } catch (error) {
    draft.error = error.name === 'AbortError' ? uiText('发送超时，重试不会重复发送') : error.message;
  } finally {
    draft.sending = false;
  }
}

function reflectPost() {
  if (disposed) return;
  const draft = props.draft;
  if (draft.error) { actionError.value = draft.error; draft.error = ''; }
  if (!draft.published) return;
  const { item, total } = draft.published;
  rows.value = [item, ...rows.value.filter(row => row.id !== item.id)];
  status.value = item.status === 'approved' ? uiText('评论已发表') : uiText('已提交审核，通过后公开显示');
  emit('count', total);
  draft.published = null;
}

async function react(item) {
  if (!props.userId) { emit('login'); return; }
  if (item.busy) return;
  const previous = { viewer_liked: item.viewer_liked, like_count: item.like_count };
  const active = !item.viewer_liked;
  item.busy = true;
  item.viewer_liked = active;
  item.like_count = Math.max(0, Number(item.like_count) + (active ? 1 : -1));
  actionError.value = '';
  try {
    Object.assign(item, await write(`/${item.id}/like`, active ? 'POST' : 'DELETE'));
    return active && item.viewer_liked;
  } catch (error) {
    Object.assign(item, previous);
    actionError.value = error.message;
  } finally { item.busy = false; }
}

async function remove(item) {
  if (item.busy) return;
  actionError.value = status.value = '';
  item.busy = true;
  try {
    const { total } = await write(`/${item.id}`, 'DELETE');
    if (disposed) return;
    rows.value = rows.value.filter(row => row.id !== item.id);
    for (const row of rows.value) if (row.reply_to_id === item.id) row.reply_to_name = null;
    if (props.draft.reply?.id === item.id) props.draft.reply = null;
    status.value = uiText('评论已删除');
    emit('count', total);
    confirming.value = null;
  } catch (error) {
    actionError.value = error.message;
  } finally { item.busy = false; }
}

function avatar(item) {
  return apiUrl(`/api/user/public/${encodeURIComponent(item.username)}/avatar?v=${encodeURIComponent(item.avatar_version || '')}`);
}

watch(() => props.draft.sending, busy => { if (!busy) reflectPost(); });
onMounted(() => {
  reflectPost();
  load();
});
</script>

<template>
  <section class="photo-notes" ref="panel" aria-labelledby="photo-notes-title">
    <div class="comments-line">
      <h3 id="photo-notes-title">{{ uiText('图片评论') }}</h3>
      <span role="status">{{ status }}</span>
    </div>
    <form v-if="userId" class="note-form" @submit.prevent="submit">
      <div v-if="draft.reply" class="target-photo">
        <span>{{ uiText('回复 {0}', [draft.reply.name]) }}</span>
        <TsButton size="sm" variant="ghost" :disabled="draft.sending" @click="draft.reply = null">{{ uiText('取消回复') }}</TsButton>
      </div>
      <textarea ref="input" v-model="draft.text" :disabled="draft.sending" :aria-label="uiText('图片评论')"
        :placeholder="uiText('这幅画里，哪里最打动你？')" rows="2" maxlength="1000" :aria-invalid="length > 500"
        @keydown="!$event.isComposing && $event.key === 'Enter' && ($event.metaKey || $event.ctrlKey) && ($event.preventDefault(), submit())"></textarea>
      <div>
        <span :class="{ 'note-error': length > 500 }">{{ length }} / 500</span>
        <TsButton variant="primary" type="submit" size="sm" :disabled="!canSend" :loading="draft.sending">
          {{ draft.sending ? uiText('发送中…') : draft.reply ? uiText('发表回复') : uiText('发表评论') }}
          <TsIcon name="send" :size="15" />
        </TsButton>
      </div>
    </form>
    <TsButton v-else variant="secondary" class="note-login" @click="emit('login')">
      <TsIcon name="message" :size="16" />{{ uiText('登录后发表评论') }}
    </TsButton>
    <p v-if="actionError" role="alert" class="note-error">{{ actionError }}</p>
    <article v-for="item in rows" :key="item.id" class="story-note" :class="{ 'note-target': String(item.id) === anchor }">
      <span class="note-avatar" aria-hidden="true">
        {{ nameInitial(item.nickname) }}
        <img v-if="item.has_avatar" :src="avatar(item)" loading="lazy" alt="" width="32" height="32" @error="item.has_avatar = false">
      </span>
      <div>
        <RouterLink :to="'/users/' + encodeURIComponent(item.username)" @click="emit('profile')">{{ item.nickname }}</RouterLink>
        <span v-if="item.status !== 'approved'" class="edition-topic" data-hue="gold">{{ uiText('审核中') }}</span>
        <small v-if="item.reply_to_name">{{ uiText('回复 {0}', [item.reply_to_name]) }}</small>
        <p dir="auto">{{ item.content }}</p>
        <div v-if="confirming === item.id" class="note-options">
          <span>{{ uiText('删除这条评论？') }}</span>
          <TsButton variant="danger" size="sm" :loading="item.busy" @click="remove(item)">{{ uiText('确认删除') }}</TsButton>
          <TsButton variant="ghost" size="sm" :disabled="item.busy" @click="confirming = null">{{ uiText('取消') }}</TsButton>
        </div>
        <div v-else class="note-options">
          <template v-if="item.status === 'approved'">
            <LikeButton :pressed="item.viewer_liked" :disabled="item.busy" :toggle="() => react(item)" :icon-size="14" data-ui="ghost" data-size="sm">
              {{ item.viewer_liked ? uiText('已赞') : uiText('点赞') }} {{ item.like_count || '' }}
            </LikeButton>
            <TsButton size="sm" variant="ghost" @click="replyTo(item)"><TsIcon name="reply" :size="14" />{{ uiText('回复') }}</TsButton>
          </template>
          <TsButton v-if="admin || item.user_id === userId" variant="ghost" size="sm" :disabled="item.busy" @click="confirming = item.id">{{ uiText('删除') }}</TsButton>
        </div>
      </div>
    </article>
    <p v-if="loading" role="status">{{ uiText('正在加载评论…') }}</p>
    <div v-else-if="readError" class="comments-line" role="alert">
      {{ readError }}
      <TsButton variant="secondary" size="sm" @click="load">{{ uiText('重试') }}</TsButton>
    </div>
    <TsButton v-else-if="more" variant="ghost" class="more-comments" @click="load">{{ uiText('查看更多评论') }}</TsButton>
    <p v-else-if="!rows.length" class="no-comments">{{ uiText('还没有评论，来聊聊这张图吧。') }}</p>
  </section>
</template>
