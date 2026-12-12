import { revealMenu, forgetMenu } from '../runtime/menuMotion';
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { lockPageScroll } from '../utils/pageScrollLock';

// The native top layer makes the page inert. Reka FocusScope loops Tab within it.
export function useModalDialog(isOpen, { returnFocus, initialFocus, origin, restorePosition = true } = {}) {
  const dialog = ref(null);
  let restoreScroll;
  let previousFocus;
  let revision = 0;
  function release() {
    forgetMenu(dialog.value);
    dialog.value?.close();
    restoreScroll?.();
    restoreScroll = null;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    previousFocus = null;
  }
  watch(isOpen, async (open) => {
    const run = ++revision;
    if (!open) { release(); return; }
    previousFocus = returnFocus?.() || document.activeElement;
    const path = location.pathname + location.search;
    restoreScroll = lockPageScroll(() => restorePosition && location.pathname + location.search === path);
    await nextTick();
    if (run !== revision || !isOpen() || !dialog.value) return;
    dialog.value.showModal();
    const node = dialog.value;
    if (node.hasAttribute('data-menu-surface')) revealMenu(node, origin?.() || previousFocus);
    const target = initialFocus?.() || node.querySelector('[data-modal-close]') || node.querySelector('button');
    target?.focus({ preventScroll: true });
  }, { immediate: true });
  onBeforeUnmount(() => { ++revision; release(); });
  return dialog;
}
