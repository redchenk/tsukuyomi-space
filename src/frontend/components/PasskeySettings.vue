<script setup>
import { onMounted, ref } from 'vue';
import { uiText } from '../i18n/runtime';
import { send, passkey, supported } from '../services/passkeys';
import TsButton from './TsButton.vue';
import TsField from './TsField.vue';
import TsIcon from './TsIcon.vue';
import TwoFactorField from './TwoFactorField.vue';

const state = ref(null), step = ref(''), password = ref(''), code = ref('');
const problem = ref(''), busy = ref(false), host = window.location.hostname;
function select(action = '') {
  step.value = action;
  password.value = code.value = problem.value = '';
}
async function submit() {
  if (busy.value) return;
  busy.value = true;
  problem.value = '';
  try {
    if (!step.value) {
      state.value = await send('passkeys/list');
      return;
    }
    const proof = { password: password.value, twoFactorCode: code.value };
    state.value.keys = step.value === 'add' ? await passkey('enroll', proof)
      : await send('passkeys/remove', { ...proof, id: step.value });
    select();
  } catch (e) {
    code.value = '';
    problem.value = e.message;
  } finally { busy.value = false; }
}
onMounted(submit);
</script>

<template>
  <section class="uc-security-card factor-panel" :aria-busy="busy">
    <div class="uc-oauth-title">
      <span><TsIcon name="keyRound" :size="17" /> {{ uiText('通行密钥') }}</span>
      <strong>{{ host }}</strong>
    </div>
    <p>{{ uiText('使用指纹、面容或设备锁屏密码登录网站和 App。不同站点需要分别添加。') }}</p>
    <div v-if="problem" class="form-message error" role="alert">{{ problem }}</div>
    <div v-if="!state">
      <TsButton v-if="problem" variant="secondary" @click="submit">{{ uiText('重试') }}</TsButton>
      <StatusLoader v-else :label="uiText('正在读取验证设置')" compact />
    </div>
    <template v-else-if="!step">
      <div v-for="key in state.keys" :key="key.id" class="factor-actions">
        <span>{{ uiText('添加于 {0}', [new Date(key.created).toLocaleString()]) }}</span>
        <span v-if="key.used">{{ uiText('上次使用 {0}', [new Date(key.used).toLocaleString()]) }}</span>
        <TsButton variant="quiet" @click="select(key.id)">{{ uiText('移除通行密钥') }}</TsButton>
      </div>
      <TsButton v-if="supported()" variant="secondary" @click="select('add')">{{ uiText('添加通行密钥') }}</TsButton>
      <p v-else>{{ uiText('请使用支持通行密钥的浏览器') }}</p>
    </template>
    <form v-else v-field-validation class="factor-form" @submit.prevent="submit">
      <TsField id="passkeyPassword" v-model="password" :label="uiText('当前密码')" type="password" autocomplete="current-password" required />
      <TwoFactorField v-if="state.factor" v-model="code" />
      <div class="factor-actions">
        <TsButton type="submit" variant="primary" :loading="busy">{{ step === 'add' ? uiText('验证并添加') : uiText('确认移除') }}</TsButton>
        <TsButton type="button" variant="quiet" :disabled="busy" @click="select()">{{ uiText('取消') }}</TsButton>
      </div>
    </form>
  </section>
</template>
