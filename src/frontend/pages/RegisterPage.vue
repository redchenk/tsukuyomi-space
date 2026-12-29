<script setup>
import { Toggle, ToggleGroupRoot, ToggleGroupItem } from 'reka-ui';
import TsButton from '../components/TsButton.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import AuthFrame from '../components/AuthFrame.vue';
import AuthProviders from '../components/AuthProviders.vue';
import { computed, reactive, ref, watch, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { useIntervalFn } from '@vueuse/core';
import TsIcon from '../components/TsIcon.vue';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import { apiFetch, loadCurrentSession, parseResponse, saveUserSession } from '../api/client';
import { captureReferralCode } from '../services/userGrowth';
import { getAuthRedirectFromLocation, withAuthRedirect } from '../utils/authRedirect';

const props = defineProps({
  t: { type: Object, required: true }
});

const emit = defineEmits(['auth-changed', 'go']);
captureReferralCode(new URLSearchParams(window.location.search || '').get('invite'));

const authRedirect = computed(() => getAuthRedirectFromLocation('/hub'));
const loginPath = computed(() => withAuthRedirect('/login', authRedirect.value));

const register = reactive({
  username: '',
  email: '',
  emailCode: '',
  password: '',
  confirmPassword: '',
  message: '',
  type: 'error',
  submitting: false,
  method: 'code',
  sending: false,
  sentTo: '',
  seconds: 0,
  checking: false,
  verified: '',
  token: ''
});

const showPassword = ref(false);
const showConfirmPassword = ref(false);
const isJapanese = computed(() => interfaceLanguage.value === 'ja');
const isEnglish = computed(() => interfaceLanguage.value === 'en');
const authTitle = computed(() => (isEnglish.value ? 'Create your account' : (isJapanese.value ? '新しい居場所を作る' : '创建账号')));

function showMessage(type, message) {
  register.type = type;
  register.message = message;
}

const router = useRouter();
const confirmed = computed(() => Boolean(register.token) && register.email.trim().toLowerCase() === register.verified);
const { pause, resume } = useIntervalFn(() => {
  if (--register.seconds <= 0) pause();
}, 1000, { immediate: false });
const sendLabel = computed(() => register.seconds > 0 ? register.seconds + 's'
  : register.method === 'link' ? uiText('发送链接') : props.t.sendCode);
let channel;

function resetProof() {
  register.token = '';
  register.verified = '';
  register.sentTo = '';
  register.message = '';
}

function applyProof(email, token) {
  register.email = email;
  register.verified = email;
  register.token = token;
  register.method = 'link';
  register.emailCode = '';
  showMessage('success', channel && !register.sentTo
    ? uiText('邮箱已确认。可在这里完成注册，也可返回同一浏览器的原注册页继续。')
    : uiText('邮箱已确认，填写其余信息即可注册。'));
}

onMounted(() => {
  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel('tsukuyomi-registration');
    } catch {
      // Private browsing may restrict cross-tab storage. The email still works here.
      return;
    }
    channel.onmessage = ({ data }) => {
      if (data?.email && data.email === register.sentTo && data.email === register.email.trim().toLowerCase() && data.token) {
        applyProof(data.email, data.token);
      }
    };
  }
});

let lastLookup = 0;
watch(() => router.currentRoute.value.hash, async hash => {
  const match = /^#verify=([\w-]+)$/.exec(hash);
  if (!match) return;
  const lookup = ++lastLookup;
  register.checking = true;
  // Keep the bearer proof out of query logs, persisted form data and subsequent navigation.
  await router.replace({ path: '/register', query: router.currentRoute.value.query, hash: '' });
  try {
    const result = await parseResponse(await apiFetch('/api/auth/register-link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: match[1] })
    }));
    if (lookup !== lastLookup) return;
    if (!result.success) throw new Error(result.message || props.t.unknown);
    if (register.email && register.email.trim().toLowerCase() !== result.data.email) {
      register.username = register.password = register.confirmPassword = '';
    }
    applyProof(result.data.email, match[1]);
    channel?.postMessage({ email: result.data.email, token: match[1] });
  } catch (error) {
    if (lookup === lastLookup) showMessage('error', error.message);
  } finally {
    if (lookup === lastLookup) register.checking = false;
  }
}, { immediate: true });
onUnmounted(() => {
  ++lastLookup;
  channel?.close();
});

async function sendCode() {
  const email = register.email.trim().toLowerCase();
  register.sending = true;
  try {
    const response = await apiFetch('/api/auth/email-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, purpose: 'register' })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    if (register.email.trim().toLowerCase() !== email) return;
    register.sentTo = email;
    showMessage('success', uiText('邮件已发送，可输入验证码或点击邮件里的确认链接。'));
    register.seconds = 60;
    resume();
  } catch (error) {
    showMessage('error', props.t.failedPrefix + error.message);
  } finally {
    register.sending = false;
  }
}

async function submitRegister() {
  register.message = '';
  if (register.method === 'link' && !confirmed.value) {
    showMessage('error', uiText('请先点击邮件中的确认链接。'));
    return;
  }
  if (register.password !== register.confirmPassword) {
    showMessage('error', props.t.passwordMismatch);
    return;
  }

  register.submitting = true;
  try {
    const response = await apiFetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        username: register.username.trim(),
        email: register.email.trim(),
        ...(confirmed.value ? { registrationToken: register.token } : { emailCode: register.emailCode.trim() }),
        password: register.password
      })
    });
    const result = await parseResponse(response);
    if (!result.success) {
      if (result.code === 'REGISTRATION_LINK_INVALID') resetProof();
      throw new Error(result.message || props.t.unknown);
    }
    if (result.data?.user) {
      saveUserSession('', result.data.user);
      await loadCurrentSession({ allowClear: false });
      emit('auth-changed', result.data.user);
    }
    showMessage('success', props.t.registerSuccess);
    setTimeout(() => emit('go', authRedirect.value), 800);
  } catch (error) {
    showMessage('error', props.t.failedPrefix + error.message);
  } finally {
    register.submitting = false;
  }
}

