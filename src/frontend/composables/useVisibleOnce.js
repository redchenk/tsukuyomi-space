import { ref } from 'vue';
import { useIntersectionObserver } from '@vueuse/core';

// Stop observing after the first approach. Keep the original media visible
// when scrolling back or restoring a cached page. Native loading is the fallback.
export function useVisibleOnce(target, margin = 360) {
  const visible = ref(!('IntersectionObserver' in window));
  const { stop } = useIntersectionObserver(target, entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    visible.value = true;
    stop();
  }, { rootMargin: margin + 'px 0px' });
  return visible;
}
