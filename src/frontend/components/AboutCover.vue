<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useIntersectionObserver, useMediaQuery } from '@vueuse/core';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { seasonalArt } from '../data/siteArt';
import { uiText } from '../i18n/runtime';
import TsButtonLink from './TsButtonLink.vue';
import TsIcon from './TsIcon.vue';
import avatar from '../assets/room/spring-avatar.webp';
import shrine from '../assets/sakura/moonlit-shrine.webp?paper';

import { useAlbumWheel } from './about/useAlbumWheel';
import AlbumStage from './about/AlbumStage.vue';
import StoryIsland from './about/StoryIsland.vue';
import StickerDialogue from './about/StickerDialogue.vue';
import StoryMap from './about/StoryMap.vue';
import TravelJournal from './about/TravelJournal.vue';
import snow from '../assets/seasons/winter-v1/background-light.webp';

defineProps({ repo: String });
const story = ref(null);
useAlbumWheel(story);
const alpha = ref(0);
const greeting = ref(false);
const route = useRoute();
const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
function onScene(opacity, greet) {
  alpha.value = opacity;
  greeting.value = greet;
}
function openMusic() {
  window.dispatchEvent(new CustomEvent('tsukuyomi:music-open'));
}
const mobile = useMediaQuery('(max-width: 768px)');
// Small screens open the swipe album first. Explicit story links also work
// on a phone without loading the full scroll sequence on a normal visit.
const showStory = computed(() => !reduced.value && (!mobile.value ||
  ['#puzzle', '#album', '#map', '#journey'].includes(route.hash)));
const pictures = computed(() => [
  { season: 'spring', title: uiText('春信'), note: uiText('樱花落在湖面'), to: '#contact', label: uiText('联系项目') },
  { season: 'summer', title: uiText('花火'), note: uiText('风铃响过夏夜'), to: '#support', label: uiText('支持月读') },
  { season: 'autumn', title: uiText('枫月'), note: uiText('晚风吹红了山'), to: '#privacy', label: uiText('隐私与权利') },
  { season: 'winter', title: uiText('初雪'), note: uiText('雪夜灯语'), to: '#project-info', label: uiText('项目与致谢') }
]);
// Turning the album never changes a visitor's site-wide theme.
const album = ref(null);
const slides = ref([]);
const visibleSlide = ref('spring');
useIntersectionObserver(slides, entries => {
  const centered = entries.find(entry => entry.intersectionRatio >= .75);
  if (centered) visibleSlide.value = centered.target.dataset.season;
}, { root: album, threshold: .75 });

const selected = ref('winter');
const current = computed(() => pictures.value.find(picture => picture.season === selected.value));
const cover = computed(() => mobile.value && !showStory.value ? shrine : seasonalArt('hero', selected.value));
</script>

<template>
  <div v-if="showStory" ref="story" class="about-story">
    <StoryIsland :compact="mobile" />
    <div class="about-audio">
      <button type="button" class="about-record" data-ui-part="media" aria-label="站内音乐" @click="openMusic"><img :src="snow" alt=""></button>
    </div>
    <AlbumStage :cover="cover" @scene="onScene" v-slot="{ turn }">
      <nav class="about-actions" aria-label="关于月读">
        <TsButtonLink variant="primary" to="#guide">
          <TsIcon name="book" :size="17" />
          关于月读
        </TsButtonLink>
        <a class="about-social" :href="repo" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><TsIcon name="github" :size="19" /></a>
        <RouterLink class="about-social" to="#support" aria-label="支持月读" title="支持月读"><TsIcon name="heart" :size="19" /></RouterLink>
      </nav>
      <div class="about-cover-foot">
        <ToggleGroupRoot class="about-seasons" type="single" :model-value="selected" aria-label="月读四季"
          @update:model-value="value => { if (value) selected = value }">
          <ToggleGroupItem v-for="picture in pictures" :key="picture.season" :value="picture.season"
            data-ui-part="media" :aria-label="picture.title" :title="picture.title">
            <img :src="seasonalArt('banner', picture.season)" alt="" decoding="async">
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <button class="about-scroll" type="button" data-ui-part="navigation" @click="turn(true)">滚动探索<TsIcon name="chevronDown" :size="21" /></button>
        <span class="about-caption" aria-live="polite">{{ current.title }} · {{ current.note }}</span>
      </div>
    </AlbumStage>
    <StoryMap :pictures="pictures" :repo="repo" />
    <StickerDialogue :alpha="alpha" :greeting="greeting" />
    <TravelJournal />
  </div>
  <header v-else id="cover" class="about-cover" data-ui-tone="inverse">
    <div class="about-scene" :style="{ '--illustration': 'url(' + cover + ')' }" aria-hidden="true"></div>
    <div class="about-signature">
      <img v-if="mobile" :src="avatar" width="94" height="94" alt="" decoding="async">
      <span class="about-issue" lang="en">About Tsukuyomi Space</span>
      <strong lang="en"><span v-for="(letter, i) in 'Tsukuyomi'" :key="i" :style="{ '--i': i }">{{ letter }}</span></strong>
      <p>灯亮起来的时候，就能找到彼此。</p>
      <nav class="about-actions" aria-label="关于月读">
        <template v-if="mobile && !reduced">
          <TsButtonLink variant="primary" to="#puzzle"><TsIcon name="grid" :size="17" />四季拼图</TsButtonLink>
          <RouterLink class="about-social" to="#guide" aria-label="关于月读" title="关于月读"><TsIcon name="book" :size="19" /></RouterLink>
        </template>
        <TsButtonLink v-else variant="primary" :to="mobile ? '#guide' : '/hub'">
          <TsIcon :name="mobile ? 'book' : 'home'" :size="17" />
          {{ mobile ? $ui('关于月读') : $ui('进入中枢大厅') }}
        </TsButtonLink>
        <a class="about-social" :href="repo" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><TsIcon name="github" :size="19" /></a>
        <RouterLink class="about-social" to="#support" aria-label="支持月读" title="支持月读"><TsIcon name="heart" :size="19" /></RouterLink>
      </nav>
    </div>
    <template v-if="mobile">
      <nav ref="album" class="about-slides" aria-label="月读四季">
        <RouterLink v-for="(picture, i) in pictures" :style="{ '--i': i }" ref="slides" :key="picture.season" :data-season="picture.season" :to="picture.to">
          <img :src="seasonalArt('banner', picture.season)" alt="" decoding="async">
          <small>{{ picture.title }}</small>
          <span>{{ picture.label }} <TsIcon name="arrowRight" :size="16" /></span>
        </RouterLink>
      </nav>
      <div class="about-dots" aria-hidden="true">
        <span v-for="picture in pictures" :key="picture.season" :class="{ active: picture.season === visibleSlide }"></span>
      </div>
    </template>
    <div v-if="!mobile" class="about-cover-foot">
      <ToggleGroupRoot class="about-seasons" type="single" :model-value="selected" aria-label="月读四季"
        @update:model-value="value => { if (value) selected = value }">
        <ToggleGroupItem v-for="picture in pictures" :key="picture.season" :value="picture.season"
          data-ui-part="media" :aria-label="picture.title" :title="picture.title">
          <img :src="seasonalArt('banner', picture.season)" alt="" decoding="async">
        </ToggleGroupItem>
      </ToggleGroupRoot>
      <RouterLink class="about-scroll" to="#guide">关于月读<TsIcon name="chevronDown" :size="21" /></RouterLink>
      <span class="about-caption" aria-live="polite">{{ current.title }} · {{ current.note }}</span>
    </div>
  </header>
</template>
