<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { usePreferredReducedMotion } from '@vueuse/core';
import { uiText } from '../i18n/runtime';
import TsToggle from '../components/TsToggle.vue';
import TsIconButton from '../components/TsIconButton.vue';
import nightPier from '../assets/drift/night-pier.webp';
import nightPierMobile from '../assets/drift/night-pier.webp?banner';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { authFetch, parseResponse, getSession, loadCurrentSession } from '../api/client';
import { driftCopy } from '../data/driftCopy';
import { createDriftSubmissions } from '../services/driftSubmission';
import { loadGrowth } from '../services/userGrowth';
import prompts from '../../../shared/drift-prompts.json';
import { formatDateMinute } from '../utils/time';
import DriftBottle from '../components/DriftBottle.vue';
import DriftLanternFilm from '../components/DriftLanternFilm.vue';
import DriftLanternScene from '../components/DriftLanternScene.vue';
import TsIcon from '../components/TsIcon.vue';

const props = defineProps({ lang: { type: String, default: 'zh' } });
const route = useRoute();
const router = useRouter();
const session = ref(getSession());
const bottles = ref([]);
const current = ref(null);
const draft = ref('');
const dailyDraft = ref('');
const dailyPrompt = ref(null);
const composingPrompt = ref(null);
const pendingDaily = ref(null);
const inspiration = ref(null);
const replyDrafts = reactive({});
const submissions = createDriftSubmissions();
const busy = ref(false);
const loading = ref(true);
const refreshing = ref(false);
const notice = ref('');
const replyStatus = ref(null);
const translated = ref('');
const filter = ref(['bottles', 'chat'].includes(route.query.tab) || route.query.bottle ? 'all' : 'received');
const writerDialog = ref(null);
const reduced = usePreferredReducedMotion();
const canPlayFilm = computed(() => reduced.value !== 'reduce' && !navigator.connection?.saveData);
const failed = ref(false);
const bottlePage = ref(1);
const bottleTotalPages = ref(1);
const bottleTotal = ref(0);
const phase = ref('idle');
const bottleDialog = ref(null);
const letterScroll = ref(null);
const replyReceipt = ref(null);
const writingArea = ref(null);
const composeArea = ref(null);
const panelHeading = ref(null);
const lakeScene = ref(null);
const landing = ref(false);
const leavingWriter = ref(false);
const sentLetter = shallowRef(null);
const lastSentId = ref(null);
const lanternShot = shallowRef(null);
const hasNewLetters = ref(false);
let pollTimer;
let promptTimer;
let disposed = false;
let revision = 0;

const copy = computed(() => driftCopy[props.lang] || driftCopy.zh);
const activeDraft = computed({ get: () => composingPrompt.value ? dailyDraft.value : draft.value, set: value => { if (composingPrompt.value) dailyDraft.value = value; else draft.value = value; } });
const promptStale = computed(() => composingPrompt.value && dailyPrompt.value && (composingPrompt.value.date !== dailyPrompt.value.date || composingPrompt.value.id !== dailyPrompt.value.id));
const promptText = prompt => prompt?.text?.[props.lang] || prompt?.text?.zh || '';
const lakeCopy = {
  zh: { lake: '月读湖上', compose: '写一封', writeHint: '写给一位还未见过的人。', send: '发送', sending: '正在发送', again: '再发一封', seaHint: '看看今晚的潮汐带来了什么。', speaker: '八千代', reply: '我看到你的灯了。', film: '流灯入月', skip: '跳过动画' },
  ja: { lake: '月読の湖', compose: '手紙を書く', writeHint: 'まだ会ったことのない誰かへ。', send: '送信', sending: '送信中', again: 'もう一通書く', seaHint: '今夜の潮は、何を運んできたのでしょう。', speaker: '八千代', reply: 'あなたの灯りが見えたよ。', film: '月へ流れる灯り', skip: 'スキップ' },
  en: { lake: 'Moonlit Lake', compose: 'Write a letter', writeHint: 'For someone you haven’t met yet.', send: 'Send', sending: 'Sending', again: 'Write another', seaHint: 'See what tonight’s tide has brought in.', speaker: 'Yachiyo', reply: 'I see your lantern.', film: 'A Lantern for the Moon', skip: 'Skip animation' }
};
const lake = computed(() => lakeCopy[props.lang] || lakeCopy.zh);
const activeTab = computed(() => {
  if (landing.value || route.query.bottle) return 'bottles';
  if (route.query.daily === '1' || route.query.tab === 'write') return 'write';
  return route.query.tab === 'sea' ? 'sea' : 'bottles';
});
const filters = computed(() => [
  { key: 'received', label: uiText('收到的') },
  { key: 'sent', label: uiText('寄出的') },
  { key: 'saved', label: uiText('收藏') }
]);
const showWriter = computed(() => activeTab.value === 'write' && !loading.value && !leavingWriter.value);
const emptyTitle = computed(() => filter.value === 'saved' ? uiText('还没收藏来信') :
  filter.value === 'sent' ? uiText('还没有寄出的信') : uiText('今晚的信还在湖上'));
