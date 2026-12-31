// Keep Safari's native controls and toolbar in sync with the effective palette.
export function syncThemeColor() {
  const root = document.documentElement;
  if (root.dataset.theme) document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', root.dataset.theme);
  requestAnimationFrame(() => {
    const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
    if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  });
}
