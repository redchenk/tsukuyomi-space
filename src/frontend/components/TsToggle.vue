<script setup>
import { Toggle } from 'reka-ui';
import { actionSize, actionVariant } from './uiControl';

defineProps({
  pressed: { type: Boolean, required: true },
  size: actionSize,
  variant: { ...actionVariant, default: 'ghost' }
});
const emit = defineEmits(['update:pressed']);
</script>

<template>
  <Toggle class="ts-button" :data-size="size" data-slot="toggle" :data-ui="variant"
    :model-value="pressed" @update:model-value="emit('update:pressed', $event)"><slot /></Toggle>
</template>
