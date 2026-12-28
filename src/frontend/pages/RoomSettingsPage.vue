<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute } from 'vue-router';
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsIconButton from '../components/TsIconButton.vue';
import TsIcon from '../components/TsIcon.vue';
import { roomSettingsNavigation, roomSettingsSearch } from '../constants/room/settingsNavigation';
import { uiText } from '../i18n/runtime';
import { writeJson } from '../services/room/roomStorage';
import { diaryArchiveKey } from '../services/room/roomDiaryArchive';
import { refreshRoomMemorySync } from '../services/room/roomMemorySync';
import { useSettingsPanels } from '../composables/room/useSettingsPanels';
import { useChatModelSettings } from '../composables/room/settings/useChatModelSettings';
import { useVoiceSettings } from '../composables/room/settings/useVoiceSettings';
import { useMemorySettings } from '../composables/room/settings/useMemorySettings';
import { useDiarySettings } from '../composables/room/settings/useDiarySettings';
import { useKnowledgeSettings } from '../composables/room/settings/useKnowledgeSettings';
import { useToolsSettings } from '../composables/room/settings/useToolsSettings';
import { useLive2DSettings } from '../composables/room/settings/useLive2DSettings';
import RoomScenePicker from '../components/room/settings/RoomScenePicker.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import { useAppearanceSettings } from '../composables/room/settings/useAppearanceSettings';

const props = defineProps({
  user: { type: Object, default: null }
});

const emit = defineEmits(['go']);

const route = useRoute();
const activeSection = ref(route.query.setup === '1' ? 'llm' : roomSettingsNavigation.some(item => item.id === route.query.section) ? route.query.section : 'overview');
const settingsSearch = ref('');
const guidedSetup = ref(route.query.setup === '1');
const resumeSiteSetup = guidedSetup.value && route.query.service === 'site';
const setupStep = ref(resumeSiteSetup ? 2 : 1);
const savingSettings = ref(false);
const settingsPanel = ref(null);
const settingsNavigation = roomSettingsNavigation;
const toast = reactive({ text: '', type: 'success', visible: false });
const testDialog = reactive({ visible: false, target: '', status: 'idle', title: '', message: '', detail: '' });
let toastTimer = 0;

const savedSections = reactive({});
const settingsSections = ['model', 'llm', 'tts', 'memory', 'knowledge', 'mcp', 'diary'];
function sectionSnapshot(section) {
  const value = { model, llm, tts, memory: { enabled: memory.enabled, retrievalLimit: memory.retrievalLimit }, knowledge: { enabled: knowledge.enabled, siteEnabled: knowledge.siteEnabled, entries: knowledge.entries }, mcp, diary: diary.persona }[section];
  return JSON.stringify(value);
}
function rememberSaved(section) { savedSections[section] = sectionSnapshot(section); }
const pendingSections = computed(() => settingsSections.filter((section) => savedSections[section] !== undefined && savedSections[section] !== sectionSnapshot(section)));

// Each domain owns its drafts and subscriptions. Save, undo and leave
// decisions always consider the entire workspace, including hidden panels.
const actions = { showToast, openTestDialog, persistSettings, rememberSaved };
const chatSettings = useChatModelSettings({ ...actions, sectionSnapshot, testDialog });
const {
  llm, connectionCheck, llmSetupReady, testedConnectionStatus, connectionStatusText, showOllamaRepairAction,
  copyOllamaRepairCommand, saveLLM, setupLlmMode, officialSupply, queueModelCatalogRefresh
} = chatSettings;

// Choosing the site as a guest is a navigation choice, not a model edit.
// Leave the actual form (including any provider key) intact until sign-in.
const pendingSiteLogin = ref(false);
const needsSiteLogin = computed(() => guidedSetup.value && !props.user?.id
  && (pendingSiteLogin.value || setupLlmMode.value === 'site'));
const setupHint = computed(() => {
  if (setupStep.value === 1) return '选择适合你的连接方式';
  if (setupStep.value === 3) return connectionStatusText.value;
  if (needsSiteLogin.value) return '登录后继续选择模型';
  return llmSetupReady.value ? '信息已填写，可以继续' : '请填写当前服务所需的信息';
});
function selectChatMode(mode) {
  pendingSiteLogin.value = guidedSetup.value && !props.user?.id && mode === 'site';
  if (!pendingSiteLogin.value) chatSettings.panel.chooseSetupLlmMode(mode);
}

