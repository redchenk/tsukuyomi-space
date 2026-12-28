<script setup>
import TsButton from '../components/TsButton.vue';
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import TsIcon from '../components/TsIcon.vue';
import { useLive2D } from '../composables/room/useLive2D';
import {
  clearLive2DLLMHistory,
  requestLive2DControl,
  requestLive2DControlStream
} from '../services/room/live2dLlmControl';
import { dispatchRoomLive2D } from '../services/room/live2dControl';
import { shouldDisableLive2DPointer } from '../services/room/live2dBridge';
import { createLive2DSpeechPlayer } from '../services/room/live2dSpeech';
import {
  alignLive2DIntentToStreamingSpeech,
  createLive2DStreamingSpeechSession,
  streamingSpeechHoldMs
} from '../services/room/live2dStreamingSpeechSession';

import { uiText } from '../i18n/runtime';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useRoomBackdrop } from '../composables/room/useRoomBackdrop';
import TsIconButton from '../components/TsIconButton.vue';
import portrait from '../assets/room/portrait.webp';
import { readPreference, writePreference } from '../services/preferences.mjs';

const props = defineProps({ lang: { type: String, default: 'zh' } });
const stageCopy = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const stageLabels = {
  Neutral: ['自然','自然'], Smile: ['微笑','笑顔'], Shy: ['害羞','照れる'], Tears: ['泪光','涙'],
  Nod: ['点头','うなずく'], Shake: ['摇头','首を振る'], Lean: ['靠近','前傾'], Sway: ['轻晃','揺れる'],
  Left: ['左倾','左へ'], Right: ['右倾','右へ'], Bounce: ['轻跳','弾む'], Hit: ['强调','強調']
};
const live2d = useLive2D();
// Start a first rehearsal on the night stage. Never persist a preview switch.
const backdrop = useRoomBackdrop(null, { defaultSky: 'night' });
const { scene, style: backdropStyle } = backdrop;
const studioKey = 'tsukuyomi.studio.controls';
function savedControls() {
  try { return JSON.parse(readPreference(studioKey)) || {}; }
  catch { return {}; }
}
const initial = savedControls();
const inRange = (n, low, high, fallback) => Number.isInteger(n) && n >= low && n <= high ? n : fallback;
const scale = ref(inRange(initial.scale, 66, 145, 100));
const intensity = ref(inRange(initial.intensity, 10, 100, 70));
const hold = ref(inRange(initial.hold, 1000, 8000, 2400));
const rehearsals = ref(0);
const saved = ref(null);
const openDirector = ref(false);
const day = computed(() => scene.value.time === 'day');
function switchSky() {
  backdrop.display.value.sky = day.value ? 'night' : 'day';
}
function remember() {
  saved.value = writePreference(studioKey, JSON.stringify({
    scale: scale.value, intensity: intensity.value, hold: hold.value,
    expression: expression.value, pose: pose.value
  }));
}
function zoom(value) {
  scale.value = Math.max(66, Math.min(145, value));
  remember();
}
function actionLabel(label) {
  const pair = stageLabels[label];
  return pair ? stageCopy(pair[0], label, pair[1]) : label;
}
const booted = ref(false);
const prompt = ref(stageCopy('向观众打个招呼，露出明亮的笑容。','Say hello to the audience and smile.','観客に明るい笑顔で挨拶して。'));
const liveTopic = ref(stageCopy('八千代的深夜电台', 'Yachiyo after midnight', 'ヤチヨの深夜ラジオ'));
const audienceInput = ref('');
const audienceQueue = ref([]);
const showLog = ref([]);
const stagePose = ref('');
const actionNotice = ref('');
function checkStageAction() {
  pose.value = 'nod';
  preview();
}
const llmState = ref({
  loading: false,
  error: '',
  reply: '',
  raw: null,
  live2d: null
});
const liveDirector = reactive({
  running: false,
  status: 'idle',
  error: '',
  turn: 0,
  autoVoice: true
});
const speechState = ref({
  status: 'idle',
  error: ''
});

