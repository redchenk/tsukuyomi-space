<script setup>
import { computed } from 'vue';
import { uiText } from '../i18n/runtime';
import AccountFrame from './AccountFrame.vue';
import TsIcon from './TsIcon.vue';
import '../styles/jingyue/operations.css';

const props = defineProps({ section: { type: String, required: true }, limited: Boolean });
const sections = computed(() => [
  { key: 'content', label: uiText('内容管理'), icon: 'layers', url: '/admin' },
  { key: 'drift', label: uiText('星海来信'), icon: 'mail', url: '/admin?tab=drift' },
  { key: 'deletions', label: uiText('注销申请'), icon: 'user', url: '/admin/account-deletions' },
  { key: 'testing', label: uiText('测试申请'), icon: 'smartphone', url: '/admin/play-testing' }
].filter((_, index) => !props.limited || index < 2).map(item => ({ ...item, prefix: 'Content', name: 'Admin' })));
</script>

<template>
  <AccountFrame :section="section" :sections="sections" :nav-label="$ui('管理区域')">
    <template #actions>
      <RouterLink class="ops-terminal" to="/terminal"><TsIcon name="sliders" :size="16" />数据终端<TsIcon name="arrowRight" :size="15" /></RouterLink>
    </template>
    <slot />
  </AccountFrame>
</template>
