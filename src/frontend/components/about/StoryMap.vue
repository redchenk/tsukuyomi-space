<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useElementVisibility, useIntervalFn, usePointerSwipe, useTimeoutFn } from '@vueuse/core';
import { animate } from 'animejs';
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger, FocusScope } from 'reka-ui';
import { uiText } from '../../i18n/runtime';
import { seasonalArt } from '../../data/siteArt';
import { useModalDialog } from '../../composables/useModalDialog';
import FrameCorners from './FrameCorners.vue';
import TsIcon from '../TsIcon.vue';
import TsIconButton from '../TsIconButton.vue';
import lines from '../../assets/about/index.svg?raw';
import layers from '../../assets/about/layers.svg?raw';

const props = defineProps({ pictures: Array, repo: String });
const root = ref(null);
const entered = ref(false);
const active = ref('');
const detail = ref(false);
const hovered = ref('');
const visible = useElementVisibility(root);
const cards = computed(() => [
  ['stats', uiText('画卷数字'), uiText('从封面到明信片')],
  ['posts', uiText('月读四季'), uiText('翻开春夏秋冬的画片')],
  ['index', uiText('内容索引'), uiText('探索月读空间')],
  ['contact', uiText('订阅与联系'), uiText('展开查看全部联系入口')]
]);
const stats = computed(() => [
  [uiText('封面卡片'), 36], [uiText('拼图片数'), 24], [uiText('四季画片'), 4],
  [uiText('折扇'), 2], [uiText('行记画面'), 7], [uiText('飞鸟'), 17]
]);
const routes = computed(() => [
  [uiText('主舞台'), '/stage', 'articleCover'], [uiText('画廊'), '/gallery', 'galleryCover'], [uiText('湖畔工坊'), '/pixel', 'pixelCover']
]);
const links = computed(() => [
  [uiText('联系项目'), '#contact', 'moon', 'var(--accent)'], ['GitHub', props.repo, 'github', 'var(--lagoon)'],
  ['Redchenk · RSS', 'https://blog.redchenk.top/rss/', 'rss', 'var(--accent)']
]);

let animations = [];
const showDetail = useTimeoutFn(() => { detail.value = !!active.value; }, 620, { immediate: false });
async function expand(id) {
  if (!id && !active.value) return;
  const nodes = [...root.value.querySelectorAll('.guide-card')];
  const from = nodes.map(node => node.getBoundingClientRect());
  animations.forEach(animation => animation.cancel());
  showDetail.stop();
  detail.value = false;
  active.value = active.value === id ? '' : id;
  await nextTick();
  animations = nodes.map((node, i) => {
    const to = node.getBoundingClientRect();
    const start = from[i];
    return animate(node, {
      translateX: [start.x - to.x, 0], translateY: [start.y - to.y, 0],
      scaleX: [start.width / to.width, 1], scaleY: [start.height / to.height, 1],
      duration: 620, ease: 'inOutCubic'
    });
  });
  showDetail.start();
}
onBeforeUnmount(() => animations.forEach(animation => animation.cancel()));

const stat = ref(0);
const statHover = ref(-1);
const readout = computed(() => statHover.value < 0 ? stat.value : statHover.value);
watch(readout, index => {
  root.value?.querySelectorAll('[data-stat-index]').forEach(layer => layer.toggleAttribute('data-on', +layer.dataset.statIndex === index));
}, { flush: 'post' });
function readLayer(event, select = false) {
  const target = event.target.closest('[data-stat-index], [data-stat-card]');
  if (!target) return;
  statHover.value = Number(target.dataset.statIndex ?? target.dataset.statCard);
  if (select) {
    stat.value = statHover.value;
    if (active.value !== 'stats') expand('stats');
    event.stopPropagation();
  }
}

const deck = ref(null);
const deckFocused = ref(false);
const top = ref(0);
const flying = ref(-1);
const direction = ref(1);
const preview = ref(null);
const zoom = ref(false);
const photo = ref(null);
watch(preview, () => { zoom.value = false; });
usePointerSwipe(photo, {
  threshold: 48,
  onSwipeEnd: (_, way) => {
    if (!zoom.value && ['left', 'right'].includes(way)) step(way === 'left' ? 1 : -1);
  }
});
const lightbox = useModalDialog(() => preview.value !== null);
const land = useTimeoutFn(() => { flying.value = -1; }, 620, { immediate: false });
function fly(sign) {
  if (flying.value >= 0) return;
  flying.value = top.value;
  direction.value = sign;
  top.value = (top.value + 1) % props.pictures.length;
  land.start();
  if (deckFocused.value) nextTick(() => deck.value?.querySelector('[data-on]')?.focus({ preventScroll: true }));
}
let dragged = false;
const { distanceX, isSwiping } = usePointerSwipe(deck, {
  threshold: 10,
  onSwipeStart: () => { dragged = false; },
  onSwipe: () => { dragged = true; },
  onSwipeEnd: () => {
    if (Math.abs(distanceX.value) > deck.value.clientWidth * .18) fly(Math.sign(distanceX.value));
  }
});
function showPicture(event, i) {
  if (!dragged || !event.detail) preview.value = i;
  dragged = false;
}
function step(delta) {
  preview.value = (preview.value + delta + props.pictures.length) % props.pictures.length;
}