let stagePoseTimer = 0;
let liveTimer = 0;
let liveTurnInFlight = false;
let speechPlayer = null;
let streamingSpeechSession = null;

const statusLabel = computed(() => live2d.error.value ? uiText('静态预览')
  : live2d.ready.value ? uiText('模型已就绪') : uiText('载入中…'));
const liveStateLabel = computed(() => {
  if (liveDirector.error) return 'ERROR';
  if (liveDirector.running && liveDirector.status === 'speaking') return 'SPEAKING';
  if (liveDirector.running && liveDirector.status === 'thinking') return 'THINKING';
  if (liveDirector.running) return 'ON AIR';
  return 'OFF AIR';
});

const latestCaption = computed(() => {
  const line = [...showLog.value].reverse().find((item) => item.role === 'yachiyo');
  return line?.text || llmState.value.reply || '';
});

const testActions = [
  { label: 'Neutral', expression: 'neutral' },
  { label: 'Smile', expression: 'smile' },
  { label: 'Shy', expression: 'bsmile' },
  { label: 'Tears', expression: 'tears' }
];

const bodyActions = [
  { label: 'Nod', bodyPose: 'nod' },
  { label: 'Shake', bodyPose: 'shake_head' },
  { label: 'Lean', bodyPose: 'lean_in' },
  { label: 'Sway', bodyPose: 'sway' },
  { label: 'Left', bodyPose: 'lean_left' },
  { label: 'Right', bodyPose: 'lean_right' },
  { label: 'Bounce', bodyPose: 'bounce' },
  { label: 'Hit', bodyPose: 'emphasis' }
];

const expression = ref(testActions.find(item => item.expression === initial.expression)?.expression || 'neutral');
const pose = ref(bodyActions.find(item => item.bodyPose === initial.pose)?.bodyPose || 'nod');
const sample = computed(() => ({
  expression: expression.value,
  bodyPose: pose.value,
  intensity: intensity.value / 100,
  durationMs: hold.value
}));

function preview(faceOnly = false) {
  remember();
  if (!live2d.ready.value) return;
  const intent = { ...sample.value, expressionMix: [{ expression: expression.value, weight: 1 }] };
  if (faceOnly) delete intent.bodyPose;
  const result = dispatchRoomLive2D(intent);
  if (result) rehearsals.value++;
  actionNotice.value = !result ? uiText('动作暂时不可用，请重试。')
    : faceOnly ? uiText('已发送表情指令') : pose.value === 'nod' ? uiText('点头指令已发送') : uiText('动作指令已发送');
}
function chooseExpression(value) {
  expression.value = value;
  preview(true);
}
function choosePose(value) {
  pose.value = value;
  preview();
}
function uid(prefix = 'line') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function clampDuration(value, fallback = 2400) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(Math.max(Math.round(numeric), 900), 12000);
}

function normalizeStagePose(value) {
  const pose = String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!pose || pose === 'none' || pose === 'null') return '';
  if (['tap_body', 'body_tap', 'tapbody'].includes(pose)) return 'emphasis';
  return [
    'nod',
    'shake_head',
    'lean_in',
    'lean_left',
    'lean_right',
    'sway',
    'bounce',
    'emphasis'
  ].includes(pose) ? pose : '';
}

function pushLog(role, text, meta = {}) {
  const value = String(text || '').trim();
  if (!value) return;
  showLog.value = [
    ...showLog.value,
    {
      id: uid(role),
      role,
      text: value,
      meta,
      createdAt: Date.now()
    }
  ].slice(-10);
}

function onRoomAct(event) {
  const detail = event.detail || {};
  const pose = normalizeStagePose(detail.bodyPose || detail.motion);
  if (!pose) return;
  window.clearTimeout(stagePoseTimer);
  stagePose.value = '';
  window.requestAnimationFrame(() => {
    stagePose.value = pose;
  });
  stagePoseTimer = window.setTimeout(() => {
    stagePose.value = '';
  }, clampDuration(detail.durationMs));
}

