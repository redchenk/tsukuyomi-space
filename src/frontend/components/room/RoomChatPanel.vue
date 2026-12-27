<script setup>
import { useUploadPicker } from '../../composables/useUploadPicker';
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, Toggle, ToolbarButton, ToolbarRoot } from 'reka-ui';
import TsButton from '../TsButton.vue';
import TsToggle from '../TsToggle.vue';
import { onClickOutside, onKeyStroke, useDropZone, useFocus, useResizeObserver, useTextareaAutosize } from '@vueuse/core';
import { splitKnowledgeReply } from '../../services/siteKnowledge.mjs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import TsIconButton from '../TsIconButton.vue';
import TsIcon from '../TsIcon.vue';
import RoomPromptSources from './RoomPromptSources.vue';
import RoomPanel from './RoomPanel.vue';
import RoomChatImage from './RoomChatImage.vue';
import RoomDeepseekDetails from './RoomDeepseekDetails.vue';
import NoticeMarkdown from '../NoticeMarkdown.vue';
import UploadProgress from '../UploadProgress.vue';
import { getSession } from '../../api/client';
import { isEnglishSite } from '../../utils/siteVariant';
import { uiText } from '../../i18n/runtime';
import { formatTimeMinute as messageTime, parseAppDate } from '../../utils/time';
import { splitRoomReply } from '../../services/room/roomReplyPresentation.mjs';
import { memoryRetrievalNotice } from '../../services/room/roomMemoryRetrieval.mjs';
import { DOCUMENT_ACCEPT, composeDocumentMessage, formatFileSize, isDocumentFile, readDocumentFile, splitDocumentMessage } from '../../services/room/roomDocumentAttachment.mjs';
import { useSpeechInput } from '../../composables/room/useSpeechInput';

const props = defineProps({
  chat: { type: Object, required: true },
  mobile: { type: Boolean, default: false },
  needsSetup: Boolean,
  quick: { type: Boolean, default: true }
});

const emit = defineEmits(['close', 'share', 'growth', 'open-diary', 'help', 'setup']);
const deepseekInput = computed(() => props.chat.deepseekInput);
const selectImage = useUploadPicker('imageInputRef', 'image/*', file => props.chat.attachImage(file));
const selectDocument = useUploadPicker('documentInputRef', () => deepseekInput.value?.supported() ? '*/*' : DOCUMENT_ACCEPT, attachDocument);
const selectOcr = useUploadPicker('ocrInputRef', 'image/*,.pdf,.doc,.docx,.ppt,.pptx', file => deepseekInput.value?.attach(file, true));
const chatToolSwitches = [
  { key: 'thinking', label: '深度思考', icon: 'sparkles' },
  { key: 'search', label: '联网搜索', icon: 'search' },
  { key: 'readUrl', label: '阅读链接', icon: 'external' }
];
const deepseekBusy = computed(() => deepseekInput.value?.working.value || deepseekInput.value?.recording.value);
const recordingVoice = computed(() => deepseekInput.value?.supported() ? deepseekInput.value.recording.value : voice.listening.value);
const attachMenuRef = ref(null);
const attachmentsOpen = ref(false);
const documentAttachment = ref(null);
let attachmentRevision = 0;
let voiceOwner = '';
const inputOwner = () => String(getSession()?.user?.id || 'guest');
const composerNotice = ref('');
const transcriptRef = ref(null);
const { textarea: composerRef } = useTextareaAutosize({ input: computed(() => props.chat.input.value) });
const editingMessageId = ref('');
const editDraft = ref('');
const editSubmitting = ref(false);
const editError = ref('');
const copiedMessageId = ref('');
const readingHistory = ref(false);
const selectedMessageId = ref('');
let copiedTimer;
async function copyMessage(message) {
  try {
    await navigator.clipboard.writeText(message.role === 'user' ? userContent(message).text : message.content || '');
    copiedMessageId.value = message.id;
  } catch (_) { copiedMessageId.value = `failed:${message.id}`; }
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { copiedMessageId.value = ''; }, 1800);
}
function copyLabel(message, idleLabel) {
  if (copiedMessageId.value === message.id) return '已复制';
  if (copiedMessageId.value === `failed:${message.id}`) return '请选中文字复制';
  return idleLabel;
}
// Phone bubbles keep their time and actions folded away; a tap opens them, like
// a messaging app, so the scene is not covered by a toolbar under every line.
function selectMessage(event, message) {
  if (!props.mobile || message.role === 'system' || message.pending) return;
  if (event.target.closest?.('button, a, summary, textarea, input, .chat-message-actions')) return;
  if (window.getSelection?.()?.toString()) return;
  selectedMessageId.value = selectedMessageId.value === message.id ? '' : message.id;
}
function readEarlierMessages() {
  followingLatestMessage = false;
  readingHistory.value = true;
  transcriptRef.value?.scrollTo({ top: 0, behavior: 'instant' });
}
function returnToLatest() {
  followingLatestMessage = true;
  readingHistory.value = false;
  transcriptRef.value?.scrollTo({ top: transcriptRef.value.scrollHeight, behavior: 'instant' });
}
defineExpose({ readEarlierMessages });
let followingLatestMessage = true;

// One native disclosure group for the phone composer and message actions.
// Keep a reference only to the open item, even for very long conversations.
const activeDisclosure = shallowRef(null);
function trackDisclosure(menu) {
  if (!props.mobile) return;
  if (menu.open) activeDisclosure.value = menu;
  else if (activeDisclosure.value === menu) activeDisclosure.value = null;
}
function closeDisclosure(restoreFocus = false) {
  const menu = activeDisclosure.value;
  if (!props.mobile || !menu?.open) return;
  menu.open = false;
  if (restoreFocus) menu.querySelector('summary')?.focus();
}
onClickOutside(activeDisclosure, () => closeDisclosure());
onKeyStroke('Escape', () => closeDisclosure(true));
function updateAttachments(event) {
  attachmentsOpen.value = event.target.open;
  trackDisclosure(event.target);
}

