const { publicPreview } = require('../services/image-previews');
const objectStorage = require('../services/object-storage');

function galleryImage(asset) {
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

// Shared between the home selection and personal library. Project public
// details only, without raw metadata or storage keys.
function galleryCards(assets) {
    let settings;
    return assets.map(asset => {
        const item = galleryImage(asset);
        const meta = asset.metadata || {};
        const result = {
            ...item,
            title: String(meta.title || meta.fileName || meta.alt || '').slice(0, 200),
            username: asset.owner_username || '',
            category: String(meta.category || '').slice(0, 60),
            tags: Array.isArray(meta.tags) ? meta.tags.slice(0, 8).map(tag => String(tag).slice(0, 50)) : [],
            like_count: Number(asset.like_count || 0),
            comment_count: Number(asset.comment_count || 0)
        };
        if (meta.storage === 'oss' && meta.visibility === 'public') {
            settings ??= objectStorage.getSettings();
            result.thumbnail_url = publicPreview(asset, 640, settings);
            if (result.thumbnail_url) {
                result.thumbnail_small_url = publicPreview(asset, 320, settings);
                result.thumbnail_large_url = publicPreview(asset, 960, settings);
            }
        }
        return result;
    });
}

module.exports = { galleryImage, galleryCards };
