// Some older WebViews only expose copy via the active selection. A false
// return is a real failure, so the caller can offer the selectable URL.
export async function copyShareText(value, scope) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch { /* Continue with the same text in the selection fallback. */ }
  }
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  // A native modal makes document.body outside the dialog inert. Keep the
  // fallback selection inside this component so it can receive focus.
  (scope || document.body).appendChild(textarea);
  const previousFocus = document.activeElement;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (!document.execCommand('copy')) throw new Error('Copy failed');
  } finally {
    textarea.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}
