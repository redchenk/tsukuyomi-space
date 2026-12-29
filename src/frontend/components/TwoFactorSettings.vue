<script setup>
import { onMounted, ref } from 'vue';
import { useClipboard } from '@vueuse/core';
import { uiText } from '../i18n/runtime';
import { authFetch, parseResponse, saveUserSession } from '../api/client';
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';
import TsField from './TsField.vue';
import TwoFactorField from './TwoFactorField.vue';

const state = ref(null);
const step = ref('');
const password = ref('');
const code = ref('');
const secret = ref('');
const qr = ref('');
const codes = ref([]);
const error = ref('');
const busy = ref(false);
const { copy, copied, isSupported } = useClipboard();

function clear() {
  step.value = password.value = code.value = secret.value = qr.value = error.value = '';
  codes.value = [];
}

async function submit() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  const action = step.value;
  try {
    const body = action === 'setup' ? { password: password.value }
      : action === 'enable' ? { code: code.value } : { password: password.value, twoFactorCode: code.value };
    const result = await parseResponse(await authFetch('/api/auth/two-factor' + (action ? '/' + action : ''), action ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    } : { cache: 'no-store' }));
    if (!result.success) throw new Error(result.message || uiText('验证服务暂不可用，请稍后重试'));
    const data = result.data;
    clear();
    if (action === 'setup') {
      step.value = 'enable';
      secret.value = data.key;
      const { default: qrcode } = await import('../vendor/qrcode/qrcode.mjs');
      if (secret.value !== data.key) return;
      const image = qrcode(0, 'M');
      image.addData(data.uri, 'Byte');
      image.make();
      qr.value = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image.createSvgTag({ cellSize: 4, margin: 16, scalable: true }));
      return;
    }
    state.value = { enabled: data.enabled, remaining: data.remaining };
    if (data.user) saveUserSession('', data.user);
    if (data.codes) {
      codes.value = data.codes;
      step.value = 'recovery';
    }
  } catch (failure) {
    code.value = '';
    error.value = failure.message;
  } finally {
    busy.value = false;
  }
}

onMounted(submit);
</script>

<template>
  <section class="uc-security-card factor-panel" :aria-busy="busy">
    <div class="uc-oauth-title">
      <span><TsIcon name="shield" :size="17" /> {{ uiText('登录二次验证') }}</span>
      <strong v-if="state">{{ state.enabled ? uiText('已开启') : uiText('未开启') }}</strong>
    </div>
    <p v-if="!step">{{ uiText('开启后，使用密码、邮箱或第三方账号登录时，还需输入身份验证器动态码。') }}</p>
    <p v-if="!step && state?.enabled">{{ uiText('剩余 {0} 个恢复码', [state.remaining]) }}</p>
    <div v-if="error" class="form-message error" role="alert">{{ error }}</div>
    <div v-if="!state">
      <TsButton v-if="error" variant="secondary" type="button" @click="submit">{{ uiText('重试') }}</TsButton>
      <StatusLoader v-else :label="uiText('正在读取验证设置')" compact />
    </div>
    <div v-else-if="!step">
      <TsButton variant="secondary" type="button" @click="step = state.enabled ? 'disable' : 'setup'">
        {{ state.enabled ? uiText('关闭二次验证') : uiText('开启二次验证') }}
      </TsButton>
    </div>
    <template v-else-if="step === 'recovery'">
      <p role="status">{{ uiText('二次验证已开启。请离线保存以下恢复码，每个只能用一次，关闭后不再显示。') }}</p>
      <div class="factor-codes"><code v-for="item in codes" :key="item">{{ item }}</code></div>
      <div class="factor-actions">
        <TsButton v-if="isSupported" variant="secondary" type="button" @click="copy(codes.join('\n'))">{{ copied ? uiText('已复制') : uiText('复制恢复码') }}</TsButton>
        <TsButton variant="primary" type="button" @click="clear">{{ uiText('我已保存') }}</TsButton>
      </div>
    </template>
    <form v-else class="factor-form" v-field-validation @submit.prevent="submit">
      <template v-if="step === 'enable'">
        <p>{{ uiText('用身份验证器扫描二维码，或手动输入下方密钥。请在 10 分钟内完成验证。') }}</p>
        <img v-if="qr" class="factor-qr" :src="qr" :alt="uiText('身份验证器配对二维码')" width="188" height="188">
        <code class="factor-key">{{ secret }}</code>
        <TsField id="setupCode" v-model="code" :label="uiText('身份验证器动态码')" required autocomplete="one-time-code" inputmode="numeric" minlength="6" maxlength="6" placeholder="000000" />
      </template>
      <template v-else>
        <TsField id="factorPassword" v-model="password" :label="uiText('当前密码')" type="password" autocomplete="current-password" required />
        <TwoFactorField v-if="step === 'disable'" v-model="code" />
      </template>
      <div class="factor-actions">
        <TsButton :variant="step === 'disable' ? 'danger' : 'primary'" type="submit" :disabled="busy" :aria-busy="busy">
          {{ step === 'setup' ? uiText('下一步') : step === 'enable' ? uiText('确认开启') : uiText('确认关闭') }}
        </TsButton>
        <TsButton variant="quiet" type="button" :disabled="busy" @click="clear">{{ uiText('取消') }}</TsButton>
      </div>
    </form>
  </section>
</template>
