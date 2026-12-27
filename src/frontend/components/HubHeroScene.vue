<script setup>
import { computed, onDeactivated, ref, watch } from 'vue';
import { FocusScope, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useMediaQuery, usePointerSwipe } from '@vueuse/core';
import TsIcon from './TsIcon.vue';
import TsIconButton from './TsIconButton.vue';
import TsToggle from './TsToggle.vue';
import { firstPortrait as yachiyo } from '../data/heroPortraits';
import { compactPortrait, largePortrait, portraitSize } from '../utils/portraitSource';
import { useWarmImage } from '../composables/useWarmImage';
import { useModalDialog } from '../composables/useModalDialog';
import { uiText } from '../i18n/runtime';
import kaguyaOriginal from '../assets/portraits/still-kaguya.webp';
import kaguyaSmall from '../assets/portraits/still-kaguya.webp?banner';
import kaguyaMedium from '../assets/portraits/still-kaguya.webp?share-cover';
import irohaOriginal from '../assets/portraits/still-iroha.webp';
import irohaSmall from '../assets/portraits/still-iroha.webp?banner';
import irohaMedium from '../assets/portraits/still-iroha.webp?share-cover';
import akiraOriginal from '../assets/portraits/still-akira.webp';
import akiraSmall from '../assets/portraits/still-akira.webp?banner';
import akiraMedium from '../assets/portraits/still-akira.webp?share-cover';
import yachiyoThumb from '../assets/portraits/still-yachiyo.webp?dock-avatar';
import kaguyaThumb from '../assets/portraits/still-kaguya.webp?dock-avatar';
import irohaThumb from '../assets/portraits/still-iroha.webp?dock-avatar';
import akiraThumb from '../assets/portraits/still-akira.webp?dock-avatar';

const props = defineProps({ art: String, alt: String, season: String, lang: String, seasonName: String });
const tr = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const small = useMediaQuery(compactPortrait);
const large = useMediaQuery(largePortrait);
const resolution = computed(() => portraitSize(small.value, large.value));
const preload = useWarmImage();
const expanded = ref(false);
let opener;
const lightbox = useModalDialog(() => expanded.value, { returnFocus: () => opener });
onDeactivated(() => { expanded.value = false; });
const kaguya = { original: kaguyaOriginal, small: kaguyaSmall, medium: kaguyaMedium };
const iroha = { original: irohaOriginal, small: irohaSmall, medium: irohaMedium };
const akira = { original: akiraOriginal, small: akiraSmall, medium: akiraMedium };
const people = computed(() => [
  { slug: 'yachiyo', name: tr('月见八千代', 'Yachiyo Runami', '月見ヤチヨ'), english: 'Yachiyo Runami',
    art: yachiyo, thumb: yachiyoThumb, position: '46% 14%', face: '50%' },
  { slug: 'kaguya', name: tr('辉夜', 'Kaguya', 'かぐや'), english: 'Kaguya',
    art: kaguya, thumb: kaguyaThumb, position: '31% 12%', face: '46%' },
  { slug: 'iroha', name: tr('酒寄彩叶', 'Iroha Sakayori', '酒寄彩葉'), english: 'Iroha Sakayori',
    art: iroha, thumb: irohaThumb, position: '72% 9%', face: '80%' },
  { slug: 'akira', name: tr('帝アキラ', 'Akira Mikado', '帝アキラ'), english: 'Akira Mikado',
    art: akira, thumb: akiraThumb, position: '54% 30%', face: '53%' }
]);
const selected = ref('yachiyo');
const seasonal = ref(false);
const picture = ref(null);
const current = computed(() => people.value.find(person => person.slug === selected.value) || people.value[0]);
const index = computed(() => people.value.indexOf(current.value));
const failed = ref(false);
const source = computed(() => seasonal.value ? props.art : current.value.art[resolution.value]);
const full = computed(() => seasonal.value ? props.art : current.value.art.original);
const seasonLabel = computed(() => seasonal.value ? tr('查看角色', 'Show characters', 'キャラクターを見る')
  : tr('查看季节插画', 'Show seasonal artwork', '季節のイラストを見る'));
