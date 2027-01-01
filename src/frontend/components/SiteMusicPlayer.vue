<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { onClickOutside, useDraggable, useElementSize, useWindowSize } from '@vueuse/core';
import { Toggle } from 'reka-ui';
import { PLAYBACK_MODES } from '../services/musicPlaybackOrder.mjs';
import { readPreference, writePreference } from '../services/preferences.mjs';
import TsIcon from './TsIcon.vue';
import portrait from '../assets/room/spring-avatar.webp';
import '../styles/jingyue/music-player.css';

const props = defineProps({ music: { type: Object, required: true }, lang: String, routeName: String, compact: Boolean, inRoom: Boolean, port: Object, keyboardOpen: Boolean });
const emit = defineEmits(['library']);
const tr = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const player = ref(null);
const disc = ref(null);
const list = ref(null);
const open = ref(false);
const queue = ref(false);
const showTitle = ref(readPreference('musicShowTitle') !== 'off');
const playing = computed(() => props.music.playing.value || props.music.playPending.value);
const current = computed(() => props.music.currentTrack.value);
const muted = computed(() => props.music.volume.value === 0);
const art = computed(() => props.music.coverUrl.value || portrait);
const library = computed(() => tr('音乐库', 'Library', 'ライブラリ'));
const source = computed(() => props.music.source.value === 'netease'
  ? tr('网易云音乐', 'NetEase Music', 'NetEase Music') : tr('网站曲目', 'Site tracks', 'サイトの楽曲'));
const modes = computed(() => ({
  sequence: ['listOrdered', tr('顺序播放', 'In order', '順番に再生')],
  loop: ['repeat', tr('列表循环', 'Repeat queue', 'リストを繰り返す')],
  shuffle: ['shuffle', tr('随机播放', 'Shuffle', 'シャッフル')],
  single: ['repeatOne', tr('单曲循环', 'Repeat one', '1曲を繰り返す')]
}));
function changeMode() {
  const next = (PLAYBACK_MODES.indexOf(props.music.mode.value) + 1) % PLAYBACK_MODES.length;
  props.music.setMode(PLAYBACK_MODES[next]);
}
let previousVolume = .7;
function mute() {
  if (!muted.value) previousVolume = props.music.volume.value;
  props.music.setVolume(muted.value ? previousVolume : 0);
}
function toggleTitle() {
  showTitle.value = !showTitle.value;
  writePreference('musicShowTitle', showTitle.value ? 'on' : 'off');
}
function collapse() {
  queue.value = open.value = false;
}
function escape() {
  if (queue.value) {
    queue.value = false;
    player.value.querySelector('.music-player__btn--playlist').focus({ preventScroll: true });
  } else {
    collapse();
    nextTick(focusTrigger);
  }
}
function focusTrigger() {
  const mini = compact.value && playing.value && document.querySelector('.mini-player-open');
  (mini || disc.value)?.focus({ preventScroll: true });
}
function openLibrary() {
  collapse();
  nextTick(focusTrigger);
  emit('library');
}
const compact = computed(() => props.compact);
// Teleporting the same button out of the masthead can drop keyboard focus.
watch(open, async () => {
  if (!props.port || document.activeElement !== disc.value) return;
  await nextTick();
  disc.value?.focus({ preventScroll: true });
});
function togglePlayer() {
  if (open.value) return collapse();
  open.value = true;
}
defineExpose({ togglePlayer });
watch([() => props.routeName, () => props.music.drawer.open, compact], collapse);
onClickOutside(player, collapse, { ignore: ['.mini-player-open'] });
watch([queue, () => props.music.trackIndex.value], async () => {
  if (!queue.value) return;
  await nextTick();
  const row = list.value?.querySelector('[aria-current="true"]');
  if (row) list.value.scrollTop = row.offsetTop - (list.value.clientHeight - row.offsetHeight) / 2;
});

const buttons = computed(() => [
  ['mode', ...modes.value[props.music.mode.value], changeMode],
  ['caption', 'captions', tr('显示曲名', 'Show title', '曲名を表示'), toggleTitle, showTitle.value],
  ['library', 'library', library.value, openLibrary],
  ['prev', 'skipBack', tr('上一首', 'Previous', '前の曲'), props.music.prev],
  ['play', playing.value ? 'pause' : 'play', playing.value ? tr('暂停', 'Pause', '一時停止') : tr('播放', 'Play', '再生'), props.music.togglePlay],
  ['next', 'skipForward', tr('下一首', 'Next', '次の曲'), props.music.next],
  ['playlist', 'listMusic', tr('播放列表', 'Playlist', '再生リスト'), () => { queue.value = !queue.value; }, queue.value]
]);

