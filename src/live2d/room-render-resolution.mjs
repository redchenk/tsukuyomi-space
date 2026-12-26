// Limit the oversized phone canvas's fill rate, not the source model/textures.
// Only a replacement stage after context loss gets a smaller backing store.
export function roomRenderPixelRatio({ width, height, devicePixelRatio = 1, mobile = false, recovering = false } = {}) {
  const nativeRatio = Math.max(1, Number(devicePixelRatio) || 1);
  if (!mobile && !recovering) return nativeRatio;
  const area = Math.max(1, (Number(width) || 1) * (Number(height) || 1));
  if (recovering) return Math.min(nativeRatio, 1.5, Math.sqrt(900_000 / area));
  return Math.min(nativeRatio, 2, Math.sqrt(2_000_000 / area));
}
