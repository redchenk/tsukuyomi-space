<script setup>
import TsButton from '../TsButton.vue';
import TsToggle from '../TsToggle.vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { onClickOutside, onKeyStroke, useFullscreen, useTimeoutFn } from '@vueuse/core';
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger,
  PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, SwitchRoot, SwitchThumb
} from 'reka-ui';
import TsIcon from '../TsIcon.vue';
import portrait from '../../assets/room/portrait.webp';
import { umbrellaArt } from '../../services/room/roomDisplay';
import { BUILT_IN_CHARACTER_NAME } from '../../services/room/roomPersona.mjs';
import { dispatchRoomLive2D } from '../../services/room/live2dControl';

const props = defineProps({
  live2d: { type: Object, required: true },
  display: { type: String, default: 'live' },
  characterName: { type: String, default: '' },
  music: { type: Object, required: true },
  weather: { type: Object, default: () => ({}) },
  scene: { type: Object, default: () => ({ label: '湖畔小屋', icon: 'moon' }) }
});
const emit = defineEmits(['settings']);
const stage = ref(null);
const controls = ref(null);
const trigger = ref(null);
const toolsOpen = ref(false);
onClickOutside(controls, () => { toolsOpen.value = false; }, { ignore: [trigger, '.room-stage-popover'] });
onKeyStroke('Escape', event => {
  if (!toolsOpen.value || event.defaultPrevented || document.querySelector('.room-stage-popover')) return;
  toolsOpen.value = false;
  trigger.value?.focus({ preventScroll: true });
});
const feedback = ref('');
const { isFullscreen: fullscreen, isSupported, toggle } = useFullscreen(stage, { autoExit: true });
const capturing = ref(false);
const { start: clearFeedbackLater } = useTimeoutFn(() => { feedback.value = ''; }, 3200, { immediate: false });
let cancelCapture;

// The stage signature uses the short name for the built-in persona.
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
    <img v-if="display === 'art' || (display === 'live' && live2d.error.value)" class="room-fallback-art"
      :src="display === 'art' ? umbrellaArt : portrait" :alt="displayName" draggable="false" decoding="async">
    <div v-if="display === 'live'" id="live2d-container" class="room-live2d-container"></div>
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
      </div>
      <button ref="trigger" type="button" data-ui-part="tool" class="room-stage-signature"
        aria-controls="stage-utilities" :aria-expanded="toolsOpen" @click="toolsOpen = !toolsOpen">
        <strong>{{ stageName === BUILT_IN_CHARACTER_NAME ? $ui('月见八千代') : stageName }}</strong> · {{ $ui('角色与音乐') }}<TsIcon :name="toolsOpen ? 'x' : 'arrowUpRight'" :size="16" />
      </button>
      <div v-if="feedback" class="room-stage-feedback" role="status">{{ feedback }}</div>
      <div v-show="toolsOpen" ref="controls" id="stage-utilities" class="room-stage-toolbar" role="group" aria-label="角色与音乐控制">
        <div class="room-stage-music">
          <button data-ui-part="media" type="button" class="room-stage-track" aria-label="打开房间音乐列表" :aria-expanded="music.drawer.open" @click="openMusic"><TsIcon name="audioLines" :size="21" /><span><strong>房间音乐</strong><small>{{ music.currentTrack.value?.title || '选择一首喜欢的歌' }}</small></span></button>
          <SwitchRoot data-slot="switch" class="room-music-switch" :model-value="music.playing.value"
            aria-label="播放房间音乐" @update:model-value="music.togglePlay()">
            <SwitchThumb />
          </SwitchRoot>
        </div>
        <div v-if="display === 'live'" class="room-stage-actions">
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
    <div v-if="live2d.error.value" class="room-stage-error" role="status">
      <span v-if="live2d.loading.value">正在重新连接角色…</span>
      <span v-else>角色暂未连接，仍可发送消息。</span>
      <TsButton :loading="live2d.loading.value" @click="live2d.init()">重连角色</TsButton>
    </div>
  </section>
</template>
