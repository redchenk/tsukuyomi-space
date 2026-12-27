<script setup>
import { computed, onMounted, ref, watch, nextTick } from 'vue';
import { uiText } from '../i18n/runtime';
import TsSectionHeading from './TsSectionHeading.vue';
import TsIcon from './TsIcon.vue';
import '../styles/jingyue/account.css';

const props = defineProps({
  section: { type: String, required: true },
  sections: { type: Array, default: null },
  navLabel: { type: String, default: '' }
});
const nav = ref(null);
const options = computed(() => props.sections || [
  { key: 'account', label: uiText('账号中心'), icon: 'badge', url: '/user-center', prefix: 'My', name: 'Account' },
  { key: 'mine', label: uiText('我的月读'), icon: 'bookmark', url: '/mine', prefix: 'My', name: 'Library' },
  { key: 'growth', label: uiText('月契成长'), icon: 'sprout', url: '/growth', prefix: 'Moon', name: 'Bond' },
  { key: 'inbox', label: uiText('消息通知'), icon: 'bell', url: '/notifications', prefix: 'My', name: 'Inbox' },
  { key: 'payment', label: uiText('支付中心'), icon: 'creditCard', url: '/payments', prefix: 'Account', name: 'Payment' }
]);
const current = computed(() => options.value.find(o => o.key === props.section) || options.value[0]);
function reveal() {
  const el = nav.value, item = el?.querySelector('[aria-current]');
  if (!item || el.scrollWidth <= el.clientWidth) return;
  el.scrollLeft = Math.max(0, item.offsetLeft - (el.clientWidth - item.clientWidth) / 2);
}
onMounted(reveal);
watch(() => props.section, () => nextTick(reveal));
</script>

<template>
  <header class="section-heading account-heading">
    <TsSectionHeading :title="current.label" :prefix="current.prefix" :section="current.name" />
    <div v-if="$slots.actions" class="heading-tools"><slot name="actions" /></div>
  </header>
  <div class="account-layout">
    <aside class="account-rail">
      <nav ref="nav" class="account-paths" :aria-label="navLabel || $ui('账号功能')">
        <RouterLink v-for="item in options" :key="item.key" :to="item.url" custom v-slot="{ href, navigate }">
          <a :href="href" @click="navigate" :aria-current="item.key === section ? 'page' : undefined">
            <TsIcon :name="item.icon" :size="18" /><span>{{ item.label }}</span>
          </a>
        </RouterLink>
      </nav>
      <slot name="navigation" />
    </aside>
    <div class="account-panel"><slot /></div>
  </div>
</template>
