<script setup>
import corner from '../../assets/about/corner.svg?raw';
</script>

<template>
  <div class="home-guide__guides" aria-hidden="true">
    <span v-for="i in 4" :key="i" class="home-guide__corner" v-html="corner"></span>
  </div>
</template>
