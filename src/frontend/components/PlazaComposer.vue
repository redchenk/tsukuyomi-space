<script setup>
import { useAutomaticCategories } from '../composables/useContentAnalysis';
import { uiText } from '../i18n/runtime';
import PlazaPicture from './PlazaPicture.vue';
import { ToolbarButton, ToolbarRoot, ToggleGroupRoot, ToggleGroupItem } from 'reka-ui';
import TsButton from './TsButton.vue';
import { computed, nextTick, ref } from 'vue';
import TsIcon from './TsIcon.vue';

const props = defineProps({
  onSubmit: { type: Function, required: true },
  t: { type: Object, required: true },
  lang: { type: String, default: 'zh' }
});

const text = defineModel({ type: String, default: '' });
const automatic = useAutomaticCategories();
const submitting = ref(false), attaching = ref(false);
const input = ref(null);
const card = defineModel('card', { default: () => ({ category: '', title: '', asset: null }) });
const count = computed(() => text.value.length + (card.value.title.trim().length ? card.value.title.trim().length + 1 : 0));
const charCount = computed(() => `${count.value} / 300`);
const copy = computed(() => props.lang === 'en'
  ? { greeting: 'Greeting', feedback: 'Feedback', idea: 'Idea', topic: 'Topic', mention: 'Mention', hint: 'Use #topic# or @username to join a conversation.' }
  : props.lang === 'ja'
  ? { greeting: '挨拶', feedback: 'フィードバック', idea: 'アイデア', topic: '話題', mention: 'メンション', hint: '#話題# や @ユーザー名 を使って会話に参加。' }
  : { greeting: '问候', feedback: '反馈', idea: '灵感', topic: '话题', mention: '提及', hint: '用 #话题# 或 @用户名，找到同频的朋友。' });
const moods = computed(() => [
  { prefix: `【${copy.value.greeting}】`, label: copy.value.greeting },
  { prefix: `【${copy.value.feedback}】`, label: copy.value.feedback },
  { prefix: `【${copy.value.idea}】`, label: copy.value.idea }
]);

async function insert(value, { prefix = false, select = 0, suffix = 0 } = {}) {
  const start = prefix ? 0 : (input.value?.selectionStart ?? text.value.length);
  const end = prefix ? 0 : (input.value?.selectionEnd ?? start);
  if (count.value - (end - start) + value.length > 300) return;
  text.value = text.value.slice(0, start) + value + text.value.slice(end);
  await nextTick();
  input.value?.focus({ preventScroll: true });
  input.value?.setSelectionRange(start + value.length - suffix - select, start + value.length - suffix);
}

async function submit() {
  if (submitting.value || attaching.value || count.value > 300 || !text.value.trim()) return;
  submitting.value = true;
  try {
    const sent = text.value;
    const post = card.value;
    const ok = await props.onSubmit(sent, post);
    if (ok && sent === text.value && post === card.value) {
      text.value = '';
      card.value = { category: '', title: '', asset: null };
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="plaza-writing" :aria-busy="submitting">
    <ToggleGroupRoot class="edition-segment" type="single" :model-value="card.category || (automatic ? 'auto' : 'chat')" :disabled="submitting"
      :aria-label="uiText('发动态')" @update:model-value="category => { if (category) card = { ...card, category } }">
      <ToggleGroupItem v-if="automatic" value="auto" data-ui="choice">{{ uiText('自动分类') }}</ToggleGroupItem>
      <ToggleGroupItem value="chat" data-ui="choice">{{ uiText('闲聊') }}</ToggleGroupItem>
      <ToggleGroupItem value="creative" data-ui="choice">{{ uiText('创作') }}</ToggleGroupItem>
    </ToggleGroupRoot>
    <input class="post-title-field" :disabled="submitting" maxlength="48" :value="card.title" :aria-label="uiText('动态标题（选填）')"
      :placeholder="uiText('动态标题（选填）')" @input="card = { ...card, title: $event.target.value }">
    <div class="plaza-composer-top">
      <label for="plaza-message-input">{{ t.publish }}</label>
      <span class="plaza-char-count" :class="{ 'over-limit': count > 300 }">{{ charCount }}</span>
    </div>
    <textarea :disabled="submitting" id="plaza-message-input" ref="input" v-model="text" class="plaza-textarea" maxlength="300" :placeholder="t.composerPlaceholder" @keydown.ctrl.enter.prevent="submit" @keydown.meta.enter.prevent="submit"></textarea>
    <ToolbarRoot class="plaza-moods" aria-label="快捷插入">
      <ToolbarButton data-ui="choice" v-for="mood in moods" :key="mood.prefix" class="chip" type="button" :disabled="submitting" @click="insert(mood.prefix + ' ', { prefix: true })">
        {{ mood.label }}
      </ToolbarButton>
      <ToolbarButton data-ui="choice" class="chip" type="button" :disabled="submitting" @click="insert('#' + copy.topic + '#', { select: copy.topic.length, suffix: 1 })"><TsIcon name="message" :size="15" />{{ copy.topic }}</ToolbarButton>
      <ToolbarButton data-ui="choice" class="chip" type="button" :disabled="submitting" @click="insert('@')"><TsIcon name="user" :size="15" />{{ copy.mention }}</ToolbarButton>
    </ToolbarRoot>
    <PlazaPicture @attaching="attaching = $event" :model-value="card.asset" :disabled="submitting" :t="t" @update:model-value="asset => card = { ...card, asset }" />
    <div v-show="!attaching" class="plaza-composer-actions">
      <span class="plaza-char-count">{{ copy.hint }}</span>
      <TsButton variant="primary" class="primary-btn" type="button" :disabled="submitting || attaching || count > 300 || !text.trim()" :aria-busy="submitting" @click="submit"><TsIcon name="send" :size="16" />{{ t.publish }}</TsButton>
    </div>
    <StatusLoader v-if="submitting" :label="t.syncing" compact />
  </div>
</template>
