import { onBeforeUnmount } from 'vue';
import { useEventListener } from '@vueuse/core';
import { animate } from 'animejs';

// The blog eases wheel input as well as the assembly itself. Confine that
// behaviour to the album, leaving links, native scrolling and modals alone.
export function useAlbumWheel(story) {
  let tween;
  let target = 0;
  const position = { offset: 0 };
  function stop() {
    tween?.cancel();
    tween = null;
  }
  useEventListener(story, 'wheel', event => {
    if (event.defaultPrevented || !event.cancelable || event.ctrlKey || event.shiftKey ||
        !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
        event.target.closest('.guide-card__detail, dialog, .about-shortcuts')) return;
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? window.innerHeight : 1;
    const current = window.scrollY;
    if (!tween || Math.abs(current - position.offset) > 2) target = position.offset = current;
    const end = story.value.offsetHeight - window.innerHeight;
    if (current > end || (current <= 0 && event.deltaY < 0)) return;
    event.preventDefault();
    target = Math.max(0, Math.min(document.documentElement.scrollHeight - window.innerHeight, target + event.deltaY * unit));
    stop();
    tween = animate(position, {
      offset: target, duration: 450, ease: 'outExpo',
      onUpdate() {
        if (!story.value) return stop();
        window.scrollTo({ top: position.offset, behavior: 'instant' });
      },
      onComplete: () => { tween = null; }
    });
  }, { passive: false });
  useEventListener(window, 'scroll', () => {
    if (tween && Math.abs(window.scrollY - position.offset) > 2) stop();
  }, { passive: true });
  useEventListener(window, ['pointerdown', 'touchstart', 'keydown', 'hashchange'], stop, { passive: true });
  onBeforeUnmount(stop);
}
