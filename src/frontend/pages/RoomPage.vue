<script setup>
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsToggle from '../components/TsToggle.vue';
import { TabsContent, TabsList, TabsRoot, TabsTrigger, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { onClickOutside, onKeyStroke, useMediaQuery, usePointerSwipe } from '@vueuse/core';
import { takeRoomEntryDraft } from "../services/roomEntryDraft.mjs";
import { computed, nextTick, onMounted, ref, toRefs, watch } from 'vue';
import TsIcon from '../components/TsIcon.vue';
import { apiFetch, getSession, parseResponse } from '../api/client';
import RoomChatPanel from '../components/room/RoomChatPanel.vue';
import RoomDiaryPanel from '../components/room/RoomDiaryPanel.vue';
import RoomNotePanel from '../components/room/RoomNotePanel.vue';
import RoomProfilePanel from '../components/room/RoomProfilePanel.vue';
import RoomStage from '../components/room/RoomStage.vue';
import RoomShareDialog from '../components/room/RoomShareDialog.vue';
import RoomSetupDialog from '../components/room/RoomSetupDialog.vue';
import chatAvatar from '../assets/room/spring-avatar.webp';
import RoomHelpDialog from '../components/room/RoomHelpDialog.vue';
import RoomRelationshipDrawer from '../components/room/RoomRelationshipDrawer.vue';
import { useRoomRelationship } from '../composables/room/useRoomRelationship';
import { roomChatConfigured } from '../services/room/roomOfficialApi.mjs';
import { useRoomState } from '../composables/room/useRoomState';
import { useRoomBackdrop } from '../composables/room/useRoomBackdrop';

const props = defineProps({
  user: { type: Object, default: null },
  shareId: { type: String, default: '' },
  entryActive: { type: Boolean, default: false },
  lang: { type: String, default: 'zh' }
});

const emit = defineEmits(['go', 'room-ready']);
const backdrop = useRoomBackdrop();
const display = backdrop.display;
const room = useRoomState({ animated: display.value.character === 'live' });
const relationship = useRoomRelationship(() => props.user?.id || getSession()?.user?.id || '');
watch(() => !room.loading.active && backdrop.ready.value, ready => {
  if (ready) emit('room-ready', { error: room.live2d.error.value });
}, { flush: 'post' });
const roomStyle = computed(() => ({
  ...backdrop.style.value,
  '--chat-avatar': 'url("' + chatAvatar + '")',
  '--glass': display.value.glass / 100,
  '--message-size': (display.value.bubble / 16) + 'rem'
}));
const mobileRoom = useMediaQuery('(max-width: 767px)');
const { desktopPanel, mobileTool, chatVisible } = toRefs(room.panels);
const detents = ['peek', 'half', 'full'];
const detent = ref('peek'), dragTop = ref(null), conversationSurface = ref(null);
const sheetHandle = ref(null);
let suppressDetentClick = false;
watch(() => room.chat.messages.value.some(message => message.role === 'user'), has => {
  if (has && detent.value === 'peek') detent.value = 'half';
}, { immediate: true });
function cycleDetent() {
  if (suppressDetentClick) { suppressDetentClick = false; return; }
  detent.value = detents[(detents.indexOf(detent.value) + 1) % detents.length];
}
// Pointer capture and cancellation belong to VueUse. The three heights are
// specific to the Live2D composition, including the minimum visible chat area.
let sheetTop, sheetHeight;
const { distanceY } = usePointerSwipe(sheetHandle, {
  threshold: 8,
  onSwipeStart() {
    suppressDetentClick = false;
    sheetTop = conversationSurface.value.offsetTop;
    sheetHeight = conversationSurface.value.parentElement.clientHeight;
  },
  onSwipe() {
    suppressDetentClick = true;
    dragTop.value = Math.max(68, Math.min(sheetHeight - 220, sheetTop - distanceY.value));
  },
  onSwipeEnd(event) {
    if (event.type !== 'pointercancel' && dragTop.value !== null) {
      const ratio = dragTop.value / sheetHeight;
      detent.value = ratio < .2 ? 'full' : ratio < .42 ? 'half' : 'peek';
    }
    dragTop.value = null;
  }
});
watch(mobileRoom, () => { dragTop.value = null; });
function panelKey(event) {
  const index = detents.indexOf(detent.value);
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  detent.value = event.key === 'Home' ? 'peek' : event.key === 'End' ? 'full' : detents[Math.max(0, Math.min(2, index + (event.key === 'ArrowUp' ? 1 : -1)))];
}
const helpOpen = ref(false);
const relationshipOpen = ref(false);
const relationshipTitle = computed(() => props.lang === 'en' ? 'Affinity' : '好感度');
function openRelationship() {
  closeMobileTools();
  relationshipOpen.value = true;
  void relationship.refresh(4);
}
async function closeRelationship() {
  relationshipOpen.value = false;
  await nextTick();
  document.querySelector(mobileRoom.value ? '.room-tools-disclosure > summary' : '.room-desktop-tabs .room-relationship-trigger')?.focus({ preventScroll: true });
}
const configuredForHelp = ref(false);
const completedConversation = computed(() => room.chat.messages.value.some(message =>
  message.role === 'assistant' && !message.pending && !message.failed && message.content?.trim()
  && room.chat.messages.value.some(user => user.role === 'user' && !user.failed && user.turnId === message.turnId)
));
function openHelp() {
  closeMobileTools();
  room.chat.configurationRequired.value = false;
  configuredForHelp.value = hasProvider();
  helpOpen.value = true;
}
function helpNavigate(path) { helpOpen.value = false; emit('go', path); }
async function helpChat() {
  helpOpen.value = false;
  desktopPanel.value = 'chatPanel';
  chatVisible.value = true;
  mobileTool.value = null;
  await nextTick();
  document.getElementById('chatInput')?.focus();
}

function openDiary() {
  if (mobileRoom.value) mobileTool.value = 'diaryPanel';
  else desktopPanel.value = 'diaryPanel';
}
function closeUtility() {
  if (mobileRoom.value) mobileTool.value = null;
  else desktopPanel.value = 'chatPanel';
}
const mobileTools = room.panels.panelButtons.filter(button => button.id !== 'chatPanel');
const companionName = computed(() => room.chat.characterName.value === '八千代辉夜姬' ? '八千代' : room.chat.characterName.value);
const companionStatus = computed(() => display.value.character !== 'live' ? '在这里，陪着你' : room.live2d.error.value ? '角色暂未连接' : room.live2d.ready.value ? '在这里，陪着你' : '正在准备与你见面…');
const mobileToolsMenu = ref(null);
const chatPanel = ref(null);
const mobileSessionBusy = computed(() => room.chat.sending.value || room.chat.resetting.value || room.chat.endChatState.value.status === 'generating');

async function newMobileConversation() {
  closeMobileTools();
  chatVisible.value = true;
  mobileTool.value = null;
  await room.chat.startNewSession();
}

async function showMobileHistory() {
  closeMobileTools();
  chatVisible.value = true;
  mobileTool.value = null;
  await nextTick();
  chatPanel.value?.readEarlierMessages();
}

function endMobileConversation() {
  closeMobileTools();
  chatVisible.value = true;
  mobileTool.value = null;
  room.chat.openEndChatDialog();
}

function closeMobileTools() {
  if (mobileToolsMenu.value) mobileToolsMenu.value.open = false;
}
onClickOutside(mobileToolsMenu, closeMobileTools);
onKeyStroke('Escape', () => {
  if (!mobileToolsMenu.value?.open) return;
  closeMobileTools();
  mobileToolsMenu.value.querySelector('summary')?.focus();
});
function selectMobilePanel(id) {
  mobileTool.value = id || null;
  closeMobileTools();
}

// Only an explicit attempt to start a conversation opens the setup dialog.
// Visitors can see the room and type a draft before selecting a service.
function hasProvider() {
  try { return roomChatConfigured(JSON.parse(localStorage.getItem('roomLLMSettings') || '{}')); }
  catch { return false; }
}
const needsSetup = !props.shareId && !hasProvider();

function readStoredUser() {
  return getSession()?.user || null;
}

const roomUser = computed(() => readStoredUser() || (props.user?.id ? props.user : null));
const roomUserName = computed(() => roomUser.value?.nickname || roomUser.value?.username || roomUser.value?.email || 'Guest');
const roomUserId = computed(() => roomUser.value?.id || roomUser.value?.username || roomUser.value?.email || '');
const shareDialogOpen = ref(false);
const selectedShareTurn = ref(null);

function openConversationShare(message) {
  const turn = room.chat.getShareTurn(message);
  if (!turn) return;
  selectedShareTurn.value = turn;
  shareDialogOpen.value = true;
}

async function loadScene(value, _, onCleanup) {
  const shareId = String(value || '').trim();
  if (!shareId) {
    room.world.initRoomWorld();
    onCleanup(room.world.destroyRoomWorld);
    return;
  }
  // A shared scene belongs to the conversation. Do not request the
  // reader's position or let a previous share replace the active one.
  const controller = new AbortController();
  let disposed = false;
  const deadline = setTimeout(() => controller.abort(), 15000);
  onCleanup(() => {
    disposed = true;
    controller.abort();
    clearTimeout(deadline);
  });
  try {
    const response = await apiFetch(`/api/room/shares/${encodeURIComponent(shareId)}`, {
      cache: 'no-store', signal: controller.signal
    });
    const result = await parseResponse(response);
    if (disposed) return;
    if (!response.ok || !result.success) throw new Error(result.message || '分享内容不存在');
    room.world.applySharedWorld(result.data.scene || {});
    room.chat.showSharedConversation(result.data);
    chatVisible.value = true;
    mobileTool.value = null;
  } catch (error) {
    if (disposed) return;
    const message = controller.signal.aborted ? '分享内容无法加载' : error.message || '分享内容无法加载';
    room.chat.addMessage('system', message, { shareable: false });
  } finally { clearTimeout(deadline); }
}

onMounted(() => {
  watch(() => props.shareId, loadScene, { immediate: true });
  if (!props.shareId) {
    const draft = takeRoomEntryDraft();
    if (draft) room.chat.input.value = draft;
  }
});
</script>

<template>
  <main data-ui-layout="scene"
    class="room-page room-conversation-layout"
    tabindex="-1"
    :class="{ 'room-companion-only': mobileRoom && !chatVisible }"
    aria-label="&#31169;&#20154;&#23621;&#25152;"
    :data-room-user-id="roomUserId"
    :data-room-user-name="roomUserName"
    :data-time-phase="backdrop.scene.value.time"
    :data-season="backdrop.scene.value.season"
    :data-room-scene="backdrop.scene.value.key"
    :data-room-rebuilt="room.live2d.rebuilt.value || undefined"
    :data-display="display.character"
    :data-side="display.layout"
    :data-weather="room.world.world.value.weather"
    :data-pane="detent"
    :style="[roomStyle, dragTop === null ? null : { '--room-drag': dragTop + 'px' }]"
    :aria-busy="room.loading.active"
  >
    <TsButtonLink v-if="mobileRoom ? chatVisible && !mobileTool : desktopPanel === 'chatPanel'"
      class="ts-skip-link" data-native-navigation href="#room-chat-workspace">跳至对话区</TsButtonLink>
    <div v-if="shareId" class="room-site-links">
      <a class="room-home-link" :aria-label="lang === 'en' ? 'Back to home' : '返回月读'" href="/hub" @click.prevent="emit('go', '/hub')"><TsIcon name="arrowLeft" :size="18" /><span>{{ lang === 'en' ? 'Back to the moon' : '返回月读' }}</span></a>
    </div>
    <div class="room-backdrop" aria-hidden="true"></div>

    <header class="room-mobile-header">
      <details ref="mobileToolsMenu" class="room-tools-disclosure">
        <summary aria-label="房间功能"><TsIcon name="message" :size="22" /></summary>
        <nav class="room-mobile-tools ui-action-list" aria-label="房间功能">
          <span class="room-tools-heading">这一刻，慢慢聊</span>
          <TsButton variant="ghost" v-if="!shareId" type="button" @click="openHelp"><TsIcon name="helpCircle" :size="18" /><span>开始使用与发现功能</span></TsButton>
          <TsButton variant="ghost" v-if="!shareId" class="room-relationship-trigger" type="button" :aria-expanded="relationshipOpen" @click="openRelationship"><TsIcon name="heart" :size="18" /><span>{{ relationshipTitle }}</span></TsButton>
          <TsButton variant="ghost" type="button" :disabled="mobileSessionBusy" @click="newMobileConversation"><TsIcon name="plus" :size="18" /><span>{{ room.chat.resetting.value ? '正在新建' : '新建会话' }}</span></TsButton>
          <TsButton variant="ghost" type="button" @click="showMobileHistory"><TsIcon name="undo" :size="18" /><span>查看对话开头</span></TsButton>
          <ToggleGroupRoot class="room-tool-options" type="single" orientation="vertical" :model-value="mobileTool"
            aria-label="房间工作区" @update:model-value="selectMobilePanel">
            <ToggleGroupItem v-for="button in mobileTools" :key="button.id" data-ui="ghost" :value="button.id">
              <TsIcon :name="button.icon" :size="18" /><span>{{ $ui(button.label) }}</span>
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <TsButton variant="ghost" type="button" :disabled="mobileSessionBusy" aria-label="结束聊天" @click="endMobileConversation"><TsIcon name="book" :size="18" /><span>结束并写日记</span></TsButton>
          <TsButton variant="ghost" type="button" @click="closeMobileTools(); room.music.toggleShell()"><TsIcon name="audioLines" :size="18" /><span>房间音乐</span></TsButton>
          <TsButton variant="ghost" type="button" @click="closeMobileTools(); emit('go', '/growth')"><TsIcon name="sparkles" :size="18" /><span>月契成长</span></TsButton>
          <TsToggle variant="ghost" type="button" :pressed="!chatVisible" @update:pressed="closeMobileTools(); chatVisible = !$event"><TsIcon :name="chatVisible ? 'maximize' : 'message'" :size="18" /><span>{{ chatVisible ? '安静陪伴' : '返回聊天' }}</span></TsToggle>
        </nav>
      </details>
      <a class="room-mobile-settings" href="/room/settings" aria-label="房间设置与长期记忆" @click.prevent="emit('go', '/room/settings')"><TsIcon name="settings" :size="20" /><span>设置</span></a>
    </header>
    <RoomStage :display="display.character" :live2d="room.live2d" :character-name="room.stageCharacterName.value" :music="room.music" :weather="room.world.weatherCard.value" :scene="backdrop.scene.value" @settings="emit('go', '/room/settings')" />

    <TabsRoot as-child :model-value="mobileRoom ? 'chatPanel' : desktopPanel" :unmount-on-hide="false"
      @update:model-value="desktopPanel = $event">
      <div ref="conversationSurface" class="room-conversation-surface" :data-detent="detent" :class="{ 'is-resizing': dragTop !== null }" :style="dragTop !== null ? { '--sheet-top': `${dragTop}px` } : undefined">
        <button data-ui-part="canvas" v-if="mobileRoom" class="room-sheet-handle" type="button" :aria-label="`${lang === 'en' ? 'Resize chat panel' : '调整聊天面板高度'} · ${detent}`" @click="cycleDetent" @keydown="panelKey" ref="sheetHandle"><span></span></button>
        <section class="room-companion-bar" aria-label="角色与房间工具">
          <div class="room-companion-identity" :class="{ 'is-ready': room.live2d.ready.value, 'is-offline': room.live2d.error.value }">
            <img :src="chatAvatar" alt="" width="42" height="42" data-image-bloom="subtle">
            <span class="room-companion-avatar" aria-hidden="true"></span>
            <div><h1>{{ companionName }}{{ $ui('房间') }}</h1><p :class="{ 'is-ready': room.live2d.ready.value || display.character !== 'live' }">{{ companionStatus }}</p></div>
          </div>
        </section>
        <nav class="room-desktop-tabs" aria-label="房间功能">
          <TabsList class="room-tabs-track" aria-label="房间工作区">
            <TabsTrigger data-ui-part="navigation" v-for="tab in room.panels.panelButtons" :key="tab.id"
              :id="`room-tab-${tab.id}`" :value="tab.id" :aria-label="$ui(tab.label)" :title="$ui(tab.label)">
              <TsIcon :name="tab.icon" :size="16" /><span>{{ $ui(tab.label) }}</span>
            </TabsTrigger>
          </TabsList>
          <button data-ui-part="tool" v-if="!shareId" class="room-desktop-help" type="button" aria-label="开始使用与发现功能" title="开始使用与发现功能" @click="openHelp"><TsIcon name="helpCircle" :size="18" /></button>
          <button data-ui-part="tool" v-if="!shareId" class="room-relationship-trigger" type="button" :aria-label="relationshipTitle" :title="relationshipTitle" :aria-expanded="relationshipOpen" @click="openRelationship"><TsIcon name="heart" :size="18" /></button>
          <a class="room-desktop-settings" href="/room/settings" aria-label="房间设置与长期记忆" title="房间设置与长期记忆" @click.prevent="emit('go', '/room/settings')"><TsIcon name="settings" :size="18" /></a>
        </nav>
        <TabsContent id="room-chat-workspace" value="chatPanel" class="room-chat-workspace" tabindex="-1">
          <RoomChatPanel
            ref="chatPanel"
            :chat="room.chat"
            :mobile="mobileRoom"
            :needs-setup="needsSetup"
            :quick="display.quick"
            @setup="room.chat.configurationRequired.value = true"
            @close="chatVisible = false"
            @share="openConversationShare"
            @growth="emit('go', '/growth')"
            @open-diary="openDiary"
            @help="openHelp"
          />
        </TabsContent>
        <TabsContent v-for="tab in mobileTools" :key="tab.id" :value="tab.id" :id="`room-pane-${tab.id}`"
          class="room-utility-workspace" tabindex="-1" />
      </div>
    </TabsRoot>
    <Teleport defer :to="desktopPanel === 'chatPanel' ? '#room-chat-workspace' : `#room-pane-${desktopPanel}`" :disabled="mobileRoom">
      <RoomDiaryPanel
        v-if="(mobileRoom ? mobileTool : desktopPanel) === 'diaryPanel'"
        :diary="room.diary"
        @close="closeUtility"
      />
      <RoomProfilePanel
        v-if="(mobileRoom ? mobileTool : desktopPanel) === 'profilePanel'"
        :profile="room.profile.profile"
        @close="closeUtility"
        @save="room.profile.saveProfile()"
      />
      <RoomNotePanel
        v-if="(mobileRoom ? mobileTool : desktopPanel) === 'notePanel'"
        :note="room.note.note"
        @close="closeUtility"
        @save="room.note.saveNote()"
      />
    </Teleport>
    <RoomSetupDialog
      :open="!entryActive && room.chat.configurationRequired.value"
      @close="room.chat.configurationRequired.value = false"
      @configure="room.chat.configurationRequired.value = false; emit('go', '/room/settings?setup=1')"
      @explore="openHelp"
    />
    <RoomHelpDialog :open="helpOpen" :configured="configuredForHelp" :completed="completedConversation" @close="helpOpen = false" @go="helpNavigate" @chat="helpChat" @diary="helpOpen = false; openDiary()" />
    <RoomRelationshipDrawer v-if="!shareId" :open="relationshipOpen" :relationship="relationship" :lang="lang" @open="openRelationship" @close="closeRelationship" />
    <RoomShareDialog
      :key="selectedShareTurn?.turnId"
      :open="shareDialogOpen"
      :turn="selectedShareTurn"
      :scene="room.world.world.value"
      :lang="lang"
      @close="shareDialogOpen = false"
    />
  </main>
</template>
