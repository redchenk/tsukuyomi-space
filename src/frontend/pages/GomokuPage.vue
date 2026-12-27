<script setup>
import TsButton from '../components/TsButton.vue';
import { reportSignal } from '../services/growthSignals';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { uiText } from '../i18n/runtime';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import TsIcon from '../components/TsIcon.vue';
import { gameCopy } from '../data/gameCopy';
import { BOARD_SIZE, BLACK, WHITE, coordinate, createGame, playMove, undoHumanTurn, restoreGame, saveGame, chooseMove } from '../services/games/gomoku.mjs';
import { createGomokuCompanion } from '../services/games/gomokuCompanion.mjs';
import { readJson } from '../services/room/roomStorage';
import { getSession } from '../api/client';

const props = defineProps({ lang: { type: String, default: 'zh' }, user: { type: Object, default: null } });
const route = useRoute();
const router = useRouter();
const local = ref(route.query.mode === 'local');
const solo = shallowRef(null);
const shared = shallowRef(null);
const STORAGE_KEY = 'tsukuyomi.gomoku.v1';
const copy = computed(() => gameCopy(props.lang));
const game = ref(createGame());
const key = () => local.value ? STORAGE_KEY + '.local' : STORAGE_KEY;
const record = () => local.value ? shared : solo;
const latest = computed(() => game.value.moves.slice(-8));
const turnLabel = computed(() => game.value.turn === BLACK ? uiText('轮到黑棋') : uiText('轮到白棋'));
const thinking = ref(false);
const hint = ref(null);
const focusIndex = ref(112);
const boardElement = ref(null);
const restartDialog = ref(null);
const nextHuman = ref(BLACK);
const nextDifficulty = ref('casual');
const storageAvailable = ref(true);
const resumed = ref(false);
const chat = shallowRef({ messages: [], status: 'idle', configured: false });
const autoTalk = ref(true);
const petInteraction = inject('sitePetInteraction', null);
const companion = createGomokuCompanion({
  readConnection() {
    const session = getSession();
    return { settings: readJson('roomLLMSettings', {}), identity: `${session?.admin ? 'admin' : 'user'}:${session?.user?.id || 'guest'}:${props.lang}` };
  },
  onChange: value => { chat.value = value; }
});
const lastReply = computed(() => !local.value && chat.value.messages.at(-1)?.text);
const chatting = computed(() => ['pending', 'streaming'].includes(chat.value.status));
const petSession = computed(() => ({ kind: 'gomoku', copy: copy.value, state: chat.value, busy: thinking.value,
  autoTalk: autoTalk.value, send: sendChat, setAutoTalk: value => { autoTalk.value = value; },
  refresh: companion.refresh, stop: companion.stop, retry: companion.retry }));
let timer = 0;
let generation = 0;
let disposed = false;
const finished = computed(() => Boolean(game.value.winner || game.value.draw));
const canPlay = computed(() => !finished.value && !thinking.value && (local.value || game.value.turn === game.value.human));
const canUndo = computed(() => local.value ? game.value.moves.length > 0 : game.value.moves.some((_, i) => (i % 2 === 0 ? BLACK : WHITE) === game.value.human));
const status = computed(() => local.value
  ? game.value.winner === BLACK ? uiText('黑棋获胜') : game.value.winner === WHITE ? uiText('白棋获胜') : game.value.draw ? copy.value.draw : turnLabel.value
  : game.value.winner ? (game.value.winner === game.value.human ? copy.value.win : copy.value.lose)
  : game.value.draw ? copy.value.draw : thinking.value ? copy.value.thinking : copy.value.yourTurn);
const lastMove = computed(() => game.value.moves.at(-1));

function react(event) {
  if (local.value) return;
  companion.refresh();
  if (autoTalk.value && !document.hidden) void companion.send({ game: game.value, event, hint: hint.value, lang: props.lang });
}
function sendChat(question) {
  if (local.value || thinking.value || chatting.value || !question.trim()) return;
  void companion.send({ game: game.value, event: 'chat', question, hint: hint.value, lang: props.lang });
}
function refreshConnection() { if (!local.value) companion.refresh(); }
function onVisibility() { if (document.hidden) companion.cancel(); else refreshConnection(); }
function persist() {
  record().value = game.value;
  try { localStorage.setItem(key(), saveGame(game.value)); storageAvailable.value = true; }
  catch { storageAvailable.value = false; }
}
function cancelTurn() {
  generation++;
  window.clearTimeout(timer);
  thinking.value = false;
  companion.cancel();
}