const voiceSettings = useVoiceSettings({ ...actions, props, testDialog });
const {
  tts, ttsDrafts, saveTTS
} = voiceSettings;

const memorySettings = useMemorySettings(actions);
const {
  memory, memoryChoice, memoryModeLabel, memoryLocationText, memorySourceMode, canUseServerMemory,
  memorySavePending, hasMemoryDraft, roomUser, refreshMemoryChoice, chooseMemorySource,
  cancelMemoryEdit, saveMemoryEdit, loadVisibleMemories, saveMemory, onRoomMemoryUpdated,
  ROOM_MEMORY_UPDATED_KEY, resetMemoryIdentity
} = memorySettings;

const diarySettings = useDiarySettings({ ...actions, pendingSections });
const {
  diary, loadDiaryArchive, syncDiarySettings, saveDiaryPersona
} = diarySettings;

const knowledgeSettings = useKnowledgeSettings(actions);
const {
  dialoguePanel, knowledge, hasKnowledgeDraft, knowledgeDraftOpen, saveKnowledge
} = knowledgeSettings;

const toolSettings = useToolsSettings(actions);
const {
  mcp, saveMCP
} = toolSettings;

const liveSettings = useLive2DSettings(actions);
const {
  syncLive2DDebugState
} = liveSettings;

const appearanceSettings = useAppearanceSettings(actions);
const {
  model, saveModel, display, displayError, updateDisplay
} = appearanceSettings;

const hasUnsavedSettings = computed(() => pendingSections.value.length > 0 || hasKnowledgeDraft.value || hasMemoryDraft.value || Boolean(dialoguePanel.value?.dirty));
const { currentPanel, panelLoading, panelError, needsRefresh, loadPanel, warmPanel } = useSettingsPanels(activeSection, {
  llm: {
    ...chatSettings.panel, guidedSetup, setupStep, emit, needsSiteLogin, hasUnsavedSettings,
    setupLlmMode: computed(() => needsSiteLogin.value ? 'site' : setupLlmMode.value),
    chooseSetupLlmMode: selectChatMode
  },
  tts: { ...voiceSettings.panel, user: computed(() => props.user), activeSection },
  memory: memorySettings.panel,
  diary: diarySettings.panel,
  knowledge: { ...knowledgeSettings.panel, roomUser },
  mcp: toolSettings.panel,
  debug: liveSettings.panel,
  model: appearanceSettings.panel
});

