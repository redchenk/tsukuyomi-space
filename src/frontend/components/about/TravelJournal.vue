<script setup>
import { computed, ref } from 'vue';
import { useIntersectionObserver } from '@vueuse/core';
import { uiText } from '../../i18n/runtime';
import { seasonalArt } from '../../data/siteArt';
import { useTravelJournal } from './journal';
import TsIcon from '../TsIcon.vue';
import mascot from '../../../../assets/pets/yachiyo/idle.webp';
import logo from '../../assets/sakura/sakura-moon-logo.webp';
import lake from '../../assets/sakura/moonwhite-lake.webp';
import letter from '../../assets/navigation/star-study.webp';
import pixel from '../../assets/navigation/pixel-workshop.webp';
import snow from '../../assets/seasons/winter-v1/background-light.webp';
import midnight from '../../assets/seasons/new-year-2027/midnight.webp';
import sunrise from '../../assets/seasons/new-year-2027/first-sun.webp';

// Only the static illustrations shipped with this route are inlined. The
// burn masks, birds and handwriting share local SVG definitions and paths.
const artwork = import.meta.glob('../../assets/about/journal/*.svg', { query: '?raw', import: 'default', eager: true });
const art = name => artwork['../../assets/about/journal/' + name + '.svg'];
const journal = ref(null);
const load = ref(false);
const { stop } = useIntersectionObserver(journal, ([entry]) => {
  if (entry.isIntersecting) { load.value = true; stop(); }
}, { rootMargin: '1200px 0px' });
useTravelJournal(journal);

const tools = [
  ['VUE', 'code', '#42b883'], ['LIVE2D', 'layers', '#de81aa'], ['NODE.JS', 'dashboard', '#79a966'],
  ['SQLITE', 'list', '#4b87be'], ['CANVAS', 'palette', '#f1754d'], ['ANIME.JS', 'sparkles', '#639e53']
];
const halves = [tools.slice(0, 3), tools.slice(3)];
const introduction = computed(() => uiText('你好，我是 Redchenk。月读空间从一片想象中的湖面开始。用 {VUE} 搭起房间，让 {LIVE2D} 里的八千代听见问候，再用 {NODE.JS} 和 {SQLITE} 留下每一次相遇。用 {CANVAS} 画下湖畔小屋，把翻页、撑伞和四季的光影交给 {ANIME.JS}。往下走，一起看看月读的四季。')
  .split(/\{([A-Z.0-9]+)\}/).flatMap((part, i) => i % 2 ? [tools.find(tool => tool[0] === part)] : part.match(/[A-Za-z]+[.,]?|./gu) || []));
const timeline = computed(() => [
  [uiText('月读空间'), 'Vue / Vite / Live2D'], [uiText('湖畔工坊'), 'Canvas / Pixel Art'], [uiText('个人博客'), 'Astro / Svelte / GSAP']
]);
const notes = computed(() => [uiText('窗外是月读的夜空'), uiText('灯光落在翻开的书上'), uiText('笔尖停了一下，春天就来了')]);
const scenes = computed(() => [
  { title: ['Dear', 'Moon.'], image: letter, sticker: mascot, date: uiText('月读空间'), note: uiText('把今晚的第一束月光，夹进书里。') },
  { title: ['In', 'Bloom.'], image: pixel, burn: lake, date: uiText('春 · 花见'), note: uiText('樱花漫过湖面，风从站台那边吹来。') },
  { title: ['Blue', 'Hour.'], image: seasonalArt('hero', 'summer'), sticker: logo, date: uiText('夏 · 花火'), note: uiText('水灯漂远了，岸边的风铃还在响。') },
  { title: ['Red', 'Leaves.'], image: seasonalArt('hero', 'autumn'), date: uiText('秋 · 红叶'), note: uiText('一枝红枫，一把伞，等一轮圆月。') },
  { title: ['First', 'Snow.'], image: seasonalArt('hero', 'winter'), burn: snow, date: uiText('冬 · 初雪'), note: uiText('初雪落在伞面上，湖对岸亮起万家灯火。') },
  { title: ['Make a', 'Wish.'], image: midnight, sticker: mascot, date: uiText('岁末 · 除夕'), note: uiText('烟花升起时，把心愿轻轻说一遍。') },
  { title: ['See you', 'again.'], image: sunrise, date: uiText('新岁 · 晨光'), note: uiText('天亮了。下一次月升，我们再见。') }
]);
</script>

