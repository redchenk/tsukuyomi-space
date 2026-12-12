<script setup>
import TsButton from '../TsButton.vue';
import { FocusScope } from 'reka-ui';
import { useModalDialog } from '../../composables/useModalDialog';
import TsIcon from '../TsIcon.vue';
const props = defineProps({ open: Boolean });
const emit = defineEmits(['close', 'configure', 'explore']);
const modal = useModalDialog(() => props.open);
function dismiss() { emit('close'); }
</script>

<template>
  <Teleport to="body">
    <FocusScope as-child loop v-if="open" @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="modal" class="room-setup-dialog" aria-labelledby="room-setup-title" aria-describedby="room-setup-description" @cancel.prevent="dismiss" @click.self="dismiss">
        <div class="room-setup-content">
          <TsIcon name="message" :size="32" />
          <h2 id="room-setup-title">第一次来，先和八千代聊起来</h2>
          <p id="room-setup-description">跟着三步完成：选择聊天服务 → 测试并保存 → 发出第一句话。站内直供需要登录账号与可用额度；也可以连接自己的服务。语音和其他设置可以稍后再做。</p>
          <p class="room-setup-hint">完成配置前不会发送聊天请求或产生模型费用。</p>
          <div class="room-setup-actions">
            <TsButton variant="primary" type="button" class="primary-btn" @click="emit('configure')">开始分步配置 <TsIcon name="arrowRight" :size="16" /></TsButton>
            <TsButton variant="secondary" type="button" class="ghost-btn" @click="emit('explore')">先看看能做什么</TsButton>
            <TsButton variant="secondary" type="button" class="ghost-btn" @click="dismiss">稍后设置</TsButton>
          </div>
        </div>
      </dialog>
    </FocusScope>
  </Teleport>
</template>

<style scoped>
.room-setup-dialog { width: min(480px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); padding: 0; border: 1px solid var(--line, #d8cfe4); border-radius: 24px; color: var(--text, #342a42); background: var(--surface, #fffafc); box-shadow: 0 24px 80px #26143538; }
.room-setup-dialog::backdrop { background: #21132c70; backdrop-filter: blur(6px); }
.room-setup-content { padding: 30px; }
h2 { margin: 16px 0 12px; font-size: 21px; line-height: 1.5; }
p { margin: 0; line-height: 1.85; overflow-wrap: anywhere; }
.room-setup-hint { margin-top: 10px; color: var(--muted, #786783); font-size: 13px; }
.room-setup-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
@media (max-width: 480px) { .room-setup-content { padding: 24px; } .room-setup-actions { flex-direction: column; } }
</style>