// Inline actions add a row to the message. Keep it inside the scrollable
// transcript instead of letting the fixed composer cover it on short screens.
async function placeMessageMenu(event) {
  const menu = event.currentTarget;
  trackDisclosure(menu);
  menu?.closest('.chat-message')?.classList.toggle('has-open-menu', Boolean(menu.open));
  if (!props.mobile || !menu?.open) return;
  await nextTick();
  const transcript = transcriptRef.value;
  const actions = menu.querySelector('.chat-message-actions');
  if (!menu.open || !transcript || !actions) return;
  const viewport = transcript.getBoundingClientRect();
  const bounds = actions.getBoundingClientRect();
  const overflow = bounds.bottom - viewport.bottom + 16;
  if (overflow > 0) transcript.scrollTop += overflow;
  else if (bounds.top < viewport.top + 56) transcript.scrollTop -= viewport.top + 56 - bounds.top;
}

function bindTranscript(node) {
  transcriptRef.value = node;
  props.chat.messageListRef.value = node;
}

function followTranscript() {
  const node = transcriptRef.value;
  if (node && followingLatestMessage) node.scrollTop = node.scrollHeight;
  rememberTranscriptPosition();
}

function rememberTranscriptPosition() {
  const node = transcriptRef.value;
  if (node) {
    followingLatestMessage = node.scrollHeight - node.scrollTop - node.clientHeight <= 80;
    readingHistory.value = !followingLatestMessage;
  }
}

// Follow resize only while the reader is at the latest message.
useResizeObserver(transcriptRef, followTranscript);
onBeforeUnmount(() => {
  attachmentRevision++;
  clearTimeout(copiedTimer);
  clearTimeout(noticeTimer);
});

const generationState = computed(() => props.chat.generationState?.value || { status: 'idle', error: '' });
const generationBusy = computed(() => ['preparing', 'streaming', 'saving'].includes(generationState.value.status) || props.chat.sending.value);
const generationStoppable = computed(() => generationBusy.value && generationState.value.status !== 'saving');
const generationInterrupted = computed(() => ['error', 'stopped'].includes(generationState.value.status));
const generationMessage = computed(() => {
  if (generationState.value.status === 'error') return generationState.value.error || '回复未能完成，请重试。';
  if (generationState.value.status === 'stopped') return '已停止生成。你可以重试这轮对话。';
  if (generationState.value.status === 'preparing') return '正在准备回复…';
  if (generationState.value.status === 'saving') return '正在保存回复…';
  return '';
});

function canEditMessage(message) {
  return !generationBusy.value && typeof props.chat.canEditAndResend === 'function' && props.chat.canEditAndResend(message);
}

function canRegenerateMessage(message) {
  return !generationBusy.value && typeof props.chat.canRegenerateReply === 'function' && props.chat.canRegenerateReply(message);
}

function beginEdit(message) {
  if (!canEditMessage(message)) return;
  editingMessageId.value = message.id;
  // Only the words are edited; an attached file rides along unchanged.
  editDraft.value = userContent(message).text;
  editError.value = '';
  nextTick(() => document.getElementById(`chat-edit-${message.id}`)?.focus());
}

function cancelEdit() {
  if (editSubmitting.value) return;
  editingMessageId.value = '';
  editDraft.value = '';
  editError.value = '';
}

async function submitEdit(message) {
  const nextText = editDraft.value.trim();
  const attached = userContent(message).attachment;
  if ((!nextText && !attached) || editSubmitting.value || generationBusy.value) return;
  editSubmitting.value = true;
  editError.value = '';
  try {
    const result = await props.chat.editAndResend(message.id, attached ? composeDocumentMessage(nextText, attached) : nextText);
    if (result !== false) {
      editingMessageId.value = '';
      editDraft.value = '';
    } else {
      editError.value = '未能重发，请检查连接后再试。';
    }
  } catch (error) {
    editError.value = error?.message || '未能重发，请检查连接后再试。';
  } finally {
    editSubmitting.value = false;
  }
}

function handleEditKeydown(event, message) {
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelEdit();
  } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
    event.preventDefault();
    submitEdit(message);
  }
}

function handleComposerKeydown(event) {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.shiftKey) return;
  event.preventDefault();
  if (!generationBusy.value && !generationInterrupted.value && !props.chat.resetting.value && !endChatBusy.value) sendMessage();
}

// A text file is folded into the message at the moment of sending. send()
// reads and clears the draft synchronously, so an unchanged draft afterwards
// means the turn was refused (busy, not configured) and the file stays put.
function sendMessage() {
  if (deepseekBusy.value) return;
  if (voice.listening.value) voice.cancel();
  const attached = documentAttachment.value;
  if (attached && attached.owner !== inputOwner()) { documentAttachment.value = null; return; }
  if (!attached) return props.chat.send();
  const draft = props.chat.input.value;
  props.chat.input.value = composeDocumentMessage(draft, attached);
  const result = props.chat.send();
  if (props.chat.input.value) props.chat.input.value = draft;
  else documentAttachment.value = null;
  return result;
}

const canSend = computed(() => Boolean(props.chat.input.value.trim() || props.chat.imageAttachment.value || documentAttachment.value || deepseekInput.value?.files.value.length));

let noticeTimer;
function notify(text) {
  composerNotice.value = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { composerNotice.value = ''; }, 5200);
}

async function attachDocument(file) {
  closeAttachMenu();
  if (!file) return;
  if (deepseekInput.value?.supported()) return deepseekInput.value.attach(file);
  const revision = ++attachmentRevision, owner = inputOwner();
  try {
    const attachment = await readDocumentFile(file);
    if (revision !== attachmentRevision || owner !== inputOwner()) return;
    documentAttachment.value = { ...attachment, owner };
    nextTick(() => composerRef.value?.focus());
  } catch (error) {
    if (revision !== attachmentRevision || owner !== inputOwner()) return;
    notify(error?.message || '文件读取失败，请换一个文件再试');
  }
}

function fileSummary(attachment) {
  return attachment.truncated ? `${attachment.content.length} 字 · 只发送前段` : `${attachment.chars} 字`;
}

function pickImage() {
  closeAttachMenu();
  selectImage();
}

function pickDocument() {
  closeAttachMenu();
  selectDocument();
}