<template>
  <div ref="journal" class="home-blinds" data-parasol-hold>
    <div class="home-blinds__fixed-stage" data-blinds-stage aria-hidden="true">
      <div class="home-blinds__intro-backdrop" data-blinds-backdrop></div>
      <div class="home-blinds__also-layer">
        <span class="home-blinds-intro__also" data-intro-also data-side="top-left">以</span>
        <span class="home-blinds-intro__also" data-intro-also data-side="bottom-right">及</span>
      </div>
      <div class="home-blinds__portal" data-scenes-portal>
        <img class="home-blinds__portal-image" data-scenes-portal-image :src="load ? letter : null" alt="">
      </div>
      <div class="home-blinds-intro" data-home-blinds-intro>
        <div class="home-blinds-intro__timeline" data-intro-timeline>
          <div class="home-blinds-intro__timeline-track" data-intro-timeline-track>
            <div v-for="([label, stack], i) in timeline" :key="label" class="home-blinds-intro__timeline-item"
              data-intro-timeline-item :data-side="i % 2 ? 'right' : 'left'" :style="{ '--intro-slot': i }">
              <span class="home-blinds-intro__timeline-label">{{ label }}</span>
              <span class="home-blinds-intro__timeline-year">{{ stack }}</span>
            </div>
          </div>
        </div>
        <div class="home-blinds-intro__statement">
          <p class="home-blinds-intro__paragraph">
            <template v-for="(word, i) in introduction" :key="i">
              <span v-if="Array.isArray(word)" data-intro-key class="home-blinds-intro__word home-blinds-intro__word--key"
                :style="{ '--skill-color': word[2] }"><TsIcon class="home-blinds-intro__skill-icon" :name="word[1]" />{{ word[0] }}</span>
              <span v-else data-intro-word class="home-blinds-intro__word">{{ word }}</span>
            </template>
          </p>
        </div>
        <div class="home-blinds-intro__list" data-intro-list>
          <ul v-for="(half, i) in halves" :key="i" class="home-blinds-intro__half" :data-intro-half="i ? 'below' : 'above'">
            <li v-for="[label, icon, color] in half" :key="label" class="home-blinds-intro__item" data-intro-item :style="{ '--skill-color': color }">
              <TsIcon class="home-blinds-intro__skill-icon" :name="icon" /><span class="home-blinds-intro__item-text">{{ label }}</span>
            </li>
          </ul>
        </div>
        <div class="home-blinds-intro__rows">
          <div v-for="(half, i) in halves" :key="i" class="home-blinds-intro__row" :data-intro-row="i ? 'below' : 'above'">
            <span v-for="[label, icon, color] in half" :key="label" class="home-blinds-intro__row-word" data-intro-row-word :style="{ '--skill-color': color }">
              <TsIcon class="home-blinds-intro__skill-icon" :name="icon" />{{ label }}
            </span>
          </div>
        </div>
        <div v-for="(side, i) in ['top-left', 'bottom-left', 'right']" :key="side" class="home-blinds-intro__aside" data-intro-aside :data-side="side">
          <span class="about-vector" v-html="art('leader')"></span>
          <span class="home-blinds-intro__aside-note">{{ i + 1 }}</span><span class="home-blinds-intro__aside-text">{{ notes[i] }}</span>
        </div>
      </div>
    </div>
    <div class="home-parasol" data-parasol aria-hidden="true">
      <div class="home-parasol__sky" data-parasol-sky :style="{ '--lake': 'url(' + lake + ')' }"></div>
      <canvas class="home-parasol__frame" data-parasol-frame></canvas>
      <div class="home-parasol__petals" data-parasol-petals>
        <i v-for="n in 24" :key="n" :style="{ left: n * 37 % 101 + '%', top: n * 67 % 103 + '%', rotate: n * 41 + 'deg', scale: .5 + n % 5 * .21 }"></i>
      </div>
    </div>
    <div id="parasol-start" class="about-album-target" aria-hidden="true"></div>
    <section id="journey" class="home-blinds-scenes" data-home-blinds-scenes aria-label="四季行记" style="--home-blinds-scroll-distance: 5200px">
      <span id="parasol" class="about-album-target" aria-hidden="true"></span>
      <div class="home-blinds-scenes__viewport" data-scenes-viewport>
        <div class="home-blinds-scenes__window" data-scenes-window>
          <div class="home-blinds-scenes__board" data-scenes-board>
            <span class="about-vector" v-html="art('draft')"></span>
            <div class="home-blinds-scenes__track" data-scenes-track>
              <article v-for="(scene, i) in scenes" :key="i" class="home-blinds-scene" data-home-blinds-scene :data-scene-index="i">
                <div class="home-blinds-scene__print" data-scene-print>
                  <div class="home-blinds-scene__frame" data-scene-frame>
                    <img class="home-blinds-scene__image" :src="load ? scene.image : null" alt="" decoding="async" draggable="false">
                    <div v-if="scene.burn" class="home-blinds-scene__burn" data-scene-burn :style="{ '--burn-mask': 'url(#journey-ash-' + i + ')' }">
                      <div class="home-blinds-scene__cover"><img class="home-blinds-scene__image" :src="load ? scene.burn : null" alt=""></div>
                      <span class="about-vector" v-html="art('burn' + i)"></span>
                    </div>
                  </div>
                  <span class="home-blinds-scene__corners"></span>
                </div>
                <div class="home-blinds-scene__axis">
                  <span class="about-vector" v-html="art('index' + i)"></span>
                  <time>{{ scene.date }}</time>
                  <span v-if="art('vignette' + i)" class="about-vector" v-html="art('vignette' + i)"></span>
                </div>
                <div class="home-blinds-scene__copy" data-scene-copy :style="{ '--length': scene.title.join('').length }">
                  <h2 class="home-blinds-scene__title" lang="en" :aria-label="scene.title.join(' ')">
                    <span v-for="(line, row) in scene.title" :key="row" class="home-blinds-scene__line" aria-hidden="true">
                      <span v-for="(char, j) in line" :key="j" :style="{ '--letter': j + (row ? scene.title[0].length : 0) }">{{ char === ' ' ? '\u00A0' : char }}</span>
                    </span>
                  </h2>
                  <p class="home-blinds-scene__note">{{ scene.note }}</p>
                </div>
                <img v-if="scene.sticker" data-scene-sticker class="home-blinds-scene__sticker" :src="load ? scene.sticker : null" alt="">
                <span class="about-vector" v-html="art('mark' + i)"></span>
              </article>
              <div class="home-blinds-scenes__flock" aria-hidden="true" data-scenes-flock>
                <span class="about-vector" v-html="art('birds')"></span>
                <span v-for="n in 17" :key="n" class="about-vector" v-html="art((n - 1) % 4 ? 'bird1' : 'bird0')"></span>
              </div>
            </div>
            <span class="about-vector" v-html="art('foreground')"></span>
            <div class="home-blinds-scenes__edge"></div>
          </div>
          <div class="home-blinds-postcard" data-journey-postcard>
            <div class="home-blinds-postcard__paper"></div>
            <div class="home-blinds-postcard__caption"><span class="about-vector" v-html="art('signature')"></span><cite>Hans Christian Andersen</cite></div>
          </div>
          <div class="home-blinds-scenes__finder"></div>
        </div>
      </div>
    </section>
  </div>
</template>