function go(path) {
  emit('go', path);
}

</script>

<template>
  <main data-ui-layout="content" class="page auth-page auth-page-register">
    <AuthFrame>
      <section class="auth-card" data-material="content" :aria-busy="register.submitting">
        <div class="auth-card-head">
          <TsSectionHeading :title="authTitle" section="Sign Up" />
          <p class="panel-links">{{ t.haveAccount }} <a :href="loginPath" @click.prevent="go(loginPath)">{{ t.login }} <TsIcon name="arrowRight" :size="14" /></a></p>
        </div>
        <div v-if="register.message" role="status" class="form-message" :class="register.type">{{ register.message }}</div>
        <StatusLoader v-if="register.checking" :label="uiText('正在确认邮箱')" compact />
        <form v-else v-field-validation :aria-busy="register.submitting" @submit.prevent="submitRegister">
          <ToggleGroupRoot v-if="!confirmed" class="mode-row" :aria-label="uiText('邮箱验证方式')" type="single"
            :model-value="register.method" @update:model-value="value => { if (value) register.method = value }">
            <ToggleGroupItem data-ui="choice" value="code" class="mode-btn">{{ t.emailCode }}</ToggleGroupItem>
            <ToggleGroupItem data-ui="choice" value="link" class="mode-btn">{{ uiText('邮件链接') }}</ToggleGroupItem>
          </ToggleGroupRoot>
          <div class="form-group ui-field-group">
            <label for="registerUsername">{{ t.ucUsername }}</label>
            <div class="auth-input-shell">
              <TsIcon class="auth-field-icon" name="user" :size="18" />
              <input name="registerUsername" id="registerUsername" v-model="register.username" required maxlength="32" :placeholder="t.usernamePh" autocomplete="username">
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="registerEmail">{{ t.email }}</label>
            <div class="code-row">
              <div class="auth-input-shell">
                <TsIcon class="auth-field-icon" name="mail" :size="18" />
                <input name="registerEmail" id="registerEmail" v-model="register.email" :readonly="confirmed" required type="email" @input="resetProof(); register.seconds = 0; pause()" :placeholder="t.emailInputPh" autocomplete="email">
              </div>
              <TsButton v-if="confirmed" variant="quiet" type="button" @click="resetProof">{{ uiText('更换邮箱') }}</TsButton>
              <TsButton v-else variant="secondary" class="code-btn" type="button" :disabled="register.sending || register.seconds > 0" :aria-busy="register.sending" @click="sendCode">
                <TsIcon v-if="register.sending" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
                <span :role="register.sending ? 'status' : undefined">{{ sendLabel }}</span>
              </TsButton>
            </div>
          </div>
          <p v-if="register.method === 'link' && !confirmed" class="form-hint">{{ uiText('点击邮件里的按钮即可确认邮箱。跨设备时，可在打开链接的设备继续注册，或回到这里输入同一封邮件里的验证码。') }}</p>
          <div v-if="register.method === 'code'" class="form-group ui-field-group">
            <label for="registerCode">{{ t.emailCode }}</label>
            <div class="auth-input-shell">
              <TsIcon class="auth-field-icon" name="keyRound" :size="18" />
              <input autocomplete="one-time-code" name="registerCode" id="registerCode" v-model="register.emailCode" required inputmode="numeric" maxlength="6" :placeholder="t.codePh">
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="registerPassword">{{ t.password }}</label>
            <div class="auth-input-shell has-action">
              <TsIcon class="auth-field-icon" name="lock" :size="18" />
              <input name="registerPassword" id="registerPassword" v-model="register.password" required minlength="8" :type="showPassword ? 'text' : 'password'" :placeholder="t.passwordPh" autocomplete="new-password">
              <Toggle data-ui="icon" v-model="showPassword" class="auth-password-toggle" type="button" :aria-label="showPassword ? t.hidePassword : t.showPassword">
                <TsIcon :name="showPassword ? 'eyeOff' : 'eye'" :size="18" />
              </Toggle>
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="registerConfirm">{{ t.confirmPassword }}</label>
            <div class="auth-input-shell has-action">
              <TsIcon class="auth-field-icon" name="lock" :size="18" />
              <input name="registerConfirm" id="registerConfirm" v-model="register.confirmPassword" required minlength="6" :type="showConfirmPassword ? 'text' : 'password'" :placeholder="t.confirmPh" autocomplete="new-password">
              <Toggle data-ui="icon" v-model="showConfirmPassword" class="auth-password-toggle" type="button" :aria-label="showConfirmPassword ? t.hidePassword : t.showPassword">
                <TsIcon :name="showConfirmPassword ? 'eyeOff' : 'eye'" :size="18" />
              </Toggle>
            </div>
          </div>
          <TsButton variant="primary" class="primary-btn" type="submit" :disabled="register.submitting || (register.method === 'link' && !confirmed)" :aria-busy="register.submitting">{{ t.register }}</TsButton>
          <StatusLoader v-if="register.submitting" :label="isEnglish ? 'Creating account' : '正在创建账号'" compact />
        </form>
        <AuthProviders register :redirect="authRedirect" @error="showMessage('error', $event)" />
      </section>
    </AuthFrame>
  </main>
</template>