function closeAttachMenu() {
  if (attachMenuRef.value && props.mobile) attachMenuRef.value.open = false;
}

const chatBody = ref(null);
useDropZone(chatBody, { onDrop: handleDrop, preventDefaultForUnhandled: true });
function handleDrop(files) {
  if (!files?.length) return;
  const attachment = files.find(file => !file.type.startsWith('image/'));
  if (attachment && deepseekInput.value?.supported()) {
    deepseekInput.value.attach(attachment);
    return;
  }
  const image = files.find(file => file.type.startsWith('image/'));
  if (image) props.chat.attachImage(image);
  else {
    const document = files.find(isDocumentFile);
    if (document) attachDocument(document);
  }
}

function voiceErrorMessage(code) {
  if (code === 'unsupported') return '这个浏览器不支持语音输入，可以用输入法自带的语音键';
  if (code === 'not-allowed' || code === 'service-not-allowed') return '没有麦克风权限，请在浏览器设置里允许后再试';
  if (code === 'audio-capture') return '没有找到可用的麦克风';
  if (code === 'no-speech') return '没有听到声音，再试一次吧';
  if (code === 'network') return '语音识别服务暂时连不上，可以用输入法自带的语音键';
  return '语音输入没有成功，请再试一次';
}

const voice = useSpeechInput({
  getText: () => props.chat.input.value,
  setText: (text) => { if (voiceOwner === inputOwner()) props.chat.input.value = text; else voice.cancel(); },
  lang: englishRoomLanguage(),
  onError: (code) => notify(voiceErrorMessage(code))
});

function englishRoomLanguage() {
  return isEnglishSite() ? 'en-US' : 'zh-CN';
}

function toggleVoice() {
  if (deepseekInput.value?.supported()) return deepseekInput.value.voice();
  if (!voice.listening.value) { voiceOwner = inputOwner(); composerRef.value?.focus(); }
  voice.toggle();
}

watch(() => props.chat.resetting.value, resetting => { if (resetting) { attachmentRevision++; documentAttachment.value = null; voice.cancel(); } }, { flush: 'sync' });
watch(() => props.chat.messages.value.map((message) => message.id), (ids) => {
  if (editingMessageId.value && !ids.includes(editingMessageId.value)) cancelEdit();
});
watch(() => props.chat.messages.value.map(message => `${message.id}:${message.content.length}`), () => {
  // Appending stream chunks follows the bottom, never the reader scrolling history.
  followTranscript();
}, { flush: 'post' });
onMounted(() => nextTick(() => {
  // Initial restored history opens at the latest turn once.
  const node = transcriptRef.value;
  if (node && hasConversation.value) node.scrollTop = node.scrollHeight;
  rememberTranscriptPosition();
}));

const userContentCache = new WeakMap();
function userContent(message) {
  const cached = userContentCache.get(message);
  if (cached?.content === message.content) return cached.value;
  const value = splitDocumentMessage(message.content);
  userContentCache.set(message, { content: message.content, value });
  return value;
}

const knowledgeReplyCache = new WeakMap();
function knowledgeReply(message) {
  const cached = knowledgeReplyCache.get(message);
  if (cached?.content === message.content) return cached.value;
  const value = splitKnowledgeReply(message.content);
  knowledgeReplyCache.set(message, { content: message.content, value });
  return value;
}
function replyParts(message) {
  return message.pending && Array.isArray(message.parts) ? message.parts : splitRoomReply(knowledgeReply(message).text);
}

const endChat = computed(() => props.chat.endChatState?.value || { status: 'idle', visible: false });
// The dialog opens before the conversation loads. Focus the safe action once it exists.
useFocus(useTemplateRef('continueChat'), { initialValue: true, preventScroll: true });
const endChatBusy = computed(() => endChat.value.status === 'generating');
const sessionTurns = computed(() => (typeof props.chat.sessionTurnCount === 'function' ? props.chat.sessionTurnCount() : 0));
// The composable owns the fallback name; the panel only renders what it gets.
const characterName = computed(() => String(props.chat.characterName?.value || '').trim() || '角色');
const panelTitle = computed(() => `与${characterName.value}聊天`);
const hasConversation = computed(() => props.chat.messages.value.some((message) => message.role !== 'system'));
// The stage and companion header reflect actual renderer readiness. History
// also contains a legacy startup marker, even on devices where loading failed.
const displayedMessages = computed(() => props.chat.messages.value.filter(message =>
  message.role !== 'system' || !['Live2D 已就绪', 'Live2D is ready'].includes(message.content)
));
// The latest reply keeps its actions in view; older turns reveal them on hover,
// focus or (on phones) a tap.
const latestReplyId = computed(() => displayedMessages.value
  .findLast(message => message.role === 'assistant' && !message.pending)?.id || '');
// Only turns written in this visit rise in; restored history renders in place.
// The class is harmless once its one-shot animation has finished.
function isFreshMessage(message) {
  if (message.pending) return true;
  const sentAt = parseAppDate(message.createdAt)?.getTime();
  return Boolean(sentAt) && Date.now() - sentAt < 6000;
}
const englishRoom = isEnglishSite();
const quickMessages = computed(() => [
  uiText('想去川床散步'), uiText('聊聊彩叶'), uiText('辉夜在做什么'), uiText('今天有点累')
]);

function useQuickMessage(message) {
  props.chat.input.value = message;
  document.getElementById('chatInput')?.focus();
}

// Keep the confirmation, progress and the completed entry in one focus scope.
const diaryPreviewOpen = computed(() => Boolean(endChat.value.entry) && endChat.value.status === 'done');
const diaryAuthorName = computed(() => endChat.value.entry?.characterName || '角色');

// The stored body already carries the 【日记】 wrapper and the timestamp line,
// which the overlay header now shows, so only the prose is rendered.
const diaryPreviewText = computed(() => {
  const content = String(endChat.value.entry?.content || '');
  return content
    .replace(/^\s*【日记】\s*/u, '')
    .replace(/\s*【日记书写时间为[^】]*】\s*$/u, '')
    .trim();
});

/**
 * Backdrop click: dismisses the diary text, or cancels the confirm step. The
 * generating step is deliberately not cancellable from the backdrop.
 */
