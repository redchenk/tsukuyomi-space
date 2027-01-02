<script setup>
import { alternateLanguage } from '../i18n';
import { ref, watch } from 'vue';
import TsToggle from './TsToggle.vue';
import '../styles/jingyue/navigation.css';
import MobileSheet from './MobileSheet.vue';
import ContentTranslationControl from './ContentTranslationControl.vue';
import SeasonThemePicker from './SeasonThemePicker.vue';
import ThemeModePicker from './ThemeModePicker.vue';
import TsIcon from './TsIcon.vue';

const props = defineProps({ mode: String, lang: String, title: String });
const emit = defineEmits(['set-lang']);
const settings = ref(false);
const sheet = ref(null);
watch(() => props.mode, () => {
  settings.value = false;
  sheet.value?.focusClose();
}, { flush: 'post' });
</script>

<template>
  <MobileSheet open id="site-navigation" ref="sheet" class="site-navigation-dialog" :title="title" :data-mode="mode" :class="{ 'account-shelf': mode === 'account' }">
    <template #title>
      <slot name="title" />
      <span v-if="mode === 'explore'" class="island-tools">
        <slot name="tools" />
        <TsToggle tabindex="0" variant="icon" class="island-settings" :aria-label="$ui('外观与偏好')" v-model:pressed="settings">
          <TsIcon name="sliders" :size="18" />
        </TsToggle>
      </span>
    </template>
    <div v-show="!settings" class="island-panel"><slot /></div>
    <footer v-if="mode === 'account' || settings" data-menu-item class="menu-preferences">
      <h3 v-if="mode === 'account'">外观与偏好</h3>
      <ThemeModePicker />
      <button data-ui-part="disclosure" v-if="lang !== 'en'" class="site-preference-button" @click="emit('set-lang', alternateLanguage(lang))">
        <TsIcon name="languages" :size="18" />{{ lang === 'zh' ? '日本語' : '中文' }}
      </button>
      <SeasonThemePicker :lang="lang" />
      <ContentTranslationControl />
    </footer>
  </MobileSheet>
</template>
