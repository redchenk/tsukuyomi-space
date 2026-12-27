const db = require('../db');
const { rememberSelection } = require('../content-ai/selection');
const articles = require('../repositories/article-repository');
const admin = require('../repositories/admin-repository');
const media = require('./article-media');
const { clearArticleCaches } = require('./content-cache');
const { invalidateDiscovery } = require('./article-discovery');

// Normalize media before entering this synchronous transaction. PostgreSQL can
// retry serialization failures, so keep network I/O and cache eviction outside.
const transact = db.transaction(write => {
    const result = write();
    if (result) invalidateDiscovery();
    return result;
});

function commit(write, options) {
    const result = transact(write);
    if (result) clearArticleCaches(options);
    return result;
}

function save(write, payload) {
    return commit(() => {
        rememberSelection(db, payload);
        const article = write();
        if (!article) throw Object.assign(new Error('文章不存在'), { status: 404 });
        media.attachAssetsToArticle(payload.mediaAssetIds, article.id);
        return article;
    });
}

function createArticle(payload) {
    return save(() => articles.createArticle(payload), payload);
}

function updateArticle(id, payload) {
    return save(() => articles.updateArticle(id, payload), payload);
}

function updateUserArticle(id, payload) {
    return save(() => articles.updateUserArticle(id, payload), payload);
}

function updateManagedArticle(id, payload) {
    return commit(() => {
        rememberSelection(db, payload);
        const changes = admin.updateAdminArticle(id, payload);
        if (changes) media.attachAssetsToArticle(payload.mediaAssetIds, id);
        return changes;
    });
}

function toggleArticleStatus(id) {
    return commit(() => admin.toggleArticleStatus(id));
}

function toggleArticlePin(id) {
    return commit(() => admin.toggleArticlePin(id));
}

function deleteArticle(id) {
    return commit(() => articles.deleteArticle(id), { deleted: true });
}

module.exports = {
    createArticle, updateArticle, updateUserArticle, updateManagedArticle,
    toggleArticleStatus, toggleArticlePin, deleteArticle
};
