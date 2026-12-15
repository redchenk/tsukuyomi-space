import { createPageCache } from './pageCache.mjs';
import { readPublicJson } from '../api/client';
import { contentTranslationMode } from './contentTranslation';

const STAGE_PAGE_SIZE = 6;
const STAGE_CACHE_MAX_AGE_MS = 30 * 1000;
const cache = createPageCache({ ttl: STAGE_CACHE_MAX_AGE_MS });

function normalizedOptions(options = {}) {
  return {
    page: Math.max(1, Number.parseInt(options.page, 10) || 1),
    limit: Math.max(1, Math.min(Number.parseInt(options.limit, 10) || STAGE_PAGE_SIZE, 24)),
    sort: ['featured', 'daily', 'latest'].includes(options.sort) ? options.sort : 'featured',
    snapshot: /^[a-f0-9]{24}$/.test(options.snapshot || '') ? options.snapshot : '',
    category: String(options.category || '').trim().slice(0, 48),
    search: String(options.search || '').trim().slice(0, 120)
  };
}

function requestPath(options) {
  const params = new URLSearchParams({
    limit: String(options.limit),
    page: String(options.page),
    sort: options.sort
  });
  if (options.snapshot && options.sort !== 'latest') params.set('snapshot', options.snapshot);
  if (options.category && options.category !== 'all') params.set('category', options.category);
  if (options.search) params.set('q', options.search);
  return `/api/articles?${params.toString()}`;
}

export function loadStageArticles(options = {}, { force = false } = {}) {
  const normalized = normalizedOptions(options);
  const url = requestPath(normalized);
  const key = `${contentTranslationMode()}:${url}`;
  return cache.read(key, async () => {
    const result = await readPublicJson(url);
    return {
      recommendationDate: result.recommendationDate || '',
      recommendationSnapshot: result.recommendationSnapshot || '',
      articles: Array.isArray(result.data) ? result.data : [],
      pagination: {
        page: Math.max(1, Number.parseInt(result.pagination?.page, 10) || normalized.page),
        limit: Math.max(1, Number.parseInt(result.pagination?.limit, 10) || normalized.limit),
        total: Math.max(0, Number.parseInt(result.pagination?.total, 10) || 0),
        totalPages: Math.max(1, Number.parseInt(result.pagination?.totalPages, 10) || 1)
      }
    };
  }, { force });
}

export function prefetchStageArticles(options = {}) {
  return loadStageArticles(options).catch(() => null);
}

export function clearStageArticleCache() {
  cache.clear();
}

export { STAGE_PAGE_SIZE };
