<script setup>
import { ref } from 'vue';
import { useClipboard } from '@vueuse/core';
import { useRoute } from 'vue-router';
import TsIconButton from './TsIconButton.vue';
import TsButtonLink from './TsButtonLink.vue';
import TsIcon from './TsIcon.vue';
import { uiText } from '../i18n/runtime';

const route = useRoute();
const { copy, copied } = useClipboard({ legacy: true });
const manual = ref('');
async function copyPage() {
  manual.value = '';
  const url = window.location.href;
  try { await copy(url); } catch { manual.value = url; }
}
</script>

<template>
  <div class="archive-actions">
    <TsIconButton :icon="copied ? 'check' : 'link'" :label="copied ? uiText('链接已复制') : uiText('复制链接')" @click="copyPage" />
    <TsButtonLink variant="icon" :href="route.fullPath" target="_blank" rel="noopener" :aria-label="uiText('新标签打开')">
      <TsIcon name="external" :size="16" />
    </TsButtonLink>
    <input v-if="manual" readonly :value="manual" :aria-label="uiText('复制链接')" @focus="$event.target.select()" @blur="manual = ''">
  </div>
</template>
