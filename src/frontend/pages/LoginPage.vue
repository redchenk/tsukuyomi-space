<script setup>
import { Toggle, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TwoFactorField from '../components/TwoFactorField.vue';
import TsButton from '../components/TsButton.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import AuthFrame from '../components/AuthFrame.vue';
import DeviceLogin from '../components/DeviceLogin.vue';
import AuthProviders from '../components/AuthProviders.vue';
import emailProviders from '../../../shared/email-oauth-providers.json';
import { oauthErrorMessage } from '../services/oauthProviders';
import { computed, onMounted, reactive, ref } from 'vue';
import TsIcon from '../components/TsIcon.vue';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import { apiFetch, countdown, loadCurrentSession, parseResponse, saveUserSession } from '../api/client';
import { getAuthRedirectFromLocation, sanitizeAuthRedirect, withAuthRedirect } from '../utils/authRedirect';

const props = defineProps({
  t: { type: Object, required: true }
});

const emit = defineEmits(['auth-changed', 'go']);

const factorStep = ref(null);
const factorCode = ref('');
const authRedirect = computed(() => getAuthRedirectFromLocation('/hub'));
const registerPath = computed(() => withAuthRedirect('/register', authRedirect.value));

const login = reactive({
  method: 'password',
  username: '',
  password: '',
  emailCode: '',
  message: '',
  type: 'error',
  submitting: false,
  sending: { loading: false, label: '' }
});

const forgot = reactive({
  email: '',
  emailCode: '',
  newPassword: '',
  confirmPassword: '',
  message: '',
  type: 'error',
  submitting: false,
  sending: { loading: false, label: '' }
});

const showLoginPassword = ref(false);
const showOAuthPassword = ref(false);
const showForgotPassword = ref(false);
const forgotMode = ref(false);

const oauth = reactive({
  provider: 'qq',
  existingMailbox: false,
  ticket: '',
  email: '',
  newPassword: '',
  confirmPassword: '',
  emailCode: '',
  createUsername: '',
  profile: null,
  message: '',
  type: 'error',
  loading: false,
  submitting: false,
  sending: { loading: false, label: '' }
});

const loginPlaceholder = computed(() => login.method === 'code' ? props.t.emailPh : props.t.accountPh);
const hasOAuthTicket = computed(() => Boolean(oauth.ticket));
const isJapanese = computed(() => interfaceLanguage.value === 'ja');
const isEnglish = computed(() => interfaceLanguage.value === 'en');
const oauthProviderName = computed(() => emailProviders[oauth.provider] || 'QQ');
const matchingMailbox = computed(() => oauth.profile?.hasEmailMatch && oauth.email.trim().toLowerCase() === oauth.profile.email);
const oauthNeedsPassword = computed(() => !(matchingMailbox.value || oauth.existingMailbox));
const oauthCopy = computed(() => ({
  title: uiText('绑定邮箱'),
  subtitle: uiText('{0} 授权已完成，请验证邮箱以继续。', [oauthProviderName.value]),
  hint: uiText('即使第三方已验证邮箱，仍需输入本站发送的验证码。'),
  note: uiText('已注册的邮箱会绑定到原账号并保留原密码。新邮箱将用于创建账号。'),
  email: uiText('绑定邮箱'),
  enter: uiText('绑定邮箱并进入'),
  loading: uiText('正在读取授权信息'),
  completing: uiText('正在完成登录')
}));
const activeForm = computed(() => hasOAuthTicket.value ? oauth : forgotMode.value ? forgot : login);
const submittingLabel = computed(() => {
  if (hasOAuthTicket.value) return oauthCopy.value.completing;
  if (forgotMode.value) return props.t.resettingPassword;
  return isEnglish.value ? 'Signing in' : '正在登录';
});
const authTitle = computed(() => (
  hasOAuthTicket.value
    ? oauthCopy.value.title
    : forgotMode.value
      ? props.t.resetPassword
      : (isEnglish.value ? 'Welcome back' : (isJapanese.value ? 'おかえりなさい' : '欢迎回来'))
));
const authSubtitle = computed(() => (
  hasOAuthTicket.value
    ? oauthCopy.value.subtitle
    : (forgotMode.value ? props.t.resetPasswordSubtitle : props.t.loginSubtitle)
));

function requestFactor(action, result) {
  activeForm.value.message = factorStep.value ? result.message : '';
  activeForm.value.type = 'error';
  factorCode.value = '';
  factorStep.value = action;
}

const appId = window.location.hash.match(/^#app-passkey=([0-9a-f]{48})$/)?.[1] || '';
const qrMode = ref(false);
async function deviceResult(result) {
  qrMode.value = false;
  login.password = login.emailCode = '';
  if (result.twoFactorRequired) return requestFactor(finishLogin, result);
  login.submitting = true;
  try {
    saveUserSession('', result.user);
    await loadCurrentSession({ allowClear: false });
    emit('auth-changed', result.user);
    emit('go', authRedirect.value);
  } catch (error) {
    showMessage('error', error.message);
  } finally {
    login.submitting = false;
  }
}

async function finishLogin() {
  login.message = '';
  login.submitting = true;
  try {
    const result = await parseResponse(await apiFetch('/api/auth/two-factor/complete', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ twoFactorCode: factorCode.value })
    }));
    if (!result.success) throw new Error(result.message || props.t.unknown);
    saveUserSession('', result.data.user);
    await loadCurrentSession({ allowClear: false });
    emit('auth-changed', result.data.user);
    emit('go', sanitizeAuthRedirect(result.data.redirect, authRedirect.value));
  } catch (error) {
    factorCode.value = '';
    showMessage('error', error.message);
  } finally {
    login.submitting = false;
  }
}

