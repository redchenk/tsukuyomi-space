<script setup>
import TsIcon from './TsIcon.vue';
import mascot from '../assets/portraits/fushi.webp';
import siteLogo from '../assets/sakura/sakura-moon-logo.webp';
import '../styles/jingyue/pairing.css';

defineProps({ title: { type: String, required: true } });
</script>

<template>
  <main class="page edition-page pairing-page">
    <nav class="pairing-nav">
      <RouterLink to="/user-center"><TsIcon name="arrowLeft" :size="16" />账号中心</RouterLink>
      <RouterLink to="/privacy"><TsIcon name="shield" :size="16" />隐私政策</RouterLink>
    </nav>
    <section class="fushi-permits">
      <div class="pairing-art" aria-hidden="true">
        <img :src="siteLogo" alt="" width="72" height="72">
        <TsIcon name="link" :size="24" />
        <img :src="mascot" alt="" width="72" height="72">
      </div>
      <header>
        <h1>{{ title }}</h1>
        <p>月读空间　×　FUSHI</p>
      </header>
      <slot />
    </section>
  </main>
</template>
