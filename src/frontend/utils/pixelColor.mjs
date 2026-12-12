import { colorToString, convertToHsb, parseColor, setChannelValues } from 'reka-ui';

// Canvas storage accepts only opaque six-digit colors. Reka also understands
// shorthand and alpha values, which are not valid palette entries here.
export function normalizeHexColor(value, fallback = null) {
  const color = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^#[\da-f]{6}$/.test(color) ? color : fallback;
}

export function paletteColor(value, previous) {
  const hex = normalizeHexColor(value, '#000000');
  // Keep sub-pixel precision and hue for gray/black while dragging.
  if (previous && colorToString(previous) === hex) return previous;
  const color = convertToHsb(parseColor(hex));
  return previous && !color.s ? { ...color, h: previous.h } : color;
}

export function paletteHex({ h, s, b }) {
  return colorToString(setChannelValues({ space: 'hsb', h: 0, s: 0, b: 0, alpha: 1 }, [
    { channel: 'hue', value: (h % 360 + 360) % 360 },
    { channel: 'saturation', value: s },
    { channel: 'brightness', value: b }
  ]));
}
