<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { useIntervalFn } from '@vueuse/core';
import { uiText } from '../i18n/runtime';
import { send, passkey, supported } from '../services/passkeys';
import TsButton from './TsButton.vue';
import TsField from './TsField.vue';
import TsIcon from './TsIcon.vue';

const props = defineProps({ redirect: String, appId: String, disabled: Boolean });
const emit = defineEmits(['mode', 'login', 'error']);
const qr = ref(''), code = ref(''), account = ref(''), problem = ref('');
const showing = ref(false), busy = ref(false), complete = ref(false);
const remaining = ref(0);
const clock = computed(() => Math.floor(remaining.value / 60) + ':' + String(remaining.value % 60).padStart(2, '0'));
let id = '', revision = 0, deadline = 0, polling = false;

const { pause, resume } = useIntervalFn(() => {
  remaining.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (!remaining.value) return stop(uiText('登录请求已失效，请重新开始'));
  if (!account.value && !polling && remaining.value % 2 === 0) poll(revision);
}, 1000, { immediate: false });

function stop(message = '') {
  pause();
  revision++;
  if (id) send('device/cancel', { id }).catch(() => {});
  id = qr.value = code.value = account.value = '';
  problem.value = message;
}
onBeforeUnmount(() => stop());

async function poll(run) {
  polling = true;
  try {
    const data = await send('device/status', { id });
    if (run !== revision) return;
    if (data.status === 'denied') return stop(uiText('App 已拒绝登录'));
    if (data.status === 'approved') {
      account.value = data.name;
      qr.value = '';
    }
  } catch (e) {
    // A failed status read doesn't invalidate the QR. The countdown remains
    // authoritative while the network or an upstream gateway recovers.
    if (run === revision && e.status && e.status < 500) stop(e.message);
  } finally { polling = false; }
}

async function showQR() {
  stop();
  const run = revision;
  showing.value = true;
  emit('mode', true);
  busy.value = true;
  try {
    const [{ default: qrcode }, data] = await Promise.all([import('../vendor/qrcode/qrcode.mjs'), send('device/start', { kind: 'qr' })]);
    if (run !== revision) return;
    id = data.id;
    const image = qrcode(0, 'M');
    image.addData('tsukuyomi://login/' + id, 'Byte');
    image.make();
    qr.value = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image.createSvgTag({ cellSize: 5, margin: 20, scalable: true }));
    code.value = data.code;
    remaining.value = data.ttl;
    deadline = Date.now() + data.ttl * 1000;
    resume();
  } catch (e) {
    if (run === revision) stop(e.message);
  } finally { busy.value = false; }
}

async function authenticate() {
  if (busy.value) return;
  busy.value = true;
  problem.value = '';
  emit('error', '');
  try {
    const result = showing.value ? await send('device/consume', { id, redirect: props.redirect })
      : await passkey('login', props.appId ? { deviceId: props.appId, code: code.value } : { redirect: props.redirect });
    if (props.appId) {
      complete.value = result.status === 'approved';
      return;
    }
    id = '';
    pause();
    emit('login', result);
  } catch (e) {
    if (showing.value) stop(e.message);
    else if (props.appId) problem.value = e.message;
    else emit('error', e.message);
  } finally { busy.value = false; }
}
</script>

<template>
  <form v-if="appId" class="ui-stack" @submit.prevent="authenticate">
    <p v-if="complete" role="status">{{ uiText('已验证通行密钥，请返回 App 继续登录。') }}</p>
    <template v-else>
      <p>{{ uiText('仅在本人发起登录时，输入 App 显示的 6 位核对码。请勿使用他人发送的核对码。') }}</p>
      <TsField v-model="code" :label="uiText('App 核对码')" required inputmode="numeric" minlength="6" maxlength="6" autocomplete="off" />
      <TsButton type="submit" variant="primary" :loading="busy"><TsIcon name="keyRound" />{{ uiText('使用通行密钥登录 App') }}</TsButton>
      <p v-if="problem" role="alert">{{ problem }}</p>
    </template>
  </form>
  <section v-else-if="showing" class="device-qr ui-stack" :aria-busy="busy">
    <template v-if="qr">
      <img width="206" height="206" :src="qr" :alt="uiText('App 登录二维码')" />
      <p>{{ uiText('打开月读空间 App，在个人中心选择「扫码登录」，核对数字后确认。') }}</p>
      <strong>{{ uiText('核对码 {0}', [code]) }}</strong>
    </template>
    <StatusLoader v-else-if="busy" :label="uiText('正在处理…')" compact />
    <TsButton v-else-if="account" variant="primary" @click="authenticate">{{ uiText('以 {0} 登录', [account]) }}</TsButton>
    <p v-if="problem" role="alert">{{ problem }}</p>
    <TsButton v-if="problem" variant="secondary" @click="showQR">{{ uiText('刷新二维码') }}</TsButton>
    <span v-else-if="remaining" class="panel-subtitle">{{ uiText('剩余 {0}', [clock]) }}</span>
    <TsButton variant="quiet" :disabled="busy" @click="stop(); showing = false; emit('mode', false)">{{ uiText('返回普通登录') }}</TsButton>
  </section>
  <div v-else class="device-actions">
    <TsButton v-if="supported()" variant="secondary" :disabled="disabled" :loading="busy" @click="authenticate">
      <TsIcon name="keyRound" :size="17" />{{ uiText('通行密钥') }}
    </TsButton>
    <TsButton variant="secondary" :disabled="disabled || busy" @click="showQR">
      <TsIcon name="scan" :size="17" />{{ uiText('扫码登录') }}
    </TsButton>
  </div>
</template>

<style scoped>
.device-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.device-actions > * { flex: 1 1 auto; }
.device-qr { justify-items: center; text-align: center; overflow-wrap: anywhere; }
.device-qr img { max-width: 100%; height: auto; aspect-ratio: 1; }
.device-qr strong { font-variant-numeric: tabular-nums; letter-spacing: .08em; }
</style>
