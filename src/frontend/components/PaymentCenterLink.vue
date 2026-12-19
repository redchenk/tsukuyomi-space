<script setup>
import TsButtonLink from './TsButtonLink.vue';
import { computed } from 'vue';
import { navigationCopy } from '../services/siteNavigation';
import TsIcon from './TsIcon.vue';

const props = defineProps({ lang: { type: String, required: true }, variant: { type: String, default: 'accent' } });
const copy = computed(() => navigationCopy(props.lang));
</script>

<template>
  <TsButtonLink :variant="variant" class="payment-center-link" to="/payments" :aria-label="copy.payments + ' · ' + copy.topUp" :title="copy.descriptions.payments">
    <TsIcon name="creditCard" :size="17" />
    <span class="payment-full-label">{{ copy.payments }}</span>
    <span class="payment-short-label">{{ copy.topUp }}</span>
  </TsButtonLink>
</template>

<style scoped>
.payment-center-link { flex: none; --ui-action-height: var(--ui-touch); --ui-action-inset: .75rem; }
.payment-center-link[aria-current="page"] { text-decoration: underline; text-underline-offset: 3px; }
.payment-short-label { display: none; }
@media (max-width: 680px) {
  .payment-center-link { --ui-action-height: var(--ui-touch); --ui-action-inset: .5rem; }
}
@media (max-width: 430px), (min-width: 1081px) and (max-width: 1220px) {
  .payment-full-label { display: none; }
  .payment-short-label { display: inline; }
}
@media (max-width: 380px) {
  .payment-center-link { --ui-action-inset: 6px; }
  .payment-center-link svg { display: none; }
}
/* At large text sizes allow room for the brand and, on desktop, the full nav. */
@container site-header (max-width: 16rem) or ((min-width: 960px) and (max-width: 52rem)) {
  .payment-center-link svg { display: block; }
  .payment-short-label, .payment-full-label { display: none; }
}
</style>
