<script setup>
import { computed, ref } from 'vue';
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui';
import AuthProviderRow from './AuthProviderRow.vue';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';
import qqIcon from '../../../assets/icons/qq-login.png';
import { oauthStartUrl } from '../api/client';
import { useEmailProviders } from '../services/oauthProviders';
import { uiText } from '../i18n/runtime';

const props = defineProps({
  redirect: { type: String, required: true },
  register: Boolean
});
const emit = defineEmits(['error']);
const enabled = useEmailProviders();
const busy = ref('');
const expanded = ref(false);
const providers = computed(() => [{ id: 'qq', name: 'QQ', image: qqIcon }, ...enabled.value]);

async function signIn(provider) {
  if (busy.value) return;
  busy.value = provider.id;
  try {
    window.location.href = await oauthStartUrl(provider.id, props.redirect);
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
    <AuthProviderRow :providers="providers.slice(0, 3)" :busy="busy" @select="signIn" />
    <CollapsibleRoot v-if="providers.length > 3" v-model:open="expanded" class="oauth-more">
      <CollapsibleTrigger as-child>
        <TsButton variant="quiet" class="auth-inline-link" :disabled="Boolean(busy)">
          {{ expanded ? $ui('收起其他方式') : register ? $ui('更多注册方式') : $ui('更多登录方式') }}
          <TsIcon :name="expanded ? 'chevronUp' : 'chevronDown'" :size="16" />
        </TsButton>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <AuthProviderRow :providers="providers.slice(3)" :busy="busy" @select="signIn" />
      </CollapsibleContent>
    </CollapsibleRoot>
  </div>
</template>