function announceResult() {
  react('result');
}
function scheduleOpponent(announce = true) {
  if (local.value || finished.value || game.value.turn === game.value.human || disposed) return;
  thinking.value = true;
  const run = ++generation;
  timer = window.setTimeout(() => {
    if (run !== generation || disposed) return;
    const index = chooseMove(game.value);
    if (index === null) { thinking.value = false; return; }
    game.value = playMove(game.value, index);
    thinking.value = false;
    persist();
    if (finished.value) reportSignal('gomoku_finish','board',{ moves: game.value.moves });
    if (announce) react(finished.value ? 'result' : game.value.moves.length === 1 ? 'start' : 'move');
  }, 420);
}
function place(index) {
  if (!canPlay.value) return;
  const next = playMove(game.value, index);
  if (next === game.value) return;
  companion.cancel();
  resumed.value = false;
  focusIndex.value = index;
  hint.value = null;
  game.value = next;
  persist();
  if (finished.value) {
    if (!local.value) reportSignal('gomoku_finish','board',{ moves: game.value.moves });
    announceResult();
  }
  else scheduleOpponent();
}
function undo() {
  if (!canUndo.value) return;
  cancelTurn();
  game.value = local.value
    ? game.value.moves.slice(0, -1).reduce(playMove, createGame())
    : undoHumanTurn(game.value);
  focusIndex.value = game.value.moves.at(-1) ?? 112;
  hint.value = null;
  persist();
  react('undo');
}
function showHint() {
  if (!canPlay.value) return;
  hint.value = chooseMove(game.value, game.value.turn);
  if (hint.value !== null) focusIndex.value = hint.value;
  react('hint');
}
function startGame() {
  cancelTurn();
  game.value = local.value ? createGame() : createGame(nextHuman.value, nextDifficulty.value);
  focusIndex.value = 112;
  hint.value = null;
  restartDialog.value?.close();
  companion.reset();
  resumed.value = false;
  persist();
  if (game.value.turn !== game.value.human) scheduleOpponent();
  else react('start');
}
function requestRestart() {
  if (game.value.moves.length && !finished.value) restartDialog.value?.showModal();
  else startGame();
}
function cellLabel(index) {
  const stone = game.value.board[index];
  return [coordinate(index), stone ? (stone === BLACK ? copy.value.black : copy.value.white) : copy.value.empty,
    index === lastMove.value ? copy.value.last : '', index === hint.value ? copy.value.suggested : ''].filter(Boolean).join(' · ');
}
async function moveFocus(event, index) {
  const row = Math.floor(index / BOARD_SIZE), col = index % BOARD_SIZE;
  const destinations = { ArrowLeft: row * BOARD_SIZE + Math.max(0, col - 1), ArrowRight: row * BOARD_SIZE + Math.min(14, col + 1),
    ArrowUp: Math.max(0, row - 1) * BOARD_SIZE + col, ArrowDown: Math.min(14, row + 1) * BOARD_SIZE + col, Home: row * BOARD_SIZE, End: row * BOARD_SIZE + 14 };
  if (!(event.key in destinations)) return;
  event.preventDefault();
  focusIndex.value = destinations[event.key];
  await nextTick();
  boardElement.value?.querySelector(`[data-index="${focusIndex.value}"]`)?.focus({ preventScroll: true });
}
function selectMode(mode) {
  if (!mode || local.value === (mode === 'local')) return;
  router.replace({ path: '/game/gomoku', query: { ...route.query, mode: mode === 'local' ? 'local' : undefined } });
}

function openBoard(twoPlayers) {
  local.value = twoPlayers;
  if (petInteraction) petInteraction.value = twoPlayers ? null : petSession;
  let board = record().value;
  if (!board) {
    try { board = restoreGame(localStorage.getItem(key())); }
    catch { storageAvailable.value = false; }
  }
  game.value = board || createGame();
  nextHuman.value = game.value.human;
  nextDifficulty.value = game.value.difficulty;
  resumed.value = Boolean(game.value.moves.length);
  focusIndex.value = game.value.moves.at(-1) ?? 112;
  hint.value = null;
  // Restoring an unfinished match must never trigger a paid reply.
  scheduleOpponent(false);
}

