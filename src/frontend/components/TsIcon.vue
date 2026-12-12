<script setup>
import { icons } from './uiIcons.mjs';

defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 20 },
  strokeWidth: { type: [Number, String], default: 2 }
});
</script>

<template>
  <component :is="Object.hasOwn(icons, name) ? icons[name] : icons.helpCircle" class="ts-icon"
    :size="size" :stroke-width="strokeWidth" aria-hidden="true" focusable="false" />
</template>
