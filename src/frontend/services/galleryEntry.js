import { getSession, readPublicJson } from '../api/client';
import { contentTranslationMode } from './contentTranslation';
import { galleryRevision } from './galleryRevision';

const firstPage = '/api/assets/gallery?page=1&limit=12&search=&category=&sort=latest';
let pending;

function contextKey() {
  // A guest's anonymous session may be confirmed after this read started.
  // Never send cookies on that speculative request. Signed-in visitors use
  // the regular listing with reactions and saved state from their account.
  if (getSession()?.user) return null;
  return JSON.stringify([contentTranslationMode(), galleryRevision.value]);
}

// Only the unfiltered listing is eligible. Hand off a single read to the
// mounting gallery, then release it. Never reuse a management or saved view.
export function warmGalleryEntry() {
  const key = contextKey();
  if (!key) { pending = undefined; return; }
  if (pending?.key === key && pending.until > Date.now()) return;
  const entry = { key, until: Date.now() + 8000 };
  pending = entry;
  entry.request = readPublicJson(firstPage, { anonymous: true });
  // A failed hover must not persist. Once the page has taken the request,
  // propagate the error to its retry UI instead of issuing a duplicate GET.
  entry.request.catch(() => { if (pending === entry) pending = undefined; });
  setTimeout(() => { if (pending === entry) pending = undefined; }, 8000);
}

export async function readGalleryListing(path, authenticated = false) {
  if (authenticated) pending = undefined;
  const entry = path === firstPage ? pending : undefined;
  if (entry) {
    pending = undefined;
    if (entry.until > Date.now() && entry.key === contextKey()) {
      const value = await entry.request;
      if (entry.key === contextKey()) return value;
    }
  }
  return readPublicJson(path);
}