async function cancelFactor() {
  if (factorStep.value === finishLogin) {
    login.submitting = true;
    await apiFetch('/api/auth/two-factor/cancel', { method: 'POST', credentials: 'include' }).catch(() => {});
    login.submitting = false;
    if (new URLSearchParams(window.location.search).has('two_factor')) {
      window.history.replaceState(window.history.state, '', '/login');
    }
  }
  factorStep.value = null;
  factorCode.value = '';
  activeForm.value.message = '';
}

function showMessage(type, message) {
  login.type = type;
  login.message = message;
}

function showOAuthMessage(type, message) {
  oauth.type = type;
  oauth.message = message;
}

function showForgotMessage(type, message) {
  forgot.type = type;
  forgot.message = message;
}

function syncForgotQuery(enabled) {
  const url = new URL(window.location.href);
  if (enabled) url.searchParams.set('forgot', '1');
  else url.searchParams.delete('forgot');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

function openForgotPassword() {
  const identity = login.username.trim();
  if (identity.includes('@')) forgot.email = identity;
  forgot.message = '';
  forgotMode.value = true;
  syncForgotQuery(true);
}

function closeForgotPassword() {
  forgotMode.value = false;
  forgot.message = '';
  syncForgotQuery(false);
}

function setMethod(method) {
  login.method = method;
  login.message = '';
}

function toggleExistingMailbox() {
  oauth.existingMailbox = !oauth.existingMailbox;
  oauth.newPassword = '';
  oauth.confirmPassword = '';
  oauth.message = '';
}

async function sendCode() {
  login.sending.loading = true;
  try {
    const response = await apiFetch('/api/auth/email-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: login.username.trim(), purpose: 'login' })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    showMessage('success', props.t.codeSent);
    login.sending.label = '60s';
    countdown(login.sending, props.t.sendCode);
  } catch (error) {
    login.sending.loading = false;
    login.sending.label = props.t.sendCode;
    showMessage('error', props.t.failedPrefix + error.message);
  }
}

async function sendForgotCode() {
  forgot.sending.loading = true;
  try {
    const response = await apiFetch('/api/auth/email-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: forgot.email.trim(), purpose: 'password_reset' })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    showForgotMessage('success', props.t.resetCodeSent);
    forgot.sending.label = '60s';
    countdown(forgot.sending, props.t.sendCode);
  } catch (error) {
    forgot.sending.loading = false;
    forgot.sending.label = props.t.sendCode;
    showForgotMessage('error', props.t.failedPrefix + error.message);
  }
}

async function submitForgotPassword() {
  forgot.message = '';
  if (forgot.newPassword.length < 8) {
    showForgotMessage('error', props.t.passwordTooShort);
    return;
  }
  if (forgot.newPassword !== forgot.confirmPassword) {
    showForgotMessage('error', props.t.passwordMismatch);
    return;
  }

  forgot.submitting = true;
  try {
    const response = await apiFetch('/api/auth/password/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        email: forgot.email.trim(),
        emailCode: forgot.emailCode.trim(),
        ...(factorCode.value ? { twoFactorCode: factorCode.value } : {}),
        newPassword: forgot.newPassword,
        redirect: authRedirect.value
      })
    });
    const result = await parseResponse(response);
    if (response.status === 428) return requestFactor(submitForgotPassword, result);
    if (!result.success) throw new Error(result.message || props.t.resetPasswordFailed);
    saveUserSession('', result.data.user);
    await loadCurrentSession({ allowClear: false });
    emit('auth-changed', result.data.user);
    showForgotMessage('success', props.t.resetPasswordSuccess);
    setTimeout(() => emit('go', sanitizeAuthRedirect(result.data?.redirect, authRedirect.value)), 700);
  } catch (error) {
    showForgotMessage('error', props.t.failedPrefix + error.message);
  } finally {
    forgot.submitting = false;
  }
}