function onEndChatBackdrop() {
  if (endChat.value.status === 'generating') return;
  if (diaryPreviewOpen.value) {
    props.chat.dismissDiaryText();
    return;
  }
  props.chat.closeEndChatDialog();
}

function openDiaryPanel() {
  props.chat.dismissDiaryText();
  emit('open-diary');
}

function ttsStatus(chat, messageId) {
  return chat.ttsState.value.messageId === messageId ? chat.ttsState.value.status : 'idle';
}

function ttsLabel(chat, messageId) {
  const status = ttsStatus(chat, messageId);
  if (status === 'loading') return '正在准备语音';
  if (status === 'playing') return '停止播放';
  return '播放语音';
}

// The play control is a toggle: a second press stops this reply's voice.
function toggleSpeech(message) {
  if (ttsStatus(props.chat, message.id) !== 'idle' && typeof props.chat.stopTTS === 'function') {
    props.chat.stopTTS();
    return;
  }
  props.chat.playTTS(message.speechText || knowledgeReply(message).text, message.id, message.live2d);
}

function showDailyGrowthPrompt(chat) {
  const growth = chat.growth.value;
  if (!growth) return false;
  return !growth.today?.roomChatCompleted;
}

function endChatStatusLabel() {
  if (endChat.value.status === 'generating') return '正在生成…';
  if (endChat.value.status === 'done') return '已完成';
  if (endChat.value.status === 'error') return '失败';
  return '结束聊天';
}
</script>

