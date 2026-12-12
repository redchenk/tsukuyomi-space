<script setup>
import TsButton from '../TsButton.vue';
import TsToggle from '../TsToggle.vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useFullscreen, useTimeoutFn } from '@vueuse/core';
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger,
  PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, SwitchRoot, SwitchThumb
} from 'reka-ui';
import TsIcon from '../TsIcon.vue';
import { BUILT_IN_CHARACTER_NAME } from '../../composables/room/useRoomChat';
import { dispatchRoomLive2D } from '../../services/room/live2dControl';

const props = defineProps({
  live2d: { type: Object, required: true },
  characterName: { type: String, default: '' },
  music: { type: Object, required: true },
  weather: { type: Object, default: () => ({}) },
  scene: { type: Object, default: () => ({ label: '湖畔小屋', icon: 'moon' }) }
});
const emit = defineEmits(['settings']);
const stage = ref(null);
const feedback = ref('');
const { isFullscreen: fullscreen, isSupported, toggle } = useFullscreen(stage, { autoExit: true });
const capturing = ref(false);
const { start: clearFeedbackLater } = useTimeoutFn(() => { feedback.value = ''; }, 3200, { immediate: false });
let cancelCapture;

// Falls back to the built-in full name so the stage always greets someone.
const stageName = computed(() => String(props.characterName || '').trim() || BUILT_IN_CHARACTER_NAME);
const displayName = computed(() => stageName.value === BUILT_IN_CHARACTER_NAME ? '八千代' : stageName.value);
const expressions = [{ id: 'smile', label: '微笑' }, { id: 'shy', label: '害羞' }, { id: 'surprised', label: '惊讶' }, { id: 'neutral', label: '自然' }];
const motions = [{ id: 'nod', label: '点点头' }, { id: 'sway', label: '轻轻摇摆' }, { id: 'lean_in', label: '靠近一点' }];
function notify(message) {
  feedback.value = message;
  clearFeedbackLater();
}
function act(kind, item) {
  if (!props.live2d.ready.value) return notify('角色尚未就绪，请等待加载完成。');
  const accepted = dispatchRoomLive2D({ [kind]: item.id, durationMs: 2400, intensity: 0.65 });
  notify(accepted ? `已发送“${item.label}”动作，请观察角色；文字聊天与语音分别运行。` : '这个动作暂时不可用，请尝试其他动作。');
}
const actionMenus = [
  { kind: 'expression', label: '表情', icon: 'heart', items: expressions },
  { kind: 'bodyPose', label: '动作', icon: 'sparkles', items: motions }
];
async function toggleFullscreen() {
  if (!isSupported.value) return notify('当前浏览器暂不支持全屏。');
  try { await toggle(); }
  catch (_) { notify('暂时无法进入全屏，请稍后再试。'); }
}
async function openMusic() {
  if (fullscreen.value) await toggleFullscreen();
  props.music.toggleShell();
}
async function captureCharacter() {
  const canvas = stage.value?.querySelector('canvas');
  const bridge = window.TSUKUYOMI_LOCAL_CUBISM_BRIDGE;
  if (!canvas || !bridge?.subscribeBeforeRender || capturing.value) return notify('角色仍在准备，请稍后再试。');
  capturing.value = true;
  // Copy immediately after a real render, before WebGL discards its drawing buffer.
  // This uses the existing bridge; no model or runtime asset needs rebuilding.
  let unsubscribe;
  let timer;
  const cleanup = () => { unsubscribe?.(); clearTimeout(timer); capturing.value = false; cancelCapture = null; };
  cancelCapture = cleanup;
  timer = setTimeout(() => { cleanup(); notify('截图未完成，请保持页面可见后重试。'); }, 2500);
  unsubscribe = bridge.subscribeBeforeRender(() => {
    unsubscribe?.();
    queueMicrotask(() => {
      if (!capturing.value) return;
      try {
        canvas.toBlob((blob) => {
          if (!capturing.value) return;
          cleanup();
          if (!blob) return notify('截图未完成，请重试。');
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = 'yachiyo-room.png';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          notify('角色截图已保存');
        }, 'image/png');
      } catch (_) { cleanup(); notify('浏览器无法保存截图。'); }
    });
  });
}
onBeforeUnmount(() => cancelCapture?.());
</script>

