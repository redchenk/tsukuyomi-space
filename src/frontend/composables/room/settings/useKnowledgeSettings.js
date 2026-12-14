import { readJson } from '../../../services/room/roomStorage';
import { computed, nextTick, reactive, ref } from 'vue';
import { cloneKnowledgeEntry, defaultKnowledgeEntries, ROOM_KNOWLEDGE_VERSION } from '../../../constants/room/knowledgeEntries';
import { applyKnowledgeDraft, normalizeRoomKnowledge } from '../../../services/room/roomKnowledge';

export function useKnowledgeSettings({ persistSettings, rememberSaved, showToast }) {
  const knowledgeDraftOpen = ref(false);
  const knowledgeExpanded = reactive({});
  const dialoguePanel = ref(null);
  const knowledge = reactive({
    enabled: true,
    siteEnabled: true,
    entries: [],
    editingId: null,
    draft: { title: '', content: '', tags: '', enabled: true }
  });
  const knowledgeEditor = ref(null);
  const knowledgeTitleInput = ref(null);
  const hasKnowledgeDraft = computed(() => Boolean(knowledge.editingId || [knowledge.draft.title, knowledge.draft.content, knowledge.draft.tags].some((value) => String(value || '').trim())));

  function persistKnowledge(entries, enabled = knowledge.enabled) {
    const next = entries.map(cloneKnowledgeEntry).filter(item => item.title || item.content);
    if (!persistSettings('roomKnowledgeSettings', { enabled: Boolean(enabled), siteEnabled: knowledge.siteEnabled !== false, builtinVersion: ROOM_KNOWLEDGE_VERSION, entries: next }, '角色知识库')) return false;
    knowledge.enabled = Boolean(enabled);
    knowledge.entries = next;
    rememberSaved('knowledge');
    return true;
  }

  function saveKnowledge(showMessage = true) {
    try {
      const entries = applyKnowledgeDraft(knowledge.entries, knowledge.draft, knowledge.editingId);
      if (!persistKnowledge(entries)) return false;
      resetKnowledgeDraft();
      if (showMessage) showToast('角色知识库已保存，下一次对话生效');
      return true;
    } catch (error) {
      showToast(error.message, 'error');
      return false;
    }
  }

  function resetKnowledgeDraft() {
    knowledge.editingId = null;
    knowledge.draft = { title: '', content: '', tags: '', enabled: true };
  }

  async function editKnowledgeEntry(item) {
    knowledge.editingId = item.id;
    knowledge.draft = cloneKnowledgeEntry(item);
    await nextTick();
    knowledgeEditor.value?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center'
    });
    knowledgeTitleInput.value?.focus({ preventScroll: true });
  }

  function saveKnowledgeEntry() {
    if (!String(knowledge.draft.title || '').trim() || !String(knowledge.draft.content || '').trim()) {
      showToast('请填写知识条目的标题和内容', 'error');
      return false;
    }
    const editing = Boolean(knowledge.editingId);
    if (!saveKnowledge(false)) return false;
    showToast(editing ? '知识条目已更新' : '知识条目已添加');
    return true;
  }

  function deleteKnowledgeEntry(item) {
    if (!confirm(`确定删除知识条目“${item.title}”吗？`)) return;
    if (!persistKnowledge(knowledge.entries.filter(entry => entry.id !== item.id))) return;
    if (knowledge.editingId === item.id) resetKnowledgeDraft();
    showToast('知识条目已删除');
  }

  function resetKnowledgeDefaults() {
    if (!confirm('确定恢复默认八千代知识库吗？这会覆盖当前知识条目。')) return;
    if (!persistKnowledge(defaultKnowledgeEntries(), true)) return;
    resetKnowledgeDraft();
    showToast('已恢复默认角色知识库');
  }

  function restore() {
    Object.assign(knowledge, normalizeRoomKnowledge(readJson('roomKnowledgeSettings', null)));
    knowledge.editingId = null;
    knowledge.draft = { title: '', content: '', tags: '', enabled: true };
  }

  return {
    dialoguePanel, knowledge, hasKnowledgeDraft, knowledgeDraftOpen, saveKnowledge, restore,
    panel: {
      knowledge, knowledgeDraftOpen, saveKnowledgeEntry, resetKnowledgeDraft, knowledgeExpanded,
      editKnowledgeEntry, deleteKnowledgeEntry, resetKnowledgeDefaults, dialoguePanel, knowledgeEditor,
      knowledgeTitleInput
    }
  };
}