const statCycle = useIntervalFn(() => {
  if (active.value !== 'stats' && hovered.value !== 'stats') stat.value = (stat.value + 1) % stats.value.length;
}, 2800, { immediate: false });
const deckCycle = useIntervalFn(() => {
  if (active.value !== 'posts' && hovered.value !== 'posts' && !isSwiping.value && !deckFocused.value && preview.value === null) fly(1);
}, 3800, { immediate: false });
const prompt = computed(() => uiText('从哪里开始阅读？'));
const phase = ref('typing');
const typed = ref('');
watch([visible, prompt], ([inView, message], _, cleanup) => {
  if (!inView) { statCycle.pause(); deckCycle.pause(); return; }
  entered.value = true;
  statCycle.resume();
  deckCycle.resume();
  const count = { chars: 0 };
  const end = 500 + 22 * message.length;
  const cycle = animate(count, {
    chars: [0, end + 5900], duration: end + 5900, ease: 'linear', loop: true,
    onUpdate: () => {
      const t = count.chars - end;
      phase.value = t < 420 ? 'typing' : t < 1020 ? 'moving' : t < 1405 ? 'sent' : t < 5300 ? 'team' : 'reset';
      typed.value = message.slice(0, Math.max(0, Math.floor((count.chars - 500) / 22)));
    }
  });
  cleanup(() => cycle.cancel());
});
</script>