function dispatchCharacterState(mode, detail = {}) {
  window.dispatchEvent(new CustomEvent('tsukuyomi:live2d-character-state', {
    detail: { mode, ...detail }
  }));
}

function dispatchStreamingSpeechStart(durationMs = 0, detail = {}) {
  if (streamingSpeechSession) {
    streamingSpeechSession.lineStarted({ durationMs, ...detail });
    return;
  }
  dispatchCharacterState('speaking', {
    holdMs: streamingSpeechHoldMs(durationMs),
    emotion: detail.emotion,
    emotionHoldMs: Math.max(Number(durationMs) || 0, 1800),
    attention: detail.attention ?? 0.88,
    arousal: detail.arousal ?? (detail.emotion === 'sad' || detail.emotion === 'crying' ? 0.5 : 0.72)
  });
}

async function init() {
  if (booted.value) return;
  booted.value = true;
  window.TSUKUYOMI_LIVE2D_DISABLE_POINTER = shouldDisableLive2DPointer();
  streamingSpeechSession = createLive2DStreamingSpeechSession({
    dispatchCharacterState,
    isLiveDirectorRunning: () => liveDirector.running
  });
  speechPlayer = createLive2DSpeechPlayer({
    onState: (patch) => {
      speechState.value = { ...speechState.value, ...patch };
      streamingSpeechSession?.handleSpeechStatePatch(patch);
    }
  });
  await live2d.init();
}

function runGreeting() {
  dispatchRoomLive2D({
    sequence: [
      {
        expression: 'smile',
        expressionMix: [{ expression: 'smile', weight: 1 }],
        bodyPose: 'bounce',
        durationMs: 2300
      },
      {
        expression: 'bsmile',
        expressionMix: [{ expression: 'bsmile', weight: 1 }],
        bodyPose: 'lean_in',
        delayMs: 180,
        durationMs: 2600
      },
      {
        expression: 'neutral',
        expressionMix: [{ expression: 'neutral', weight: 1 }],
        bodyPose: 'sway',
        delayMs: 180,
        durationMs: 2200
      }
    ]
  });
}

function alignLive2DToSpeech(intent, speechDurationMs = 0) {
  return alignLive2DIntentToStreamingSpeech(intent, speechDurationMs);
}

function speak() {
  if (latestCaption.value && speechPlayer) {
    const live2dIntent = llmState.value.live2d || null;
    speechPlayer.play(latestCaption.value, {
      emotion: live2dIntent?.emotion || live2dIntent?.expression || 'neutral',
      speechStyle: live2dIntent?.speechStyle || null,
      onStart: ({ durationMs }) => {
        if (live2dIntent) dispatchRoomLive2D(alignLive2DToSpeech(live2dIntent, durationMs));
        dispatchStreamingSpeechStart(durationMs, {
          emotion: live2dIntent?.emotion || live2dIntent?.expression || 'neutral'
        });
      }
    }).catch(() => {});
    return;
  }
  live2d.speak();
}

async function performLLMAct(message, source = 'manual') {
  const value = String(message || '').trim();
  if (!value || llmState.value.loading) return null;
  llmState.value = {
    ...llmState.value,
    loading: true,
    error: ''
  };
  try {
    const result = await requestLive2DControl(value);
    if (result.live2d) dispatchRoomLive2D(result.live2d);
    llmState.value = {
      loading: false,
      error: '',
      reply: result.reply,
      raw: result.raw,
      live2d: result.live2d
    };
    if (source === 'live') {
      pushLog('yachiyo', result.reply, { live2d: result.live2d });
    }
    return result;
  } catch (error) {
    llmState.value = {
      ...llmState.value,
      loading: false,
      error: error.message || 'LLM control failed'
    };
    throw error;
  }
}

async function runLLMControl() {
  const message = prompt.value.trim();
  if (!message || llmState.value.loading) return;
  const result = await performLLMAct(message, 'manual').catch(() => null);
  if (result?.reply) pushLog('yachiyo', result.reply, { live2d: result.live2d });
}

