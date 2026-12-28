<script setup>
import { computed } from 'vue';
import { SwitchRoot, SwitchThumb, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useRoomBackdrop } from '../../../composables/room/useRoomBackdrop';
import { activeSeason } from '../../../composables/useSeasonTheme';
import { roomScenes, umbrellaArt } from '../../../services/room/roomDisplay';
import { uiText } from '../../../i18n/runtime';
import portrait from '../../../assets/room/portrait.webp';
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import TsIconButton from '../../TsIconButton.vue';

const props = defineProps({
  display: { type: Object, required: true },
  model: { type: Object, required: true },
  detail: Boolean
});
const emit = defineEmits(['change', 'enter', 'customize']);
const { scene, style, failed } = useRoomBackdrop(props.display);
const tiles = import.meta.glob(['../../../assets/room/lakeside-v1/*.webp', '../../../assets/room/classic-*.webp'], {
  query: '?scene-tile', import: 'default', eager: true
});
const thumbs = Object.fromEntries(Object.entries(tiles).map(([url, src]) => [url.split('/').pop().slice(0, -5), src]));
const labels = computed(() => ({
  classic: uiText('和室'), spring: uiText('春樱'), summer: uiText('夏夜'), autumn: uiText('秋枫'), winter: uiText('冬雪')
}));
const selected = computed(() => props.display.scene === 'site' ? activeSeason.value : props.display.scene);
const natural = computed(() => props.display.sky === 'theme' && props.display.scene === 'site');
const pose = computed(() => ({
  left: (50 + Number(props.model.xOffset) / 9.6) + '%', top: (47 + Number(props.model.yOffset) / 7.2) + '%',
  transform: 'translate(-50%, -50%) scale(' + Number(props.model.scale) / 100 + ')'
}));
function light(value) {
  emit('change', value === 'site' ? { sky: 'theme', scene: 'site' } : { sky: value, scene: selected.value });
}
</script>

<template>
  <div class="scene-chooser" :class="{ 'scene-chooser-detail': detail }">
    <figure v-if="!detail" class="scene-sample" :style="style" :data-scene="scene.key">
      <img v-if="display.character !== 'off'" :style="pose" decoding="async" alt="" data-image-bloom="off"
        :src="display.character === 'art' ? umbrellaArt : portrait">
      <figcaption>{{ labels[scene.season] }}　·　{{ scene.time === 'day' ? $ui('日间') : $ui('夜晚') }}</figcaption>
      <TsIconButton :icon="scene.time === 'night' ? 'sun' : 'moon'" :label="scene.time === 'night' ? $ui('切换到日间') : $ui('切换到夜晚')"
        @click="light(scene.time === 'night' ? 'day' : 'night')" />
      <TsButton class="enter-sample" @click="emit('enter')">进入房间<TsIcon name="arrowUpRight" :size="16" /></TsButton>
    </figure>
    <div class="scene-choices">
      <h2 v-if="!detail">我的房间</h2>
      <div class="scene-light">
        <h3>房间场景</h3>
        <label class="scene-dropdown">
          <select aria-label="房间光线" :value="natural ? 'site' : display.sky" @change="light($event.target.value)">
            <option value="night">夜晚</option>
            <option value="day">日间</option>
            <option value="theme">跟随网站明暗</option>
            <option value="auto">跟随时间</option>
            <option value="site">跟随全站</option>
          </select>
          <TsIcon name="chevronDown" :size="15" />
        </label>
      </div>
      <ToggleGroupRoot type="single" class="scene-thumbs" aria-label="房间场景" :model-value="selected"
        @update:model-value="$event && emit('change', { scene: $event })">
        <ToggleGroupItem v-for="name in roomScenes" :key="name" :value="name" data-ui-part="media">
          <img :src="thumbs[name + '-' + scene.time]" alt="" width="120" height="96" loading="lazy" decoding="async" data-image-bloom="off">
          <span>{{ labels[name] }}</span>
        </ToggleGroupItem>
      </ToggleGroupRoot>
      <p v-if="failed" class="scene-error" role="alert">场景暂时没有加载成功，请重新选择。</p>
      <label class="scene-line">
        <span>角色显示</span>
        <span class="scene-dropdown">
          <select :value="display.character" @change="emit('change', { character: $event.target.value })">
            <option value="live">Live2D 模型</option>
            <option value="art">撑伞立绘</option>
            <option value="off">仅看风景</option>
          </select>
          <TsIcon name="chevronDown" :size="15" />
        </span>
      </label>
      <div class="scene-line">
        <div><span>快捷话题</span><small>在输入框上方显示话题建议</small></div>
        <SwitchRoot data-slot="switch" aria-label="快捷话题" :model-value="display.quick" @update:model-value="emit('change', { quick: $event })">
          <SwitchThumb data-slot="switch-thumb" />
        </SwitchRoot>
      </div>
      <TsButton v-if="!detail" class="scene-customize" variant="ghost" @click="emit('customize')">调整角色和布局<TsIcon name="arrowRight" :size="16" /></TsButton>
      <template v-else>
        <label class="scene-line">
          <span>角色位置<small>宽屏时与聊天面板并排</small></span>
          <span class="scene-dropdown">
            <select :value="display.layout" @change="emit('change', { layout: $event.target.value })">
              <option value="left">左侧</option><option value="right">右侧</option>
            </select><TsIcon name="chevronDown" :size="15" />
          </span>
        </label>
        <label class="scene-line scene-range">
          <span>对话字号　{{ display.bubble }} px</span>
          <input type="range" min="14" max="22" :value="display.bubble" @input="emit('change', { bubble: Number($event.target.value) })">
        </label>
        <label class="scene-line scene-range">
          <span>面板不透明度　{{ display.glass }}%</span>
          <input type="range" min="72" max="100" :value="display.glass" @input="emit('change', { glass: Number($event.target.value) })">
        </label>
        <small>这些显示偏好会自动保存在这台设备上。</small>
      </template>
    </div>
  </div>
</template>
