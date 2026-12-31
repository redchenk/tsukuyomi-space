import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { artworkSizes } from '../scripts/artwork-sizes.mjs';
import { fingerprintedBrandAssets } from '../scripts/brand-assets.mjs';

function render(englishSite = false) {
  const assets = new Map();
  const context = {
    emitFile(asset) {
      const reference = String(assets.size);
      const hash = createHash('sha256').update(asset.source).digest('hex').slice(0, 12);
      const dot = asset.name.lastIndexOf('.');
      assets.set(reference, { ...asset, fileName: `assets/${asset.name.slice(0, dot)}-${hash}${asset.name.slice(dot)}` });
      return reference;
    },
    getFileName(reference) { return assets.get(reference).fileName; }
  };
  const template = readFileSync(new URL('../src/frontend/index.html', import.meta.url), 'utf8');
  // The English HTML transform runs before the post-build asset plugin.
  const source = englishSite ? template.replace('<html lang="zh-CN"', '<html lang="en"') : template;
  const bundle = { 'index.html': { type: 'asset', source } };
  fingerprintedBrandAssets(englishSite).generateBundle.call(context, {}, bundle);
  return { html: bundle['index.html'].source, assets: [...assets.values()] };
}

test('HTML icons and manifest use content-addressed files even when CDN ignores queries', () => {
  const { html, assets } = render();
  assert.equal(assets.length, 7);
  assert.doesNotMatch(html, /(?:favicon\.ico|assets\/icons\/icon-\d+\.png|site\.webmanifest)(?:\?v=|["<])/);
  for (const name of ['favicon.ico', 'icon-32.png', 'icon-180.png', 'site-manifest.json', 'boot-splash.js']) {
    assert.ok(html.includes('/' + assets.find(asset => asset.name === name).fileName));
  }
  assert.match(html, /<link rel="manifest" href="\/assets\/site-manifest-[a-f0-9]+\.json"/);
  const boot = assets.find(asset => asset.name === 'boot-splash.js');
  assert.equal(boot.source, readFileSync(new URL('../src/frontend/boot-splash.js', import.meta.url), 'utf8'));
  for (const asset of assets.filter(asset => asset.name !== 'site-manifest.json' && asset.name !== 'boot-splash.js')) {
    const original = asset.name === 'favicon.ico' ? '../favicon.ico' : '../assets/icons/' + asset.name;
    assert.deepEqual(asset.source, readFileSync(new URL(original, import.meta.url)));
  }
});

test('PWA icons resolve to emitted files and scope stays at the site root', () => {
  const { assets } = render();
  const manifest = JSON.parse(assets.find(asset => asset.name === 'site-manifest.json').source);
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.start_url, '/');
  for (const icon of manifest.icons) {
    assert.ok(assets.some(asset => '/' + asset.fileName === icon.src));
    assert.ok(!icon.src.includes('?'));
  }
});

test('overseas manifest is English while emitted icon bytes stay identical', () => {
  const domestic = render();
  const overseas = render(true);
  const manifest = JSON.parse(overseas.assets.find(asset => asset.name === 'site-manifest.json').source);
  assert.equal(manifest.lang, 'en');
  assert.equal(manifest.name, 'Tsukuyomi Space');
  const topicNames = ['editorial-document.css', 'editorial-theme.js'];
  const shared = overseas.assets.filter(asset => !topicNames.includes(asset.name));
  assert.deepEqual(shared.map(asset => asset.name), domestic.assets.map(asset => asset.name));
  for (const [i, asset] of shared.entries()) {
    if (asset.name !== 'site-manifest.json') assert.deepEqual(asset, domestic.assets[i]);
  }
});

test('the English shell identifies both standalone topic assets without loading them', () => {
  const { html, assets } = render(true);
  assert.equal(assets.length, 9);
  for (const [kind, name] of [['css', 'editorial-document.css'], ['js', 'editorial-theme.js']]) {
    const asset = assets.find(item => item.name === name);
    assert.deepEqual(asset.source, readFileSync(new URL('../backend/seo/' + name, import.meta.url)));
    assert.ok(html.includes(`data-topic-${kind}="/${asset.fileName}"`));
    assert.ok(!html.includes(`src="/${asset.fileName}"`) && !html.includes(`href="/${asset.fileName}"`));
  }
  assert.doesNotMatch(render().html, /data-topic-(?:css|js)=/);
});

test('the optional provider icon stays local, sharp at 3x, and falls back to the PNG without the resizer', async () => {
  const file = fileURLToPath(new URL('../src/frontend/assets/icons/google-login.png', import.meta.url));
  const plugin = artworkSizes();
  const hooks = { addWatchFile(input) { assert.equal(input, file); } };
  assert.equal(await plugin.load.call(hooks, file), null);
  const result = await plugin.load.call(hooks, file + '?provider-icon');
  let sharp;
  try { sharp = createRequire(import.meta.url)('sharp'); } catch { /* Optional dependency. */ }
  if (!sharp) {
    assert.equal(result, null);
    return;
  }
  const icon = result.match(/^export default "data:image\/webp;base64,([a-z0-9+/=]+)";$/i);
  assert.ok(icon);
  const bytes = Buffer.from(icon[1], 'base64');
  assert.ok(bytes.length < readFileSync(file).length);
  const info = await sharp(bytes).metadata();
  assert.equal(info.width, 60);
  assert.ok(info.height >= 60);
  assert.equal(info.hasAlpha, true);
});