const filteredSettingsGroups = computed(() => ['基础与陪伴', '房间个性化', '进阶功能'].map(groupId => ({
  label: uiText(groupId),
  items: settingsNavigation.filter(item => item.group === groupId && `${uiText(item.label)} ${item.label} ${item.keywords}`.toLowerCase().includes(settingsSearch.value.trim().toLowerCase()))
})).filter(group => group.items.length));
const currentSection = computed(() => settingsNavigation.find(item => item.id === activeSection.value) || { label: uiText('全部设置'), icon: 'grid' });
const searchResults = computed(() => {
  const query = settingsSearch.value.trim().toLowerCase();
  return query ? roomSettingsSearch.filter(item => `${uiText(item.label)} ${item.words} ${uiText(settingsNavigation.find(section => section.id === item.section).label)}`.toLowerCase().includes(query)) : [];
});
function sectionDirty(id) { return pendingSections.value.includes(id) || (id === 'knowledge' && (hasKnowledgeDraft.value || dialoguePanel.value?.dirty)) || (id === 'memory' && hasMemoryDraft.value); }
async function openSearchResult(item) {
  await selectSettingsSection(item.section);
  if (item.section !== activeSection.value) return;
  const article = settingsPanel.value?.querySelector(`#room-${item.section === 'debug' ? 'live2d-debug' : item.section + '-settings'}`);
  const target = article?.querySelector(item.selector) || article;
  for (let node = target; node && node !== article; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
  await nextTick();
  target?.scrollIntoView({ block: 'center', behavior: 'auto' });
  // Preserve the tab stop of native fields and buttons when jumping to a result.
  if (target && target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
  target?.focus({ preventScroll: true });
  target?.classList.add('settings-search-target');
  setTimeout(() => target?.classList.remove('settings-search-target'), 1800);
}
watch(() => route.query.section, id => { if (id !== undefined) void selectSettingsSection(id); });

function refreshSettingsPage() {
  if (!hasUnsavedSettings.value && !savingSettings.value && !memoryChoice.pending) window.location.reload();
}

async function selectSettingsSection(id) {
  if (id !== 'overview' && !settingsNavigation.some(item => item.id === id)) return;
  if (id === 'overview') {
    guidedSetup.value = false;
    pendingSiteLogin.value = false;
  }
  settingsSearch.value = '';
  activeSection.value = id;
  const loading = loadPanel(id);
  if (id === 'llm') chatSettings.start();
  if (id === 'memory' && !memory.managerOpen) {
    memory.managerOpen = true;
    void loadVisibleMemories();
  }
  await loading;
  if (activeSection.value !== id) return;
  await nextTick();
  settingsPanel.value?.scrollIntoView({ block: 'start', behavior: 'auto' });
  settingsPanel.value?.focus({ preventScroll: true });
}

async function startGuidedSetup() {
  guidedSetup.value = true;
  setupStep.value = 1;
  await selectSettingsSection('llm');
}
async function moveSetupStep(step) {
  toast.visible = false;
  setupStep.value = step;
  await nextTick();
  settingsPanel.value?.scrollIntoView({ block: 'start', behavior: 'auto' });
  settingsPanel.value?.focus({ preventScroll: true });
}
function finishGuidedSetup() {
  if (connectionCheck.status === 'loading' || !llmSetupReady.value) return;
  if (saveLLM(false)) emit('go', '/room');
}

function openSettingsMusic(event) {
  // Safari does not focus buttons on tap; retain the opener for modal dismissal.
  event.currentTarget.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent('tsukuyomi:music-open'));
}
function showToast(text, type = 'success') {
  toast.text = text;
  toast.type = type;
  toast.visible = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.visible = false;
  }, 3200);
}

function openTestDialog(target, status, title, message, detail = '') {
  testDialog.visible = true;
  testDialog.target = target;
  testDialog.status = status;
  testDialog.title = title;
  testDialog.message = message;
  testDialog.detail = detail;
}

function testDialogTargetLabel(target = testDialog.target) {
  if (target === 'llm') return 'LLM';
  if (target === 'tts') return 'TTS';
  if (target === 'mcp') return 'MCP';
  if (target === 'live2d') return 'Live2D';
  return '连接测试';
}

function testStatusLabel(status) {
  return status === 'loading' ? '测试中' : status === 'success' ? '成功' : status === 'warning' ? '注意' : '失败';
}

function loadSettings() {
  appearanceSettings.restore();
  chatSettings.restore();
  voiceSettings.restore();
  memorySettings.restore();
  knowledgeSettings.restore();
  toolSettings.restore();
  loadDiaryArchive();
  settingsSections.forEach(rememberSaved);
  memorySettings.loadMemoryCount();
  if (memory.managerOpen) loadVisibleMemories();
}

function discardSettings() {
  if (!hasUnsavedSettings.value || savingSettings.value || memorySavePending.value) return;
  if (!window.confirm('放弃尚未保存的修改，恢复到上次保存的设置？已保存的记忆和条目不会撤销。')) return;
  cancelMemoryEdit();
  dialoguePanel.value?.cancel();
  loadSettings();
  knowledgeDraftOpen.value = false;
  ttsDrafts.clear();
  showToast('已恢复到上次保存的设置');
}
function persistSettings(key, value, label) {
  try {
    writeJson(key, value);
    return true;
  } catch (error) {
    showToast(`${label}保存失败：浏览器存储不可用或空间不足。修改仍保留在表单中，请重试。`, 'error');
    return false;
  }
}

