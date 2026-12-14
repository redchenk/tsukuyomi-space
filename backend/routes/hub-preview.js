const express = require('express');
const articleRepository = require('../repositories/article-repository');
const assetRepository = require('../repositories/asset-repository');
const messageRepository = require('../repositories/message-repository');
const pixelArtRepository = require('../repositories/pixel-art-repository');
const { publicStats } = require('../services/public-stats');
const { setPrivateNoStore } = require('../services/public-cache');

const router = express.Router();

function latestArticle() {
    const article = articleRepository.listRecentPublishedArticles(1)[0];
    if (!article) return null;
    return {
        id: article.id,
        title: article.title,
        slug: article.slug,
        excerpt: article.excerpt,
        category: article.category,
        author: article.author_nickname || article.author_username || '',
        avatar: article.author_avatar || '',
        publish_date: article.publish_date,
        published_at: article.published_at,
        cover_image: article.cover_image,
        created_at: article.created_at,
        updated_at: article.updated_at
    };
}

function latestMessages() {
    return messageRepository.listRecentPublicMessages(4).map(message => ({
        id: message.id,
        author: message.author,
        avatar: message.avatar,
        content: message.content,
        created_at: message.created_at
    }));
}

function latestGalleryImage() {
    const asset = assetRepository.listGalleryAssets({ limit: 1, offset: 0 })[0];
    if (!asset) return null;
    return {
        id: asset.id,
        title: String(asset.metadata?.title || '').slice(0, 200),
        author: asset.owner_nickname || asset.owner_username || '',
        avatar: asset.owner_avatar_url || (asset.owner_has_avatar && asset.owner_username
            ? `/api/user/public/${encodeURIComponent(asset.owner_username)}/avatar?v=${encodeURIComponent(asset.owner_avatar_updated_at || '')}` : ''),
        url: `/api/assets/proxy/${encodeURIComponent(String(asset.id))}`,
        created_at: asset.created_at,
        updated_at: asset.updated_at
    };
}

function latestPixelArtwork() {
    const artwork = pixelArtRepository.listArtworks({
        viewerId: '',
        sort: 'latest',
        limit: 1,
        offset: 0,
        preview: true
    }).items[0];
    if (!artwork) return null;
    return {
        id: artwork.id,
        title: artwork.title,
        author: artwork.author,
        author_nickname: artwork.author_nickname,
        avatar: artwork.avatar,
        width: artwork.preview_width,
        height: artwork.preview_height,
        background_color: artwork.background_color,
        palette: artwork.palette,
        pixels_base64: artwork.pixels_base64,
        created_at: artwork.created_at,
        updated_at: artwork.updated_at
    };
}

router.get('/', (req, res) => {
    try {
        setPrivateNoStore(res, { vary: 'Accept-Encoding' });
        // The home page renders a PNG, so it needs neither the binary pixel
        // matrix nor the counters. Other clients keep the full API by default.
        const home = req.query.view === 'home';
        const data = {
            article: latestArticle(),
            messages: latestMessages(),
            gallery: latestGalleryImage(),
            pixel: home ? pixelArtRepository.latestImageReference() : latestPixelArtwork()
        };
        if (!home) data.stats = publicStats();
        res.json({ success: true, data });
    } catch (error) {
        console.error('Read hub preview failed:', error);
        res.status(500).json({ success: false, message: 'Hub content failed to load' });
    }
});

module.exports = router;
