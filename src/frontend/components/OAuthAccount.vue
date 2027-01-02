<script setup>
import { computed, ref } from 'vue';
import TsButton from './TsButton.vue';
import TsField from './TsField.vue';
import TsIcon from './TsIcon.vue';
import { authFetch, authHeaders, oauthStartUrl, parseResponse } from '../api/client';
import { uiText } from '../i18n/runtime';

const props = defineProps({
  provider: { type: Object, required: true },
  username: String,
  disabled: Boolean,
  initialError: String
});
const emit = defineEmits(['unlinked']);
const password = ref('');
const confirming = ref(false);
const busy = ref(false);
const error = ref(props.initialError || '');
const passwordId = computed(() => `uc${props.provider.name.replaceAll(' ', '')}UnlinkPassword`);

async function bind() {
  busy.value = true;
  error.value = '';
  try {
    window.location.href = await oauthStartUrl(props.provider.id, '/user-center', 'bind');
  } catch {
    error.value = uiText('{0} 登录暂时无法连接，请稍后重试', [props.provider.name]);
  } finally {
    busy.value = false;
  }
}

function toggleConfirmation() {
  confirming.value = !confirming.value;
  password.value = '';
  error.value = '';
}

async function unlink() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const response = await authFetch(`/api/auth/oauth/${props.provider.id}/unlink`, {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword: password.value })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || uiText('解绑失败，请重试'));
    toggleConfirmation();
    emit('unlinked', result.data.user, props.provider.name);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="uc-oauth-status" :class="[`uc-${provider.id}-status`, { bound: provider.account }]">
    <div class="uc-oauth-icon">
      <img v-if="provider.image" :src="provider.image" alt="" width="20" height="20">
      <TsIcon v-else name="github" :size="20" />
    </div>
    <div class="uc-oauth-main">
      <div class="uc-oauth-title">
        <span>{{ $ui('{0} 登录', [provider.name]) }}</span>
        <strong>{{ provider.account ? $ui('已绑定') : $ui('未绑定') }}</strong>
      </div>
      <p v-if="provider.account">{{ $ui('可使用 {0} 或邮箱登录同一账号。', [provider.name]) }}</p>
      <p v-else>{{ $ui('绑定后可使用 {0} 登录当前账号。', [provider.name]) }}</p>
      <small v-if="provider.account?.nickname">{{ provider.account.nickname }}</small>
      <div class="uc-oauth-actions">
        <TsButton v-if="!provider.account" variant="quiet" :disabled="disabled" :busy="busy" @click="bind">
          <TsIcon name="link" :size="16" />{{ $ui('绑定 {0}', [provider.name]) }}
        </TsButton>
        <TsButton v-else-if="!confirming" variant="danger" :disabled="disabled" @click="toggleConfirmation">
          <TsIcon name="x" :size="16" />{{ $ui('解绑 {0}', [provider.name]) }}
        </TsButton>
        <form v-else class="uc-oauth-unlink-form" :aria-busy="busy" @submit.prevent="unlink">
          <input type="hidden" name="username" :value="username" autocomplete="username">
          <TsField :id="passwordId" v-model="password" :label="$ui('当前密码')" name="current-password"
            type="password" required maxlength="128" autocomplete="current-password" />
          <div class="uc-oauth-unlink-buttons">
            <TsButton variant="danger" type="submit" :loading="busy" :disabled="disabled">{{ $ui('确认解绑') }}</TsButton>
            <TsButton variant="quiet" :disabled="busy" @click="toggleConfirmation">{{ $ui('取消') }}</TsButton>
          </div>
        </form>
      </div>
      <div v-if="error" class="form-message error" role="status">{{ error }}</div>
    </div>
  </div>
</template>
