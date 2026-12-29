<script setup>
import { ref } from 'vue';
import TsField from './TsField.vue';
import TsButton from './TsButton.vue';
import { uiText } from '../i18n/runtime';

const code = defineModel({ type: String, required: true });
const recovery = ref(false);
</script>

<template>
  <div class="factor-field">
    <TsField v-model="code" name="twoFactorCode" required :label="recovery ? uiText('恢复码') : uiText('身份验证器动态码')"
      :hint="recovery ? uiText('每个恢复码只能使用一次。') : uiText('打开身份验证器，输入月读空间的 6 位动态码。')"
      :inputmode="recovery ? 'text' : 'numeric'" :maxlength="recovery ? 19 : 6" :minlength="recovery ? 16 : 6"
      :placeholder="recovery ? 'xxxx-xxxx-xxxx-xxxx' : '000000'" autocomplete="one-time-code" autocapitalize="off" :spellcheck="false" />
    <TsButton variant="quiet" type="button" class="auth-inline-link" @click="code = ''; recovery = !recovery">
      {{ recovery ? uiText('使用动态码') : uiText('使用恢复码') }}
    </TsButton>
  </div>
</template>
