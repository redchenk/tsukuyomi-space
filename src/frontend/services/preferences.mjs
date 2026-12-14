// Accessing the storage property itself can throw in embedded browsers.
// Only optional UI preferences and server-verified hints may fail silently.
// Drafts, diaries and other user data must still report persistence failures.
export function readPreference(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

export function writePreference(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}
