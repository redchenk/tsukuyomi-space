// Shared by the room transition and the renderer. Loading this helper must
// never import the Cubism bridge on a public page.
const MODEL_BASE = '/models-v4/tsukimi-yachiyo';
const MODEL_MOC = `${MODEL_BASE}/tsukimi-yachiyo.moc3`;
const MODEL_MOC_COMPRESSED = `${MODEL_MOC}.gzip-r1`;

export function preloadRoomBinary({ early = false } = {}) {
  const compressed = typeof window.DecompressionStream === 'function';
  if (early && (!compressed || document.hidden || navigator.connection?.saveData)) return;
  const href = compressed ? MODEL_MOC_COMPRESSED : MODEL_MOC;
  preloadRoomResource({ href, as: 'fetch', type: 'application/octet-stream', early });
}

export function preloadRoomResource({ href, as, type, early }) {
  // WebKit downloads preloaded JSON and binaries again when Cubism requests them.
  if (as === 'fetch' && navigator.vendor?.startsWith('Apple')) return;
  if (document.head.querySelector(`link[data-room-preload="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = as;
  if (type) link.type = type;
  link.href = href;
  if (as === 'fetch') link.crossOrigin = 'anonymous';
  link.dataset.roomPreload = href;
  if (early) link.fetchPriority = 'low';
  document.head.appendChild(link);
}