async function submitLogin() {
  login.submitting = true;
  login.message = '';
  try {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        username: login.username.trim(),
        password: login.password,
        emailCode: login.emailCode.trim(),
        redirect: authRedirect.value,
        loginMethod: login.method
      })
    });
    const result = await parseResponse(response);
    if (response.status === 428 && result.twoFactorRequired) {
      login.password = '';
      login.emailCode = '';
      requestFactor(finishLogin, result);
      return;
    }
    if (!result.success) throw new Error(result.message || props.t.unknown);
    saveUserSession('', result.data.user);
    await loadCurrentSession({ allowClear: false });
    emit('auth-changed', result.data.user);
    showMessage('success', props.t.loginSuccess);
    setTimeout(() => emit('go', authRedirect.value), 700);
  } catch (error) {
    showMessage('error', props.t.failedPrefix + error.message);
  } finally {
    login.submitting = false;
  }
}

async function finishOAuthLogin(result, fallbackMessage) {
  saveUserSession('', result.data.user);
  await loadCurrentSession({ allowClear: false });
  emit('auth-changed', result.data.user);
  showOAuthMessage('success', result.message || fallbackMessage);
  setTimeout(() => emit('go', sanitizeAuthRedirect(result.data?.redirect, authRedirect.value)), 700);
}

function clearOAuthFlow() {
  oauth.ticket = '';
  oauth.existingMailbox = false;
  oauth.profile = null;
  oauth.message = '';
  oauth.email = '';
  oauth.newPassword = '';
  oauth.confirmPassword = '';
  oauth.emailCode = '';
  if (window.history?.replaceState) {
    window.history.replaceState(null, '', withAuthRedirect('/login', authRedirect.value));
  }
}

