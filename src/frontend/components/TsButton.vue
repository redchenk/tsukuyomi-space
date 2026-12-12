<script setup>
// shadcn-vue / reka-nova Button. Our public variants live in uiControl and
// system.css so native actions and links use the same theme without Tailwind.
import { Primitive } from 'reka-ui';
import { actionSize, actionVariant } from './uiControl';

defineProps({
  variant: actionVariant,
  size: actionSize,
  type: { type: String, default: 'button' },
  loading: Boolean,
  busy: Boolean,
  disabled: Boolean
});
</script>

<template>
  <Primitive as="button" data-slot="button" class="ts-button" :type="type" :data-ui="variant" :data-size="size"
    :disabled="disabled || loading || busy" :aria-busy="loading || busy || undefined"><slot /></Primitive>
</template>