<template>
  <RoomPanel
    panel-id="chatPanel"
    panel-class="room-chat-panel"
    :title="panelTitle"
    @close="emit('close')"
  >
    <div ref="chatBody" class="panel-content chat-body" :class="{ 'is-empty': !hasConversation }">
      <div class="chat-session-header" role="group" aria-label="会话操作">
        <button data-ui-part="row" v-if="showDailyGrowthPrompt(chat)" class="room-growth-strip" type="button" aria-label="查看月契成长" @click="emit('growth')">
          <span class="room-growth-mobile-label">Lv.{{ chat.growth.value.level.level }}</span>
          <span class="room-growth-icon"><TsIcon name="sparkles" :size="16" /></span>
          <span class="room-growth-copy">
            <strong>Lv.{{ chat.growth.value.level.level }} {{ chat.growth.value.level.title }}</strong>
            <small>{{ chat.growth.value.today.completed }}/{{ chat.growth.value.today.total }} 今日约定</small>
          </span>
          <span class="room-growth-progress" aria-hidden="true"><i :style="{ width: `${chat.growth.value.level.progressPercent}%` }"></i></span>
          <TsIcon name="arrowRight" :size="16" />
        </button>
        <ToolbarRoot class="chat-session-toolbar" aria-label="当前会话">
          <ToolbarButton as-child :disabled="!hasConversation">
            <TsButton variant="icon" size="sm" class="room-desktop-history" aria-label="查看本次对话开头"
              title="查看本次对话开头" @click="readEarlierMessages"><TsIcon name="history" :size="18" /></TsButton>
          </ToolbarButton>
          <ToolbarButton as-child :disabled="generationBusy || chat.resetting.value || endChatBusy">
            <TsButton size="sm" class="chat-session-new-btn" :busy="chat.resetting.value"
              title="新建会话" aria-label="新建会话" @click="chat.startNewSession">
              <TsIcon :class="{ 'ts-status-loader-icon': chat.resetting.value }" :name="chat.resetting.value ? 'loader' : 'squarePen'" :size="16" />
              <span :role="chat.resetting.value ? 'status' : undefined">{{ chat.resetting.value ? '正在新建' : '新建会话' }}</span>
            </TsButton>
          </ToolbarButton>
        </ToolbarRoot>
      </div>
      <div class="room-transcript-viewport">
        <div id="chatMessages" :ref="bindTranscript" class="room-chat-messages" role="region" style="overflow-anchor: none" tabindex="0" aria-label="聊天记录" :aria-busy="generationBusy" @scroll.passive="rememberTranscriptPosition">
          <div v-if="!hasConversation" class="room-chat-welcome">
            <p class="room-welcome-line">{{ uiText('欢迎回来。湖上的灯刚亮起来，要一起看一会儿吗？') }}</p>
            <div v-if="needsSetup" class="room-chat-welcome-actions">
              <TsButton variant="ghost" size="sm" @click="emit('setup')"><TsIcon name="settings" :size="15" />{{ uiText('设置聊天服务') }}</TsButton>
              <TsButton variant="ghost" size="sm" @click="emit('help')">先看看能做什么</TsButton>
            </div>
            <div v-else class="room-chat-welcome-actions">
              <TsButton variant="primary" v-if="chat.canStartConversation()" class="chat-opener-btn" type="button"
                :disabled="chat.sending.value || chat.resetting.value || endChatBusy" :title="`让${characterName}先开口`"
                @click="chat.startConversation()"><TsIcon name="sparkles" :size="16" /><span>我先说</span></TsButton>
              <TsButton variant="secondary" v-if="!chat.sharedConversation.value" class="ghost-btn room-chat-guide-btn" type="button" @click="emit('help')">第一次使用 / 发现功能</TsButton>
            </div>
          </div>
          <div
            v-for="message in displayedMessages"
            :key="message.id"
            class="chat-message"
            :class="[message.role, { 'is-editing': editingMessageId === message.id, 'is-failed': message.failed, 'is-streaming': message.pending, 'is-latest': latestReplyId === message.id, 'is-selected': selectedMessageId === message.id, 'is-fresh': isFreshMessage(message) }]"
            :aria-busy="message.pending || undefined"
            @click="selectMessage($event, message)"
          >
            <span v-if="message.role === 'assistant'" class="room-message-avatar" aria-hidden="true"></span>
            <span class="chat-role">{{ message.role === 'assistant' ? characterName : message.role === 'user' ? '你' : '系统' }}</span>
            <span v-if="message.role === 'assistant'" class="room-message-ai">AI</span>
            <RoomChatImage v-if="message.image" :image="message.image" />
            <ul v-if="message.deepseek?.files?.length" class="room-file-list"><li v-for="file in message.deepseek.files" :key="file.id">{{ file.name }}</li></ul>
            <template v-if="editingMessageId === message.id">
              <label class="chat-edit-label" :for="`chat-edit-${message.id}`">修改这条消息</label>
              <textarea
                :id="`chat-edit-${message.id}`"
                v-model="editDraft"
                class="chat-edit-input"
                rows="3"
                :disabled="editSubmitting"
                @keydown="handleEditKeydown($event, message)"
              ></textarea>
              <p v-if="editError" class="chat-edit-error" role="alert">{{ editError }}</p>
              <div class="chat-edit-actions">
                <button data-ui-part="tool" class="chat-tts-btn" type="button" :disabled="editSubmitting" @click="cancelEdit">取消</button>
                <button data-ui-part="tool" class="chat-tts-btn chat-edit-submit" type="button" :disabled="editSubmitting || (!editDraft.trim() && !userContent(message).attachment)" @click="submitEdit(message)">保存并重发</button>
              </div>
            </template>
            <template v-else>
              <RoomDeepseekDetails v-if="message.pending && !message.content" :message="message" />
              <span v-if="message.pending && !message.content" class="chat-typing" role="status" :aria-label="`${characterName}正在输入…`"><i></i><i></i><i></i></span>
              <div v-else-if="message.role === 'assistant'" class="chat-reply">
                <NoticeMarkdown v-if="message.deepseek || message.deepseekProgress" class="chat-content chat-reply-part" :content="knowledgeReply(message).text" />
                <div v-else v-for="(part, index) in replyParts(message)" :key="index" class="chat-content chat-reply-part">{{ part }}<span v-if="message.pending && index === replyParts(message).length - 1" class="chat-stream-marker" role="status" aria-label="正在生成回复"></span></div>
              <RoomDeepseekDetails :message="message" />
              </div>
              <template v-else-if="message.role === 'user'">
                <details v-if="userContent(message).attachment" class="chat-file-card">
                  <summary>
                    <span class="chat-file-icon" aria-hidden="true"><TsIcon name="fileText" :size="18" /></span>
                    <span class="chat-file-copy"><strong>{{ userContent(message).attachment.name }}</strong><small>{{ fileSummary(userContent(message).attachment) }}</small></span>
                    <TsIcon class="chat-file-chevron" name="chevronDown" :size="16" />
                  </summary>
                  <pre>{{ userContent(message).attachment.content.slice(0, 6000) }}</pre>
                </details>
                <div v-if="userContent(message).text" class="chat-content">{{ userContent(message).text }}</div>
              </template>
              <div v-else class="chat-content">{{ $ui(message.content) }}</div>
              <div v-if="message.role === 'assistant' && !message.pending && knowledgeReply(message).sources.length" class="chat-knowledge-sources">
                <span>{{ knowledgeReply(message).label }}：</span>
                <a v-for="source in knowledgeReply(message).sources" :key="source.url" :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.title }}</a>
              </div>
            </template>
            <div v-if="message.role !== 'system'" class="chat-message-footer">
              <Toggle
                v-if="message.role === 'assistant' && !message.pending"
                class="chat-voice-play"
                :class="`is-${ttsStatus(chat, message.id)}`"
                type="button"
                :model-value="ttsStatus(chat, message.id) !== 'idle'"
                :aria-busy="ttsStatus(chat, message.id) === 'loading'"
                @update:model-value="toggleSpeech(message)"
              >
                <span class="chat-voice-glyph" aria-hidden="true">
                  <TsIcon v-if="ttsStatus(chat, message.id) === 'loading'" class="ts-status-loader-icon" name="loader" :size="14" />
                  <span v-else-if="ttsStatus(chat, message.id) === 'playing'" class="chat-voice-bars"><i></i><i></i><i></i><i></i></span>
                  <TsIcon v-else name="play" :size="13" :stroke-width="2.4" />
                </span>
                <span>{{ ttsLabel(chat, message.id) }}</span>
              </Toggle>
              <time v-if="!message.pending && messageTime(message.createdAt)" class="chat-message-time" title="UTC+8">{{ messageTime(message.createdAt) }}</time>
              <span v-if="message.failed" class="chat-message-failed">未送达</span>
              <details v-menu-details v-if="!message.pending && editingMessageId !== message.id" class="room-message-options" :name="mobile ? 'chat-options' : undefined" :open="!mobile" @toggle="placeMessageMenu">
                <summary :aria-label="message.role === 'user' ? '这条消息的操作' : '这条回复的操作'"><TsIcon name="ellipsis" :size="18" /></summary>
                <div v-if="message.role === 'user'" class="chat-message-actions">
                  <button data-ui-part="tool" v-if="message.failed && !generationBusy" class="chat-tts-btn chat-action-text" type="button" @click="chat.retryLastTurn()"><TsIcon name="refresh" :size="15" /><span>重试</span></button>
                  <button data-ui-part="tool" class="chat-tts-btn room-copy-message" type="button" :aria-label="copyLabel(message, '复制这条消息')" @click="copyMessage(message)"><TsIcon :name="copiedMessageId === message.id ? 'check' : 'copy'" :size="16" /><span class="chat-action-label" aria-hidden="true">{{ copyLabel(message, '复制') }}</span></button>
                  <button data-ui-part="tool" v-if="canEditMessage(message)" class="chat-tts-btn" type="button" aria-label="编辑并重发这条消息" @click="beginEdit(message)"><TsIcon name="penLine" :size="16" /><span class="chat-action-label" aria-hidden="true">编辑重发</span></button>
                </div>
                <div v-else class="chat-message-actions">
                  <button data-ui-part="tool" class="chat-tts-btn room-copy-message" type="button" :aria-label="copyLabel(message, '复制这条回复')" @click="copyMessage(message)"><TsIcon :name="copiedMessageId === message.id ? 'check' : 'copy'" :size="16" /><span class="chat-action-label" aria-hidden="true">{{ copyLabel(message, '复制') }}</span></button>
                  <button data-ui-part="tool" v-if="canRegenerateMessage(message)" class="chat-tts-btn" type="button" aria-label="重新生成" @click="chat.regenerateReply(message.id)"><TsIcon name="refresh" :size="16" /><span class="chat-action-label" aria-hidden="true">重新生成</span></button>
                  <button data-ui-part="tool" v-if="chat.getShareTurn(message)" class="chat-tts-btn chat-share-btn" type="button" aria-label="分享这轮对话" @click="emit('share', message)">
                    <TsIcon name="external" :size="16" />
                    <span class="chat-action-label" aria-hidden="true">分享</span>
                  </button>
                </div>
              </details>
            </div>
          </div>
          <details v-if="chat.promptTrace?.value" class="room-prompt-trace">
            <summary>{{ $ui('本轮参考') }}</summary>
            <RoomPromptSources :trace="chat.promptTrace.value" />
            <p>{{ $ui('称呼与明确约定') }}：{{ chat.memoryTrace?.value.continuityCount || 0 }}</p>
            <p v-if="chat.promptTrace.value.omittedBlocks.length || chat.promptTrace.value.worldBook.omitted.length">{{ $ui('部分可选参考因篇幅限制未带入。') }}</p>
          </details>
          <div v-if="generationInterrupted" class="chat-generation-notice" :class="generationState.status" :role="generationState.status === 'error' ? 'alert' : 'status'">
            <div class="room-recovery-body">
              <span>{{ generationMessage }}</span>
              <RouterLink v-if="generationState.official && generationState.statusCode === 402" to="/payments">{{ englishRoom ? 'Payment center' : '支付中心' }}</RouterLink>
              <RouterLink v-else-if="generationState.official && generationState.statusCode === 401" :to="{path:'/login', query:{redirect:'/room'}}">{{ englishRoom ? 'Sign in' : '登录' }}</RouterLink>
              <RouterLink v-else-if="[400,401,403,404,422].includes(generationState.statusCode)" to="/room/settings">{{ englishRoom ? 'Chat settings' : '聊天设置' }}</RouterLink>
              <details v-if="generationState.partial" class="room-interrupted-reply">
                <summary>{{ englishRoom ? 'View unfinished reply' : '查看未完成的回复' }}</summary>
                <p>{{ generationState.partial }}</p>
              </details>
            </div>
            <span class="chat-generation-actions">
              <button data-ui-part="tool" class="chat-tts-btn" type="button" :disabled="generationBusy" @click="chat.discardFailedTurn()">放弃这轮</button>
              <button data-ui-part="tool" class="chat-tts-btn chat-generation-retry" type="button" :disabled="generationBusy" @click="chat.retryLastTurn()">重试这轮</button>
            </span>
          </div>
          <div v-else-if="generationState.status === 'preparing' && !chat.messages.value.some((message) => message.pending)" class="chat-generation-notice preparing" role="status">{{ generationMessage }}</div>
        </div>
        <div class="room-transcript-fade" aria-hidden="true"></div>
        <button data-ui-part="tool" v-if="readingHistory && hasConversation" class="room-return-latest" type="button" @click="returnToLatest"><TsIcon name="arrowDown" :size="16" /><span>回到最新消息</span></button>
      </div>
      <ToolbarRoot v-if="!hasConversation && quick" class="room-chat-suggestions" aria-label="聊天开场建议">
        <ToolbarButton v-for="message in quickMessages" :key="message" as-child>
          <TsButton size="sm" @click="useQuickMessage(message)">{{ message }}</TsButton>
        </ToolbarButton>
      </ToolbarRoot>
      <div v-if="memoryRetrievalNotice(chat.memoryTrace?.value, englishRoom)" class="chat-generation-notice room-memory-trace" role="status"
        :title="[chat.memoryTrace?.value.reason, chat.memoryTrace?.value.fallbackReason].filter(Boolean).join(' / ')">
        {{ memoryRetrievalNotice(chat.memoryTrace?.value, englishRoom) }}
      </div>
      <div v-if="chat.diaryRecordingError?.value" class="chat-generation-notice" role="alert">{{ chat.diaryRecordingError.value }}</div>
      <div v-if="chat.memorySaveError?.value" class="chat-generation-notice" role="status">{{ chat.memorySaveError.value }}</div>
      <UploadProgress v-if="chat.imageUploadState" class="room-image-upload" :state="chat.imageUploadState" @dismiss="chat.dismissImageUpload()" />
      <ToolbarRoot v-if="!mobile && deepseekInput?.supported()" class="room-deepseek-toolbar" aria-label="对话能力">
        <ToolbarButton v-for="tool in chatToolSwitches" :key="tool.key" as-child :disabled="generationBusy">
          <TsToggle variant="secondary" :pressed="deepseekInput.features.value[tool.key]" :disabled="generationBusy"
            @update:pressed="deepseekInput.toggle(tool.key)">{{ $ui(tool.label) }}</TsToggle>
        </ToolbarButton>
        <ToolbarButton as-child :disabled="generationBusy || deepseekBusy">
          <TsButton variant="secondary" :disabled="generationBusy || deepseekBusy" @click="selectOcr()">提取文字</TsButton>
        </ToolbarButton>
      </ToolbarRoot>
      <input v-if="deepseekInput?.supported()" ref="ocrInputRef" type="file" hidden aria-label="OCR 提取文字">
      <p v-if="deepseekInput?.recording.value || deepseekInput?.status.value" class="room-deepseek-notice" role="status">{{ deepseekInput.recording.value ? '正在录音，点击「结束录音」转成文字（最长 2 分钟）' : deepseekInput.status.value }}</p>
      <p v-if="deepseekInput?.error.value" class="room-deepseek-notice" role="alert">{{ deepseekInput.error.value }}</p>
      <ul v-if="deepseekInput?.files.value.length" class="room-file-list"><li v-for="file in deepseekInput.files.value" :key="file.id">{{ file.name }} <TsButton variant="secondary" type="button" :aria-label="`移除 ${file.name}`" @click="deepseekInput.remove(file.id)">移除</TsButton></li></ul>
      <p v-if="composerNotice" class="chat-composer-notice" role="status">{{ composerNotice }}</p>
      <div v-if="chat.imageAttachment.value || documentAttachment" class="chat-attachment-tray">
        <div v-if="chat.imageAttachment.value" id="chatImagePreview" class="chat-image-preview">
          <img :src="chat.imageAttachment.value.dataUrl" :alt="chat.imageAttachment.value.name">
          <TsIconButton icon="x" class="chat-remove-attachment" :label="$ui('移除')" @click="chat.clearImage" />
        </div>
        <div v-if="documentAttachment" class="chat-file-preview">
          <span class="chat-file-icon" aria-hidden="true"><TsIcon name="fileText" :size="20" /></span>
          <span class="chat-file-copy"><strong>{{ documentAttachment.name }}</strong><small>{{ formatFileSize(documentAttachment.size) }} · {{ fileSummary(documentAttachment) }}</small></span>
          <TsIconButton icon="x" class="chat-remove-attachment" :label="$ui('移除文件')" @click="attachmentRevision++; documentAttachment = null" />
        </div>
      </div>
      <div class="chat-input-row" :class="{ 'is-busy': generationBusy, 'is-listening': recordingVoice, 'has-attachments-open': mobile && attachmentsOpen }">
        <input ref="imageInputRef" id="chatImageInput" type="file" hidden>
        <input ref="documentInputRef" id="chatFileInput" aria-label="添加对话文件" type="file" hidden>
        <textarea id="chatInput" ref="composerRef" v-model="chat.input.value" rows="1" :aria-label="englishRoom ? 'Message' : '输入消息'" enterkeyhint="send" :placeholder="recordingVoice ? '正在听，请说话…' : englishRoom ? 'Message, Enter to send' : `和${characterName}说点什么…`" @keydown="handleComposerKeydown"></textarea>
        <details v-menu-details ref="attachMenuRef" class="chat-attach-menu" :name="mobile ? 'chat-options' : undefined" :open="!mobile" @toggle="updateAttachments">
          <summary :aria-label="deepseekInput?.supported() ? $ui('对话工具和附件') : $ui('添加图片或文件')"><TsIcon name="plus" :size="22" :stroke-width="2" /></summary>
          <div class="chat-attach-options" :class="{ 'has-chat-tools': mobile && deepseekInput?.supported() }">
            <template v-if="mobile && deepseekInput?.supported()">
              <Toggle v-for="tool in chatToolSwitches" :key="tool.key" class="panel-btn chat-attach-btn" type="button" :model-value="deepseekInput.features.value[tool.key]" :disabled="generationBusy" @update:model-value="deepseekInput.toggle(tool.key)">
                <TsIcon :name="tool.icon" :size="18" /><span>{{ $ui(tool.label) }}</span>
              </Toggle>
              <button data-ui-part="tool" class="panel-btn chat-attach-btn" type="button" :disabled="generationBusy || deepseekBusy" @click="closeAttachMenu(); selectOcr()">
                <TsIcon name="scan" :size="18" /><span>提取文字</span>
              </button>
            </template>
            <button data-ui-part="tool" id="attachImageBtn" class="panel-btn chat-attach-btn" type="button" :disabled="generationBusy || chat.imageUploadState?.active" title="&#19978;&#20256;&#22270;&#29255;" aria-label="&#19978;&#20256;&#22270;&#29255;" @click="pickImage">
              <TsIcon name="image" :size="20" :stroke-width="1.9" />
              <span>&#22270;&#29255;</span>
            </button>
            <button data-ui-part="tool" id="attachFileBtn" class="panel-btn chat-attach-btn" type="button" :disabled="generationBusy" title="上传文件" aria-label="上传文件" @click="pickDocument">
              <TsIcon name="paperclip" :size="20" :stroke-width="1.9" />
              <span>文件</span>
            </button>
          </div>
        </details>
        <Toggle id="voiceInputBtn" class="panel-btn chat-voice-input" type="button" :class="{ 'is-listening': recordingVoice, 'has-attachments-open': mobile && attachmentsOpen }" :model-value="recordingVoice" :disabled="(generationBusy || deepseekInput?.working.value) && !recordingVoice" :title="recordingVoice ? '结束录音' : '语音输入'" :aria-label="recordingVoice ? '结束录音' : '语音输入'" @update:model-value="toggleVoice">
          <span v-if="recordingVoice" class="chat-voice-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <TsIcon v-else name="mic" :size="20" :stroke-width="1.9" />
          <span>{{ recordingVoice ? '停止' : '语音' }}</span>
        </Toggle>
        <span class="room-composer-keyhint">Enter 发送 · Shift + Enter 换行</span>
        <button data-ui-part="tool" v-if="generationStoppable" id="stopChatBtn" class="panel-btn chat-stop-btn" type="button" aria-label="停止生成" title="停止生成" @click="chat.stopGeneration()">
          <span class="chat-stop-icon" aria-hidden="true"></span>
          <span>停止</span>
        </button>
        <button data-ui-part="tool" v-else-if="generationBusy" class="panel-btn chat-stop-btn" type="button" disabled aria-label="正在保存回复"><TsIcon name="loader" :size="18" class="ts-status-loader-icon" /><span>保存中</span></button>
        <button data-ui-part="tool" v-else id="sendChatBtn" class="panel-btn" type="button" :disabled="generationInterrupted || chat.resetting.value || chat.imageUploadState?.active || endChatBusy || deepseekBusy || !canSend" aria-label="发送" @click="sendMessage">
          <TsIcon name="arrowUp" :size="19" :stroke-width="2.3" />
          <span>发送</span>
        </button>
      </div>
      <div class="chat-end-row">
        <button data-ui-part="tool"
          id="endChatBtn"
          class="panel-btn chat-end-btn"
          type="button"
          :class="{ 'is-busy': endChatBusy }"
          :disabled="endChatBusy || chat.sending.value"
          :aria-busy="endChatBusy"
          :aria-label="endChatStatusLabel()"
          @click="chat.openEndChatDialog()"
        >
          <TsIcon v-if="endChatBusy" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
          <TsIcon v-else name="book" :size="15" aria-hidden="true" />
          <span class="chat-end-full-label">{{ endChatBusy ? endChatStatusLabel() : englishRoom ? 'End & journal' : '结束聊天并写日记' }}</span>
          <span class="chat-end-short-label" aria-hidden="true">{{ endChatBusy ? (englishRoom ? 'Writing…' : '生成中') : (englishRoom ? 'Journal' : '写日记') }}</span>
        </button>
        <span class="chat-end-hint">
          {{ sessionTurns ? (englishRoom ? `${sessionTurns} messages saved` : `本次已记录 ${sessionTurns} 条对话`) : (englishRoom ? 'Start a conversation' : '先说几句，再结束聊天') }}
        </span>
        <span class="room-ai-disclaimer">AI 角色对话 · 请理性判断生成内容</span>
      </div>
    </div>

  </RoomPanel>

  <DialogRoot :open="endChat.visible" @update:open="open => { if (!open) onEndChatBackdrop() }">
    <DialogPortal>
      <DialogOverlay class="endchat-backdrop">
        <DialogContent :class="diaryPreviewOpen ? 'diary-preview-card' : 'endchat-card'" data-material="popover"
          @escape-key-down="event => { if (endChatBusy) event.preventDefault() }"
          @pointer-down-outside="event => { if (endChatBusy) event.preventDefault() }">
          <DialogTitle class="sr-only">{{ diaryPreviewOpen ? $ui('{0}的日记', [diaryAuthorName]) : $ui('结束聊天') }}</DialogTitle>
          <template v-if="!diaryPreviewOpen">
            <DialogDescription class="endchat-title">{{ endChat.message }}</DialogDescription>
            <p v-if="endChat.detail" class="endchat-detail">{{ endChat.detail }}</p>
            <div class="endchat-actions">
              <template v-if="endChat.status === 'confirm'">
                <DialogClose as-child><TsButton ref="continueChat" class="ghost-btn">继续聊天</TsButton></DialogClose>
                <TsButton variant="primary" class="primary-btn" @click="chat.confirmEndChat()">确认结束并写日记</TsButton>
                <TsButton class="ghost-btn" @click="chat.confirmEndChatWithoutDiary()">结束但不写日记</TsButton>
              </template>
              <TsButton v-else-if="endChatBusy" variant="primary" class="primary-btn" loading>正在生成日记…</TsButton>
              <template v-else>
                <TsButton variant="primary" class="primary-btn" @click="chat.exportDiaryArchive()">导出存档</TsButton>
                <TsButton v-if="endChat.status === 'error'" class="ghost-btn" @click="chat.confirmEndChat()">重试</TsButton>
                <DialogClose as-child><TsButton class="ghost-btn">关闭</TsButton></DialogClose>
              </template>
            </div>
          </template>
          <template v-else>
            <header class="diary-preview-head">
              <div class="diary-preview-heading">
                <span class="diary-preview-kicker">{{ diaryAuthorName }} · 日记</span>
                <DialogDescription as="strong">{{ endChat.entry.date }} {{ endChat.entry.time }}</DialogDescription>
              </div>
              <DialogClose data-ui="icon" class="diary-preview-close" aria-label="关闭日记" title="关闭日记">
                <TsIcon name="x" :size="20" />
              </DialogClose>
            </header>
            <div class="diary-preview-body"><pre>{{ diaryPreviewText }}</pre></div>
            <footer class="diary-preview-actions">
              <TsButton variant="primary" class="primary-btn" @click="chat.exportDiaryArchive()">导出存档</TsButton>
              <TsButton class="ghost-btn" @click="openDiaryPanel()">打开日记本</TsButton>
              <TsButton class="ghost-btn" @click="chat.closeEndChatDialog()">继续聊天</TsButton>
            </footer>
          </template>
        </DialogContent>
      </DialogOverlay>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.room-prompt-trace { flex: none; color: var(--chat-muted, var(--muted)); font-size: var(--ts-font-size-xs); line-height: 1.6; overflow-wrap: anywhere; }