<template>
  <section id="map" ref="root" class="home-data-layer" aria-label="地图指南" :data-map-visible="visible"
    :data-guide-entered="entered ? '' : null" :data-guide-expanded="active || null" :data-guide-detail="detail ? 'on' : null"
    @click.self="expand('')" @keydown.esc="expand('')">
    <FrameCorners />
    <div class="home-guide" @click.self="expand('')">
      <FrameCorners class="home-guide__guides--inner" />
      <article v-for="([id, title, hint], i) in cards" :key="id" class="guide-card" :class="{ 'guide-card--active': active === id }"
        :data-guide-card="id" :style="{ '--enter-index': i }"
        @pointerenter="hovered = id" @pointerleave="hovered = ''; statHover = -1"
        @click="!$event.target.closest('a, button') && expand(id)">
        <div class="guide-card__stage">
          <template v-if="id === 'stats'">
            <div class="guide-card__art" @pointerover="readLayer" @click="readLayer($event, true)" v-html="layers"></div>
            <div class="guide-card__detail guide-card__detail--always">
              <div class="stat-readout" :style="{ '--stat-active': readout }" @pointerover="readLayer" @click="readLayer($event, true)">
                <div v-for="([label, value], n) in stats" :key="label" class="stat-card"
                  :data-stat-card="n" :data-on="readout === n ? '' : null" :style="{ '--stat-i': n }">
                  <p class="stat-card__label">{{ label }}</p>
                  <p class="stat-card__value"><span class="stat-card__compact">{{ value }}</span><span class="stat-card__full">{{ value }}</span></p>
                </div>
              </div>
            </div>
          </template>
          <template v-else-if="id === 'posts'">
            <div class="guide-card__art">
              <div :ref="el => deck = el" class="post-deck" @focusin="deckFocused = true" @focusout="deckFocused = false" :data-dragging="isSwiping ? '' : null" style="--deck-n: 4">
                <button v-for="(picture, n) in pictures" :key="picture.season" data-ui-part="media" type="button" class="post-card" :aria-label="picture.title"
                  :data-on="n === top ? '' : null" :data-flying="flying === n ? '' : null" :inert="n !== top"
                  :style="{ '--depth': (n - top + 4) % 4, '--deck-fly-direction': direction,
                    transform: n === top && isSwiping ? 'translateX(' + -distanceX + 'px) rotate(' + -distanceX / 48 + 'deg)' : '' }"
                  @click.stop="showPicture($event, n)" @keydown.right.prevent="fly(1)" @keydown.left.prevent="fly(-1)">
                  <span class="post-card__media"><img class="post-card__img" :src="seasonalArt('banner', picture.season)" alt="" draggable="false"></span>
                  <span class="post-card__body"><span class="post-card__title">{{ picture.title }}</span>
                    <span class="post-card__meta"><span class="post-card__date">{{ picture.note }}</span></span>
                  </span>
                </button>
              </div>
            </div>
          </template>
          <div v-else-if="id === 'index'" class="guide-card__art">
            <div class="index-scene" :data-scene-phase="phase" aria-hidden="true">
              <span class="about-vector" v-html="lines"></span>
              <div class="index-scene__halo"></div>
              <div class="index-scene__prompt">
                <span class="index-scene__text">{{ typed }}<span class="index-scene__caret"></span></span>
                <span class="index-scene__send"><TsIcon name="arrowUp" /></span>
              </div>
              <div v-for="([label, path, image], n) in routes" :key="path" class="index-scene__agent" :style="{ '--agent-x': 102 + 198 * n, '--i': n }">
                <div class="index-scene__node">
                  <span class="index-scene__face"><img :src="seasonalArt(image, pictures[n].season)" class="index-scene__img" loading="lazy" alt=""></span>
                  <span class="index-scene__dot"></span>
                </div>
                <div class="index-scene__role"><span class="index-scene__name">{{ label }}</span></div>
              </div>
            </div>
          </div>
          <div v-else class="guide-card__art guide-card__art--fill">
            <div class="orbit">
              <div class="orbit__field">
                <div v-for="([label, url, icon, color], n) in links.slice(1)" :key="url" class="orbit__slot"
                  :style="{ '--x': n ? 84 : -76, '--y': n ? -34 : -60, '--s': n ? 64 : 96, '--orbit-i': n, '--brand': color }">
                  <div class="orbit__face"><TsIcon :name="icon" /></div>
                </div>
              </div>
              <div class="orbit__hub"><TsIcon name="moon" /></div>
            </div>
          </div>
          <div v-if="id !== 'stats'" class="guide-card__detail" :inert="active !== id" @click.stop>
            <ul v-if="id === 'contact'" class="guide-links">
              <li v-for="[label, url, icon, color] in links" :key="url">
                <component :is="url.startsWith('#') ? 'RouterLink' : 'a'" v-bind="url.startsWith('#') ? { to: url } : { href: url, target: '_blank', rel: 'noreferrer' }" :style="{ '--brand': color }">
                  <span class="guide-links__icon"><TsIcon :name="icon" /></span><span>{{ label }}</span>
                </component>
              </li>
            </ul>
            <CollapsibleRoot v-else v-slot="{ open }" default-open class="acc">
              <div class="acc__item" :data-open="open ? '' : null">
                <CollapsibleTrigger class="acc__head">
                  <span class="acc__icon"><TsIcon :name="id === 'posts' ? 'history' : 'folderOpen'" /></span>
                  <span class="acc__title">{{ title }}</span><span class="acc__count">{{ id === 'posts' ? pictures.length : routes.length }}</span>
                  <span class="acc__chevron"></span>
                </CollapsibleTrigger>
                <CollapsibleContent class="acc__panel">
                  <div class="acc__content">
                    <ul v-if="id === 'posts'" class="acc__rows">
                      <li v-for="(picture, n) in pictures" :key="picture.season">
                        <button type="button" data-ui-part="media" class="acc__row" @pointerenter="top = n" @focus="top = n" @click="preview = n">
                          <span class="acc__row-title">{{ picture.title }}</span><span class="acc__row-date">{{ picture.note }}</span>
                        </button>
                      </li>
                    </ul>
                    <ul v-else class="acc__cards">
                      <li v-for="[label, path] in routes" :key="path"><RouterLink class="acc__card" :to="path">
                        <span class="acc__card-name">{{ label }}</span><TsIcon name="arrowRight" :size="16" />
                      </RouterLink></li>
                    </ul>
                  </div>
                </CollapsibleContent>
              </div>
            </CollapsibleRoot>
          </div>
        </div>
        <div class="guide-card__meta">
          <div class="guide-card__meta-text">
            <h3 class="guide-card__title"><button data-ui-part="navigation" type="button" :aria-expanded="active === id" @click="expand(id)">{{ title }}</button></h3>
            <p class="guide-card__hint">{{ hint }}</p>
          </div>
        </div>
      </article>
    </div>
    <Teleport to="body">
      <FocusScope v-if="preview !== null" as-child loop>
        <dialog ref="lightbox" class="about-viewer" aria-label="月读四季" @cancel.prevent="preview = null" @click.self="preview = null"
          @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
          <section ref="photo" class="about-viewer-photo" :class="{ zoom }">
            <img :key="preview" :src="seasonalArt('hero', pictures[preview].season)" :alt="pictures[preview].note" draggable="false" @dblclick="zoom = !zoom">
          </section>
          <TsIconButton data-modal-close icon="x" label="关闭" @click="preview = null" />
          <div><TsIconButton icon="chevronLeft" label="上一张图片" @click="step(-1)" />
            <span aria-live="polite">{{ pictures[preview].title }} · {{ pictures[preview].note }}</span>
            <TsIconButton icon="chevronRight" label="下一张图片" @click="step(1)" />
            <TsIconButton :icon="zoom ? 'zoomOut' : 'zoomIn'" :label="zoom ? uiText('缩小') : uiText('放大')" @click="zoom = !zoom" />
          </div>
        </dialog>
      </FocusScope>
    </Teleport>
  </section>
</template>
