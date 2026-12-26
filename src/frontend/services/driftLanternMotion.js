export const FILM = Object.freeze({
  ignite: 400,
  shore: 1890,
  arrival: 2760,
  zoom: 2820,
  cover: 3630,
  end: 4050
});

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a, b, t) => a + (b - a) * t;
const progress = (t, a, b) => clamp((t - a) / (b - a));
const smooth = t => t * t * (3 - 2 * t);
const cubic = (a, b, c, d, t) => {
  const s = 1 - t;
  return s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
};

export function lakeIgnition(time) {
  return time < FILM.ignite ? Math.sin(progress(time, 0, FILM.ignite) * Math.PI) ** 2 : 0;
}

// The image coordinates are measured on the desktop and portrait paintings.
// Convert them through the same object-fit crop as the visible picture.
export function measureLakeFilm(image, anchor, objectPosition, viewport) {
  const portrait = image.naturalHeight > image.naturalWidth;
  const art = portrait
    ? { moonX: .882, moonY: .233, radius: .083, shoreY: .462 }
    : { moonX: .736, moonY: .119, radius: .0475, shoreY: .444 };
  const ratio = Math.max(image.width / image.naturalWidth, image.height / image.naturalHeight);
  const position = objectPosition.split(/\s+/).map(value => {
    if (value === 'top' || value === 'left') return 0;
    if (value === 'bottom' || value === 'right') return 1;
    return value.endsWith('%') ? parseFloat(value) / 100 : .5;
  });
  const width = image.naturalWidth * ratio;
  const height = image.naturalHeight * ratio;
  const draw = {
    x: image.left + (image.width - width) * (position[0] ?? .5),
    y: image.top + (image.height - height) * (position[1] ?? .5),
    width, height
  };
  const moon = { x: draw.x + width * art.moonX, y: draw.y + height * art.moonY, radius: width * art.radius };
  const start = { x: anchor.left + anchor.width / 2, y: anchor.top };
  const shore = {
    x: clamp(moon.x - image.width * .009, image.left + 14, image.right - 14),
    y: Math.min(start.y - 14, draw.y + height * art.shoreY + (portrait ? 8 : 12))
  };
  return {
    image, draw, moon, start, shore, portrait,
    sway: Math.min(image.width * .041, 56),
    lanternWidth: anchor.width,
    viewport
  };
}

// Distance and apparent height share one vanishing point. The current
// accelerates away from the pier, then loses speed with the water's depth.
export function lakeWaterPoint(time, geometry) {
  const { start, shore, sway } = geometry;
  const raw = progress(time, FILM.ignite, FILM.shore);
  const drift = smooth(raw);
  const depth = 1 / (1 + 4.6 * drift);
  const u = (1 - depth) / (1 - 1 / 5.6);
  const roll = Math.sin(raw * Math.PI * 4.5) * Math.sin(raw * Math.PI);
  return {
    x: mix(start.x, shore.x, u) + Math.sin(u * Math.PI * 2) * sway * .29,
    y: mix(start.y, shore.y, u) + roll * depth * 3,
    size: depth,
    rotation: roll * .061,
    yaw: .23 + u * 1.16 + Math.sin(raw * Math.PI * 3.3) * .18
  };
}

export function lakeLightPoint(time, { moon, shore, sway, lanternWidth }) {
  const t = smooth(progress(time, FILM.shore - 80, FILM.arrival));
  const base = shore.y - lanternWidth * .09;
  return {
    x: cubic(shore.x, shore.x - sway * 2.5, moon.x + sway * 1.18, moon.x, t),
    y: cubic(base, mix(base, moon.y, .27), mix(base, moon.y, .74), moon.y, t)
  };
}

export function lakeCamera(time, { moon, viewport }) {
  // Match the static and moving paintings before moving the focal point.
  const t = progress(time, FILM.zoom, FILM.cover);
  const push = t * t * (2 - t);
  const reach = Math.hypot(viewport.width, viewport.height) / Math.max(1, moon.radius * 2);
  return {
    x: mix(moon.x, viewport.width / 2, smooth(clamp(t * 1.32))),
    y: mix(moon.y, viewport.height / 2, smooth(clamp(t * 1.32))),
    scale: Math.pow(reach * 1.13, push),
    reveal: smooth(progress(time, 0, FILM.ignite + 140)),
    veil: time < FILM.cover
      ? smooth(progress(time, FILM.zoom + 380, FILM.cover))
      : 1 - smooth(progress(time, FILM.cover + 45, FILM.end))
  };
}
