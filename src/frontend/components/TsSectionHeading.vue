<script setup>
import TsIcon from './TsIcon.vue';

defineProps({
  title: { type: String, required: true },
  prefix: { type: String, default: 'Tsukuyomi' },
  section: { type: String, required: true }
});
</script>

<template>
  <div class="section-signature">
    <h1 class="section-lettering" :aria-label="title"><span aria-hidden="true" :data-lettering="title">{{ title }}</span></h1>
    <div class="section-imprint" lang="en" aria-hidden="true">
      {{ prefix }} <span><TsIcon name="play" :size="7" /></span> {{ section }}
    </div>
  </div>
</template>
