<script setup>
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger, RovingFocusItem } from 'reka-ui';
import TsIcon from './TsIcon.vue';

defineProps({
  name: { type: String, required: true },
  title: { type: String, required: true },
  mobile: Boolean
});
const collapsed = defineModel('collapsed', { type: Boolean, required: true });
</script>

<template>
  <CollapsibleRoot as="section" :id="'ps-panel-' + name" class="ps-panel" :data-panel="name"
    :open="mobile || !collapsed" :disabled="mobile" :unmount-on-hide="false" @update:open="collapsed = !$event">
    <h2 class="ps-panel-head">
      <RovingFocusItem as-child :focusable="!mobile" :tab-stop-id="name">
        <CollapsibleTrigger><TsIcon name="chevronDown" :size="13" />{{ title }}</CollapsibleTrigger>
      </RovingFocusItem>
      <slot name="meta" />
    </h2>
    <CollapsibleContent class="ps-panel-body"><slot /></CollapsibleContent>
  </CollapsibleRoot>
</template>