async function saveAllSettings() {
  if (savingSettings.value || memorySavePending.value || memoryChoice.pending) return false;
  savingSettings.value = true;
  try {
    if (dialoguePanel.value?.loading || (dialoguePanel.value?.dirty && !dialoguePanel.value.save())) {
      await selectSettingsSection('knowledge');
      return false;
    }
    const sections = new Set(pendingSections.value);
    if (hasKnowledgeDraft.value) sections.add('knowledge');
    const actions = { model: saveModel, llm: () => saveLLM(false), tts: () => saveTTS(false), memory: saveMemory, knowledge: () => saveKnowledge(false), mcp: () => saveMCP(false), diary: saveDiaryPersona };
    for (const section of sections) {
      if (actions[section]() === false) {
        await selectSettingsSection(section);
        return false;
      }
    }
    if (hasMemoryDraft.value && !(await saveMemoryEdit())) {
      await selectSettingsSection('memory');
      return false;
    }
    showToast('所有修改已保存');
    return true;
  } finally {
    savingSettings.value = false;
  }
}

function warnBeforeUnload(event) {
  if (!hasUnsavedSettings.value) return;
  event.preventDefault();
  event.returnValue = '';
}
const leaveDialog = ref(false);
let resolveLeave = null;
async function finishLeave(action) {
  if (action === 'save' && !(await saveAllSettings())) { finishLeave('stay'); return; }
  leaveDialog.value = false;
  resolveLeave?.(action !== 'stay');
  resolveLeave = null;
}
onBeforeRouteLeave(() => {
  if (memoryChoice.pending || savingSettings.value || memorySavePending.value) return false;
  if (!hasUnsavedSettings.value) return true;
  if (resolveLeave) return false;
  leaveDialog.value = true;
  return new Promise(resolve => { resolveLeave = resolve; });
});

function onRoomSettingsStorageEvent(event) {
  syncLive2DDebugState();
  if (event?.key === 'tsukuyomi_user' || event?.key === 'admin_user') {
    refreshRoomMemorySync();
    loadDiaryArchive();
    resetMemoryIdentity();
  }
  if (event?.key?.startsWith('roomMemorySource:')) resetMemoryIdentity();
  if (event?.key === diaryArchiveKey() && !pendingSections.value.includes('diary')) loadDiaryArchive();
  if (event?.key === ROOM_MEMORY_UPDATED_KEY || event?.key === 'tsukuyomi_user' || event?.key === 'admin_user') {
    onRoomMemoryUpdated();
  }
}

watch(() => props.user?.id || '', (userId, previousUserId) => {
  if (userId === previousUserId) return;
  officialSupply.dashboard = null;
  if (setupLlmMode.value === 'site') queueModelCatalogRefresh();
  else if (userId && pendingSiteLogin.value) selectChatMode('site');
  refreshRoomMemorySync();
  resetMemoryIdentity();
  loadDiaryArchive();
  void syncDiarySettings();
});

onMounted(() => {
  if (activeSection.value === 'memory') memory.managerOpen = true;
  loadSettings();
  if (resumeSiteSetup) selectChatMode('site');
  memorySettings.start();
  if (activeSection.value === 'llm') chatSettings.start();
  diarySettings.start();
  liveSettings.start();
  window.addEventListener('storage', onRoomSettingsStorageEvent);
  window.addEventListener('beforeunload', warnBeforeUnload);
});

onBeforeUnmount(() => {
  window.removeEventListener('storage', onRoomSettingsStorageEvent);
  window.removeEventListener('beforeunload', warnBeforeUnload);
  clearTimeout(toastTimer);
});
</script>

