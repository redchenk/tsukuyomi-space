<script setup>
import { ToggleGroupItem } from 'reka-ui';
import { actionSize } from './uiControl';

defineProps({ value: { type: [String, Number], required: true }, size: actionSize });
</script>

<template>
  <ToggleGroupItem :value="value" class="ts-button" data-slot="toggle-group-item" data-ui="choice" :data-size="size">
    <slot />
  </ToggleGroupItem>
</template>
