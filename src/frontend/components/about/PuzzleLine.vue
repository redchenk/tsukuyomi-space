<template>
  <div class="home-hero__mosaic-line">
    <span v-for="place in ['tl', 'tr', 'bl', 'br']" :key="place" class="home-hero__line-mark" :class="'home-hero__line-mark--' + place"></span>
    <p class="home-hero__line-row">拾起散落的月光，拼成一幅四季</p>
  </div>
</template>
