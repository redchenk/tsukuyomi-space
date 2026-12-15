// Capture only fields supported by the public share API. The precise position,
// location source, cache keys and provider metadata stay out of the payload.
import environment from '../../../../shared/room-environment.cjs';

function place(value, limit) {
  const text = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return ['', '未知', '月读空间', '等待定位授权'].includes(text) ? '' : text.slice(0, limit);
}

export function publicScene(raw = {}, scope = 'hidden') {
  const scene = environment.sceneConditions(raw);
  for (const key of ['temperature', 'windSpeed']) {
    const value = environment.toFiniteNumber(raw[key]);
    if (value !== null) scene[key] = value;
  }
  if (raw.musicTitle) scene.musicTitle = String(raw.musicTitle).slice(0, 100);
  const city = place(raw.city, 60);
  const address = place(raw.address, 160);
  if (city && (scope === 'city' || scope === 'address')) scene.city = city;
  if (scope === 'address' && address && address !== city) scene.address = address;
  return scene;
}