// Persist the resting disc's distance from the nearest side. Expanding the
// controls or shrinking the window only clamps the displayed position.
const { width, height } = useWindowSize();
const { width: playerWidth, height: playerHeight } = useElementSize(player, { width: 80, height: 80 });
const { height: diameter } = useElementSize(disc, { width: 80, height: 80 }, { box: 'border-box' });
function readPosition() {
  try {
    const pos = JSON.parse(readPreference('siteMusicPosition'));
    if (Number.isFinite(pos?.edge) && Number.isFinite(pos.bottom) && ['left', 'right'].includes(pos.side)) return pos;
  } catch { /* Ignore obsolete preferences. */ }
  return null;
}
const position = ref(readPosition());
// The emblem and record frame Fushi. Workspaces keep the fixed corner,
// while a desktop drag opts into the original free-floating player.
const gate = computed(() => ['access', 'accessAlias'].includes(props.routeName));
const docked = computed(() => !props.inRoom && !gate.value &&
  (!!props.port || compact.value || !position.value));
const anchor = computed(() => docked.value ? 'right' :
  compact.value || props.inRoom ? 'left' : position.value?.side || 'left');
const limit = (value, max) => Math.max(10, Math.min(value, max - 10));
const coordinates = computed(() => {
  // The room has a dedicated spot beside the composer. Preserve the user's position elsewhere.
  if (props.inRoom || docked.value || !position.value) return {};
  const edge = limit(position.value.edge, width.value - playerWidth.value) + 'px';
  const bottom = limit(position.value.bottom, height.value - Math.max(playerHeight.value, diameter.value));
  return { '--mp-x': edge, '--mp-right': edge, '--mp-y': bottom + 'px' };
});
const dragging = ref(false);
let start;
let moved = false;
useDraggable(player, {
  disabled: computed(() => compact.value || props.inRoom || !!props.port || (docked.value && open.value)),
  onStart(_, event) {
    moved = false;
    if (!event.target.closest('.music-player__disc, .music-player__info-surface, .music-player__bar') ||
        event.target.closest('input, .music-player__btn, .music-player__volume-pop')) return false;
    const rect = player.value.getBoundingClientRect();
    start = { x: event.clientX, y: event.clientY, left: rect.left, bottom: height.value - rect.bottom, fromCorner: docked.value };
  },
  onMove(_, event) {
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    dragging.value = moved = true;
    const x = start.fromCorner ? event.clientX - diameter.value / 2 : start.left + dx;
    const y = start.fromCorner ? height.value - event.clientY - diameter.value / 2 : start.bottom - dy;
    const left = limit(x, width.value - playerWidth.value);
    const right = width.value - left - playerWidth.value;
    position.value = {
      side: left > right ? 'right' : 'left',
      edge: Math.min(left, right),
      bottom: limit(y, height.value - Math.max(playerHeight.value, diameter.value))
    };
  },
  onEnd(_, event) {
    dragging.value = false;
    if (!moved) return;
    if (!gate.value && !open.value && event.clientX > width.value - 80 && event.clientY < 80) {
      position.value = null;
    }
    writePreference('siteMusicPosition', position.value ? JSON.stringify(position.value) : undefined);
  }
});
function stopDragClick(event) {
  if (!moved || !event.detail) return;
  moved = false;
  event.preventDefault();
  event.stopPropagation();
}
</script>