<template>
  <section ref="stage" class="room-stage" aria-label="Live2D stage">
    <div class="room-stage-copy">
      <p>Live2D Room</p>
      <h1><span class="room-stage-mobile-title">{{ stageName }}正在房间里等你</span><span class="room-stage-desktop-title">{{ displayName }}的房间</span></h1>
      <span class="room-stage-subtitle">和{{ displayName }}一起，把时间慢下来。</span>
    </div>
    <div id="live2d-container" class="room-live2d-container"></div>
    <div class="room-stage-desktop-ui">
      <div class="room-stage-scene">
        <PopoverRoot>
          <PopoverTrigger class="room-scene-trigger" :aria-label="scene.title || scene.label">
            <TsIcon :name="scene.icon" :size="17" /><span>{{ scene.label }}</span><TsIcon name="chevronDown" :size="12" />
          </PopoverTrigger>
          <PopoverPortal :to="fullscreen ? stage : 'body'">
            <PopoverContent class="room-stage-popover room-scene-info" side="bottom" align="end" :side-offset="12"
              :collision-padding="16" :aria-label="scene.title || scene.label">
              <strong>{{ scene.title || scene.label }}</strong>
              <small>背景跟随季节主题；按设备本地时间，06:00–18:00 为白天，其余为夜晚。</small>
              <p>{{ weather.city }} · {{ weather.temperature }} {{ weather.label }}</p>
              <small>{{ weather.detail }}</small>
              <PopoverClose as-child>
                <TsButton @click="emit('settings')">房间与角色设置 <TsIcon name="arrowRight" :size="14" /></TsButton>
              </PopoverClose>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <span class="room-mobile-presence">{{ live2d.ready.value ? '在这里，陪着你' : live2d.error.value ? '角色暂未连接' : '正在准备与你见面…' }}</span>
      </div>
      <div class="room-stage-greeting" aria-hidden="true"><span><TsIcon name="sparkles" :size="16" /></span><p>你来啦。刚好，<br>给自己留一点放空的时间。</p></div>
      <div class="room-stage-signature"><span>YACHIYO</span><strong>{{ displayName }}</strong><p><i :class="{ ready: live2d.ready.value }"></i>{{ live2d.ready.value ? '正在听你说' : '等待与你见面' }}</p></div>
      <span class="room-stage-caption" aria-hidden="true">此刻，在月读相遇。</span>
      <div v-if="feedback" class="room-stage-feedback" role="status">{{ feedback }}</div>
      <div class="room-stage-toolbar" role="group" aria-label="角色与音乐控制">
        <div class="room-stage-music">
          <button data-ui-part="media" type="button" class="room-stage-track" aria-label="打开房间音乐列表" :aria-expanded="music.drawer.open" @click="openMusic"><TsIcon name="audioLines" :size="21" /><span><strong>房间音乐</strong><small>{{ music.currentTrack.value?.title || '选择一首喜欢的歌' }}</small></span></button>
          <SwitchRoot data-slot="switch" class="room-music-switch" :model-value="music.playing.value"
            aria-label="播放房间音乐" @update:model-value="music.togglePlay()">
            <SwitchThumb />
          </SwitchRoot>
        </div>
        <div class="room-stage-actions">
          <DropdownMenuRoot v-for="menu in actionMenus" :key="menu.kind" :modal="false">
            <DropdownMenuTrigger data-ui="ghost" data-size="sm" :disabled="!live2d.ready.value" :aria-label="$ui(menu.label)">
              <TsIcon :name="menu.icon" :size="18" /><span>{{ $ui(menu.label) }}</span>
            </DropdownMenuTrigger>
            <DropdownMenuPortal :to="fullscreen ? stage : 'body'">
              <DropdownMenuContent class="room-stage-popover" side="top" :side-offset="12" :collision-padding="12" :aria-label="$ui(menu.label)">
                <DropdownMenuItem v-for="item in menu.items" :key="item.id" data-ui="ghost" @select="act(menu.kind, item)">
                  {{ $ui(item.label) }}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </div>
        <div class="room-stage-view-tools">
          <TsButton variant="icon" size="sm" :disabled="!live2d.ready.value || capturing" aria-label="保存角色截图" title="保存角色截图" @click="captureCharacter">
            <TsIcon name="image" :size="19" />
          </TsButton>
          <TsToggle variant="icon" size="sm" :aria-label="fullscreen ? '退出全屏' : '全屏角色舞台'" :pressed="fullscreen" @update:pressed="toggleFullscreen">
            <TsIcon :name="fullscreen ? 'minimize' : 'maximize'" :size="19" />
          </TsToggle>
        </div>
        <TsButton variant="ghost" size="sm" class="room-stage-voice" aria-label="语音设置" @click="emit('settings')">
          <TsIcon name="volume" :size="18" /><span>语音设置</span>
        </TsButton>
      </div>
    </div>
    <div v-if="live2d.error.value" class="room-stage-error" role="alert">角色加载失败：{{ live2d.error.value }}。文字聊天仍可使用；请重新进入房间重试。</div>
  </section>
</template>
