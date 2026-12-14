<script setup>
import { Toggle } from 'reka-ui';
import TsButton from '../components/TsButton.vue';
import AuthFrame from '../components/AuthFrame.vue';
import AuthProviders from '../components/AuthProviders.vue';
import { computed, reactive, ref } from 'vue';
import TsIcon from '../components/TsIcon.vue';
import { interfaceLanguage } from '../i18n/runtime';
import { apiFetch, countdown, loadCurrentSession, parseResponse, saveUserSession } from '../api/client';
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
  sending: { loading: false, label: '' }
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

async function sendCode() {
  register.sending.loading = true;
  try {
    const response = await apiFetch('/api/auth/email-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: register.email.trim(), purpose: 'register' })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    showMessage('success', props.t.codeSent);
    register.sending.label = '60s';
    countdown(register.sending, props.t.sendCode);
  } catch (error) {
    register.sending.loading = false;
    register.sending.label = props.t.sendCode;
    showMessage('error', props.t.failedPrefix + error.message);
  }
}

async function submitRegister() {
  register.message = '';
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
        emailCode: register.emailCode.trim(),
        password: register.password
      })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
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
          <span class="auth-kicker"><TsIcon name="userPlus" :size="14" /> Tsukuyomi Space</span>
          <h1 class="ui-page-title">{{ authTitle }}</h1>
          <p class="panel-subtitle">{{ t.registerSubtitle }}</p>
        </div>
        <div v-if="register.message" class="form-message" :class="register.type">{{ register.message }}</div>
        <form v-field-validation :aria-busy="register.submitting" @submit.prevent="submitRegister">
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
                <input name="registerEmail" id="registerEmail" v-model="register.email" required type="email" :placeholder="t.emailInputPh" autocomplete="email">
              </div>
              <TsButton variant="secondary" class="code-btn" type="button" :disabled="register.sending.loading" :aria-busy="register.sending.loading" @click="sendCode">
                <TsIcon v-if="register.sending.loading" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
                <span :role="register.sending.loading ? 'status' : undefined">{{ register.sending.label || t.sendCode }}</span>
              </TsButton>
            </div>
          </div>
          <div class="form-group ui-field-group">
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
          <TsButton variant="primary" class="primary-btn" type="submit" :disabled="register.submitting" :aria-busy="register.submitting">{{ t.register }}</TsButton>
          <StatusLoader v-if="register.submitting" :label="isEnglish ? 'Creating account' : '正在创建账号'" compact />
        </form>
        <AuthProviders register :redirect="authRedirect" @error="showMessage('error', $event)" />
        <div class="auth-card-footer"><RouterLink to="/privacy">隐私政策</RouterLink>
          <div class="panel-links">{{ t.haveAccount }} <a :href="loginPath" @click.prevent="go(loginPath)">{{ t.login }}</a></div>
          <a class="auth-home-link" href="/" @click.prevent="go('/')">返回首页</a>
        </div>
      </section>
    </AuthFrame>
  </main>
</template>
