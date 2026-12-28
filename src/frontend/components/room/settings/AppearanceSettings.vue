<script setup>
import { computed, onDeactivated, shallowRef } from 'vue';
import { useRoomBackdrop } from '../../../composables/room/useRoomBackdrop';
import pose from '../../../assets/entry/yachiyo-welcome.webp?room-guide';
import RoomScenePicker from './RoomScenePicker.vue';
import { umbrellaArt } from '../../../services/room/roomDisplay';
import IntroPreview from './IntroPreview.vue';
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  model, modelSaveNotice, resetModel, resetPanels, display, updateDisplay
} = useSettingsPanel('model');
const { scene, style } = useRoomBackdrop(display);
const previewTrigger = shallowRef(null);
// Mirror the sliders on a 960 × 720 reference stage without booting another Live2D canvas.
const placement = computed(() => ({
  left: (50 + Number(model.xOffset) / 9.6) + '%',
  top: (50 + Number(model.yOffset) / 7.2) + '%',
  transform: 'translate(-50%, -50%) scale(' + Number(model.scale) / 100 + ')'
}));
onDeactivated(() => { previewTrigger.value = null; });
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
    <div class="settings-appearance">
      <figure class="settings-stage" :style="style">
        <img v-if="display.character !== 'off'" :src="display.character === 'art' ? umbrellaArt : pose" :style="placement" alt="" data-image-bloom="off">
        <figcaption><TsIcon :name="scene.icon" :size="15" />{{ scene.title }} · {{ $ui('布局示意') }}</figcaption>
      </figure>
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
            角色位置仅供预览。保存后回到房间查看 Live2D 效果。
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
    </div>
    <RoomScenePicker detail :display="display" :model="model" @change="updateDisplay" />
    <div class="settings-intro-row">
      <TsButton variant="secondary" aria-haspopup="dialog" type="button" @click="previewTrigger = $event.currentTarget">
        <TsIcon name="play" :size="16" />预览房间开场
      </TsButton>
      <label class="settings-toggle-row">
        <span>
          <strong>跳过房间开场</strong>
          <small>默认每天首次进入时播放。开启后，这台设备将始终跳过开场。</small>
        </span>
        <input id="settings-skip-intro" v-model="model.skipIntro" type="checkbox" role="switch" aria-label="跳过房间开场" />
      </label>
    </div>
    <IntroPreview v-if="previewTrigger" :trigger="previewTrigger" @close="previewTrigger = null" />
  </article>
</template>
