// Apply the preference shared with the Vue shell before a standalone page paints.
(() => {
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  function refresh() {
    let mode;
    try { mode = localStorage.getItem('tsukuyomi_theme'); } catch { /* Use the device appearance. */ }
    const dark = mode === 'dark' || (mode !== 'light' && system?.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', document.documentElement.dataset.theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151923' : '#f7f9fc');
  }
  refresh();
  if (system?.addEventListener) system.addEventListener('change', refresh);
  else system?.addListener?.(refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', event => {
    if (!event.key || event.key === 'tsukuyomi_theme') refresh();
  });
  document.addEventListener('visibilitychange', refresh);
})();
