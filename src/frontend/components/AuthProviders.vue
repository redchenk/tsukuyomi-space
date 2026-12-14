<script setup>
import { computed, ref } from 'vue';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';
import qqIcon from '../../../assets/icons/qq-login.png';
import googleIcon from '../assets/icons/google-login.png?provider-icon';
import { githubOAuthStartUrl, googleOAuthStartUrl, qqOAuthStartUrl } from '../api/client';
import { useGoogleOAuthEnabled } from '../services/googleOAuth';
import { uiText } from '../i18n/runtime';

const props = defineProps({
  redirect: { type: String, required: true },
  register: Boolean
});
const emit = defineEmits(['error']);
const googleEnabled = useGoogleOAuthEnabled();
const busy = ref('');
const providers = computed(() => [
  { id: 'qq', name: 'QQ', image: qqIcon, start: qqOAuthStartUrl },
  { id: 'github', name: 'GitHub', start: githubOAuthStartUrl },
  ...(googleEnabled.value ? [{ id: 'google', name: 'Google', image: googleIcon, start: googleOAuthStartUrl }] : [])
]);

async function signIn(provider) {
  if (busy.value) return;
  busy.value = provider.id;
  try {
    window.location.href = await provider.start(props.redirect);
  } catch {
    emit('error', uiText('{0} 登录暂时无法连接，请稍后重试', [provider.name]));
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <div class="oauth-login-section">
    <div class="auth-divider"><span>{{ register ? $ui('其他方式注册') : $ui('其他方式登录') }}</span></div>
    <div class="oauth-provider-row">
      <TsButton v-for="provider in providers" :key="provider.id" variant="secondary"
        class="oauth-icon-btn" :class="provider.id" :disabled="Boolean(busy)"
        :busy="busy === provider.id" :aria-label="$ui('{0} 登录', [provider.name])" @click="signIn(provider)">
        <img v-if="provider.image" :src="provider.image" alt="" width="18" height="18">
        <TsIcon v-else name="github" :size="18" />
        {{ provider.name }}
      </TsButton>
    </div>
  </div>
</template>