.room-prompt-trace > summary { width: fit-content; padding-block: .75rem; cursor: pointer; }
.room-prompt-trace > p { margin: .25rem 0; }
.chat-knowledge-sources { display: flex; flex-wrap: wrap; gap: 0.4em; width: fit-content; max-width: 100%; margin-top: 0.5em; padding: 0.35em 0.7em; border: 1px solid var(--ts-border); border-radius: 12px; color: var(--ts-text); background: var(--ts-surface-strong); font-size: 0.85em; line-height: 1.6; }
.chat-knowledge-sources a { color: inherit; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
.room-image-upload.upload-progress-card {
  --panel: var(--ts-surface-strong);
  --text: var(--ts-text);
  --line: var(--ts-border);
  --muted: var(--ts-muted);
  flex: 0 0 auto;
  max-height: min(36dvh, 280px);
  overflow: auto;
  pointer-events: auto;
}
@media (max-width: 767px) {
  .room-image-upload.upload-progress-card { width: calc(100% - 24px); margin: 4px 12px; padding: 10px; gap: 6px; }
}
</style>

<style scoped>
.chat-content.notice-markdown { white-space: normal; }
.room-deepseek-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:.25rem .8rem; padding:.35rem 20px; }
.room-deepseek-toolbar button, .room-file-list button { appearance:none; cursor:pointer; }
.room-deepseek-toolbar button[aria-pressed="true"] { text-decoration:underline; text-underline-offset:5px; }
.room-deepseek-toolbar button:disabled { opacity:.45; cursor:default; }
.room-deepseek-notice { font-size:.78rem; color:var(--ts-muted); margin:.25rem 0; }
.room-file-list { list-style:none; margin:.25rem 0; padding:0; font-size:.8rem; overflow-wrap:anywhere; }
@media(max-width:720px) { .room-deepseek-toolbar { gap:0 .85rem; } .chat-reply-part :deep(pre), .chat-reply-part :deep(code) { background:transparent; border:0; } }
</style>

<style scoped>
.room-recovery-body { flex: 1 1 12rem; min-inline-size: 0; overflow-wrap: anywhere; }
.room-interrupted-reply summary { padding-block: .4rem; cursor: pointer; }
.room-interrupted-reply p { max-block-size: 9rem; overflow: auto; white-space: pre-wrap; }
</style>
