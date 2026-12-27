<script setup>
import '../styles/jingyue/arcade.css';
defineProps({ miniature: Boolean });
</script>

<template>
  <div class="arc-lights" :class="{ mini: miniature }" aria-hidden="true">
    <i v-for="i in 52" :key="i" :style="{left: ((i - 1) * 13.31 % 97 + 1) + '%', top: ((i - 1) ** 2 * 7.13 % 53 + 1) + '%', opacity: ((i - 1) % 4 + 1) * .2}" />
    <span class="arc-moon" />
    <span class="arc-hills" />
  </div>
</template>
