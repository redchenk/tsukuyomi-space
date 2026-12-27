import { readRoomDisplay, saveRoomDisplay } from '../../../services/room/roomDisplay';
import { readJson } from '../../../services/room/roomStorage';
import { onBeforeUnmount, reactive, ref } from 'vue';

export function useAppearanceSettings({ persistSettings, rememberSaved, showToast }) {
  const display = reactive(readRoomDisplay());
  const displayError = ref(false);
  function updateDisplay(update) {
    const next = { ...display, ...update };
    try {
      saveRoomDisplay(next);
      Object.assign(display, update);
      displayError.value = false;
    } catch {
      displayError.value = true;
      showToast('未能保存房间外观，请检查浏览器存储权限。', 'error');
    }
  }
  const modelSaveNotice = reactive({ visible: false, text: '', detail: '' });
  let modelNoticeTimer = 0;
  const model = reactive({ scale: 100, xOffset: 0, yOffset: 0, skipIntro: false });

  function modelQualityLabel() {
    return '标准模型：移动端与桌面端使用同一套清晰度、帧率和物理效果';
  }

  function showModelSaveNotice() {
    modelSaveNotice.visible = true;
    modelSaveNotice.text = '模型设置已保存';
    modelSaveNotice.detail = `${modelQualityLabel()}。返回房间后生效。`;
    clearTimeout(modelNoticeTimer);
    modelNoticeTimer = setTimeout(() => {
      modelSaveNotice.visible = false;
    }, 6000);
  }

  function saveModel() {
    if (!persistSettings('roomModelSettings', {
      ...readJson('roomModelSettings', {}),
      scale: Number(model.scale || 100) / 100,
      xOffset: Number(model.xOffset || 0),
      yOffset: Number(model.yOffset || 0),
      skipIntro: model.skipIntro
    }, '模型设置')) return false;
    rememberSaved('model');
    showModelSaveNotice();
    showToast(`模型设置已保存：${modelQualityLabel()}，回到房间后生效`);
    return true;
  }

  function resetModel() {
    model.scale = 100;
    model.xOffset = 0;
    model.yOffset = 0;
    saveModel();
  }

  function resetPanels() {
    try {
      localStorage.removeItem('roomPanelPositions');
      showToast('房间浮窗位置已重置');
    } catch {
      showToast('浏览器未允许更改浮窗位置，请检查存储权限。', 'error');
    }
  }

  function restore() {
    const modelSettings = readJson('roomModelSettings', {});
    model.scale = Math.round(Number(modelSettings.scale || 1) * 100);
    model.xOffset = Number(modelSettings.xOffset || 0);
    model.yOffset = Number(modelSettings.yOffset || 0);
    model.skipIntro = modelSettings.skipIntro === true;
  }

  onBeforeUnmount(() => {
    clearTimeout(modelNoticeTimer);
  });

  return {
    model, saveModel, restore, display, displayError, updateDisplay,
    panel: {
      model, modelSaveNotice, resetModel, resetPanels, display, displayError, updateDisplay
    }
  };
}
