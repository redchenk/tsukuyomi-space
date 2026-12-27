// Only opt in on routes owned by this server. Keep external URLs, CDN
// signatures, inline art and originals used for download byte-for-byte intact.
export function imagePreview(url, width = 640) {
  if (!/^\/(?:api\/assets\/(?:proxy|local)|assets\/uploads)\/[^?#]+$/.test(url)) return url;
  return url + '?thumb=' + width;
}

export function recoverImage(event, original, fallback) {
  const image = event.currentTarget;
  const url = image.getAttribute('src');
  // WebKit may report an error for a removed src before the lazy boundary.
  if (!url) return;
  if (original && url !== original && url !== fallback) image.src = original;
  else if (fallback && url !== fallback) {
    image.alt = '';
    image.src = fallback;
  } else image.hidden = true;
}

// The server owns the signature (and image transformations) of an OSS URL.
// Never append query parameters to a signed URL or to an arbitrary origin.
export function artworkSources(source, large = false) {
  const asset = typeof source === 'string' ? { preview_url: source } : source || {};
  const original = asset.preview_url || asset.access_url || asset.display_url || asset.url;
  const src = asset.thumbnail_url || imagePreview(original);
  const durable = /^\/api\/assets\/(?:proxy|local)\/[^?#]+\?thumb=640$/.test(src)
    ? src.split('?')[0] : original;
  const local = imagePreview(durable) !== durable;
  const candidates = [
    [asset.thumbnail_small_url || (local && imagePreview(durable, 320)), 320],
    [src, 640],
    [asset.thumbnail_large_url || (local && imagePreview(durable, 960)), 960],
    [large && local && imagePreview(durable, 1200), 1200]
  ].filter(([url]) => url && !/[\s,]/.test(url));
  return {
    src,
    srcset: candidates.length > 1 ? candidates.map(([url, width]) => `${url} ${width}w`).join(', ') : undefined,
    fallbacks: [...new Set([original, asset.fallback_url, asset.access_url].filter(url => url && url !== src))]
  };
}
