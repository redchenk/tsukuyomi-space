<script setup>
import TsIcon from './TsIcon.vue';
defineProps({ icon: { type: String, required: true }, tone: { type: String, default: 'red' } });
</script>
<template>
  <h2 class="edition-label" :data-tone="tone"><span><TsIcon :name="icon" :size="18" /></span><slot /></h2>
</template>