watch(() => props.season, () => { seasonal.value = true; });
watch(source, () => { failed.value = false; });
function prepareNext() {
  if (seasonal.value || expanded.value) return;
  preload.warm(people.value[(index.value + 1) % people.value.length].art[resolution.value], { delay: 650 });
}
function choose(slug) {
  selected.value = slug || selected.value;
  seasonal.value = false;
}
function step(shift) {
  const cast = people.value;
  choose(cast[(index.value + cast.length + shift) % cast.length].slug);
}
usePointerSwipe(picture, {
  threshold: 48, pointerTypes: ['touch', 'pen'],
  onSwipeEnd(event, direction) {
    if (event.type !== 'pointercancel' && (direction === 'left' || direction === 'right')) {
      step(direction === 'left' ? 1 : -1);
    }
  }
});
</script>

<template>
  <section class="home-hero edition-hero" aria-roledescription="轮播" :data-art-season="season" :data-person="current.slug" aria-labelledby="home-title">
    <div ref="picture" class="hero-picture">
      <div class="hero-aperture">
        <Transition name="hero-still">
          <img v-if="!failed" :key="source" class="home-hero-art" :src="source" :alt="seasonal ? alt : current.name"
            width="1920" height="1080" draggable="false" fetchpriority="high" data-image-bloom="off"
            :style="{ objectPosition: seasonal ? '72% center' : current.position }" @load="prepareNext" @error="failed = true">
        </Transition>
        <div v-if="failed" class="hero-unavailable">
          <TsIcon name="image" :size="28" />
          <span>{{ tr('插画暂时未能加载', 'Artwork unavailable', '画像を読み込めません') }}</span>
          <TsIconButton icon="refresh" :label="tr('重试', 'Retry', '再試行')" @click="failed = false" />
        </div>
      </div>
      <div class="hero-caption" data-ui-tone="inverse">
        <RouterLink class="hero-profile" :to="'/wiki/characters/' + (seasonal ? 'yachiyo' : current.slug)">
          <span aria-live="polite">{{ seasonal ? seasonName : current.name }}
            <small v-if="lang !== 'en' && !seasonal">{{ current.english }}</small>
          </span>
          <TsIcon name="arrowUpRight" :size="16" />
        </RouterLink>
        <TsIconButton data-ui-part="media" class="hero-expand" icon="maximize" :label="uiText('全屏欣赏完整主视觉')" @click="opener = $event.currentTarget; expanded = true" />
      </div>
    </div>
    <div class="hero-copy">
      <slot />
      <div class="hero-pager">
        <TsIconButton icon="chevronLeft" :label="tr('上一位', 'Previous', '前へ')" @click="step(-1)" />
        <ToggleGroupRoot type="single" class="hero-faces" :model-value="seasonal ? '' : selected"
          :aria-label="tr('选择角色', 'Choose a character', 'キャラクターを選択')" @update:model-value="choose">
          <ToggleGroupItem v-for="person in people" :key="person.slug" data-ui-part="media"
            @pointerenter="preload.warm(person.art[resolution], { delay: 100 })" @focus="preload.warm(person.art[resolution])"
            :value="person.slug" :aria-label="person.name" :title="person.name">
            <span :style="{ backgroundImage: 'url(' + person.thumb + ')', backgroundPosition: person.face + ' 46%' }"></span>
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <TsIconButton icon="chevronRight" :label="tr('下一位', 'Next', '次へ')" @click="step(1)" />
        <span class="hero-count" aria-hidden="true">{{ seasonal ? seasonName : '0' + (index + 1) + '  /  04' }}</span>
      </div>
    </div>
    <Teleport to="body">
      <FocusScope v-if="expanded" as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
        <dialog ref="lightbox" class="hero-lightbox" :aria-label="uiText('全屏欣赏完整主视觉')" @cancel.prevent="expanded = false"
          @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
          <img :key="full" :src="full" :alt="seasonal ? alt : current.name" decoding="async" fetchpriority="high">
          <TsIconButton data-ui-part="media" data-modal-close class="frame-action" icon="x" :label="uiText('关闭')" @click="expanded = false" />
          <div class="hero-lightbox-controls">
            <TsIconButton icon="chevronLeft" :label="uiText('上一张图片')" @click="step(-1)" />
            <span aria-live="polite">{{ seasonal ? seasonName : current.name }}</span>
            <TsIconButton icon="chevronRight" :label="uiText('下一张图片')" @click="step(1)" />
            <TsToggle v-model:pressed="seasonal" variant="secondary" :title="seasonLabel" :aria-label="seasonLabel">
              <TsIcon :name="seasonal ? 'user' : 'image'" :size="17" />{{ seasonLabel }}
            </TsToggle>
          </div>
        </dialog>
      </FocusScope>
    </Teleport>
  </section>
</template>