watch(() => route.query.mode, mode => {
  if (route.name !== 'gomoku' || local.value === (mode === 'local')) return;
  cancelTurn();
  companion.reset();
  record().value = game.value;
  openBoard(mode === 'local');
});

onMounted(() => {
  openBoard(local.value);
  window.addEventListener('storage', refreshConnection);
  window.addEventListener('focus', refreshConnection);
  document.addEventListener('visibilitychange', onVisibility);
});
watch(() => [props.user?.id, props.lang], refreshConnection);
watch(autoTalk, enabled => { if (!enabled) companion.cancel(); });
onBeforeUnmount(() => {
  disposed = true; cancelTurn();
  if (petInteraction?.value === petSession) petInteraction.value = null;
  window.removeEventListener('storage', refreshConnection);
  window.removeEventListener('focus', refreshConnection);
  document.removeEventListener('visibilitychange', onVisibility);
});
onBeforeRouteLeave(() => { cancelTurn(); });
</script>

<template>
  <main data-ui-layout="scene" class="page edition-page gomoku-page" data-scroll-reveal="off">
    <div class="arcade-top">
      <RouterLink class="inner-return" to="/game" :aria-label="copy.back"><TsIcon name="arrowLeft" :size="16" />{{ copy.center }}</RouterLink>
      <a class="inner-return" href="#board-settings">{{ copy.rules }}<TsIcon name="arrowDown" :size="15" /></a>
    </div>
    <div class="gomoku-layout">
      <section class="gomoku-table" :aria-label="copy.gomoku">
        <div class="gomoku-board-frame">
          <div class="gomoku-columns" aria-hidden="true"><span v-for="col in 'ABCDEFGHIJKLMNO'" :key="col">{{ col }}</span></div>
          <div class="gomoku-board" ref="boardElement" role="grid" :aria-label="copy.board" :aria-rowcount="15" :aria-colcount="15" :aria-busy="thinking">
            <div v-for="row in BOARD_SIZE" :key="row" class="gomoku-row" role="row" :aria-rowindex="row">
              <span class="gomoku-row-label" aria-hidden="true">{{ 16 - row }}</span>
              <div v-for="col in BOARD_SIZE" :key="col" role="gridcell" :aria-colindex="col" class="gomoku-cell-wrap">
                <button data-ui-part="canvas" type="button" class="gomoku-cell" :data-index="(row - 1) * BOARD_SIZE + col - 1"
                  :aria-label="cellLabel((row - 1) * BOARD_SIZE + col - 1)" :aria-disabled="!canPlay || Boolean(game.board[(row - 1) * BOARD_SIZE + col - 1])"
                  :tabindex="focusIndex === (row - 1) * BOARD_SIZE + col - 1 ? 0 : -1"
                  :class="{ 'is-last': lastMove === (row - 1) * BOARD_SIZE + col - 1, 'is-winning': game.line.includes((row - 1) * BOARD_SIZE + col - 1), 'is-hint': hint === (row - 1) * BOARD_SIZE + col - 1 }"
                  @focus="focusIndex = (row - 1) * BOARD_SIZE + col - 1" @keydown="moveFocus($event, (row - 1) * BOARD_SIZE + col - 1)" @click="place((row - 1) * BOARD_SIZE + col - 1)">
                  <span v-if="[48, 56, 112, 168, 176].includes((row - 1) * BOARD_SIZE + col - 1)" class="gomoku-star" aria-hidden="true"></span>
                  <span v-if="game.board[(row - 1) * BOARD_SIZE + col - 1]" class="gomoku-stone" :class="game.board[(row - 1) * BOARD_SIZE + col - 1] === BLACK ? 'black' : 'white'" aria-hidden="true"></span>
                  <span v-if="hint === (row - 1) * BOARD_SIZE + col - 1" class="gomoku-hint-mark" aria-hidden="true"></span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section class="gomoku-info">
        <header class="gomoku-header">
          <small lang="en">Tsukuyomi　/　Gomoku</small>
          <h1>{{ copy.gomoku }}</h1>
        </header>
        <ToggleGroupRoot type="single" class="edition-segment" :model-value="local ? 'local' : 'solo'" :aria-label="$ui('对弈模式')" @update:model-value="selectMode">
          <ToggleGroupItem value="solo" data-ui="choice">人机对弈</ToggleGroupItem>
          <ToggleGroupItem value="local" data-ui="choice">双人同屏</ToggleGroupItem>
        </ToggleGroupRoot>
        <div class="gomoku-play">
          <div class="gomoku-status" role="status" aria-live="polite">
            <i class="five-stone" aria-hidden="true" :class="(game.winner || game.turn) === BLACK ? 'black' : 'white'" />
            <strong>{{ status }}</strong><small>{{ game.moves.length }} {{ copy.move }}</small>
          </div>
          <p class="gomoku-parties">
            <template v-if="local">{{ copy.black }} · {{ copy.first }}　/　{{ copy.white }} · {{ copy.second }}</template>
            <template v-else>{{ copy.you }} · {{ game.human === BLACK ? copy.black : copy.white }}　/　{{ copy.yachiyo }} · {{ game.human === WHITE ? copy.black : copy.white }}　/　{{ game.difficulty === 'challenge' ? copy.challenge : copy.casual }}</template>
          </p>
          <div class="gomoku-controls"><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="!canUndo" @click="undo"><TsIcon name="undo" :size="16" />{{ copy.undo }}</TsButton><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="!canPlay" @click="showHint"><TsIcon name="sparkles" :size="16" />{{ copy.hint }}</TsButton><TsButton variant="primary" class="primary-btn" type="button" @click="requestRestart"><TsIcon name="refresh" :size="16" />{{ copy.newGame }}</TsButton></div>
        </div>
        <div class="gomoku-history">
          <h2>最近落子</h2>
          <div v-if="latest.length">
            <span v-for="index in latest" :key="index" role="img" :aria-label="cellLabel(index)"><i class="five-stone" :class="game.board[index] === BLACK ? 'black' : 'white'" />{{ coordinate(index) }}</span>
          </div>
          <p v-if="lastReply" class="gomoku-last-reply" aria-live="polite" :aria-busy="chatting">{{ copy.yachiyo }} · {{ lastReply }}</p>
          <p class="gomoku-storage" :role="storageAvailable ? undefined : 'status'">{{ !storageAvailable ? copy.unsaved : resumed ? copy.resumed : copy.saved }}</p>
        </div>
        <div id="board-settings" class="gomoku-options">
          <details v-if="!local" class="gomoku-settings"><summary>{{ copy.settings }}</summary>
            <label for="gomoku-difficulty">{{ copy.difficulty }}</label><select id="gomoku-difficulty" v-model="nextDifficulty"><option value="casual">{{ copy.casual }}</option><option value="challenge">{{ copy.challenge }}</option></select>
            <label for="gomoku-order">{{ copy.order }}</label><select id="gomoku-order" v-model.number="nextHuman"><option :value="BLACK">{{ copy.humanFirst }}</option><option :value="WHITE">{{ copy.aiFirst }}</option></select>
            <TsButton variant="secondary" class="ghost-btn" type="button" @click="requestRestart">{{ copy.apply }}</TsButton>
          </details>
          <details class="gomoku-rules"><summary>{{ copy.rules }}</summary><p>{{ copy.ruleText }}</p><p>{{ copy.keyboard }}</p></details>
        </div>
      </section>
    </div>
    <div id="gomoku-companion"></div>
    <dialog ref="restartDialog" class="gomoku-restart" aria-labelledby="gomoku-restart-title"><h2 id="gomoku-restart-title">{{ copy.confirm }}</h2><p>{{ copy.confirmBody }}</p><div><TsButton variant="secondary" class="ghost-btn" type="button" autofocus @click="restartDialog.close()">{{ copy.cancel }}</TsButton><TsButton variant="primary" class="primary-btn" type="button" @click="startGame">{{ copy.restart }}</TsButton></div></dialog>
  </main>
</template>
