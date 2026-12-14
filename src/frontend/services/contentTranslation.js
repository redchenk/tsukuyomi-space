import { readPreference, writePreference } from './preferences.mjs';
import { readonly, ref } from 'vue';
import { isEnglishSite } from '../utils/siteVariant';

export const CONTENT_TRANSLATION_STORAGE_KEY = 'tsukuyomi_content_translation';
export const contentTranslationAvailable = isEnglishSite();

const enabled = ref(contentTranslationAvailable && readPreference(CONTENT_TRANSLATION_STORAGE_KEY) !== 'off');
export const contentTranslationEnabled = readonly(enabled);
export const contentTranslationMode = () => enabled.value ? 'en' : 'original';

export function setContentTranslationEnabled(value) {
  if (!contentTranslationAvailable) return;
  enabled.value = Boolean(value);
  writePreference(CONTENT_TRANSLATION_STORAGE_KEY, enabled.value ? 'on' : 'off');
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === CONTENT_TRANSLATION_STORAGE_KEY || event.key === null) {
      enabled.value = contentTranslationAvailable && readPreference(CONTENT_TRANSLATION_STORAGE_KEY) !== 'off';
    }
  });
}