async function loadOAuthPending(ticket) {
  oauth.loading = true;
  oauth.message = '';
  try {
    const response = await apiFetch(`/api/auth/oauth/${oauth.provider}/pending?ticket=${encodeURIComponent(ticket)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || `${oauthProviderName.value} 登录状态读取失败`);
    oauth.profile = result.data;
    oauth.createUsername = result.data.suggestedUsername || result.data.nickname || '';
    oauth.email = result.data.email || '';
  } catch (error) {
    showOAuthMessage('error', error.message || `${oauthProviderName.value} 登录状态读取失败`);
  } finally {
    oauth.loading = false;
  }
}

async function sendOAuthEmailCode() {
  oauth.sending.loading = true;
  try {
    const response = await apiFetch('/api/auth/email-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: oauth.email.trim(), purpose: 'oauth_bind' })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    showOAuthMessage('success', props.t.codeSent);
    oauth.sending.label = '60s';
    countdown(oauth.sending, props.t.sendCode);
  } catch (error) {
    oauth.sending.loading = false;
    oauth.sending.label = props.t.sendCode;
    showOAuthMessage('error', props.t.failedPrefix + error.message);
  }
}

async function submitOAuthEmailBind() {
  if (oauthNeedsPassword.value && oauth.newPassword.length < 8) {
    showOAuthMessage('error', props.t.passwordTooShort);
    return;
  }
  if (oauthNeedsPassword.value && oauth.newPassword !== oauth.confirmPassword) {
    showOAuthMessage('error', props.t.passwordMismatch);
    return;
  }
  oauth.submitting = true;
  oauth.message = '';
  try {
    const response = await apiFetch(`/api/auth/oauth/${oauth.provider}/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        ...(factorCode.value ? { twoFactorCode: factorCode.value } : {}),
        ticket: oauth.ticket,
        email: oauth.email.trim(),
        emailCode: oauth.emailCode.trim(),
        username: oauth.createUsername.trim(),
        newPassword: oauth.newPassword
      })
    });
    const result = await parseResponse(response);
    if (response.status === 428) return requestFactor(submitOAuthEmailBind, result);
    if (!result.success) throw new Error(result.message || `${oauthProviderName.value} 邮箱绑定失败`);
    await finishOAuthLogin(result, `${oauthProviderName.value} 邮箱绑定成功`);
  } catch (error) {
    showOAuthMessage('error', props.t.failedPrefix + error.message);
  } finally {
    oauth.submitting = false;
  }
}

function go(path) {
  emit('go', path);
}

onMounted(() => {
  if (appId) return;
  const params = new URLSearchParams(window.location.search || '');
  if (params.get('two_factor') === '1') {
    factorStep.value = finishLogin;
    return;
  }
  const oauthError = params.get('oauth_error');
  if (oauthError) {
    const id = oauthError.split('_')[0];
    showMessage('error', id === 'qq' || Object.hasOwn(emailProviders, id)
      ? oauthErrorMessage(id, oauthError) : uiText('登录失败，请稍后再试'));
  }

  const provider = params.get('oauth');
  if ((provider === 'qq' || Object.hasOwn(emailProviders, provider)) && params.get('ticket')) {
    oauth.provider = provider;
    oauth.ticket = params.get('ticket');
    loadOAuthPending(oauth.ticket);
  } else if (params.get('forgot') === '1') {
    openForgotPassword();
  }
});
</script>

