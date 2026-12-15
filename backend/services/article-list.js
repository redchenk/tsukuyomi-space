const articles = require('../repositories/article-repository');
const categories = require('../repositories/article-category-repository');
const { parsePositiveInt, safeJsonParse } = require('../validators');
const { hongKongDate } = require('./user-growth');
const cache = require('./response-cache');

function normalizeListQuery(input) {
    return {
        category: typeof input.category === 'string' ? input.category : '',
        query: String(input.q || '').trim().slice(0, 120),
        page: parsePositiveInt(input.page, 1),
        limit: Math.min(parsePositiveInt(input.limit, 100), 100),
        sort: ['featured', 'daily', 'latest'].includes(input.sort) ? input.sort : 'pinned',
        snapshot: typeof input.snapshot === 'string' ? input.snapshot : ''
    };
}

function categoryIndex() {
    return new Map(categories.list().map(item => [item.name, item.id]));
}

function withParsedTags(article, ids = categoryIndex()) {
    return { ...article, category_id: ids.get(article.category) || null, tags: safeJsonParse(article.tags, []) };
}

// The HTML fallback and the public API share a projection, never a personal
// receipt. Serialize the entire normalized tuple: punctuation in a category
// or search phrase must not change the key for an adjacent field.
function readArticlePage(input, { fresh = false } = {}) {
    const options = normalizeListQuery(input);
    const { page, limit, sort } = options;
    const day = hongKongDate();
    const load = () => {
        const result = articles.listArticles({ ...options, offset: (page - 1) * limit });
        const ids = categoryIndex();
        return {
            success: true,
            data: result.articles.map(article => withParsedTags(article, ids)),
            recommendationDate: ['featured', 'daily'].includes(sort) ? day : null,
            recommendationSnapshot: result.snapshot || '',
            recommendationEngine: 'native-v1',
            pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) }
        };
    };
    if (fresh) return load();
    const key = 'public:articles:' + day + ':' + JSON.stringify(options);
    return cache.remember(key, 15000, load);
}

module.exports = { readArticlePage, withParsedTags };