async function performStreamingLiveTurn(message) {
  const value = String(message || '').trim();
  if (!value || llmState.value.loading || !speechPlayer) return null;
  const playbackPromises = [];
  let queuedReply = '';
  let spokenReply = '';
  let finalResult = null;
  let queuedSpeechCount = 0;
  let queuedLive2DCount = 0;
  let dispatchedStreamLive2DCount = 0;

  streamingSpeechSession?.begin();
  dispatchCharacterState('thinking', { holdMs: 2400, attention: 0.82, arousal: 0.5 });
  llmState.value = {
    ...llmState.value,
    loading: true,
    error: ''
  };

  try {
    finalResult = await requestLive2DControlStream(value, {
      onSentence: (sentence) => {
        const speechSentence = String(sentence.text || '').trim();
        if (!speechSentence) return;
        queuedReply = queuedReply ? `${queuedReply}\n${speechSentence}` : speechSentence;
        if (sentence.live2d) queuedLive2DCount += 1;
        llmState.value = {
          loading: true,
          error: '',
          reply: spokenReply || llmState.value.reply,
          raw: finalResult?.raw || null,
          live2d: sentence.live2d
        };
        liveDirector.status = 'speaking';
        queuedSpeechCount += 1;
        streamingSpeechSession?.queueLine();
        playbackPromises.push(speechPlayer.enqueue(speechSentence, {
          emotion: sentence.emotion,
          speechStyle: sentence.speechStyle,
          onStart: ({ durationMs }) => {
            spokenReply = spokenReply ? `${spokenReply}\n${speechSentence}` : speechSentence;
            pushLog('yachiyo', speechSentence, { live2d: sentence.live2d, streaming: true });
            llmState.value = {
              loading: true,
              error: '',
              reply: spokenReply,
              raw: finalResult?.raw || null,
              live2d: sentence.live2d
            };
            if (sentence.live2d) {
              dispatchedStreamLive2DCount += 1;
              dispatchRoomLive2D(alignLive2DToSpeech(sentence.live2d, durationMs));
            }
            dispatchStreamingSpeechStart(durationMs, {
              emotion: sentence.emotion,
              attention: 0.88,
              arousal: sentence.emotion === 'sad' || sentence.emotion === 'crying' ? 0.5 : 0.72
            });
          }
        }).catch((error) => {
          if (error?.name === 'AbortError') return;
          speechState.value = { status: 'error', error: error.message || 'TTS failed' };
        }).finally(() => {
          streamingSpeechSession?.lineSettled();
        }));
      }
    });

    const visibleReply = queuedSpeechCount < 1 ? finalResult.reply : queuedReply;
    if (queuedSpeechCount < 1 && visibleReply) {
      streamingSpeechSession?.queueLine();
      playbackPromises.push(speechPlayer.enqueue(finalResult.reply || visibleReply, {
        emotion: finalResult.live2d?.emotion || finalResult.live2d?.expression || 'neutral',
        speechStyle: finalResult.live2d?.speechStyle || null,
        onStart: ({ durationMs }) => {
          spokenReply = visibleReply;
          pushLog('yachiyo', visibleReply, { live2d: finalResult.live2d });
          llmState.value = {
            loading: true,
            error: '',
            reply: spokenReply,
            raw: finalResult.raw,
            live2d: finalResult.live2d
          };
          if (finalResult.live2d) dispatchRoomLive2D(alignLive2DToSpeech(finalResult.live2d, durationMs));
          dispatchStreamingSpeechStart(durationMs, {
            emotion: finalResult.live2d?.emotion || finalResult.live2d?.expression || 'neutral'
          });
        }
      }).catch((error) => {
        if (error?.name === 'AbortError') return;
        speechState.value = { status: 'error', error: error.message || 'TTS failed' };
      }).finally(() => {
        streamingSpeechSession?.lineSettled();
      }));
    }

    llmState.value = {
      loading: false,
      error: '',
      reply: spokenReply || llmState.value.reply,
      raw: finalResult.raw,
      live2d: finalResult.live2d
    };
    liveDirector.turn += 1;
    await Promise.allSettled(playbackPromises);
    if (queuedSpeechCount > 0 && finalResult.live2d && queuedLive2DCount > 0 && dispatchedStreamLive2DCount < 1) {
      dispatchRoomLive2D(alignLive2DToSpeech(finalResult.live2d, Number(finalResult.live2d.durationMs) || 0));
    }
    streamingSpeechSession?.finish({ delayMs: 520 });
    return { ...finalResult, reply: visibleReply };
  } catch (error) {
    streamingSpeechSession?.cancel({ dispatchState: true });
    llmState.value = {
      ...llmState.value,
      loading: false,
      error: error.message || 'LLM control failed'
    };
    throw error;
  }
}

