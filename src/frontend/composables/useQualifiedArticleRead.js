import { watch } from 'vue';
import { discoveryReadToken } from '../services/articleDiscovery.mjs';
import { authFetch, parseResponse } from '../api/client';

export function useQualifiedArticleRead(article, reading) {
  watch(() => reading.value?.token, (token, _, onCleanup) => {
    const id = article.value?.id;
    if (!token || !id) return;

    let remaining = (Number(reading.value.seconds) || 3) * 1000;
    let visibleSince = 0;
    let timer = null;
    let pending = false;
    let finished = false;
    let retries = 0;

    async function submit() {
      if (document.visibilityState !== 'visible') {
        updateTimer();
        return;
      }
      timer = null;
      pending = true;
      try {
        const response = await authFetch(`/api/articles/${encodeURIComponent(id)}/read`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, discoveryToken: discoveryReadToken(id) })
        });
        const result = await parseResponse(response);
        if (finished) return;
        if (!result.success || result.data?.reason === 'too_soon') throw new Error('Read not recorded');
        finished = true;
        if (Number.isFinite(result.data?.viewCount) && article.value?.id === id) article.value.view_count = result.data.viewCount;
      } catch (_) {
        if (finished) return;
        pending = false;
        if (++retries > 2) {
          finished = true;
          return;
        }
        remaining = 1000;
        updateTimer();
      }
    }

    function updateTimer() {
      if (timer !== null) {
        clearTimeout(timer);
        remaining = Math.max(0, remaining - (performance.now() - visibleSince));
        timer = null;
      }
      if (finished || pending || document.visibilityState !== 'visible') return;
      visibleSince = performance.now();
      timer = setTimeout(submit, remaining);
    }

    document.addEventListener('visibilitychange', updateTimer);
    onCleanup(() => {
      finished = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateTimer);
    });
    updateTimer();
  }, { immediate: true });
}
