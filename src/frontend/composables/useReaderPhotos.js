import { onBeforeUnmount, shallowRef } from 'vue';
import { useIntersectionObserver } from '@vueuse/core';
import { artworkSources } from '../utils/imagePreview.mjs';
import { limitedConnection } from './useWarmImage';
import { uiText } from '../i18n/runtime';

// Bind only to images constructed by the article reader. A signed or off-site
// URL is never rewritten. Keep the author's links and the original file.
export function useReaderPhotos(open) {
  const photos = shallowRef([]);
  let events;
  function load(image) {
    const original = image.dataset.readerSrc;
    if (!original || image.hasAttribute('src') || events?.signal.aborted) return;
    const { src, srcset } = artworkSources(original, true);
    image.addEventListener('load', () => image.dataset.photoState = 'ready', { once: true, signal: events.signal });
    image.addEventListener('error', () => {
      if (image.hasAttribute('srcset') || image.getAttribute('src') !== original) {
        image.removeAttribute('srcset');
        image.src = original;
      } else {
        image.dataset.photoState = 'failed';
      }
    }, { signal: events.signal });
    // Once the observer has admitted a nearby image, a second native
    // lazy-loading gate can strand it indefinitely after a quick jump.
    if (isSupported.value) image.loading = 'eager';
    if (srcset) {
      image.sizes = '(max-width: 900px) 92vw, 760px';
      image.srcset = srcset;
    }
    image.src = src;
  }

  const { isSupported } = useIntersectionObserver(photos, entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !photos.value.includes(entry.target)) continue;
      load(entry.target);
    }
  }, { rootMargin: limitedConnection() ? '0px' : '360px 0px' });

  function reset() {
    events?.abort();
    events = null;
    photos.value = [];
  }
  function bind(root, { value, oldValue }) {
    if (value === oldValue) return;
    reset();
    events = new AbortController();
    const list = Array.from(root.querySelectorAll('img[data-reader-src]'));
    const constrain = limitedConnection();
    for (const image of list) {
      const src = image.dataset.readerSrc;
      if (!src) continue;
      if (!image.parentElement.textContent.trim() && image.parentElement.childElementCount === 1) {
        image.dataset.photoState = 'waiting';
      }
      if (!image.closest('a,button,summary') && /^(?:https?:\/\/|\/(?!\/))/i.test(src)) {
        const link = document.createElement('a');
        link.className = 'reader-photo';
        link.href = src;
        link.setAttribute('aria-haspopup', 'dialog');
        link.setAttribute('aria-label', image.alt ? uiText('查看大图：{0}', [image.alt]) : uiText('查看原图'));
        image.before(link);
        link.append(image);
        link.addEventListener('click', event => {
          if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          open(src, image.alt, link);
        }, { signal: events.signal });
      }
      // With no observer use native lazy loading. Inline data is already
      // part of the response, so it does not consume additional bandwidth.
      if (!isSupported.value || src.startsWith('data:')) load(image);
      else if (constrain) image.fetchPriority = 'low';
    }
    // Prime just the leading plate if it is within the initial reading
    // window. An immediate anchor jump can precede the first IO callback.
    const first = list[0];
    if (first && !constrain && !first.hasAttribute('src')) {
      const rect = first.getBoundingClientRect();
      const lookAhead = Math.min(720, window.innerHeight);
      if (rect.bottom >= 0 && rect.top <= window.innerHeight + lookAhead) load(first);
    }
    photos.value = list.filter(image => !image.hasAttribute('src'));
  }
  onBeforeUnmount(reset);
  return { mounted: bind, updated: bind, beforeUnmount: reset };
}
