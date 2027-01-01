<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useClipboard, useElementVisibility, useIntervalFn, usePointerSwipe, useTimeoutFn } from '@vueuse/core';
import { animate } from 'animejs';
import { FocusScope, ToggleGroupRoot } from 'reka-ui';
import { uiText } from '../../i18n/runtime';
import { seasonalArt } from '../../data/siteArt';
import { useModalDialog } from '../../composables/useModalDialog';
import FrameCorners from './FrameCorners.vue';
import { useGuideContent } from './useGuideContent';
import TsButton from '../TsButton.vue';
import TsFilterChip from '../TsFilterChip.vue';
import logo from '../../assets/sakura/sakura-moon-logo.webp';
import TsIcon from '../TsIcon.vue';
import TsIconButton from '../TsIconButton.vue';
import lines from '../../assets/about/index.svg?raw';
import layers from '../../assets/about/layers.svg?raw';

const props = defineProps({ pictures: Array, repo: String, staticMap: Boolean });
const root = ref(null);
const entered = ref(false);
const active = ref('');
const detail = ref(false);
const hovered = ref('');
const visible = useElementVisibility(root);
const { community, behindScenes, latest, routes, links } = useGuideContent(visible, props.repo);
const source = ref('community');
const hasFeed = computed(() => community.value.length > 0);
const stats = computed(() => hasFeed.value && source.value === 'community' ? community.value : behindScenes.value);
const cards = computed(() => [
  ['stats', uiText('画卷数字'), hasFeed.value && source.value === 'community' ? uiText('看看月读里留下了多少故事与画作。') : uiText('从第一张翻牌，到最后一只飞鸟。'), 'layers'],
  ['posts', uiText('月读四季'), uiText('左右轻扫换季，点开画片看大图。'), 'image'],
  ['index', uiText('内容索引'), uiText('读手记、逛画廊，或亲手画一间小屋。'), 'compass'],
  ['contact', uiText('订阅与联系'), uiText('订阅新作，给作者捎句话，或参与开发。'), 'mail']
]);
const { copy, copied } = useClipboard({ legacy: true });
const copyError = ref(false);
const rss = new URL('/rss.xml', window.location.origin).href;
async function copyRss() {
  copyError.value = false;
  try { await copy(rss); } catch { copyError.value = true; }
}
const focusedContact = ref('');
const hoveredContact = ref('');
const highlighted = computed(() => focusedContact.value || hoveredContact.value);
function contactLink(url) {
  // Keep the native fragment target in sync. On WebKit, a pushState-only
  // change can snap back to #map as the support panel expands.
  if (url.startsWith('#')) return { is: 'a', attrs: { href: url, 'data-native-navigation': '' } };
  // Importing the destination stylesheet on focus can blur the link in WebKit.
  return url === '/plaza'
    ? { is: RouterLink, attrs: { to: url, 'data-no-prefetch': '' } }
    : { is: 'a', attrs: { href: url, target: '_blank', rel: 'noreferrer' } };
}
const contacts = computed(() => links.value.map(([label, url, icon, color, note]) =>
  ({ label, url, icon, color, note, ...contactLink(url) })));
const satellites = [[-107, 0], [-58, -83], [58, -83], [107, 0], [58, 83], [-58, 83]];