const emptyHint = computed(() => {
  if (!session.value) return uiText('登录后可以拾信、回信，或把心事寄到湖的另一岸。');
  if (filter.value === 'saved') return uiText('打开来信，点亮星标就能在这里找到它。');
  if (filter.value === 'sent') return uiText('写下此刻的心情，等一封远方的回信。');
  return uiText('从湖里拾起一封信，读完也可以给对方回信。');
});
const reply = computed({ get: () => replyDrafts[current.value?.bottle.id] || '', set: value => { if (current.value) replyDrafts[current.value.bottle.id] = value; } });
const bottlePageSummary = computed(() => copy.value.pageSummary
  .replace('{page}', bottlePage.value)
  .replace('{pages}', bottleTotalPages.value)
  .replace('{total}', bottleTotal.value));
const canReply = computed(() => current.value?.bottle.status === 'approved' && current.value.bottle.recipient_id && !current.value.bottle.closed && !current.value.blocked);
const canReturn = computed(() => current.value && current.value.bottle.user_id !== session.value?.user.id && canReply.value && !replyStatus.value && !current.value.replies.length);
const reading = computed(() => phase.value === 'read' || phase.value === 'replied');
const writing = computed(() => phase.value === 'reply');
const dialogTitle = computed(() => phase.value === 'sealed' ? copy.value.found : phase.value === 'reply' ? copy.value.replyTitle : copy.value.read);
const locale = computed(() => ({ zh: 'zh-CN', en: 'en', ja: 'ja' }[props.lang] || 'zh-CN'));
const dateLabel = value => formatDateMinute(value, locale.value);
function bottleStatus(b) {
  if (b.status !== 'approved') return copy.value[b.status];
  return b.closed ? copy.value.ended : b.recipient_id ? copy.value.picked : copy.value.drifting;
}
async function request(path, method = 'GET', body) {
  let response, result;
  try {
    response = await authFetch(path, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    result = await parseResponse(response);
  } catch {
    throw Object.assign(new Error(body?.requestId ? copy.value.submissionUnknown : copy.value.networkError), { code: body?.requestId ? 'DRIFT_SUBMISSION_UNKNOWN' : '' });
  }
  if (body?.requestId && (response.status >= 500 || (response.ok && !result.success))) throw Object.assign(new Error(copy.value.submissionUnknown), { code: 'DRIFT_SUBMISSION_UNKNOWN' });
  if (result.code === 'DRIFT_PROMPT_CHANGED') {
    dailyPrompt.value = result.data.prompt;
    throw new Error(copy.value.promptChanged);
  }
  if (response.status === 422) throw new Error(copy.value.invalidContent);
  if (response.status === 429) throw new Error(copy.value.rateLimited);
  if (!response.ok || !result.success) throw new Error(result.code === 'DRIFT_SUBMISSION_CONFLICT' ? copy.value.submissionConflict : result.message || copy.value.unavailable);
  return result.data;
}
async function run(action) {
  if (busy.value) return;
  busy.value = true;
  notice.value = '';
  try { await action(); } catch (error) { notice.value = ['TypeError', 'AbortError'].includes(error.name) ? copy.value.networkError : error.message; } finally { busy.value = false; }
}
async function load({ page = bottlePage.value, nextFilter = filter.value } = {}) {
  const params = new URLSearchParams({ page, filter: nextFilter });
  let result;
  try { result = await request(`/api/drift?${params}`); }
  catch (error) { failed.value = !bottles.value.length; throw error; }
  failed.value = false;
  if (disposed) return;
  bottles.value = result.items;
  bottlePage.value = result.page;
  bottleTotalPages.value = result.totalPages;
  bottleTotal.value = result.total;
  filter.value = nextFilter;
}
function selectBottleFilter(nextFilter) {
  if (!nextFilter || busy.value || nextFilter === filter.value) return;
  if (!session.value) { filter.value = nextFilter; return; }
  run(() => load({ page: 1, nextFilter }));
}
function goToBottlePage(page) {
  if (!Number.isSafeInteger(page) || page < 1 || page > bottleTotalPages.value || page === bottlePage.value) return;
  run(() => load({ page }));
}
function jumpToBottlePage(event) {
  const form = event.currentTarget;
  goToBottlePage(form.elements.page.valueAsNumber);
  form.reset();
}
async function loadThread(bottleId) {
  const requestRevision = ++revision;
  const data = await request(`/api/drift/${encodeURIComponent(bottleId)}`);
  if (disposed || requestRevision !== revision) return;
  if (current.value && String(current.value.bottle.id) === String(data.bottle.id) && JSON.stringify(data.replies) !== JSON.stringify(current.value.replies)) {
    hasNewLetters.value = true;
    translated.value = '';
  }
  current.value = data;
}
async function revealBottles() {
  landing.value = true;
  if (sentLetter.value) {
    const { prompt, submitted } = sentLetter.value;
    const submittedDraft = prompt ? dailyDraft : draft;
    if (submittedDraft.value === submitted) submittedDraft.value = '';
    if (prompt) pendingDaily.value = null;
    inspiration.value = null;
    sentLetter.value = null;
  }
  leavingWriter.value = false;
  try { await router.push({ query: { tab: 'bottles' } }); }
  finally { landing.value = false; }
  await nextTick();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
async function finishLantern() {
  lanternShot.value = null;
  await nextTick();
  panelHeading.value?.focus({ preventScroll: true });
}
async function returnToLake() {
  const start = Math.max(0, window.scrollY);
  const duration = Math.min(360, 180 + start * .65);
  const frame = () => new Promise(resolve => window.requestAnimationFrame(resolve));
  let previous = await frame();
  for (let progress = 0; progress < 1 && !disposed;) {
    const now = await frame();
    // Preserve intermediate positions if a slow paint spans the whole scroll.
    progress = Math.min(1, progress + Math.min(1 / 3, (now - previous) / duration));
    previous = now;
    if (disposed || !start) continue;
    const eased = progress * progress * (3 - 2 * progress);
    window.scrollTo({ top: start * (1 - eased), behavior: 'instant' });
  }
}
async function playSentLantern() {
  // Give mobile keyboards time to retract before measuring the full lake.
  const viewport = window.visualViewport;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const keyboardIsOpen = () => window.innerHeight - (viewport?.height ?? window.innerHeight) > 100
    || Boolean(document.querySelector('.drift-scene-shell.is-keyboard-open'));
  for (let i = 0; i < 10 && !motion.matches && keyboardIsOpen(); i++) {
    await new Promise(resolve => window.setTimeout(resolve, 40));
  }
  if (disposed) return;
  let shot;
  if (!keyboardIsOpen() && !motion.matches && canPlayFilm.value && lakeScene.value) {
    leavingWriter.value = true;
    await returnToLake();
    if (disposed) return;
    if (!motion.matches) shot = lakeScene.value?.measure();
  }
  if (shot) lanternShot.value = { ...shot, copy: lake.value };
  else {
    await revealBottles();
    await finishLantern();
  }
}
async function selectTab(key) {
  notice.value = '';
  composingPrompt.value = null;
  await router.push({ query: { tab: key } });
  await nextTick();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
async function showDialog(nextPhase) {
  phase.value = nextPhase;
  await nextTick();
  if (!bottleDialog.value?.open) bottleDialog.value?.showModal();
  document.documentElement.classList.add('drift-dialog-open');
  if (letterScroll.value) letterScroll.value.scrollTop = 0;
  if (nextPhase === 'reply') writingArea.value?.focus();
  if (nextPhase === 'replied') replyReceipt.value?.focus();
}
function signIn(query = {}) {
  const redirect = router.resolve({ path: '/drift', query }).fullPath;
  return router.push({ path: '/login', query: { redirect } });
}
async function writeBottle() {
  if (!session.value) return signIn({ tab: 'write' });
  if (activeTab.value === 'write') {
    composingPrompt.value = null;
    notice.value = '';
    await router.replace({ query: { tab: 'write' } });
    composeArea.value?.focus();
    return;
  }
  await selectTab('write');
}
function closeWriter() {
  if (busy.value) return;
  composingPrompt.value = null;
  notice.value = '';
  return router.replace({ query: {} });
}
function findLetter() {
  if (!session.value) return signIn({ tab: 'sea' });
  return run(pick);
}
function daily() {
  if (!session.value) return signIn({ daily: '1' });
  return run(writeDaily);
}
async function saveLetter() {
  const bottle = current.value?.bottle;
  if (!bottle || bottle.recipient_id !== session.value?.user.id) return;
  revision++;
  const result = await request(`/api/drift/${bottle.id}/bookmark`, bottle.bookmarked ? 'DELETE' : 'POST');
  if (disposed) return;
  bottle.bookmarked = Number(result.bookmarked);
  const card = bottles.value.find(item => item.id === bottle.id);
  if (card) card.bookmarked = bottle.bookmarked;
  if (filter.value === 'saved' && !result.bookmarked) {
    bottles.value = bottles.value.filter(item => item.id !== bottle.id);
    await load();
  }
}
async function writeDaily() {
  const attempt = pendingDaily.value;
  if (attempt) {
    composingPrompt.value = attempt.prompt;
    notice.value = copy.value.submissionUnknown;
  } else {
    dailyPrompt.value = await request('/api/drift/daily-prompt');
    composingPrompt.value = dailyPrompt.value;
    notice.value = '';
  }
  if (route.query.daily !== '1') await router.push({ query: { daily: '1' } });
  await nextTick();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
function inspire() {
  const choices = prompts.filter(prompt => prompt.id !== inspiration.value?.id);
  inspiration.value = choices[Math.floor(Math.random() * choices.length)];
}
function closeDialog() { bottleDialog.value?.close(); }
function dialogClosed() {
  document.documentElement.classList.remove('drift-dialog-open');
  phase.value = 'idle';
  if (route.query.bottle) {
    const { bottle, ...query } = route.query;
    router.replace({ query });
  }
}
async function open(bottleId, { sealed = false, updateRoute = true } = {}) {
  await loadThread(bottleId);
  replyStatus.value = null;
  translated.value = '';
  hasNewLetters.value = false;
  if (updateRoute) await router.push({ query: { tab: activeTab.value, bottle: bottleId } });
  await showDialog(sealed ? 'sealed' : 'read');
}
async function pick() {
  const result = await request('/api/drift/pick', 'POST');
  if (!result) { notice.value = copy.value.empty; return; }
  // The pick has already been claimed. Do not lose it if the inbox refresh fails.
  await open(result.id, { sealed: true });
  try { await load({ page: 1, nextFilter: 'received' }); }
  catch { notice.value = copy.value.bottlesRefreshFailed; }
}
async function send() {
  composeArea.value?.blur();
  const prompt = composingPrompt.value;
  let attempt = prompt && pendingDaily.value;
  if (!attempt) {
    const scope = `${session.value.user.id}:bottle${prompt ? `:daily:${prompt.date}:${prompt.id}` : ''}`;
    const payload = await submissions.prepare(scope, activeDraft.value, props.lang);
    if (prompt) Object.assign(payload, { promptDate: prompt.date, promptId: prompt.id });
    attempt = { scope, payload, prompt };
  }
  const { scope, payload } = attempt;
  const submitted = payload.content;
  // Until the receipt is known, retain the original day, body and language in
  // memory. A rollover or reopened writer must not create a second submission.
  if (prompt) pendingDaily.value = attempt;
  let result;
  try { result = await request(prompt ? '/api/drift/daily' : '/api/drift', 'POST', payload); }
  catch (error) {
    if (prompt && error.code !== 'DRIFT_SUBMISSION_UNKNOWN') pendingDaily.value = null;
    throw error;
  }
  submissions.complete(scope, payload.requestId);
  // Fetch current state: a durable receipt can contain an older growth snapshot.
  if (prompt) loadGrowth({ force: true }).catch(() => {});
  if (disposed) return;
  // Leave the paper and its contents in place until the film covers the cut.
  sentLetter.value = { prompt, submitted };
  const completed = result.growth?.award?.awarded && result.growth.award.eventKey === 'daily_drift_prompt'
    ? copy.value.questCompleted.replace('{xp}', String(result.growth.award.xp)) : '';
  notice.value = completed || `${prompt ? copy.value.dailySaved : copy.value.saved} · ${copy.value[result.status]}`;
  lastSentId.value = result.id;
  // Load the shelf during the film so the saved bottle is already waiting.
  const refresh = load({ page: 1, nextFilter: 'sent' }).catch(() => {
    notice.value = `${completed ? `${completed} ` : ''}${copy.value.savedRefreshFailed}`;
  });
  await playSentLantern();
  await refresh;
}
async function latestLetters() {
  await nextTick();
  if (letterScroll.value) letterScroll.value.scrollTop = letterScroll.value.scrollHeight;
  hasNewLetters.value = false;
}
async function sendReply() {
  const bottleId = current.value.bottle.id;
  const submitted = reply.value;
  const scope = `${session.value.user.id}:reply:${bottleId}`;
  const payload = await submissions.prepare(scope, submitted, props.lang);
  const result = await request(`/api/drift/${bottleId}/replies`, 'POST', payload);
  submissions.complete(scope, payload.requestId);
  if (replyDrafts[bottleId] === submitted) replyDrafts[bottleId] = '';
  if (disposed) return;
  replyStatus.value = result.status;
  if (!bottleDialog.value?.open) {
    notice.value = copy.value.replyReceipt[result.status];
    return;
  }
  await showDialog('replied');
  try {
    await loadThread(bottleId);
    await latestLetters();
  } catch {
    notice.value = copy.value.lettersRefreshFailed;
  }
}
async function refreshThread() {
  if (!current.value || refreshing.value || busy.value || !(reading.value || writing.value) || document.visibilityState !== 'visible') return;
  refreshing.value = true;
  try { await loadThread(current.value.bottle.id); }
  catch (_) { /* Keep the current note and unsent letter available; manual refresh reports errors. */ }
  finally { refreshing.value = false; }
}
async function refreshDailyPrompt() {
  if (!session.value || document.visibilityState !== 'visible') return;
  try {
    const prompt = await request('/api/drift/daily-prompt');
    if (!disposed) dailyPrompt.value = prompt;
  } catch { /* Opening the daily writer retries; keep the current draft. */ }
}
async function throwBack() {
  const bottleId = current.value.bottle.id;
  await request(`/api/drift/${bottleId}/return`, 'POST');
  if (disposed) return;
  revision++;
  delete replyDrafts[bottleId];
  bottles.value = bottles.value.filter(bottle => bottle.id !== bottleId);
  current.value = null;
  closeDialog();
  await selectTab('sea');
  notice.value = copy.value.returned;
  panelHeading.value?.focus();
  try { await load(); }
  catch { notice.value = `${copy.value.returned} ${copy.value.bottlesRefreshFailed}`; }
}
async function act(action) {
  if (!window.confirm(copy.value.confirm)) return;
  await request(`/api/drift/${current.value.bottle.id}/${action}`, 'POST');
  revision++;
  closeDialog();
  current.value = null;
  await router.replace({ query: { tab: 'bottles' } });
  await load();
}
async function follow() {
  await request(`/api/user/follow/${encodeURIComponent(current.value.peer.id)}`, 'POST');
  notice.value = copy.value.followed;
}
function translationSource() {
  return current.value && JSON.stringify([current.value.bottle.id, current.value.bottle.content, current.value.replies.map(r => [r.id, r.content, r.status])]);
}
async function translate() {
  const source = translationSource();
  const texts = [current.value.bottle.content, ...current.value.replies.map(r => r.content)];
  const output = [];
  for (let start = 0; start < texts.length; start += 8) {
    const batch = texts.slice(start, start + 8);
    const response = await fetch('/en-translate-private', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: batch, private: true }) });
    if (!response.ok) throw new Error(copy.value.unavailable);
    const result = await response.json();
    if (!Array.isArray(result.translations) || result.translations.length !== batch.length) throw new Error(copy.value.unavailable);
    output.push(...result.translations);
  }
  if (!disposed && props.lang === 'en' && translationSource() === source) translated.value = output.join('\n\n');
}
onMounted(async () => {
  await run(async () => {
    session.value = await loadCurrentSession();
    if (!session.value) return;
    // The requested letter and the daily prompt don't depend on the inbox.
    const inbox = load().catch(error => { if (!notice.value && !disposed) notice.value = error.message; });
    if (route.query.bottle) await open(route.query.bottle, { updateRoute: false });
    else if (route.query.daily === '1') await writeDaily();
    await inbox;
  });
  loading.value = false;
  if (session.value && !disposed) {
    pollTimer = window.setInterval(refreshThread, 8000);
    promptTimer = window.setInterval(refreshDailyPrompt, 60000);
    window.addEventListener('focus', refreshThread);
    window.addEventListener('focus', refreshDailyPrompt);
    document.addEventListener('visibilitychange', refreshThread);
  }
});
watch(showWriter, visible => {
  if (disposed) return;
  if (visible) {
    writerDialog.value?.showModal();
    document.documentElement.classList.add('drift-dialog-open');
  } else {
    writerDialog.value?.close();
    if (!bottleDialog.value?.open) document.documentElement.classList.remove('drift-dialog-open');
  }
}, { flush: 'post' });
watch(leavingWriter, value => document.documentElement.classList.toggle('drift-playing', value));
onUnmounted(() => {
  document.documentElement.classList.remove('drift-playing', 'drift-dialog-open');
  disposed = true;
  revision++;
  clearInterval(pollTimer);
  clearInterval(promptTimer);
  window.removeEventListener('focus', refreshThread);
  window.removeEventListener('focus', refreshDailyPrompt);
  document.removeEventListener('visibilitychange', refreshThread);
});
watch(() => route.query.bottle, value => {
  if (loading.value || busy.value) return;
  if (value && (!bottleDialog.value?.open || String(current.value?.bottle.id) !== String(value))) run(() => open(value, { updateRoute: false }));
  else if (!value && bottleDialog.value?.open) closeDialog();
});
watch(() => route.query.daily, value => {
  if (value === '1' && !loading.value && !busy.value && session.value && !route.query.bottle) run(writeDaily);
});
</script>

<template>
  <main data-ui-layout="scene" class="page edition-page drift-page" :data-tab="activeTab" :data-playing="leavingWriter ? 'true' : undefined">
    <DriftLanternScene v-if="canPlayFilm && session && (showWriter || leavingWriter)" ref="lakeScene" :playing="!!lanternShot && leavingWriter" />
    <DriftLanternFilm v-if="lanternShot" :shot="lanternShot" @cover="revealBottles" @finish="finishLantern" />

    <div class="drift-stage" :inert="leavingWriter || !!lanternShot">
      <header class="tide-sky">
        <picture class="tide-cover">
          <source media="(max-width: 720px)" :srcset="nightPierMobile">
          <img :src="nightPier" :alt="uiText('夜樱下的湖畔，水面映着月光')" width="1100" height="619" decoding="async" fetchpriority="high">
        </picture>
        <div class="drift-identity">
          <small lang="en">TSUKUYOMI　/　LETTERS</small>
          <h1>{{ copy.title }}</h1>
          <p>{{ uiText('把想说的话，写给还没遇见的人。') }}</p>
          <div class="tide-actions">
            <TsButton variant="primary" :disabled="busy || loading" @click="findLetter"><TsIcon name="mailOpen" :size="17" />{{ uiText('拾一封') }}</TsButton>
            <TsButton variant="secondary" :disabled="busy || loading" @click="writeBottle"><TsIcon name="feather" :size="17" />{{ lake.compose }}</TsButton>
          </div>
        </div>
      </header>

      <section id="drift-panel-bottles" class="drift-workspace" aria-labelledby="drift-mailbox" :aria-busy="loading">
        <h2 ref="panelHeading" id="drift-mailbox" class="ts-visually-hidden" tabindex="-1">{{ uiText('信箱') }}</h2>
        <div class="tide-liner">
          <ToggleGroupRoot class="edition-segment drift-filters" :aria-label="uiText('信箱')" type="single" :model-value="filter"
            @update:model-value="selectBottleFilter">
            <ToggleGroupItem v-for="item in filters" :key="item.key" data-ui="choice" :value="item.key" :disabled="busy || loading">
              {{ item.label }}
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <TsButton variant="ghost" class="drift-daily-link" :disabled="busy || loading" @click="daily">
            {{ uiText('今日话题') }}<TsIcon name="arrowUpRight" :size="15" />
          </TsButton>
          <DropdownMenuRoot v-if="session">
            <DropdownMenuTrigger data-ui="icon" :aria-label="uiText('信箱选项')" :disabled="busy || loading"><TsIcon name="ellipsis" :size="18" /></DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="tide-menu" align="end" :side-offset="8" :collision-padding="12">
                <DropdownMenuItem data-ui="ghost" @select="selectBottleFilter('all')"><TsIcon name="mails" :size="16" />{{ uiText('全部信件') }}</DropdownMenuItem>
                <DropdownMenuItem data-ui="ghost" @select="run(() => load())"><TsIcon name="refresh" :size="16" />{{ copy.refresh }}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </div>
        <p v-if="filter === 'all'" class="tide-all">{{ uiText('全部信件') }}</p>
        <p v-if="notice && !sentLetter && !showWriter && phase === 'idle'" class="drift-notice" role="status">{{ notice }}</p>
        <p v-if="loading" class="drift-loading" role="status">{{ copy.loading }}</p>
        <div v-else-if="failed && session" class="drift-empty">
          <TsButton variant="secondary" :disabled="busy" @click="run(() => load())"><TsIcon name="refresh" :size="16" />{{ copy.refresh }}</TsButton>
        </div>
        <div v-else-if="!bottles.length || !session" class="drift-empty">
          <TsIcon :name="filter === 'saved' ? 'star' : 'mails'" :size="32" />
          <h3>{{ emptyTitle }}</h3>
          <p>{{ emptyHint }}</p>
          <TsButton variant="ghost" :disabled="busy" @click="filter === 'sent' ? writeBottle() : findLetter()">
            {{ filter === 'sent' ? uiText('写一封信') : uiText('去拾信') }}<TsIcon name="arrowRight" :size="16" />
          </TsButton>
        </div>
        <template v-else>
          <div class="drift-bottle-shelf">
            <TsButton v-for="b in bottles" :key="b.id" class="drift-list-item" variant="secondary" :data-highlighted="b.id === lastSentId || undefined" type="button" :disabled="busy" @click="run(() => open(b.id))">
              <TsIcon :name="b.bookmarked ? 'star' : 'mail'" :size="21" />
              <span class="drift-list-copy">
                <span class="drift-list-meta"><strong>{{ b.user_id === session.user.id ? uiText('寄出的') : b.nickname }}</strong><small>{{ bottleStatus(b) }}</small></span>
                <span class="drift-preview" translate="no">{{ b.content }}</span>
                <small v-if="b.dailyPrompt" class="drift-daily-badge">{{ copy.dailyResponse }}</small>
                <time>{{ dateLabel(b.created_at) }}</time>
              </span>
              <TsIcon name="chevronRight" :size="17" />
            </TsButton>
          </div>
          <nav v-if="bottleTotalPages > 1" class="drift-pagination" :aria-label="copy.pagination">
            <p aria-live="polite">{{ bottlePageSummary }}</p>
            <div class="drift-pagination-actions ui-actions">
              <TsButton variant="secondary" type="button" :aria-label="copy.previousPage" :title="copy.previousPage" :disabled="busy || bottlePage <= 1" @click="goToBottlePage(bottlePage - 1)">
                <TsIcon name="arrowLeft" :size="18" />
              </TsButton>
              <TsButton variant="secondary" type="button" :aria-label="copy.nextPage" :title="copy.nextPage" :disabled="busy || bottlePage >= bottleTotalPages" @click="goToBottlePage(bottlePage + 1)">
                <TsIcon name="arrowRight" :size="18" />
              </TsButton>
            </div>
            <form class="drift-page-jump" @submit.prevent="jumpToBottlePage">
              <input type="number" name="page" min="1" :max="bottleTotalPages" required inputmode="numeric" enterkeyhint="go"
                autocomplete="off" :aria-label="copy.pageNumber" :placeholder="`1–${bottleTotalPages}`" :disabled="busy">
              <TsButton variant="secondary" type="submit" :disabled="busy">{{ copy.jumpPage }}</TsButton>
            </form>
          </nav>
        </template>
      </section>
    </div>

    <dialog ref="writerDialog" id="drift-panel-write" class="drift-panel" aria-labelledby="drift-write-title"
      @cancel.prevent="closeWriter" @click.self="closeWriter">
      <div class="drift-stationery">
        <header class="drift-panel-heading">
          <h2 id="drift-write-title">{{ composingPrompt ? copy.dailyWrite : uiText('写一封信') }}</h2>
          <TsIconButton icon="x" :label="copy.closeWindow" :disabled="busy" @click="closeWriter" />
        </header>
        <p v-if="notice && !sentLetter && showWriter" class="drift-notice" role="status">{{ notice }}</p>
        <TsButtonLink v-if="!session" variant="primary" :to="{ path: '/login', query: { redirect: route.fullPath } }">
          {{ copy.login }}<TsIcon name="arrowRight" :size="17" />
        </TsButtonLink>
        <TsButton v-else-if="route.query.daily === '1' && !composingPrompt" variant="secondary" :disabled="busy" @click="daily">{{ copy.refresh }}</TsButton>
        <form v-else class="drift-compose" @submit.prevent="run(send)">
          <aside v-if="composingPrompt" id="drift-composing-context" class="drift-prompt-context" aria-live="polite">
            <strong>{{ copy.dailyTitle }}</strong><time>{{ composingPrompt.date }}</time><p>{{ promptText(composingPrompt) }}</p>
            <p v-if="promptStale && !pendingDaily">{{ copy.promptChanged }}</p>
            <TsButton variant="secondary" v-if="promptStale && !pendingDaily" type="button" :disabled="busy" @click="composingPrompt = dailyPrompt; notice = ''">{{ copy.useTodayPrompt }}</TsButton>
          </aside>
          <aside v-else-if="inspiration" id="drift-composing-context" class="drift-prompt-context"><p>{{ promptText(inspiration) }}</p></aside>
          <div class="drift-writing-paper">
            <label for="drift-draft">{{ copy.toSea }}</label>
            <textarea id="drift-draft" ref="composeArea" v-model="activeDraft" :readonly="busy || Boolean(composingPrompt && pendingDaily)"
              :aria-describedby="composingPrompt || inspiration ? 'drift-composing-context' : undefined"
              :placeholder="composingPrompt ? copy.dailyWriteHint : copy.writeHint" maxlength="2000" rows="7" autofocus required />
            <small>{{ [...activeDraft].length }} / 2000</small>
          </div>
          <footer class="drift-compose-actions">
            <TsButton variant="secondary" v-if="!composingPrompt" class="drift-quiet" type="button" :disabled="busy" @click="inspire">
              <TsIcon name="sparkles" :size="16" />{{ copy.inspire }}
            </TsButton>
            <TsButton variant="secondary" v-else class="drift-quiet" type="button" :disabled="busy" @click="writeBottle">{{ copy.cancel }}</TsButton>
            <TsButton variant="primary" class="drift-primary" type="submit" :disabled="busy || !!sentLetter || (promptStale && !pendingDaily) || !activeDraft.trim()">
              <TsIcon name="send" :size="16" />{{ busy || sentLetter ? lake.sending : composingPrompt && pendingDaily ? copy.confirmSubmission : lake.send }}
            </TsButton>
          </footer>
        </form>
        <div v-if="session" class="drift-workspace-foot">
          <TsButton variant="ghost" v-if="!composingPrompt" class="drift-daily-link" :disabled="busy" @click="daily">
            <TsIcon name="moonStar" :size="15" />{{ copy.dailyWrite }}
          </TsButton>
          <details class="drift-rules"><summary>{{ copy.rules }}</summary><p>{{ copy.rule }}</p></details>
        </div>
      </div>
    </dialog>

    <dialog ref="bottleDialog" class="drift-bottle-dialog" :class="{ 'is-writing': writing, 'is-sealed': phase === 'sealed' }" aria-labelledby="drift-letter-title" @close="dialogClosed">
      <header class="drift-dialog-header"><div><p class="drift-eyebrow">A MESSAGE IN A BOTTLE</p><h2 id="drift-letter-title">{{ dialogTitle }}</h2></div><TsButton variant="icon" class="drift-icon-button" :aria-label="copy.closeWindow" @click="closeDialog"><TsIcon name="x" :size="21" /></TsButton></header>
      <p v-if="notice" class="drift-dialog-notice" role="status">{{ notice }}</p>
      <template v-if="current">
        <div v-if="phase === 'sealed'" class="drift-found">
          <div class="drift-found-glow"><DriftBottle /></div>
          <p>{{ copy.foundHint }}</p>
        </div>
        <template v-else-if="reading">
          <div v-if="phase === 'replied'" ref="replyReceipt" class="drift-reply-receipt" role="status" tabindex="-1">
            <TsIcon :name="replyStatus === 'approved' ? 'check' : 'mail'" :size="22" />
            <strong>{{ copy.replyReceipt[replyStatus] }}</strong>
          </div>
          <div ref="letterScroll" class="drift-letter-scroll">
            <div class="drift-letter-byline"><DriftBottle /><div><span>{{ copy.from }} {{ current.bottle.nickname }}</span><time>{{ dateLabel(current.bottle.created_at) }}</time></div>
              <TsToggle v-if="current.bottle.recipient_id === session.user.id" variant="icon" :pressed="!!current.bottle.bookmarked"
                :aria-label="uiText('收藏来信')" :disabled="busy" @update:pressed="run(saveLetter)"><TsIcon name="star" :size="19" /></TsToggle>
              <TsButton variant="icon" class="drift-icon-button" :aria-label="copy.refreshChat" :disabled="busy || refreshing" @click="run(() => loadThread(current.bottle.id))"><TsIcon name="refresh" :size="17" /></TsButton></div>
            <article class="drift-paper drift-original-paper"><p class="drift-content" translate="no">{{ current.bottle.content }}</p><small v-if="current.bottle.status !== 'approved'" class="drift-letter-status">{{ copy[current.bottle.status] }}</small></article>
            <p v-if="!current.bottle.recipient_id" class="drift-thread-note">{{ copy.waitingHint }}</p>
            <section v-if="current.replies.length" class="drift-correspondence" :aria-label="copy.correspondence"><header><h3>{{ copy.correspondence }}<small>{{ current.replies.length }}</small></h3></header><article v-for="r in current.replies" :key="r.id" class="drift-reply"><header><span>{{ r.user_id === session.user.id ? copy.you : current.peer?.nickname }}</span><time>{{ dateLabel(r.created_at) }}</time></header><p class="drift-content" translate="no">{{ r.content }}</p><small v-if="r.status !== 'approved'" class="drift-letter-status">{{ copy[r.status] }}</small></article></section>
            <TsButton variant="secondary" v-if="hasNewLetters" class="drift-new-letter" @click="latestLetters">{{ copy.newLetter }}<TsIcon name="chevronDown" :size="16" /></TsButton>
            <details v-if="lang === 'en'" class="drift-translation"><summary>{{ copy.translate }}</summary><p>{{ copy.translationHint }}</p><TsButton variant="quiet" :disabled="busy" @click="run(translate)">{{ copy.translate }}</TsButton><p v-if="translated" class="drift-content" translate="no">{{ translated }}</p><small>{{ copy.original }}</small></details>
            <details class="drift-letter-options"><summary>{{ copy.more }}</summary><div class="drift-actions"><template v-if="current.peer"><RouterLink :to="`/users/${encodeURIComponent(current.peer.username)}`" @click="closeDialog">{{ copy.profile }}</RouterLink><TsButton variant="secondary" :disabled="busy || current.blocked" @click="run(follow)">{{ copy.follow }}</TsButton></template><TsButton variant="secondary" :disabled="busy" @click="run(() => act('close'))">{{ copy.close }}</TsButton><template v-if="current.peer"><TsButton variant="danger" :disabled="busy" @click="run(() => act('block'))">{{ copy.block }}</TsButton><TsButton variant="secondary" :disabled="busy" @click="run(() => act('report'))">{{ copy.report }}</TsButton></template></div></details>
          </div>
        </template>
        <footer v-if="phase === 'sealed' || reading" class="drift-reader-footer">
          <p v-if="current.bottle.closed || current.blocked" class="drift-thread-note">{{ copy.closed }}</p>
          <div class="drift-letter-actions">
            <TsButton variant="secondary" v-if="canReturn" type="button" :disabled="busy" @click="run(throwBack)">
              <TsIcon name="undo" :size="17" />{{ copy.throwBack }}
            </TsButton>
            <TsButton variant="secondary" v-else-if="reading" type="button" @click="closeDialog">{{ copy.putAway }}</TsButton>
            <TsButton variant="primary" v-if="phase === 'sealed'" type="button" class="drift-primary" :disabled="busy" @click="showDialog('read')">
              {{ copy.openBottle }}<TsIcon name="arrowRight" :size="17" />
            </TsButton>
            <TsButton variant="primary" v-else-if="canReply" type="button" class="drift-primary" :disabled="busy" @click="showDialog('reply')">
              <TsIcon name="send" :size="16" />{{ copy.respond }}
            </TsButton>
          </div>
        </footer>
        <form v-else-if="writing" class="drift-letter-form" @submit.prevent="run(sendReply)">
          <blockquote class="drift-reply-context" translate="no">{{ current.bottle.content }}</blockquote>
          <div class="drift-writing-paper">
            <label for="drift-reply">{{ copy.replyTitle }}</label>
            <textarea id="drift-reply" ref="writingArea" v-model="reply" :readonly="busy" :placeholder="copy.replyPlaceholder" maxlength="2000" rows="6" required />
            <small>{{ [...reply].length }} / 2000</small>
          </div>
          <footer class="drift-letter-actions">
            <TsButton variant="secondary" type="button" :disabled="busy" @click="showDialog('read')">{{ copy.cancel }}</TsButton>
            <TsButton type="submit" variant="primary" class="drift-primary" :disabled="busy || !reply.trim()">{{ busy ? lake.sending : copy.sendLetter }}<TsIcon name="send" :size="16" /></TsButton>
          </footer>
        </form>
        <small v-if="phase !== 'sealed'" class="drift-privacy">{{ copy.privacy }}</small>
      </template>
    </dialog>
  </main>
</template>
