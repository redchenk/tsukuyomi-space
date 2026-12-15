<script setup>
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  model, modelSaveNotice, resetModel, resetPanels
} = useSettingsPanel('model');
</script>

<template>
  <article
    id="room-model-settings"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="layers" :size="23"
      /></span>
      <div>
        <h2>外观与布局</h2>
        <p>调整开场、角色与浮窗位置。</p>
      </div>
    </div>
    <div class="form-grid">
      <label class="settings-range"
        >模型大小 <strong>{{ model.scale }}%</strong
        ><input v-model="model.scale" type="range" min="60" max="160"
      /></label>
      <label class="settings-range"
        >水平位置 <strong>{{ model.xOffset }} px</strong
        ><input v-model="model.xOffset" type="range" min="-240" max="240"
      /></label>
      <label class="settings-range"
        >垂直位置 <strong>{{ model.yOffset }} px</strong
        ><input v-model="model.yOffset" type="range" min="-180" max="180"
      /></label>
      <div class="settings-note">
        <TsIcon name="info" :size="18" />
        <p>
          保存后返回房间查看效果。表情与动作测试位于独立的 Live2D
          调试分类。
        </p>
      </div>
      <div
        v-if="modelSaveNotice.visible"
        class="model-save-notice"
        role="status"
        aria-live="polite"
      >
        <span class="room-test-status success">已保存</span>
        <div>
          <strong>{{ modelSaveNotice.text }}</strong>
          <p>{{ modelSaveNotice.detail }}</p>
        </div>
      </div>
      <div class="button-row">
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="resetModel">
          重置模型
        </TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="resetPanels">
          重置浮窗位置
        </TsButton>
      </div>
    </div>
    <label class="settings-toggle-row">
      <span>
        <strong>跳过房间开场</strong>
        <small>在这台设备上，角色和背景准备好后直接进入聊天。</small>
      </span>
      <input id="settings-skip-intro" v-model="model.skipIntro" type="checkbox" role="switch" aria-label="跳过房间开场" />
    </label>
  </article>
</template>
