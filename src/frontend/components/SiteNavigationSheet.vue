<script setup>
import { alternateLanguage } from '../i18n';
import MobileSheet from './MobileSheet.vue';
import ContentTranslationControl from './ContentTranslationControl.vue';
import SeasonThemePicker from './SeasonThemePicker.vue';
import ThemeLens from './ThemeLens.vue';
import TsIcon from './TsIcon.vue';

defineProps({ mode: String, lang: String, theme: String, themeLabel: String });
const emit = defineEmits(['toggle-theme', 'set-lang']);
</script>

<template>
  <MobileSheet open id="site-navigation" class="site-navigation-dialog" :class="{ 'account-shelf': mode === 'account' }">
    <template v-if="$slots.title" #title><slot name="title" /></template>
    <slot />
    <footer data-menu-item class="menu-preferences">
      <h3 v-if="mode === 'account'">外观与偏好</h3>
      <button data-ui-part="disclosure" class="site-preference-button" @click="emit('toggle-theme', $event)">
        <ThemeLens :dark="theme === 'dark'" />{{ themeLabel }}
      </button>
      <button data-ui-part="disclosure" v-if="lang !== 'en'" class="site-preference-button" @click="emit('set-lang', alternateLanguage(lang))">
        <TsIcon name="languages" :size="18" />{{ lang === 'zh' ? '日本語' : '中文' }}
      </button>
      <SeasonThemePicker :lang="lang" />
      <ContentTranslationControl />
    </footer>
  </MobileSheet>
</template>
