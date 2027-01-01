<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useDocumentVisibility, useElementVisibility, useEventListener, useIntervalFn, useResizeObserver, useSwipe } from '@vueuse/core';
import { createAnimatable, createTimeline } from 'animejs';
import { seasonalArt } from '../../data/siteArt';
import { layout, mountPuzzle, puzzleTime } from './puzzle';
import threads from '../../assets/about/threads.svg?raw';
import FrameCorners from './FrameCorners.vue';
import PuzzleLine from './PuzzleLine.vue';

defineProps({ cover: String });
const emit = defineEmits(['scene']);
const hero = ref(null);
const coverGrid = ref(null);
const state = ref('closed');
const canClose = ref(true);
const plate = ref(0);
const ready = ref(false);
const visible = useElementVisibility(hero);
const visibility = useDocumentVisibility();
const spring = seasonalArt('hero', 'spring');
const summer = seasonalArt('hero', 'summer');
const poems = [
  { inscription: '春信', pinyin: 'Chun Xin', seal: '樱落满湖春', verse: '一湖月色寄春风' },
  { inscription: '花火', pinyin: 'Hua Huo', seal: '风铃响夏夜', verse: '一盏渔灯入梦来' }
];
const album = useIntervalFn(() => { plate.value = 1 - plate.value; }, 2500, { immediate: false });
watch(() => ready.value && visible.value && visibility.value === 'visible', play => {
  if (play) album.resume();
  else { album.pause(); plate.value = 0; }
});
const isTurning = computed(() => state.value === 'opening' || state.value === 'closing');
const pin = ref(4510 * .85 + 240);
let lastTarget;
let head = 4510;
let motion, flip, render;
const playhead = { time: 0 };
const hover = new Map();

function hoverCard(event) {
  const card = event.currentTarget.firstElementChild;
  if (event.pointerType === 'touch' || state.value !== 'closed' || hover.has(card)) return;
  const animation = card.animate([0, -180, -400, -350, -360].map((angle, index) => ({
    offset: [0, .22, .47, .8, 1][index], '--cover-angle': angle + 'deg'
  })), 1000);
  hover.set(card, animation);
  animation.onfinish = () => hover.delete(card);
}

function turn(open) {
  if (isTurning.value || open === (state.value === 'open')) return;
  hover.forEach(animation => animation.cancel());
  hover.clear();
  const cards = [...coverGrid.value.querySelectorAll('.home-hero__cover-card')];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  state.value = open ? 'opening' : 'closing';
  const start = open ? 0 : 260;
  const gaps = { space: open ? 1 : 0, corners: open ? 1 : 0 };
  flip = createTimeline({
    onUpdate: () => {
      coverGrid.value.style.setProperty('--cover-spacing', gaps.space);
      coverGrid.value.style.setProperty('--cover-corners', gaps.corners);
    },
    onComplete: () => { state.value = open ? 'open' : 'closed'; }
  });
  flip.add(cards, {
    '--cover-angle': open ? ['0deg', '-180deg'] : ['-180deg', '0deg'],
    delay: (_, i) => i * 6, duration: 806,
    ease: t => t === 1 ? 1 : 1 - Math.pow(2, -6.2 * t) * Math.cos(3.1 * Math.PI * t)
  }, start);
  flip.add(gaps, { space: open ? 0 : 1, duration: 200, ease: 'inOutQuart' }, open ? 400 : start);
  flip.add(gaps, { corners: open ? 0 : 1, duration: 100 }, open ? 600 : start);
}

function syncScroll(resize = false) {
  if (!motion) return;
  const y = window.scrollY;
  canClose.value = y < 2;
  if (y > 1 && state.value === 'closed') {
    if (y >= window.innerHeight / 2) state.value = 'open';
    else turn(true);
  }
  const time = puzzleTime(y, head);
  if (!resize && time === lastTarget) return;
  lastTarget = time;
  if (resize || y >= pin.value + window.innerHeight) {
    motion.time(time, 1);
    render(time, true);
  } else motion.time(time, 450);
}

function resizeScene() {
  head = Math.max(4750, window.innerHeight * 6) - 240;
  pin.value = head * .85 + 240;
  syncScroll(true);
}

