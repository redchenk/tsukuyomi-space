import { onBeforeUnmount, onDeactivated } from 'vue';
import { scheduleIdleTask } from '../utils/performance';

export function limitedConnection() {
  const link = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return Boolean(link?.saveData || ['slow-2g', '2g', '3g'].includes(link?.effectiveType) || navigator.onLine === false);
}

// One speculative image per surface. Do not fetch the original of a gallery
// item on hover or walk through a whole carousel in the background.
export function useWarmImage() {
  let pending;
  let image;
  let last;
  let decoded;
  function cancel() {
    pending?.();
    pending = null;
    if (image && !image.complete) {
      image.removeAttribute('srcset');
      image.removeAttribute('src');
      last = '';
    }
    image = null;
  }
  function warm(src, { sizes, srcset, delay = 180 } = {}) {
    if (!src || src === last || document.hidden || limitedConnection()) return;
    cancel();
    pending = scheduleIdleTask(() => {
      if (limitedConnection()) return;
      last = src;
      image = new Image();
      image.fetchPriority = 'low';
      image.decoding = 'async';
      image.onload = () => { decoded = src; };
      image.onerror = () => { if (last === src) last = ''; };
      if (sizes) image.sizes = sizes;
      if (srcset) image.srcset = srcset;
      image.src = src;
    }, { delay, timeout: 450 });
  }
  onDeactivated(cancel);
  onBeforeUnmount(cancel);
  return { warm, cancel, warmed: src => Boolean(src && src === decoded) };
}
