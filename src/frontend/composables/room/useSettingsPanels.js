import { isReducedPerformance } from '../../utils/performance';
import { computed, inject, provide, reactive, shallowReactive } from 'vue';

const settingsKey = Symbol('room-settings');
const sections = {
  llm: 'ChatModelSettings', tts: 'VoiceSettings', memory: 'MemorySettings',
  knowledge: 'DialogueSettings', model: 'AppearanceSettings', diary: 'DiarySettings',
  mcp: 'ToolsSettings', debug: 'Live2DSettings'
};
const loaders = import.meta.glob('../../components/room/settings/*Settings.vue');
// Every import target is determined at build time, including bounded retries.
const retries = import.meta.env.PROD ? __TS_PANEL_RETRIES__ : {};

function requestPanel(id, attempt) {
  const name = sections[id];
  const source = `../../components/room/settings/${name}.vue`;
  const load = retries[name]?.[attempt - 1] || loaders[source];
  return load();
}

export function useSettingsPanel(section) {
  return inject(settingsKey)[section];
}

// The parent owns all drafts, save/leave guards and search. KeepAlive retains
// visited form state and refs. An unfinished import cannot change the active tab.
export function useSettingsPanels(activeSection, panels) {
  provide(settingsKey, panels);

  const components = shallowReactive({});
  const pending = new Map();
  const failed = reactive(new Set());
  const attempts = new Map();
  const currentPanel = computed(() => components[activeSection.value]);
  const panelError = computed(() => failed.has(activeSection.value));
  const needsRefresh = computed(() => panelError.value &&
    attempts.get(activeSection.value) > (retries[sections[activeSection.value]]?.length ?? 0));
  const panelLoading = computed(() => activeSection.value !== 'overview' && !currentPanel.value && !panelError.value);

  // A press can precede activation by a full round trip. Only request the
  // local component here. Provider access, effects and focus wait for click.
  function warmPanel(id) {
    if (document.hidden || isReducedPerformance()) return;
    loadPanel(id);
  }

  function loadPanel(id, { retry = false } = {}) {
    if (!retry && failed.has(id)) return;
    if (components[id] || !Object.hasOwn(sections, id)) return;
    if (pending.has(id)) return pending.get(id);
    const attempt = attempts.get(id) || 0;
    if (attempt > (retries[sections[id]]?.length ?? 0)) return;
    failed.delete(id);
    attempts.set(id, attempt + 1);
    const loading = requestPanel(id, attempt)
      .then(module => { components[id] = module.default; })
      .catch(() => { failed.add(id); })
      .finally(() => pending.delete(id));
    pending.set(id, loading);
    return loading;
  }

  loadPanel(activeSection.value);
  return { currentPanel, panelLoading, panelError, needsRefresh, loadPanel, warmPanel };
}
