import { currentSessionRevision, getSession, readPublicJson } from '../api/client';
import { contentTranslationMode } from './contentTranslation';
import { galleryRevision } from './galleryRevision';

const firstPage = '/api/assets/gallery?page=1&limit=12&search=&category=&sort=latest';
let pending;

function contextKey() {
  const session = getSession();
  return JSON.stringify([currentSessionRevision(), session?.user?.id, session?.admin,
    contentTranslationMode(), galleryRevision.value]);
}

// Only the unfiltered listing is eligible. Hand off a single read to the
// mounting gallery, then release it. Never reuse a management or saved view.
export function warmGalleryEntry() {
  const key = contextKey();
  if (pending?.key === key && pending.until > Date.now()) return;
  const entry = { key, until: Date.now() + 8000 };
  pending = entry;
  entry.request = readPublicJson(firstPage).catch(() => {
    if (pending === entry) pending = undefined;
    return null;
  });
  setTimeout(() => { if (pending === entry) pending = undefined; }, 8000);
}

export async function readGalleryListing(path) {
  const entry = path === firstPage ? pending : undefined;
  if (entry) {
    pending = undefined;
    if (entry.until > Date.now() && entry.key === contextKey()) {
      const value = await entry.request;
      if (value && entry.key === contextKey()) return value;
    }
  }
  return readPublicJson(path);
}
