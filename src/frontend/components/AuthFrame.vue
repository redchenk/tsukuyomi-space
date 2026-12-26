<script setup>
import { computed } from 'vue';
import { interfaceLanguage } from '../i18n/runtime';
import brandLogo from '../assets/sakura/sakura-moon-logo.webp';
import portrait from '../assets/portraits/still-yachiyo.webp?auth-cover';
import '../styles/jingyue/auth.css';

const artwork = { '--auth-portrait': 'url("' + portrait + '")' };
const copy = computed(() => ({
  zh: ['月读空间', '回到首页', '月见八千代'],
  ja: ['月読空間', 'ホームに戻る', '月見ヤチヨ'],
  en: ['Tsukuyomi Space', 'Back to home', 'Yachiyo Runami']
})[interfaceLanguage.value] || ['Tsukuyomi Space', 'Back to home', 'Yachiyo Runami']);
</script>

<template>
  <section class="auth-shell">
    <aside class="auth-visual" aria-hidden="true" :style="artwork">
      <div class="auth-credit">
        <strong>{{ copy[2] }}</strong>
        <span v-if="interfaceLanguage !== 'en'">YACHIYO RUNAMI</span>
      </div>
    </aside>
    <RouterLink class="auth-brand" to="/hub" :aria-label="copy[1]" :title="copy[1]">
      <img :src="brandLogo" width="38" height="38" alt="" data-image-bloom="off">
      <span class="site-wordmark">{{ copy[0] }}</span>
    </RouterLink>
    <section class="auth-form-stage"><slot /></section>
  </section>
</template>
