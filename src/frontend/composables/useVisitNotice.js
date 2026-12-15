import { shallowRef, watch } from 'vue';
import { loadPublicSettings } from '../api/client';
import { readPreference, writePreference } from '../services/preferences.mjs';
import { uiText } from '../i18n/runtime';

const SEEN = 'tsukuyomi_visit_popup_seen';
const PENDING = 'tsukuyomi_visit_popup_after_access';

function signatureFor(settings) {
  return encodeURIComponent([
    settings.visitPopupTitle || '',
    settings.visitPopupContent || '',
    settings.visitPopupButton || ''
  ].join('\n'));
}

export function useVisitNotice(route, entering) {
  const notice = shallowRef(null);
  let pending = false;
  let dismissed = '';

  function queueNotice() {
    pending = true;
    try { sessionStorage.setItem(PENDING, '1'); } catch { /* Optional on restricted devices. */ }
  }

  async function showNotice() {
    if (entering.value || route.name !== 'hub') return;
    try {
      pending ||= sessionStorage.getItem(PENDING) === '1';
      if (pending) sessionStorage.removeItem(PENDING);
    } catch { /* A same-tab entrance can also work in memory. */ }
    if (!pending) return;
    pending = false;

    try {
      const settings = await loadPublicSettings();
      const content = String(settings.visitPopupContent || '').trim();
      const title = String(settings.visitPopupTitle || '').trim();
      if (settings.visitPopupEnabled !== true || (!title && !content)) return;
      const signature = signatureFor(settings);
      if (dismissed === signature || readPreference(SEEN) === signature) return;
      notice.value = {
        title: title || uiText('月读空间'),
        content,
        button: String(settings.visitPopupButton || '').trim() || uiText('我知道了'),
        signature
      };
    } catch (error) {
      console.warn('Visit popup settings failed:', error);
    }
  }

  function closeNotice() {
    if (!notice.value) return;
    dismissed = notice.value.signature;
    writePreference(SEEN, dismissed);
    notice.value = null;
  }

  watch(() => route.name, showNotice, { immediate: true });
  return { notice, queueNotice, showNotice, closeNotice };
}