<template>
  <main data-ui-layout="workspace" class="page edition-page room-settings-page" :class="{ 'settings-overview': activeSection === 'overview', 'has-savebar': activeSection !== 'overview' || hasUnsavedSettings }">
    <header class="settings-page-heading section-heading">
      <TsSectionHeading :title="uiText('房间设置')" prefix="Room" section="Settings" />
      <div class="settings-heading-actions heading-tools">
        <span v-if="displayError" class="scene-error" role="alert">未能保存外观</span>
        <span v-else-if="!hasUnsavedSettings && activeSection === 'overview'" class="scene-saved"><TsIcon name="check" :size="16" />已保存到本机</span>
        <TsIconButton v-if="activeSection !== 'overview'" :label="$ui('打开音乐')" icon="audioLines" @click="openSettingsMusic" />
      <TsButtonLink variant="secondary" class="ghost-btn" href="/room" @click.prevent="emit('go', '/room')">
        <TsIcon name="arrowLeft" :size="17" />返回房间
      </TsButtonLink>
      </div>
    </header>
    <section v-if="roomUser?.id && activeSection === 'memory'" class="memory-source-status settings-note" role="status">
      <TsIcon name="shield" :size="18" />
      <div>
        <strong>当前记忆来源：{{ memorySourceMode === 'local' ? '本地数据' : '云端数据' }}</strong>
        <p>{{ memoryLocationText }}</p>
      </div>
      <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="memoryChoice.pending || memoryChoice.loading" @click="refreshMemoryChoice(true)">重新选择</TsButton>
    </section>
    <section v-if="roomUser?.id && memoryChoice.visible" class="memory-source-choice room-settings-card" aria-labelledby="memory-source-heading" :aria-busy="memoryChoice.pending || memoryChoice.loading">
      <div class="room-card-head">
        <span class="room-card-icon"><TsIcon name="bookmark" :size="23" /></span>
        <div><h2 id="memory-source-heading">登录后，如何使用这台设备的记忆？</h2>
          <p>登录前的访客记忆 {{ memoryChoice.guestRows.length }} 条<span v-if="memoryChoice.localCount"> · 当前账号的本地记忆 {{ memoryChoice.localCount }} 条</span> · 云端记忆 {{ memoryChoice.cloudCount == null ? '待读取' : `${memoryChoice.cloudCount} 条` }}</p>
        </div>
      </div>
      <div class="memory-source-options">
        <TsButton variant="secondary" class="ghost-btn" type="button" aria-label="使用本地数据" :disabled="memoryChoice.pending || memoryChoice.loading" @click="chooseMemorySource('local')">
          <strong>使用本地数据</strong><span>在当前浏览器使用本地记忆。云端原有记忆保留，新记忆不上传。</span>
        </TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" aria-label="合并本地与云端数据" :disabled="memoryChoice.pending || memoryChoice.loading" @click="chooseMemorySource('merge')">
          <strong>合并本地与云端数据</strong><span>将本地记忆导入当前账号，保留云端记忆并去重，其他设备也能使用。</span>
        </TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" aria-label="使用云端数据" :disabled="memoryChoice.pending || memoryChoice.loading" @click="chooseMemorySource('cloud')">
          <strong>使用云端数据</strong><span>继续使用账号已有记忆，本地原件保留，不导入。</span>
        </TsButton>
      </div>
      <p class="field-hint">选择仅针对当前账号和浏览器；清理浏览器数据会丢失本地记忆。稍后可通过“重新选择”调整。</p>
      <p v-if="memoryChoice.progress" class="field-hint" role="status">{{ memoryChoice.progress }}</p>
      <div v-if="memoryChoice.error" class="field-hint error" role="alert">{{ memoryChoice.error }} <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="memoryChoice.pending" @click="refreshMemoryChoice(true)">重新读取</TsButton></div>
    </section>
    <section v-if="guidedSetup" class="settings-welcome settings-first-use" aria-label="首次聊天配置">
      <div><strong>第一次聊天，跟着这三步就好</strong><p>语音、记忆和外观可以稍后设置。当前填写的内容会保留到你离开页面。</p>
        <ol class="settings-flow"><li v-for="(label, index) in ['选择服务', '填写连接信息', '测试并保存']" :key="label" :aria-current="setupStep === index + 1 ? 'step' : undefined"><b>{{ index + 1 }}</b>{{ label }}</li></ol>
      </div>
      <TsButton variant="secondary" type="button" class="ghost-btn" @click="selectSettingsSection('overview')">查看全部设置</TsButton>
    </section>
    <div class="settings-workspace" :class="{ 'settings-guided': guidedSetup }">
      <div v-if="!guidedSetup" class="settings-detail-toolbar">
        <TsButton v-if="activeSection !== 'overview' || settingsSearch.trim()" variant="secondary" @click="selectSettingsSection('overview')"><TsIcon name="arrowLeft" :size="16" />全部设置</TsButton>
        <form class="settings-search" role="search" @submit.prevent><TsIcon name="search" :size="17" /><input v-model="settingsSearch" type="search" @keydown.esc="!$event.isComposing && (settingsSearch = '')" autocomplete="off" aria-label="搜索设置" placeholder="搜索设置" /></form>
      </div>
      <aside
        v-if="!guidedSetup" id="settings-navigation"
        class="settings-navigation"
      >
        <button data-ui-part="navigation" class="settings-nav-button" :class="{ active: activeSection === 'overview' }" :aria-current="activeSection === 'overview' ? 'page' : undefined" type="button" @click="selectSettingsSection('overview')"><TsIcon name="grid" :size="18" />设置总览</button>
        <nav aria-label="设置分类">
          <section v-for="group in filteredSettingsGroups" :key="group.label">
            <h2>{{ group.label }}</h2>
            <button data-ui-part="navigation"
              v-for="item in group.items"
              :key="item.id"
              type="button"
              class="settings-nav-button"
              :aria-description="sectionDirty(item.id) ? $ui('有未保存修改') : undefined"
              :class="{ active: activeSection === item.id }"
              :aria-current="activeSection === item.id ? 'page' : undefined"
              @pointerdown.left="warmPanel(item.id)" @keydown.space="warmPanel(item.id)"
              @click="selectSettingsSection(item.id)"
            >
              <TsIcon :name="item.icon" :size="18" /><span>{{
                $ui(item.label)
              }}</span
              ><small v-if="item.badge">{{ item.badge }}</small
              ><span
                v-if="sectionDirty(item.id)"
                class="settings-unsaved-mark"
                aria-hidden="true"
              ></span>
            </button>
          </section>
          <p v-if="!filteredSettingsGroups.length" class="field-hint">
            没有匹配的设置，试试“语音”或“密钥”。
          </p>
        </nav>
        <div class="settings-nav-help">
          <TsIcon name="helpCircle" :size="18" />
          <div>
            <small>第一次配置？</small
            ><TsButton variant="secondary"
              class="ghost-btn settings-text-btn"
              type="button"
              @click="
                startGuidedSetup();
              "
            >
              查看配置指引<TsIcon name="arrowRight" :size="14" />
            </TsButton>
          </div>
        </div>
      </aside>
      <div
        ref="settingsPanel"
        class="settings-main"
        role="region"
        tabindex="-1"
        :aria-label="$ui(currentSection.label)"
      >
        <section v-if="settingsSearch.trim()" class="settings-results room-settings-card" aria-label="搜索结果">
          <p v-if="!searchResults.length" role="status">没有匹配的设置，试试“语音”或“密钥”。</p>
          <button data-ui-part="row" v-for="item in searchResults" :key="item.label" type="button" @click="openSearchResult(item)"><span><strong>{{ $ui(item.label) }}</strong><small>{{ $ui(settingsNavigation.find(section => section.id === item.section).label) }}</small></span><TsIcon name="arrowRight" :size="18" /></button>
        </section>
        <section v-show="activeSection === 'overview' && !settingsSearch.trim()" class="settings-home" aria-label="设置总览">
          <RoomScenePicker v-if="activeSection === 'overview' && !settingsSearch.trim()" :model="model" :display="display"
            @change="updateDisplay" @customize="selectSettingsSection('model')" @enter="emit('go', '/room')" />
          <div class="settings-category-grid">
            <button data-ui-part="row" v-for="item in settingsNavigation" :key="item.id" class="settings-category-card"
              type="button" :aria-label="$ui(item.label)" :aria-description="sectionDirty(item.id) ? $ui('有未保存修改') : undefined"
              @pointerdown.left="warmPanel(item.id)" @keydown.space="warmPanel(item.id)"
              @click="selectSettingsSection(item.id)">
              <span class="settings-category-icon"><TsIcon :name="item.icon" :size="22" /></span>
              <span><strong>{{ $ui(item.label) }}</strong><small>{{ $ui(item.summary) }}</small></span>
              <span v-if="sectionDirty(item.id)" class="settings-unsaved-mark" aria-hidden="true"></span><TsIcon v-else name="chevronRight" :size="16" />
            </button>
          </div>
          <div class="settings-home-help"><TsIconButton v-if="activeSection === 'overview'" :label="$ui('打开音乐')" icon="audioLines" @click="openSettingsMusic" /><TsIcon name="sparkles" :size="19" /><span>第一次配置？</span><TsButton variant="secondary" type="button" class="ghost-btn" @click="startGuidedSetup">查看配置指引</TsButton></div>
          <p class="field-hint">密钥和接口保存在当前设备；记忆与日记按所选账号和来源管理。</p>
        </section>
        <KeepAlive>
          <component v-if="currentPanel" :is="currentPanel" :key="activeSection" />
        </KeepAlive>
        <div v-if="panelError" class="settings-results room-settings-card" role="alert">
          <template v-if="needsRefresh">
            <span>暂时无法打开此设置。请保存修改后刷新页面。</span>
            <TsButton variant="secondary" type="button"
              :disabled="hasUnsavedSettings || savingSettings || memoryChoice.pending"
              @click="refreshSettingsPage">刷新页面</TsButton>
          </template>
          <template v-else>
            <span>加载失败</span>
            <TsButton variant="secondary" type="button" @click="loadPanel(activeSection, { retry: true })">重新加载</TsButton>
          </template>
        </div>
        <LoadingSkeleton v-else-if="panelLoading" :count="2" />
        <input ref="diaryFileInput" type="file" hidden />
        <p class="settings-caption">TSUKUYOMI SPACE · ROOM SETTINGS</p>
      </div>
      <details v-if="!guidedSetup" class="settings-context"><summary>当前配置与数据存储</summary>
        <section class="settings-context-card">
          <h2>
            当前房间
            <small>{{
              hasUnsavedSettings ? '含未保存修改' : '已保存的配置'
            }}</small>
          </h2>
          <div class="settings-context-item">
            <TsIcon name="message" :size="18" />
            <div>
              <span>聊天模型</span><small>{{ llm.model || $ui('待配置') }}</small>
            </div>
            <span class="settings-badge" :class="testedConnectionStatus">{{
              {
                idle: llmSetupReady ? '待测试' : '待配置',
                loading: '测试中',
                success: '已连接',
                warning: '待检查',
                error: '失败',
              }[testedConnectionStatus]
            }}</span>
          </div>
          <div class="settings-context-item">
            <TsIcon name="audioLines" :size="18" />
            <div>
              <span>语音朗读</span
              ><small>{{
                tts.enabled ? (tts.voice || tts.provider || $ui('已启用')) : '先用文字，也很好'
              }}</small>
            </div>
            <span class="settings-badge">{{
              tts.enabled ? '已开启' : '未开启'
            }}</span>
          </div>
          <div class="settings-context-item">
            <TsIcon name="bookmark" :size="18" />
            <div>
              <span>长期记忆</span><small>{{ memoryModeLabel }}</small>
            </div>
            <span class="settings-badge" :class="{ success: memory.enabled }">{{
              memory.enabled ? '已开启' : '已关闭'
            }}</span>
          </div>
          <p class="settings-context-foot">
            <TsIcon name="info" :size="14" />聊天仅需完成模型连接
          </p>
        </section>
        <section class="settings-context-card settings-reminder">
          <span><TsIcon name="sparkles" :size="15" /> A LITTLE REMINDER</span>
          <p>先聊起来，<br />再慢慢变成你的房间。</p>
          <small>大部分选项保持默认就好，<br />之后随时可以回来调整。</small>
        </section>
        <section class="settings-context-card settings-privacy">
          <h2><TsIcon name="shield" :size="18" />数据存在哪里？</h2>
          <strong>密钥、接口与知识库</strong>
          <p>保存在当前浏览器，不自动跨设备同步。</p>
          <strong>记忆、日记与日记人设</strong>
          <p>
            {{
              canUseServerMemory
                ? '登录后使用当前账号的私有数据并同步。'
                : '访客保存在本机；登录后使用账号私有数据。'
            }}
          </p>
          <small>记忆和条目的单独保存会立即生效。</small>
        </section>
      </details>
    </div>
    <footer v-if="guidedSetup" class="settings-savebar"><div class="settings-savebar-inner">
      <p role="status">{{ $ui('第 {0} 步，共 {1} 步', [setupStep, 3]) }} · {{ $ui(setupHint) }}</p>
      <div class="button-row"><TsButton variant="secondary" v-if="setupStep > 1" type="button" class="ghost-btn" :disabled="connectionCheck.status === 'loading'" @click="moveSetupStep(setupStep - 1)">上一步</TsButton>
        <TsButtonLink v-if="setupStep === 2 && needsSiteLogin" variant="primary" class="primary-btn"
          :to="{ name: 'login', query: { redirect: '/room/settings?setup=1&service=site' } }"
          :target="hasUnsavedSettings ? '_blank' : undefined" rel="noopener">登录账号</TsButtonLink>
        <TsButton variant="primary" v-else-if="setupStep < 3" type="button" class="primary-btn" :disabled="setupStep === 2 && !llmSetupReady" @click="moveSetupStep(setupStep + 1)">下一步</TsButton>
        <TsButton variant="primary" v-else type="button" class="primary-btn" :disabled="!llmSetupReady || connectionCheck.status === 'loading'" @click="finishGuidedSetup">{{ testedConnectionStatus === 'success' ? '保存，去说第一句话' : '跳过测试并保存' }}</TsButton>
      </div>
    </div></footer>
    <footer v-else-if="activeSection !== 'overview' || hasUnsavedSettings" class="settings-savebar settings-compact-savebar">
      <div class="settings-savebar-inner">
        <span class="settings-save-state" role="status"><TsIcon :name="hasUnsavedSettings ? 'penLine' : 'check'" :size="16" />{{ hasUnsavedSettings ? '未保存' : '已保存' }}</span>
        <div class="button-row"><TsButton variant="secondary" class="ghost-btn settings-discard" type="button" :disabled="!hasUnsavedSettings || savingSettings || memorySavePending" @click="discardSettings">撤销</TsButton><TsButton variant="primary" type="button" :loading="savingSettings" :disabled="!hasUnsavedSettings || memorySavePending || memoryChoice.pending" @click="saveAllSettings">保存修改</TsButton></div>
      </div>
    </footer>
    <DialogRoot :open="leaveDialog" @update:open="open => { if (!open && !savingSettings) finishLeave('stay') }">
      <DialogPortal>
        <DialogOverlay class="room-test-modal">
          <DialogContent class="room-test-modal-card">
            <DialogTitle>保存修改后离开？</DialogTitle>
            <DialogDescription>所有分类的未保存修改会一起处理。</DialogDescription>
            <div class="button-row ui-modal-footer">
              <DialogClose as-child><TsButton class="ghost-btn" :disabled="savingSettings">继续编辑</TsButton></DialogClose>
              <TsButton class="ghost-btn" :disabled="savingSettings" @click="finishLeave('discard')">放弃并离开</TsButton>
              <TsButton variant="primary" class="primary-btn" :loading="savingSettings" @click="finishLeave('save')">保存并离开</TsButton>
            </div>
          </DialogContent>
        </DialogOverlay>
      </DialogPortal>
    </DialogRoot>
    <DialogRoot v-model:open="testDialog.visible">
      <DialogPortal>
        <DialogOverlay class="room-test-modal">
          <DialogContent class="room-test-modal-card" data-material="popover" :aria-busy="testDialog.status === 'loading'">
            <div class="room-test-dialog-head">
              <span class="room-test-status" :class="testDialog.status">{{ testStatusLabel(testDialog.status) }}</span>
              <DialogClose as-child><TsButton class="ghost-btn compact">关闭</TsButton></DialogClose>
            </div>
            <small class="room-test-target">{{ testDialogTargetLabel() }}</small>
            <DialogTitle as="h3">{{ testDialog.title || testDialogTargetLabel() }}</DialogTitle>
            <DialogDescription as="div">
              <StatusLoader v-if="testDialog.status === 'loading'" :label="testDialog.message" :detail="testDialog.detail" />
              <template v-else>
                <p>{{ testDialog.message }}</p>
                <pre v-if="testDialog.detail">{{ testDialog.detail }}</pre>
              </template>
            </DialogDescription>
            <TsButton v-if="testDialog.status !== 'loading' && showOllamaRepairAction"
              class="ghost-btn room-test-repair" @click="copyOllamaRepairCommand">
              <TsIcon name="copy" :size="16" />复制 Windows 修复命令
            </TsButton>
          </DialogContent>
        </DialogOverlay>
      </DialogPortal>
    </DialogRoot>

    <div
      v-if="toast.visible"
      class="plaza-toast show"
      :class="toast.type"
      :role="toast.type === 'error' ? 'alert' : 'status'"
      aria-live="polite"
    >
      {{ toast.text }}
    </div>
  </main>
</template>