<template>
  <main data-ui-layout="content" class="page auth-page auth-page-login">
    <AuthFrame>
      <section class="auth-card" :class="{ 'oauth-panel': hasOAuthTicket }" data-material="content" :aria-busy="activeForm.submitting || (hasOAuthTicket && oauth.loading)">
        <div class="auth-card-head">
          <TsSectionHeading v-if="factorStep" :title="uiText('二次验证')" section="Verify" />
          <TsSectionHeading v-else :title="appId ? uiText('登录原生 App') : qrMode ? uiText('扫码登录') : authTitle" :section="hasOAuthTicket ? 'OAuth' : forgotMode ? 'Recover' : 'Sign In'" />
          <p v-if="!factorStep && (hasOAuthTicket || forgotMode)" class="panel-subtitle">{{ authSubtitle }}</p>
        </div>

        <div class="auth-feedback">
          <p v-if="!appId && !qrMode && !factorStep && !hasOAuthTicket && !forgotMode && !activeForm.message && !activeForm.submitting" class="panel-links">
            {{ t.noAccount }} <a :href="registerPath" @click.prevent="go(registerPath)">{{ uiText('注册月读空间') }} <TsIcon name="arrowRight" :size="14" /></a>
          </p>
          <div
            role="status" aria-atomic="true"
            :class="activeForm.message && ['form-message', activeForm.type]"
            :tabindex="activeForm.message ? 0 : undefined"
          >{{ activeForm.message }}</div>
          <StatusLoader v-if="activeForm.submitting" :label="submittingLabel" compact />
        </div>

        <form v-if="factorStep" v-field-validation :aria-busy="activeForm.submitting" @submit.prevent="factorStep()">
          <TwoFactorField v-model="factorCode" />
          <TsButton variant="primary" type="submit" :disabled="activeForm.submitting" :aria-busy="activeForm.submitting">{{ uiText('验证并继续') }}</TsButton>
          <TsButton variant="quiet" type="button" :disabled="activeForm.submitting" @click="cancelFactor">{{ uiText('返回上一步') }}</TsButton>
        </form>
        <StatusLoader v-else-if="hasOAuthTicket && oauth.loading" :label="oauthCopy.loading" />
        <template v-else-if="hasOAuthTicket">
          <div v-if="oauth.profile" class="oauth-profile">
            <img v-if="oauth.profile.avatar" :src="oauth.profile.avatar" :alt="oauth.profile.nickname">
            <TsIcon v-else name="user" :size="24" />
            <div>
              <strong>{{ oauth.profile.nickname || oauthProviderName }}</strong>
              <span>{{ oauthCopy.hint }}</span>
            </div>
          </div>

          <form v-field-validation v-if="oauth.profile" class="oauth-email-form" :aria-busy="oauth.submitting" @submit.prevent="submitOAuthEmailBind">
            <div class="oauth-bind-note">
              <TsIcon name="mail" :size="18" />
              <span>{{ oauthCopy.note }}</span>
            </div>
            <div class="form-group ui-field-group">
              <label for="qqBindEmail">{{ oauthCopy.email }}</label>
              <div class="auth-input-shell">
                <TsIcon class="auth-field-icon" name="mail" :size="18" />
                <input name="qqBindEmail" id="qqBindEmail" v-model="oauth.email" required type="email" autocomplete="email" placeholder="请输入要绑定的邮箱">
              </div>
            </div>
            <div class="form-group ui-field-group">
              <label for="qqEmailBindCode">{{ t.emailCode }}</label>
              <div class="code-row">
                <div class="auth-input-shell">
                  <TsIcon class="auth-field-icon" name="keyRound" :size="18" />
                  <input autocomplete="one-time-code" name="qqEmailBindCode" id="qqEmailBindCode" v-model="oauth.emailCode" required inputmode="numeric" maxlength="6" :placeholder="t.codePh">
                </div>
                <TsButton variant="secondary" class="code-btn" type="button" :disabled="oauth.sending.loading" :aria-busy="oauth.sending.loading" @click="sendOAuthEmailCode">
                  <TsIcon v-if="oauth.sending.loading" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
                  <span :role="oauth.sending.loading ? 'status' : undefined">{{ oauth.sending.label || t.sendCode }}</span>
                </TsButton>
              </div>
            </div>
            <TsButton v-if="!matchingMailbox" variant="quiet" class="auth-inline-link"
              @click="toggleExistingMailbox">
              {{ oauth.existingMailbox ? $ui('使用新邮箱注册') : $ui('邮箱已注册？保留原密码') }}
            </TsButton>
            <div v-if="oauthNeedsPassword" class="form-group ui-field-group">
              <label for="qqEmailPassword">{{ t.setLoginPassword }}</label>
              <div class="auth-input-shell has-action">
                <TsIcon class="auth-field-icon" name="lock" :size="18" />
                <input name="qqEmailPassword" id="qqEmailPassword" v-model="oauth.newPassword" required minlength="8" maxlength="128" :type="showOAuthPassword ? 'text' : 'password'" :placeholder="t.newPasswordPh" autocomplete="new-password">
                <Toggle data-ui="icon" v-model="showOAuthPassword" class="auth-password-toggle" type="button" :aria-label="showOAuthPassword ? t.hidePassword : t.showPassword">
                  <TsIcon :name="showOAuthPassword ? 'eyeOff' : 'eye'" :size="18" />
                </Toggle>
              </div>
            </div>
            <div v-if="oauthNeedsPassword" class="form-group ui-field-group">
              <label for="qqEmailPasswordConfirm">{{ t.confirmPassword }}</label>
              <div class="auth-input-shell">
                <TsIcon class="auth-field-icon" name="shield" :size="18" />
                <input name="qqEmailPasswordConfirm" id="qqEmailPasswordConfirm" v-model="oauth.confirmPassword" required minlength="8" maxlength="128" :type="showOAuthPassword ? 'text' : 'password'" :placeholder="t.confirmPh" autocomplete="new-password">
              </div>
            </div>
            <TsButton variant="primary" class="primary-btn" type="submit" :disabled="oauth.submitting" :aria-busy="oauth.submitting">{{ oauth.submitting ? oauthCopy.completing : oauthCopy.enter }}</TsButton>
          </form>

          <TsButton variant="secondary" class="ghost-btn oauth-back-btn" type="button" @click="clearOAuthFlow">返回普通登录</TsButton>
        </template>
        <form v-field-validation v-else-if="forgotMode" class="forgot-password-form" :aria-busy="forgot.submitting" @submit.prevent="submitForgotPassword">
          <div class="form-group ui-field-group">
            <label for="forgotEmail">{{ t.email }}</label>
            <div class="auth-input-shell">
              <TsIcon class="auth-field-icon" name="mail" :size="18" />
              <input name="forgotEmail" id="forgotEmail" v-model="forgot.email" required type="email" autocomplete="email" :placeholder="t.emailPh">
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="forgotCode">{{ t.emailCode }}</label>
            <div class="code-row">
              <div class="auth-input-shell">
                <TsIcon class="auth-field-icon" name="keyRound" :size="18" />
                <input autocomplete="one-time-code" name="forgotCode" id="forgotCode" v-model="forgot.emailCode" required inputmode="numeric" maxlength="6" :placeholder="t.codePh">
              </div>
              <TsButton variant="secondary" class="code-btn" type="button" :disabled="forgot.sending.loading" :aria-busy="forgot.sending.loading" @click="sendForgotCode">
                <TsIcon v-if="forgot.sending.loading" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
                <span :role="forgot.sending.loading ? 'status' : undefined">{{ forgot.sending.label || t.sendCode }}</span>
              </TsButton>
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="forgotNewPassword">{{ t.newPassword }}</label>
            <div class="auth-input-shell has-action">
              <TsIcon class="auth-field-icon" name="lock" :size="18" />
              <input name="forgotNewPassword" id="forgotNewPassword" v-model="forgot.newPassword" required minlength="8" maxlength="128" :type="showForgotPassword ? 'text' : 'password'" :placeholder="t.newPasswordPh" autocomplete="new-password">
              <Toggle data-ui="icon" v-model="showForgotPassword" class="auth-password-toggle" type="button" :aria-label="showForgotPassword ? t.hidePassword : t.showPassword">
                <TsIcon :name="showForgotPassword ? 'eyeOff' : 'eye'" :size="18" />
              </Toggle>
            </div>
          </div>
          <div class="form-group ui-field-group">
            <label for="forgotConfirmPassword">{{ t.confirmPassword }}</label>
            <div class="auth-input-shell">
              <TsIcon class="auth-field-icon" name="shield" :size="18" />
              <input name="forgotConfirmPassword" id="forgotConfirmPassword" v-model="forgot.confirmPassword" required minlength="8" maxlength="128" :type="showForgotPassword ? 'text' : 'password'" :placeholder="t.confirmPh" autocomplete="new-password">
            </div>
          </div>
          <TsButton variant="primary" class="primary-btn" type="submit" :disabled="forgot.submitting" :aria-busy="forgot.submitting">{{ t.resetAndLogin }}</TsButton>
        </form>

        <template v-else>
        <form v-if="!qrMode && !appId" v-field-validation :aria-busy="login.submitting" @submit.prevent="submitLogin">
          <ToggleGroupRoot class="mode-row" aria-label="登录方式" type="single" :model-value="login.method"
            @update:model-value="value => { if (value !== undefined) setMethod(value) }">
            <ToggleGroupItem data-ui="choice" value="password" class="mode-btn" :class="{ active: login.method === 'password' }">{{ t.passwordLogin }}</ToggleGroupItem>
            <ToggleGroupItem data-ui="choice" value="code" class="mode-btn" :class="{ active: login.method === 'code' }">{{ t.codeLogin }}</ToggleGroupItem>
          </ToggleGroupRoot>
          <div class="form-group ui-field-group">
            <label for="loginAccount">{{ login.method === 'code' ? t.email : t.account }}</label>
            <div class="auth-input-shell">
              <TsIcon class="auth-field-icon" name="user" :size="18" />
              <input name="loginAccount" id="loginAccount" v-model="login.username" required autocapitalize="none" :spellcheck="false" :inputmode="login.method === 'code' ? 'email' : 'text'" :placeholder="loginPlaceholder" :autocomplete="login.method === 'code' ? 'email' : 'username'">
            </div>
          </div>
          <div v-if="login.method === 'password'" class="form-group ui-field-group auth-password-group">
            <label for="loginPassword">{{ t.password }}</label>
            <div class="auth-input-shell has-action">
              <TsIcon class="auth-field-icon" name="lock" :size="18" />
              <input name="loginPassword" id="loginPassword" v-model="login.password" required :type="showLoginPassword ? 'text' : 'password'" :placeholder="t.passwordPh" autocomplete="current-password">
              <Toggle data-ui="icon" v-model="showLoginPassword" class="auth-password-toggle" type="button" :aria-label="showLoginPassword ? t.hidePassword : t.showPassword">
                <TsIcon :name="showLoginPassword ? 'eyeOff' : 'eye'" :size="18" />
              </Toggle>
            </div>
            <div class="auth-form-tools">
              <TsButton variant="quiet" class="auth-inline-link" type="button" @click="openForgotPassword">
                <span>{{ t.forgotPassword }}</span>
              </TsButton>
            </div>
          </div>
          <div v-else class="form-group ui-field-group auth-password-group">
            <label for="loginCode">{{ t.emailCode }}</label>
            <div class="code-row">
              <div class="auth-input-shell">
                <TsIcon class="auth-field-icon" name="keyRound" :size="18" />
                <input autocomplete="one-time-code" name="loginCode" id="loginCode" v-model="login.emailCode" required inputmode="numeric" maxlength="6" :placeholder="t.codePh">
              </div>
              <TsButton variant="secondary" class="code-btn" type="button" :disabled="login.sending.loading" :aria-busy="login.sending.loading" @click="sendCode">
                <TsIcon v-if="login.sending.loading" class="ts-status-loader-icon" name="loader" :size="15" aria-hidden="true" />
                <span :role="login.sending.loading ? 'status' : undefined">{{ login.sending.label || t.sendCode }}</span>
              </TsButton>
            </div>
            <!-- Keep the password mode's recovery-action row in the layout. -->
            <div class="auth-form-tools" aria-hidden="true"></div>
          </div>
          <TsButton variant="primary" size="lg" type="submit" :loading="login.submitting">{{ t.login }}<TsIcon name="arrowRight" :size="16" /></TsButton>
        </form>
        <DeviceLogin :redirect="authRedirect" :app-id="appId" :disabled="login.submitting"
          @login="deviceResult" @error="showMessage('error', $event)" @mode="qrMode = $event; login.message = ''" />
        <AuthProviders v-if="!qrMode && !appId" :redirect="authRedirect" @error="showMessage('error', $event)" />
        </template>

        <div v-if="!factorStep && forgotMode && !hasOAuthTicket" class="auth-card-footer forgot-password-footer">
          <TsButton variant="quiet" class="auth-inline-link" type="button" @click="closeForgotPassword">
            <TsIcon name="arrowLeft" :size="14" />
            <span>{{ t.backToLogin }}</span>
          </TsButton>
        </div>
      </section>
    </AuthFrame>
  </main>
</template>
