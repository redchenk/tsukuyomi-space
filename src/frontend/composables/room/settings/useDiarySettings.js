import { useUploadPicker } from '../../useUploadPicker';
import { onBeforeUnmount, reactive, ref } from 'vue';
import { activePersonaPrompt, clearDiaryArchive, diaryArchiveKey, downloadDiaryArchive, importDiaryArchive, readDiaryArchive, serializeDiaryArchive, updatePersonaPrompt } from '../../../services/room/roomDiaryArchive';
import { DIARY_SYNC_UPDATED_EVENT, syncDiaryArchive } from '../../../services/room/roomDiarySync';

export function useDiarySettings({ rememberSaved, pendingSections, showToast }) {
  const diary = reactive({
    open: false,
    entryCount: 0,
    personaName: '',
    affection: 0,
    slotId: 1,
    lastDiaryAt: '',
    persona: { name: '', description: '', personality: '', scenario: '', creatorNotes: '', tags: '' }
  });
  const pickDiaryFile = useUploadPicker('diaryFileInput', 'application/json,.json', onDiaryImportFile);
  const diarySyncStatus = ref('');

  function loadDiaryArchive() {
    const archive = readDiaryArchive();
    const persona = activePersonaPrompt(archive);
    const entries = archive.data.diary || [];
    diary.entryCount = entries.length;
    diary.personaName = persona.data.name || '';
    diary.affection = Number(archive.data.gameData.characterStats.affection) || 0;
    diary.slotId = Number(archive.slotId) || 1;
    const latest = entries[entries.length - 1];
    diary.lastDiaryAt = latest ? `${latest.date} ${latest.time}` : '';
    diary.persona = {
      name: persona.data.name || '',
      description: persona.data.description || '',
      personality: persona.data.personality || '',
      scenario: persona.data.scenario || '',
      creatorNotes: persona.data.creator_notes || '',
      tags: Array.isArray(persona.data.tags) ? persona.data.tags.join('、') : ''
    };
    rememberSaved('diary');
  }

  async function syncDiarySettings() {
    try {
      await syncDiaryArchive();
      if (!pendingSections.value.includes('diary')) loadDiaryArchive();
    } catch (error) {
      diarySyncStatus.value = `同步失败：${error.message}。本机存档仍保留，请稍后重试。`;
    }
  }

  function onDiarySyncUpdated(event) {
    diarySyncStatus.value = String(event?.detail?.message || '');
  }

  function onDiaryVisibilityChange() {
    if (document.visibilityState === 'visible') void syncDiarySettings();
  }

  function saveDiaryPersona() {
    if (!String(diary.persona.name || '').trim()) {
      showToast('请填写日记角色名', 'error');
      return false;
    }
    try {
      updatePersonaPrompt({
        data: {
          name: String(diary.persona.name || '').trim(),
          description: diary.persona.description,
          personality: diary.persona.personality,
          scenario: diary.persona.scenario,
          creator_notes: diary.persona.creatorNotes,
          tags: String(diary.persona.tags || '').split(/[、,，\s]+/).map((item) => item.trim()).filter(Boolean)
        }
      });
      loadDiaryArchive();
      showToast('日记人设已保存，仅用于写日记，不会改变聊天角色');
      void syncDiarySettings();
      return true;
    } catch (error) {
      showToast('日记人设保存失败，请检查浏览器存储后重试', 'error');
      return false;
    }
  }

  function exportDiaryArchiveFile() {
    try {
      const name = downloadDiaryArchive();
      showToast(`已导出存档：${name}`);
    } catch (error) {
      showToast(`导出失败：${error.message}`, 'error');
    }
  }

  async function onDiaryImportFile(file) {
    const owner = diaryArchiveKey();
    try {
      const text = await file.text();
      if (owner !== diaryArchiveKey()) throw new Error('账号已切换，请重新选择存档');
      const archive = importDiaryArchive(text);
      loadDiaryArchive();
      showToast(`已导入 ${archive.data.diary.length} 篇日记，角色：${diary.personaName || '未命名'}。聊天设置保持不变。`);
      void syncDiarySettings();
    } catch (error) {
      showToast(`导入失败：${error.message}`, 'error');
    }
  }

  async function copyDiaryArchivePreview() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(serializeDiaryArchive());
      showToast('存档 JSON 已复制');
    } catch (_) {
      showToast('复制失败，请改用导出存档 JSON', 'error');
    }
  }

  function resetDiaryArchiveData() {
    if (!window.confirm('确定要清空当前账号的人设与日记存档吗？已同步的日记也会从其他设备删除。该操作不可撤销。')) return;
    try {
      clearDiaryArchive();
      loadDiaryArchive();
      showToast('本机存档已清空，正在同步到账号');
      void syncDiarySettings();
    } catch (_) { showToast('清空失败，请检查浏览器存储后重试', 'error'); }
  }

  function start() {
    window.addEventListener(DIARY_SYNC_UPDATED_EVENT, onDiarySyncUpdated);
    window.addEventListener('focus', onDiaryVisibilityChange);
    document.addEventListener('visibilitychange', onDiaryVisibilityChange);
    void syncDiarySettings();
  }

  onBeforeUnmount(() => {
    window.removeEventListener(DIARY_SYNC_UPDATED_EVENT, onDiarySyncUpdated);
    window.removeEventListener('focus', onDiaryVisibilityChange);
    document.removeEventListener('visibilitychange', onDiaryVisibilityChange);
  });

  return {
    diary, loadDiaryArchive, syncDiarySettings, saveDiaryPersona, start,
    panel: {
      diary, diarySyncStatus, syncDiarySettings, saveDiaryPersona, exportDiaryArchiveFile,
      pickDiaryFile, copyDiaryArchivePreview, resetDiaryArchiveData
    }
  };
}