function resetLLMHistory() {
  clearLive2DLLMHistory();
  showLog.value = [];
  audienceQueue.value = [];
  llmState.value = {
    loading: false,
    error: '',
    reply: '',
    raw: null,
    live2d: null
  };
}

function buildLiveDirectorPrompt(audienceLines) {
  const chat = audienceLines.length
    ? audienceLines.map((line, index) => `${index + 1}. ${line}`).join('\n')
    : 'No new audience messages. Continue the show with a short autonomous streamer thought.';
  return [
    'LIVE_DIRECTOR_TICK',
    `Stream topic: ${liveTopic.value || 'free talk'}`,
    'Recent audience messages:',
    chat,
    'Act like an autonomous AI VTuber streamer. Reply with 1-2 short spoken sentences.',
    'Do not wait passively for instructions. React, tease gently, ask a tiny hook, or continue the topic.',
    'Choose a visible bodyPose every turn unless the moment is intentionally calm.',
    'Prefer nod, lean_in, sway, bounce, shake_head, or emphasis. Use expression and expressionMix too.',
    'Return the required JSON object only.'
  ].join('\n');
}

function scheduleLiveTurn(delayMs = 7800) {
  window.clearTimeout(liveTimer);
  if (!liveDirector.running) return;
  liveTimer = window.setTimeout(() => {
    runLiveTurn();
  }, delayMs);
}

async function runLiveTurn() {
  if (!liveDirector.running || liveTurnInFlight || llmState.value.loading) return;
  liveTurnInFlight = true;
  liveDirector.status = 'thinking';
  liveDirector.error = '';
  const audienceLines = audienceQueue.value.splice(0, 3);
  try {
    if (liveDirector.autoVoice && speechPlayer) {
      await performStreamingLiveTurn(buildLiveDirectorPrompt(audienceLines));
      liveDirector.status = 'idle';
      return;
    }
    const result = await performLLMAct(buildLiveDirectorPrompt(audienceLines), 'live');
    liveDirector.turn += 1;
    liveDirector.status = 'idle';
  } catch (error) {
    liveDirector.error = error.message || 'Live director failed';
    liveDirector.status = 'idle';
  } finally {
    liveTurnInFlight = false;
    if (liveDirector.running) {
      scheduleLiveTurn(audienceQueue.value.length ? 900 : 7800 + Math.round(Math.random() * 4200));
    }
  }
}

function startLiveDirector() {
  if (liveDirector.running) return;
  liveDirector.running = true;
  liveDirector.status = 'starting';
  liveDirector.error = '';
  pushLog('system', 'Live director started.');
  runLiveTurn();
}

function stopLiveDirector() {
  liveDirector.running = false;
  liveDirector.status = 'idle';
  window.clearTimeout(liveTimer);
  liveTimer = 0;
  speechPlayer?.stop();
  pushLog('system', 'Live director stopped.');
}

function sendAudienceLine() {
  const value = audienceInput.value.trim();
  if (!value) return;
  audienceInput.value = '';
  audienceQueue.value.push(value);
  pushLog('audience', value);
  if (liveDirector.running && !liveTurnInFlight) scheduleLiveTurn(450);
}

