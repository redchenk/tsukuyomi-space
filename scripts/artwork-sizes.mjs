import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const variants = new Map([
  // A 28px dock icon with 3x density and extra portrait height.
  ['dock-avatar', { height: 112, quality: 84 }],
  // The chat UI crops to 350% for the face (64px at 2x).
  ['chat-avatar', { width: 480, quality: 88 }],
  ['share-cover', { width: 1200, quality: 85 }],
  ['app-badge', { width: 320, quality: 90 }],
  ['room-guide', { width: 800, quality: 86 }],
  ['scene-tile', { width: 240, quality: 78 }],
  ['auth-cover', { width: 880, height: 1080, quality: 84 }],
  // Provider buttons use 18–20 CSS pixels. Bundle the 3x icon with that
  // optional module, without adding a separate image request on sign-in.
  ['provider-icon', { width: 60, lossless: true, inline: true }],
  // Seasonal paper is behind an 83–92% opaque veil.
  ['paper', { width: 960, quality: 70 }],
  ['banner', { width: 832, quality: 82 }],
  // The historic comparison plates have browser and app side-by-side.
  // Serve only the native half until someone opens the full comparison.
  ['native-desktop', { extract: { left: 1450, top: 46, width: 1400, height: 960 }, width: 1240, quality: 86 }],
  ['native-mobile', { extract: { left: 406, top: 46, width: 390, height: 844 }, width: 390, quality: 86 }]
]);

// Generate only explicitly requested sizes. Keep the original imports for
// full-screen illustrations, the Room, dev servers and builds without sharp.
export function artworkSizes() {
  return {
    name: 'tsukuyomi-artwork-sizes',
    apply: 'build',
    enforce: 'pre',
    async load(id) {
      const [file, key] = id.split('?');
      if (!/\.(?:webp|png)$/i.test(file) || !variants.has(key)) return null;
      let sharp;
      try { sharp = require('sharp'); }
      catch { return null; }
      this.addWatchFile(file);
      const { quality, lossless, inline, extract, ...size } = variants.get(key);
      const image = sharp(file);
      if (extract) image.extract(extract);
      const source = await image.resize({ ...size, withoutEnlargement: true })
        .webp({ quality, lossless, effort: 5 }).toBuffer();
      if (inline) return 'export default "data:image/webp;base64,' + source.toString('base64') + '";';
      const name = path.parse(file).name + '-' + key + '.webp';
      const reference = this.emitFile({ type: 'asset', name, source });
      return 'export default import.meta.ROLLUP_FILE_URL_' + reference + ';';
    }
  };
}