onMounted(() => {
  render = mountPuzzle(hero.value, (active, alpha, greeting) => {
    ready.value = active;
    emit('scene', alpha, greeting);
  });
  motion = createAnimatable(playhead, { time: 450, ease: 'outExpo', onUpdate: () => render(playhead.time) });
  resizeScene();
});
useResizeObserver(hero, resizeScene);
useEventListener(window, 'scroll', () => syncScroll(), { passive: true });
useEventListener(hero, 'wheel', event => {
  if (event.ctrlKey || event.defaultPrevented || !event.cancelable || window.scrollY > 1) return;
  if (isTurning.value) event.preventDefault();
  else if ((event.deltaY > 0 && state.value === 'closed') || (event.deltaY < 0 && state.value === 'open')) {
    event.preventDefault();
    turn(event.deltaY > 0);
  }
}, { passive: false });
useEventListener(window, 'keydown', event => {
  if (event.defaultPrevented || !visible.value || window.scrollY > 1 || event.ctrlKey || event.metaKey || event.altKey ||
    event.target.closest?.('a,button,input,textarea,select,dialog,[contenteditable="true"]')) return;
  const forward = ['PageDown', 'ArrowDown', ' '].includes(event.key);
  const reverse = ['PageUp', 'ArrowUp', 'Home'].includes(event.key);
  if (!forward && !reverse) return;
  if (isTurning.value || (forward && state.value === 'closed') || (reverse && state.value === 'open')) {
    event.preventDefault();
    turn(forward);
  }
});
useSwipe(hero, { onSwipeEnd: (_, direction) => {
  if (window.scrollY < 2 && ['up', 'down'].includes(direction)) turn(direction === 'up');
} });
onBeforeUnmount(() => {
  flip?.cancel();
  motion?.revert();
  hover.forEach(animation => animation.cancel());
});
</script>

<template>
  <div class="home-hero-track" :style="{ '--home-hero-pin-distance': pin + 'px' }">
    <span id="puzzle" class="about-album-target" aria-hidden="true" :style="{ position: 'absolute', top: (pin - 240) / .85 * .32 + 'px' }"></span>
    <span id="album" class="about-album-target" aria-hidden="true" :style="{ position: 'absolute', top: pin + 'px' }"></span>
    <section ref="hero" class="home-hero" :data-plate="plate" :data-album-ready="ready ? '' : null" :data-cover-state="state">
      <div class="home-hero__puzzle" aria-hidden="true"></div>
      <div class="home-hero__backdrop"></div>
      <FrameCorners />
      <div class="home-hero__visual" aria-hidden="true">
        <div class="home-hero__mosaic-frame">
          <div class="home-hero__mosaic-grid" :style="{ '--home-hero-mosaic-image': 'url(' + spring + ')' }">
            <PuzzleLine />
            <span class="about-vector" v-html="threads"></span>
            <span v-for="(tile, i) in layout" :key="i" class="home-hero__mosaic-tile" :data-strip="tile.isStrip ? '' : null"
              :style="{ left: tile.column / 6 * 100 + '%', top: tile.row * 25 + '%', zIndex: Math.round((1 - tile.depth) * 30),
                '--home-hero-tile-column': tile.column, '--home-hero-tile-bg-x': tile.column * 20 + '%',
                '--home-hero-tile-bg-y': tile.row / 3 * 100 + '%' }">
              <span class="home-hero__mosaic-tile-image"></span>
            </span>
          </div>
          <div class="home-hero__mosaic-complete"><img :src="spring" alt="" width="1920" height="1080" decoding="async"></div>
        </div>
        <img class="home-hero__alternate" :src="summer" alt="" fetchpriority="low" decoding="async">
        <div class="home-hero__paper"></div>
      </div>
      <div ref="coverGrid" class="home-hero__cover" :style="{ '--illustration': 'url(' + cover + ')' }" :inert="state !== 'closed'">
        <div class="home-hero__cover-grid" aria-hidden="true">
          <div v-for="n in 36" :key="n" class="home-hero__cover-tile" @pointerenter="hoverCard"
            :style="{ '--column': (n - 1) % 6, '--row': Math.floor((n - 1) / 6) }">
            <div class="home-hero__cover-card">
              <div class="home-hero__cover-face home-hero__cover-front">
                <span class="home-hero__cover-print">
                  <span class="about-issue" lang="en">About Tsukuyomi Space</span>
                  <span class="home-hero__cover-title" lang="en">Tsukuyomi</span>
                  <span class="home-hero__cover-note">灯亮起来的时候，就能找到彼此。</span>
                </span>
              </div>
              <div class="home-hero__cover-face home-hero__cover-back">
                <div class="home-hero__cover-seams"></div>
                <div class="home-hero__cover-word"><PuzzleLine /></div>
              </div>
            </div>
          </div>
        </div>
        <div class="about-overlay" data-ui-tone="inverse">
          <slot :turn="turn" />
        </div>
      </div>
      <div class="home-hero__album" lang="zh">
        <div class="home-hero__poems">
          <div v-for="(poem, index) in poems" :key="poem.inscription" class="home-hero__poem" :data-current="plate === index ? '' : null">
            <p class="home-hero__title"><span v-for="letter in poem.inscription" :key="letter">{{ letter }}</span></p>
            <div class="home-hero__verse">
              <span class="home-hero__pinyin">{{ poem.pinyin }}</span>
              <p class="home-hero__seals">
                <span v-for="(letter, n) in poem.seal" :key="n" :style="{ '--seal-index': n }">{{ letter }}</span>
              </p>
              <p class="home-hero__line">{{ poem.verse }}</p>
            </div>
          </div>
        </div>
      </div>
      <div class="home-hero__credit"><span>月读空间</span><span>月读空间</span></div>
      <button v-if="state === 'open' && canClose" class="about-close" data-ui-part="media" type="button" @click="turn(false)">返回封面</button>
    </section>
  </div>
</template>
