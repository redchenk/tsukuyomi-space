<script setup>
import TsButton from '../TsButton.vue';
import RoomPanel from './RoomPanel.vue';

defineProps({
  profile: { type: Object, required: true }
});

const emit = defineEmits(['close', 'save']);
</script>

<template>
  <RoomPanel
    panel-id="profilePanel"
    panel-class="room-utility-panel room-profile-panel"
    title-icon="user"
    title="&#20010;&#20154;&#36164;&#26009;"
    @close="emit('close')"
  >
    <div class="panel-content">
      <div class="field">
        <label for="nicknameInput">&#26165;&#31216;</label>
        <input id="nicknameInput" name="nickname" autocomplete="nickname" v-model="profile.nickname" type="text" placeholder="&#32473;&#33258;&#24049;&#36215;&#19968;&#20010;&#21517;&#23383;">
      </div>
      <div class="field">
        <label for="signatureInput">&#31614;&#21517;</label>
        <textarea id="signatureInput" v-model="profile.signature" placeholder="&#20889;&#19968;&#21477;&#20170;&#22825;&#24819;&#30041;&#19979;&#30340;&#35805;"></textarea>
      </div>
      <TsButton variant="secondary" id="saveProfileBtn" class="panel-btn" type="button" @click="emit('save')">&#20445;&#23384;&#36164;&#26009;</TsButton>
      <div id="profileDisplay" class="panel-section">
        <div><strong>{{ profile.nickname || '未命名访客' }}</strong></div>
        <div>{{ profile.signature || '今夜也在月光里慢慢整理思绪。' }}</div>
      </div>
    </div>
  </RoomPanel>
</template>
