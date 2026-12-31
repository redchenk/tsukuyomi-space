import { readFileSync } from 'node:fs';

const projectRoot = new URL('../', import.meta.url);

// Some CDN rules ignore query strings. Put brand files in the immutable build
// instead of relying on ?v=... to refresh cached favicon / PWA URLs.
export function fingerprintedBrandAssets(englishSite = false) {
  return {
    name: 'tsukuyomi-fingerprinted-brand-assets',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const replacements = new Map();
      for (const path of ['favicon.ico', ...[32, 180, 192, 512].map(size => `assets/icons/icon-${size}.png`)]) {
        const name = path.split('/').at(-1);
        const reference = this.emitFile({ type: 'asset', name, source: readFileSync(new URL(path, projectRoot)) });
        replacements.set('/' + path, '/' + this.getFileName(reference));
      }
      const manifest = JSON.parse(readFileSync(new URL('./site.webmanifest', projectRoot), 'utf8'));
      for (const icon of manifest.icons) icon.src = replacements.get(icon.src.split('?')[0]);
      if (englishSite) {
        manifest.name = 'Tsukuyomi Space';
        manifest.short_name = 'Tsukuyomi';
        manifest.description = 'Stories, community, fan art, pixel art and the Tsukimi Yachiyo Live2D room.';
        manifest.lang = 'en';
      }
      // Both public asset origins serve .json as JSON but .webmanifest as octet-stream.
      const reference = this.emitFile({ type: 'asset', name: 'site-manifest.json', source: JSON.stringify(manifest, null, 2) });
      replacements.set('/site.webmanifest', '/' + this.getFileName(reference));
      // Keep the tiny boot controller independent of the application module graph.
      const boot = this.emitFile({ type: 'asset', name: 'boot-splash.js', source: readFileSync(new URL('./src/frontend/boot-splash.js', projectRoot), 'utf8') });
      replacements.set('/boot-splash.js', '/' + this.getFileName(boot));
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset') throw new Error('Missing frontend HTML for brand assets');
      let html = String(index.source);
      for (const [original, replacement] of replacements) {
        html = html.replaceAll(original + '?v=sakura-20261004', replacement).replaceAll(original, replacement);
      }
      // The English host has no /editorial middleware. Let its renderer pick
      // the current standalone assets even when serving cached topic HTML.
      if (englishSite) {
        const topicAsset = name => {
          const source = readFileSync(new URL('./backend/seo/' + name, projectRoot));
          return '/' + this.getFileName(this.emitFile({ type: 'asset', name, source }));
        };
        const css = topicAsset('editorial-document.css');
        const js = topicAsset('editorial-theme.js');
        html = html.replace('<html lang="en"', `<html lang="en" data-topic-css="${css}" data-topic-js="${js}"`);
      }
      const chatPage = Object.values(bundle).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith('/CommunityChatPage.vue'));
      const chatStyle = Object.keys(bundle).find(name => /(?:^|\/)chatroom-[^/]+\.css$/.test(name));
      if (chatPage && chatStyle) {
        const bootTag = '<script defer src="' + replacements.get('/boot-splash.js') + '"';
        html = html.replace(bootTag, '<script defer data-chat-module="/' + chatPage.fileName + '" data-chat-style="/' + chatStyle + '" src="' + replacements.get('/boot-splash.js') + '"');
      }
      index.source = html;
    }
  };
}
