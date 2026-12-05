// Apply the preference shared with the Vue shell before a standalone page paints.
(() => {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('tsukuyomi_theme') === 'dark' ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
})();