<template>
  <Teleport :to="port || 'body'" :disabled="!port || open">
  <aside v-show="!keyboardOpen" ref="player" class="music-player" :style="coordinates" :class="{ 'is-dragging': dragging }"
    :data-state="open ? 'bar' : 'disc'" :data-anchor="anchor" :data-playing="music.playing.value"
    :data-docked="docked && (!port || open) ? '' : null"
    :data-panel="queue ? 'open' : 'closed'" :aria-label="tr('站内音乐', 'Music', '音楽')"
    @click.capture="stopDragClick" @keydown.esc.stop.prevent="escape">
    <div class="music-player__stage">
      <button ref="disc" type="button" data-ui-part="media" class="music-player__disc" :aria-expanded="open"
        :aria-label="open ? tr('收起播放器', 'Collapse player', '閉じる') : tr('打开站内音乐', 'Open music', '音楽を開く')" @click="togglePlayer">
        <img class="music-player__disc-img" :src="art" alt="" draggable="false" data-image-bloom="off">
      </button>
      <div class="music-player__card" :inert="!open" :aria-hidden="!open">
        <div class="music-player__panel" :inert="!queue" :aria-hidden="!queue">
          <div class="music-player__panel-clip">
            <div class="music-player__panel-body">
              <div class="music-player__panel-tabs">
                <strong class="music-player__tab is-active">{{ tr('播放列表', 'Playlist', '再生リスト') }} · {{ music.tracks.length }}</strong>
                <button class="music-player__btn music-player__mode-compact" type="button" data-ui-part="media"
                  :aria-label="modes[music.mode.value][1]" @click="changeMode">
                  <TsIcon :name="modes[music.mode.value][0]" :size="18" />
                </button>
                <button class="music-player__tab" type="button" data-ui-part="media" @click="openLibrary">{{ library }} <TsIcon name="arrowUpRight" :size="14" /></button>
              </div>
              <div class="music-player__panel-views">
                <div ref="list" class="music-player__playlist-list" :class="{ 'is-entering': queue }">
                  <button v-for="(track, index) in music.tracks" :key="track.file || track.id" class="music-player__track"
                    :class="{ 'is-active': index === music.trackIndex.value }" :aria-current="index === music.trackIndex.value"
                    :style="{ '--mp-i': Math.min(index, 10) }" type="button" data-ui-part="media" @click="music.loadTrack(index, { play: true })">
                    <span class="music-player__track-cover-wrap">
                      <img v-if="queue && (track.cover || index === music.trackIndex.value)" class="music-player__track-cover"
                        :src="track.cover || art" alt="" loading="lazy" referrerpolicy="no-referrer">
                      <TsIcon v-else name="music" :size="16" />
                      <span v-if="index === music.trackIndex.value" class="music-player__track-active"><TsIcon name="audioLines" :size="16" /></span>
                    </span>
                    <span class="music-player__track-meta"><span class="music-player__track-title">{{ track.title }}</span>
                      <span class="music-player__track-artist">{{ track.artist || source }}</span></span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="music-player__info">
          <div class="music-player__info-clip">
            <div class="music-player__info-surface">
              <strong class="music-player__title" :title="current?.title">{{ current?.title }}</strong>
              <span class="music-player__artist" role="status">{{ music.playbackError.value || (music.loading.value ? tr('正在准备音频…', 'Loading…', '読み込み中…') : music.preview.value ? tr('试听片段', 'Preview', '試聴') : current?.artist || source) }}</span>
              <div class="music-player__progress-row">
                <time class="music-player__time-current">{{ music.currentLabel.value }}</time>
                <input v-model.number="music.progress.value" type="range" min="0" max="1000" class="music-player__range"
                  :aria-label="tr('播放进度', 'Playback position', '再生位置')" :aria-valuetext="music.currentLabel.value" :disabled="!music.duration.value"
                  :style="{ '--fill': music.progress.value / 10 + '%' }">
                <time class="music-player__time-total">{{ music.durationLabel.value }}</time>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="music-player__bar" :inert="!open">
        <div class="music-player__slot">
          <div class="music-player__toolbar">
            <template v-for="[key, icon, label, action, pressed] in buttons" :key="key">
              <Toggle v-if="key === 'caption'" class="music-player__btn music-player__btn--caption" :class="{ 'is-active': pressed }"
                :data-tooltip="label" :aria-label="label" :model-value="pressed" @update:model-value="action()">
                <TsIcon :name="icon" :size="19" />
              </Toggle>
              <button v-else type="button" data-ui-part="media" :aria-expanded="pressed"
                :class="['music-player__btn', 'music-player__btn--' + key, { 'is-active': pressed }]"
                :data-tooltip="label" :aria-label="label" @click="action()">
                <TsIcon :name="icon" :size="key === 'play' ? 25 : 19" />
              </button>
            </template>
            <div class="music-player__volume">
              <button class="music-player__btn music-player__btn--volume" type="button" data-ui-part="media"
                :aria-label="muted ? tr('取消静音', 'Unmute', 'ミュート解除') : tr('静音', 'Mute', 'ミュート')" @click="mute">
                <TsIcon :name="muted ? 'volumeOff' : 'volume'" :size="19" />
              </button>
              <div class="music-player__volume-pop">
                <TsIcon name="volumeOff" :size="15" />
                <input type="range" :aria-label="tr('音量', 'Volume', '音量')" min="0" max="1" step=".01"
                  class="music-player__range" :value="music.volume.value" :style="{ '--fill': music.volume.value * 100 + '%' }"
                  @input="music.setVolume($event.target.value)">
                <span>{{ Math.round(music.volume.value * 100) }}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <span v-if="!port && !compact && !open && showTitle && playing" :key="current?.title" class="music-player__caption" aria-hidden="true">
      <span v-for="(letter, i) in Array.from(current?.title || '')" :key="i" :style="{ '--char': i }">{{ letter }}</span>
    </span>
  </aside>
  </Teleport>
</template>
