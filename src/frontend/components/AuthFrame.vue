<script setup>
import { computed, inject, ref } from 'vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useMediaQuery } from '@vueuse/core';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import { useWarmImage, limitedConnection } from '../composables/useWarmImage';
import TsIconButton from './TsIconButton.vue';
import TsIcon from './TsIcon.vue';
import brandLogo from '../assets/sakura/sakura-moon-logo.webp';
import yachiyo from '../assets/portraits/still-yachiyo.webp?auth-cover';
import kaguya from '../assets/portraits/still-kaguya.webp?share-cover';
import iroha from '../assets/portraits/still-iroha.webp?share-cover';
import akira from '../assets/portraits/still-akira.webp?share-cover';
import yachiyoSmall from '../assets/portraits/still-yachiyo.webp?banner';
import kaguyaSmall from '../assets/portraits/still-kaguya.webp?banner';
import irohaSmall from '../assets/portraits/still-iroha.webp?banner';
import akiraSmall from '../assets/portraits/still-akira.webp?banner';
import '../styles/jingyue/auth.css';

const { theme, toggleTheme } = inject('siteTheme');
const narrow = useMediaQuery('(max-width: 880px)');
const warm = useWarmImage();
const current = ref('yachiyo');
const portraits = computed(() => [
  ['yachiyo', uiText('月见八千代'), 'Yachiyo Runami', yachiyoSmall, yachiyo],
  ['kaguya', uiText('辉夜'), 'Kaguya', kaguyaSmall, kaguya],
  ['iroha', uiText('酒寄彩叶'), 'Iroha Sakayori', irohaSmall, iroha],
  ['akira', uiText('帝アキラ'), 'Akira Mikado', akiraSmall, akira]
].map(([slug, name, english, banner, full]) => ({ slug, name, english, url: narrow.value || limitedConnection() ? banner : full })));
const active = computed(() => portraits.value.find(item => item.slug === current.value) || portraits.value[0]);
const artwork = computed(() => ({ '--auth-portrait': 'url("' + active.value.url + '")' }));
const themeLabel = computed(() => theme.value === 'dark' ? uiText('切换到浅色模式') : uiText('切换到深色模式'));
</script>

<template>
  <section class="auth-shell">
    <aside class="auth-visual" :style="artwork" :data-person="active.slug">
      <RouterLink class="auth-brand" to="/hub" :aria-label="uiText('回到大厅')" :title="uiText('回到大厅')">
        <img :src="brandLogo" width="42" height="42" alt="" data-image-bloom="off">
        <span class="site-wordmark">{{ uiText('月读空间') }}</span>
      </RouterLink>
      <div class="auth-credit" aria-live="polite">
        <strong>{{ active.name }}</strong>
        <span v-if="interfaceLanguage !== 'en'" lang="en">{{ active.english }}</span>
      </div>
      <ToggleGroupRoot type="single" class="auth-scenes" :aria-label="uiText('切换画面')" :model-value="current"
        @update:model-value="name => { if (name) current = name }">
        <ToggleGroupItem v-for="portrait in portraits" :key="portrait.slug" :value="portrait.slug" :aria-label="portrait.name"
          data-ui-part="media" @pointerenter="warm.warm(portrait.url)" @focus="warm.warm(portrait.url)"><span /></ToggleGroupItem>
      </ToggleGroupRoot>
    </aside>
    <section class="auth-form-stage">
      <header class="auth-switches">
        <RouterLink to="/hub"><TsIcon name="arrowLeft" :size="16" />{{ uiText('回到大厅') }}</RouterLink>
        <TsIconButton :label="themeLabel" :icon="theme === 'dark' ? 'sun' : 'moon'" @click="toggleTheme" />
      </header>
      <slot />
      <footer class="auth-card-footer">
        <RouterLink to="/privacy">{{ uiText('隐私政策') }}</RouterLink><span />
        <RouterLink class="auth-home-link" to="/">{{ uiText('返回首页') }}</RouterLink>
      </footer>
    </section>
  </section>
</template>
