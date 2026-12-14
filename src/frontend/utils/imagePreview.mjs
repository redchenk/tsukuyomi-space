// Only opt in on routes owned by this server. Keep external URLs, CDN
// signatures, inline art and originals used for download byte-for-byte intact.
export function imagePreview(url, width = 640) {
  if (!/^\/(?:api\/assets\/(?:proxy|local)|assets\/uploads)\/[^?#]+$/.test(url)) return url;
  return url + '?thumb=' + width;
}

export function recoverImage(event, original, fallback) {
  const image = event.currentTarget;
  const url = image.getAttribute('src');
  if (original && url !== original && url !== fallback) image.src = original;
  else if (fallback && url !== fallback) {
    image.alt = '';
    image.src = fallback;
  } else image.hidden = true;
}