onMounted(() => {
  window.addEventListener('tsukuyomi:room-act', onRoomAct);
  init();
});

onUnmounted(() => {
  stopLiveDirector();
  window.clearTimeout(stagePoseTimer);
  window.removeEventListener('tsukuyomi:room-act', onRoomAct);
  streamingSpeechSession?.cancel();
  streamingSpeechSession = null;
  speechPlayer?.destroy();
  speechPlayer = null;
  delete window.TSUKUYOMI_LIVE2D_DISABLE_POINTER;
});
</script>

<template>
  <main data-ui-layout="workspace" class="page edition-page live2d-page" :data-live-state="liveDirector.running ? 'on' : 'off'">
    <header class="studio-head">
      <RouterLink to="/room/settings?section=debug"><TsIcon name="arrowLeft" :size="16" />房间设置</RouterLink>
      <h1>Live2D 工作室</h1>
      <small role="status"><TsIcon :name="saved === false ? 'info' : 'check'" :size="14" />
        {{ saved === false ? $ui('仅本次有效') : saved ? $ui('参数已保存') : $ui('本机预览') }}
      </small>
    </header>
    <div class="studio-desk">
      <section class="live2d-stage" :style="backdropStyle" :aria-busy="live2d.loading.value" :aria-label="$ui('Live2D 工作室')">
        <div class="studio-focus" :style="{ '--studio-scale': scale / 100 }">
          <img v-if="live2d.error.value" class="studio-portrait" :src="portrait" decoding="async" alt="">
          <div id="live2d-container" class="live2d-model" :data-pose="stagePose || undefined"
            :data-speaking="speechState.status === 'playing' ? 'true' : undefined" />
        </div>
        <div class="studio-sky">
          <span>{{ scene.title }}</span>
          <TsIconButton :icon="day ? 'moon' : 'sun'" :label="day ? $ui('预览夜景') : $ui('预览日景')" @click="switchSky" />
        </div>
        <div v-if="live2d.loading.value" class="studio-loader" aria-busy="true"><StatusLoader :label="$ui('正在加载角色…')" /></div>
        <div v-if="live2d.error.value && !live2d.loading.value" class="live2d-error" role="alert">
          <span>角色加载失败，已切换到静态预览。</span>
          <TsButton size="sm" @click="live2d.init"><TsIcon name="refresh" :size="14" />重试</TsButton>
        </div>
        <div class="model-zoom">
          <TsIconButton icon="minus" :label="$ui('缩小模型')" :disabled="scale <= 66" @click="zoom(scale - 8)" />
          <TsButton variant="quiet" :aria-label="$ui('复位模型')" @click="zoom(100)">{{ scale }}%</TsButton>
          <TsIconButton icon="plus" :label="$ui('放大模型')" :disabled="scale >= 145" @click="zoom(scale + 8)" />
        </div>
        <span v-if="backdrop.failed.value" class="studio-background-error" role="alert">场景暂时无法加载</span>
        <div v-if="showLog.length || latestCaption || liveDirector.running" class="studio-caption">
          <span v-if="liveDirector.running">{{ liveStateLabel }} · {{ liveDirector.turn }}</span>
          <p v-if="latestCaption">{{ latestCaption }}</p>
        </div>
      </section>
      <aside class="live2d-control-panel">
        <div class="studio-title">
          <h2>表情与动作</h2>
          <span role="status" :class="{ ready: live2d.ready.value }">{{ statusLabel }}</span>
        </div>
        <h3 id="expression-label">表情</h3>
        <ToggleGroupRoot class="live2d-actions" type="single" aria-labelledby="expression-label" :model-value="expression">
          <ToggleGroupItem v-for="action in testActions" :key="action.expression" data-ui="choice"
            :value="action.expression" :disabled="!live2d.ready.value" @click="chooseExpression(action.expression)">
            {{ actionLabel(action.label) }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <h3 id="pose-label">动作</h3>
        <ToggleGroupRoot class="live2d-actions live2d-body-actions" type="single" aria-labelledby="pose-label" :model-value="pose">
          <ToggleGroupItem v-for="action in bodyActions" :key="action.bodyPose" data-ui="choice"
            :value="action.bodyPose" :disabled="!live2d.ready.value" @click="choosePose(action.bodyPose)">
            {{ actionLabel(action.label) }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <div class="studio-range">
          <label for="studio-intensity">动作强度</label><output for="studio-intensity">{{ intensity }}%</output>
          <input id="studio-intensity" v-model.number="intensity" type="range" min="10" max="100" @change="remember">
          <label for="studio-duration">表情持续时间</label><output for="studio-duration">{{ (hold / 1000).toFixed(1) }} {{ $ui('秒') }}</output>
          <input id="studio-duration" v-model.number="hold" type="range" min="1000" max="8000" step="200" @change="remember">
        </div>
        <TsButton variant="primary" class="studio-test" :disabled="!live2d.ready.value" @click="preview()">
          <TsIcon name="play" :size="16" />试演组合
        </TsButton>
        <details class="studio-log">
          <summary>{{ $ui('动作参数') }} · {{ rehearsals }} {{ $ui('次试演') }}</summary>
          <pre>{{ JSON.stringify(sample,null,2) }}</pre>
        </details>
        <p v-if="actionNotice" role="status" class="studio-action-note">{{ actionNotice }}</p>
      </aside>
    </div>
    <div class="studio-bottom">
      <RouterLink to="/room">返回房间<TsIcon name="arrowRight" :size="16" /></RouterLink>
      <a href="#director" @click="openDirector = true"><TsIcon name="sliders" :size="16" />{{ stageCopy('演出控制','Performance controls','演出コントロール') }}</a>
    </div>
    <section id="director" class="studio-director">
      <section class="live2d-start-help" :aria-label="$ui('舞台使用指引')">
        <strong>第一次玩舞台？</strong><p>① 等待角色就绪 → ② 点一次“试试点头” → ③ 再尝试 AI 演出。</p>
        <p role="status">{{ live2d.error.value ? '角色加载失败，已切换到静态预览。' : live2d.ready.value ? '角色已就绪，可以试表情和动作。' : '正在加载角色，动作按钮将在就绪后开放。' }}</p>
        <TsButton variant="secondary" class="live2d-action-btn" type="button" :disabled="!live2d.ready.value" @click="checkStageAction">试试点头</TsButton>
        <p v-if="actionNotice" role="status">{{ actionNotice }}</p>
        <details><summary>有文字，却没动作或声音？</summary><p>文字、动作与语音分别运行。先用点头按钮检查角色；AI 演出需要配置聊天模型，声音还需要语音服务。没有声音时也可以先试动作。</p><a href="/room/settings?setup=1">配置聊天模型</a> · <a href="/room/settings">语音与其他设置</a></details>
      </section>
      <details class="live2d-more-controls" :open="openDirector" @toggle="openDirector = $event.target.open">
        <summary>{{ stageCopy('演出控制','Performance controls','演出コントロール') }}</summary>
        <div class="live2d-controls-body">
          <section class="live2d-live-director" :aria-busy="llmState.loading" :aria-label="$ui('演出控制')">
            <input v-model="liveTopic" :aria-label="stageCopy('直播主题','Stream topic','配信テーマ')" type="text" spellcheck="false" :placeholder="stageCopy('直播主题','Stream topic','配信テーマ')">
            <div class="live2d-live-actions">
              <TsButton variant="secondary"
                class="live2d-action-btn live2d-run-btn"
                type="button"
                :disabled="!live2d.ready.value || (!liveDirector.running && llmState.loading)"
                :aria-busy="llmState.loading"
                @click="liveDirector.running ? stopLiveDirector() : startLiveDirector()"
              >
                <TsIcon :name="liveDirector.running ? 'pause' : 'play'" :size="16" />
                <span>{{ liveDirector.running ? stageCopy('停止','Stop','停止') : stageCopy('开始演出','Start','開始') }}</span>
              </TsButton>
              <label class="live2d-toggle">
                <input v-model="liveDirector.autoVoice" type="checkbox">
                <span>{{ stageCopy('语音','Voice','音声') }}</span>
              </label>
            </div>
            <div class="live2d-audience-row">
              <input v-model="audienceInput" :aria-label="stageCopy('观众发言','Audience line','観客のメッセージ')" type="text" spellcheck="false" :placeholder="stageCopy('观众发言','Audience line','観客のメッセージ')" @keydown.enter="sendAudienceLine">
              <TsButton variant="icon" class="live2d-icon-btn" type="button" :title="$ui('发送观众发言')" :aria-label="$ui('发送观众发言')" @click="sendAudienceLine">
                <TsIcon name="send" :size="17" />
              </TsButton>
            </div>
            <p v-if="liveDirector.error || speechState.error" class="live2d-inline-error">
              {{ liveDirector.error || speechState.error }}
            </p>
          </section>
          <div class="live2d-icon-actions">
            <TsButton variant="icon" class="live2d-icon-btn" type="button" :disabled="!live2d.ready.value" :title="$ui('问候')" :aria-label="$ui('问候')" @click="runGreeting">
              <TsIcon name="star" :size="20" />
            </TsButton>
            <TsButton variant="icon" class="live2d-icon-btn" type="button" :disabled="!live2d.ready.value" :title="$ui('朗读字幕')" :aria-label="$ui('朗读字幕')" @click="speak">
              <TsIcon name="audioLines" :size="20" />
            </TsButton>
          </div>
          <form class="live2d-llm-form" :aria-busy="llmState.loading" @submit.prevent="runLLMControl">
            <textarea v-model="prompt" rows="3" spellcheck="false" :aria-label="$ui('演出指令')" :placeholder="$ui('输入演出指令')"></textarea>
            <div class="live2d-llm-actions">
              <TsButton variant="secondary" class="live2d-action-btn live2d-run-btn" type="submit" :disabled="!live2d.ready.value || llmState.loading" :aria-busy="llmState.loading">
                {{ llmState.loading ? stageCopy('思考中','Thinking','思考中') : stageCopy('AI 演出','LLM Act','AI 演出') }}
              </TsButton>
              <TsButton variant="icon" class="live2d-icon-btn" type="button" :title="$ui('清除历史')" :aria-label="$ui('清除历史')" @click="resetLLMHistory">
                <TsIcon name="trash" :size="18" />
              </TsButton>
            </div>
          </form>
          <StatusLoader v-if="llmState.loading" :label="$ui('等待模型响应')" compact />
          <div v-else-if="llmState.error || llmState.live2d" class="live2d-llm-result" :class="{ error: llmState.error }" :role="llmState.error ? 'alert' : 'status'">
            <strong>{{ llmState.error ? 'ERROR' : 'ACT' }}</strong>
            <p v-if="llmState.error">{{ llmState.error }}</p>
            <pre v-if="llmState.live2d">{{ JSON.stringify(llmState.live2d, null, 2) }}</pre>
          </div>
        <section class="live2d-broadcast-hud" :aria-label="$ui('直播状态')">
          <div class="live2d-on-air" :class="{ active: liveDirector.running }">
            <span></span>
            <strong>{{ liveStateLabel }}</strong>
            <small>#{{ liveDirector.turn }}</small>
          </div>
          <div v-if="latestCaption" class="live2d-caption">
            {{ latestCaption }}
          </div>
          <div v-if="showLog.length" class="live2d-feed" aria-live="polite">
            <article v-for="line in showLog" :key="line.id" class="live2d-feed-line" :class="line.role">
              <strong>{{ line.role === 'yachiyo' ? 'Yachiyo' : line.role === 'audience' ? 'Chat' : 'System' }}</strong>
              <span>{{ line.text }}</span>
            </article>
          </div>
        </section>
        </div>
      </details>
    </section>
  </main>
</template>
