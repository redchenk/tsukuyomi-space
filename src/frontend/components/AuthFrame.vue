<script setup>
import island from '../../../assets/images/tsukuyomi-bg.webp?auth-cover';
import '../styles/jingyue/auth.css';

const artwork = { '--auth-island': `url("${island}")` };
</script>

<template>
  <section class="auth-shell">
    <aside class="auth-visual" aria-label="Tsukuyomi Space" :style="artwork">
      <div>
        <h2><span class="site-wordmark">月读空间</span></h2>
        <p>探索、记录、分享</p>
      </div>
    </aside>
    <section class="auth-form-stage"><slot /></section>
  </section>
</template>
