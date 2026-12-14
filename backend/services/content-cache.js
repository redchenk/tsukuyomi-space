const cache = require('./response-cache');

const summaries = ['public:stats', 'public:site-feed'];

function clearArticleCaches({ deleted = false } = {}) {
    const prefixes = ['public:articles:', ...summaries];
    if (deleted) prefixes.push('public:article-messages:', 'public:message-topics');
    cache.delPrefixes(prefixes);
}

// A plaza message has a null article id. Moderation can affect a whole
// conversation, so invalidate both lists when its scope is unknown.
function clearMessageCaches(articleId) {
    const lists = articleId === undefined
        ? ['public:plaza-messages', 'public:article-messages:']
        : [articleId ? `public:article-messages:${articleId}` : 'public:plaza-messages'];
    cache.delPrefixes([...lists, 'public:message-topics', ...summaries]);
}

module.exports = { clearArticleCaches, clearMessageCaches };