let animations = [];
async function expand(id) {
  if (!id && !active.value) return;
  focusedContact.value = hoveredContact.value = '';
  if (props.staticMap) {
    active.value = active.value === id ? '' : id;
    detail.value = !!active.value;
    return;
  }
  // An edge card can be tapped while the map is only partly on screen.
  // Bring its controls into view before measuring the expansion.
  if (id) {
    const bounds = root.value.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(root.value).scrollMarginTop) || 0;
    if (bounds.top > inset + 2 || bounds.bottom < window.innerHeight - 2) {
      root.value.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  const nodes = [...root.value.querySelectorAll('.guide-card')];
  const from = nodes.map(node => node.getBoundingClientRect());
  animations.forEach(animation => animation.cancel());
  detail.value = false;
  active.value = active.value === id ? '' : id;
  await nextTick();
  if (!root.value) return;
  animations = nodes.map((node, i) => {
    const to = node.getBoundingClientRect();
    const start = from[i];
    return animate(node, {
      translateX: [start.x - to.x, 0], translateY: [start.y - to.y, 0],
      opacity: [.42, 1],
      duration: 620, ease: 'inOutCubic',
      // The deck's hit area must be at its final position before it opens,
      // even if rendering takes longer than the nominal animation duration.
      onComplete() {
        if (node.dataset.guideCard === active.value) detail.value = true;
      }
    });
  });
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
  // Manual swipes can interrupt an automatic turn. The expanded deck
  // crossfades in place, so it never needs to wait for a card to land.
  if (!props.staticMap && active.value !== 'posts') {
    flying.value = top.value;
    land.start();
  }
  direction.value = sign;
  top.value = (top.value + sign + props.pictures.length) % props.pictures.length;
  if (deckFocused.value) nextTick(() => deck.value?.querySelector('[data-on]')?.focus({ preventScroll: true }));
}
let dragged = false;
const { distanceX, isSwiping } = usePointerSwipe(deck, {
  threshold: 10,
  onSwipeStart: () => { dragged = false; },
  onSwipe: () => { dragged = true; },
  onSwipeEnd: (event, way) => {
    if (event.type === 'pointercancel' || !['left', 'right'].includes(way)) return;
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
  if (props.staticMap) {
    phase.value = 'team';
    typed.value = message;
    return;
  }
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
      <article v-for="([id, title, hint, symbol], i) in cards" :key="id" class="guide-card" :class="{ 'guide-card--active': active === id }"
        :data-guide-card="id" :style="{ '--enter-index': i }"
        @pointerenter="hovered = id" @pointerleave="hovered = ''; statHover = -1"
        @click="active !== id && !$event.target.closest('a, button') && expand(id)">
        <div class="guide-card__meta">
          <h3 class="guide-card__title">
            <button data-ui-part="navigation" type="button" :aria-expanded="active === id" :aria-controls="'guide-' + id" @click="expand(id)">
              <TsIcon v-if="active && active !== id" :name="symbol" :size="19" />
              <span>{{ title }}</span><TsIcon :name="active === id ? 'x' : 'arrowUpRight'" :size="20" />
            </button>
          </h3>
          <p class="guide-card__hint">{{ hint }}</p>
        </div>
        <div class="guide-card__stage" :id="'guide-' + id" :inert="!!active && active !== id">
          <template v-if="id === 'stats'">
            <div class="guide-card__art" @pointerover="readLayer" @click="readLayer($event, true)" v-html="layers"></div>
            <div class="guide-card__detail guide-card__detail--always">
              <ToggleGroupRoot v-if="active === id && hasFeed" type="single" class="map-tabs" :model-value="source"
                :aria-label="title" @update:model-value="value => { if (value) source = value }">
                <TsFilterChip value="community">社区动态</TsFilterChip>
                <TsFilterChip value="art">画卷幕后</TsFilterChip>
              </ToggleGroupRoot>
              <div class="stat-readout" :style="{ '--stat-active': readout }" @pointerover="readLayer" @click="readLayer($event, true)">
                <div v-for="([label, value, icon], n) in stats" :key="label" class="stat-card"
                  :data-stat-card="n" :data-on="readout === n ? '' : null" :style="{ '--stat-i': n }">
                  <p class="stat-card__label"><TsIcon :name="icon" :size="16" />{{ label }}</p>
                  <p class="stat-card__value">{{ value.toLocaleString() }}</p>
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
            <div class="orbit" :aria-hidden="active !== id" :style="{ '--orbit-count': contacts.length }">
              <div class="orbit__field">
                <div v-for="({ label, url, icon, color, is, attrs }, n) in contacts" :key="url" class="orbit__slot"
                  :style="{ '--x': satellites[n][0], '--y': satellites[n][1], '--s': 59, '--orbit-i': n, '--brand': color }">
                  <component v-if="active === id" :is="is" v-bind="attrs" class="orbit__face"
                    :title="label" :aria-label="label" :class="{ linked: highlighted === url }"
                    @pointerenter="hoveredContact = url" @pointerleave="hoveredContact = ''"
                    @focus="focusedContact = url" @blur="focusedContact = ''">
                    <TsIcon :name="icon" />
                  </component>
                  <div v-else class="orbit__face"><TsIcon :name="icon" /></div>
                </div>
              </div>
              <div class="orbit__hub"><img :src="logo" alt="" loading="lazy"></div>
            </div>
          </div>
          <div v-if="id !== 'stats'" class="guide-card__detail" :inert="active !== id" @click.stop>
            <template v-if="id === 'contact'">
              <div class="guide-rss">
                <TsButton size="sm" variant="secondary" @click="copyRss">
                  <TsIcon :name="copied ? 'check' : 'copy'" :size="16" />{{ copied ? $ui('已复制') : $ui('复制订阅地址') }}
                </TsButton>
                <a href="https://blog.redchenk.top/rss/" target="_blank" rel="noreferrer">Redchenk · RSS<TsIcon name="arrowUpRight" :size="14" /></a>
              </div>
              <p v-if="copyError" class="guide-rss-url" role="status">{{ rss }}</p>
              <ul class="guide-links">
                <li v-for="{ label, url, icon, color, note, is, attrs } in contacts" :key="url">
                  <component :is="is" v-bind="attrs" :style="{ '--brand': color }" :class="{ linked: highlighted === url }"
                    @pointerenter="hoveredContact = url" @pointerleave="hoveredContact = ''"
                    @focus="focusedContact = url" @blur="focusedContact = ''">
                    <span class="guide-links__icon"><TsIcon :name="icon" :size="18" /></span>
                    <span>{{ label }}<small>{{ note }}</small></span>
                  </component>
                </li>
              </ul>
            </template>
            <ul v-else-if="id === 'posts'" class="acc__rows">
              <li v-for="(picture, n) in pictures" :key="picture.season">
                <button type="button" data-ui-part="media" class="acc__row" :data-top="n === top" @pointerenter="top = n" @focus="top = n" @click="preview = n">
                  <img :src="seasonalArt('banner', picture.season)" alt="" loading="lazy" />
                  <span>{{ picture.title }}<small>{{ picture.note }}</small></span>
                  <TsIcon name="maximize" :size="16" />
                </button>
              </li>
            </ul>
            <template v-else>
              <RouterLink v-if="latest" class="map-latest" :to="latest.path">
                <TsIcon name="sparkles" :size="16" />{{ $ui('最近更新') }} <span>{{ latest.title }}</span><TsIcon name="arrowRight" :size="15" />
              </RouterLink>
              <ul class="acc__cards">
                <li v-for="([label, path, image, note], n) in routes" :key="path"><RouterLink class="acc__card" :to="path">
                  <img :src="seasonalArt(image, pictures[n].season)" alt="" loading="lazy" />
                  <span>{{ label }}<small>{{ note }}</small></span><TsIcon name="arrowRight" :size="16" />
                </RouterLink></li>
              </ul>
            </template>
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
