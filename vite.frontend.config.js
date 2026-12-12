import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import { browserCssCompat } from './scripts/browser-css-compat.mjs';
import { interfaceLocalization } from './scripts/i18n-plugin.mjs';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const frontendRoot = fileURLToPath(new URL('./src/frontend', import.meta.url));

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
        const reference = this.emitFile({ type: 'asset', name, source: readFileSync(new URL(path, import.meta.url)) });
        replacements.set('/' + path, '/' + this.getFileName(reference));
      }
      const manifest = JSON.parse(readFileSync(new URL('./site.webmanifest', import.meta.url), 'utf8'));
      for (const icon of manifest.icons) icon.src = replacements.get(icon.src.split('?')[0]);
      if (englishSite) {
        manifest.name = 'Tsukuyomi Space';
        manifest.short_name = 'Tsukuyomi';
        manifest.description = 'Stories, community, fan art, pixel art and the Tsukimi Yachiyo Live2D room.';
        manifest.lang = 'en';
      }
      const reference = this.emitFile({ type: 'asset', name: 'site.webmanifest', source: JSON.stringify(manifest, null, 2) });
      replacements.set('/site.webmanifest', '/' + this.getFileName(reference));
      // Keep the tiny boot controller independent of the application module graph.
      const boot = this.emitFile({ type: 'asset', name: 'boot-splash.js', source: readFileSync(new URL('./src/frontend/boot-splash.js', import.meta.url), 'utf8') });
      replacements.set('/boot-splash.js', '/' + this.getFileName(boot));
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset') throw new Error('Missing frontend HTML for brand assets');
      let html = String(index.source);
      for (const [original, replacement] of replacements) {
        html = html.replaceAll(original + '?v=sakura-20261004', replacement).replaceAll(original, replacement);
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

function englishSiteHtml(englishSite) {
  return {
    name: 'tsukuyomi-english-site-html',
    transformIndexHtml(html) {
      if (!englishSite) return html;
      const description = 'Explore the Cosmic Princess Kaguya fan wiki, Tsukimi Yachiyo Live2D AI room, translated articles, fan art, pixel art and community posts.';
      const title = 'Tsukuyomi Space | Live2D, Wiki and Creative Community';
      const keywords = 'Tsukuyomi Space, Cosmic Princess Kaguya wiki, Tsukimi Yachiyo, Live2D AI, anime fan wiki, fan art gallery, pixel art community';
      const structuredData = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': 'https://tsukuyomi-space.com/#website',
            name: 'Tsukuyomi Space',
            alternateName: 'Tsukuyomi Space English',
            url: 'https://tsukuyomi-space.com/',
            description,
            inLanguage: 'en'
          },
          {
            '@type': 'Organization',
            '@id': 'https://tsukuyomi-space.com/#organization',
            name: 'Tsukuyomi Space',
            url: 'https://tsukuyomi-space.com/',
            logo: 'https://tsukuyomi-space.com/assets/icons/icon-512.png'
          }
        ]
      });
      const additions = [
        '<meta http-equiv="content-language" content="en">',
        '<meta name="googlebot" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">',
        '<meta property="og:locale" content="en_US">',
        '<link rel="alternate" hreflang="en" href="https://tsukuyomi-space.com/">',
        '<link rel="alternate" hreflang="zh-Hans" href="https://yachiyo.hk/">',
        '<link rel="alternate" hreflang="x-default" href="https://tsukuyomi-space.com/">'
      ].join('\n    ');
      return html
        .replace(/<html\s+lang="[^"]*"/, '<html lang="en"')
        .replaceAll('https://yachiyo.hk', 'https://tsukuyomi-space.com')
        .replace('<p class="boot-splash-name">月读空间</p>', '<p class="boot-splash-name">Tsukuyomi Space</p>')
        .replace('重新加载 · Reload', 'Reload')
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
        .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${description}">`)
        .replace(/<meta\s+name="keywords"[^>]*>/i, `<meta name="keywords" content="${keywords}">`)
        .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">')
        .replace(/<link\s+rel="canonical"[^>]*>/i, '<link rel="canonical" href="https://tsukuyomi-space.com/">')
        .replace(/<meta\s+property="og:site_name"[^>]*>/i, '<meta property="og:site_name" content="Tsukuyomi Space">')
        .replace(/<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${title}">`)
        .replace(/<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${description}">`)
        .replace(/<meta\s+property="og:url"[^>]*>/i, '<meta property="og:url" content="https://tsukuyomi-space.com/">')
        .replace(/<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${title}">`)
        .replace(/<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${description}">`)
        .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i, `<script type="application/ld+json">${structuredData}</script>`)
        .replace('</head>', `    ${additions}\n</head>`);
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, projectRoot, '');
  const englishSite = String(process.env.VITE_SITE_LANGUAGE || env.VITE_SITE_LANGUAGE || '').trim() === 'en';

  return {
    root: frontendRoot,
    envDir: projectRoot,
    publicDir: false,
    define: {
      __TSUKUYOMI_ENGLISH_SITE__: JSON.stringify(englishSite)
    },
    plugins: [interfaceLocalization(), vue(), englishSiteHtml(englishSite), fingerprintedBrandAssets(englishSite)],
    resolve: {
      alias: {
        '@frontend': frontendRoot
      }
    },
    css: { postcss: { plugins: [browserCssCompat(projectRoot)] } },
    server: {
      fs: {
        allow: [projectRoot]
      },
      proxy: {
        '/api/chatroom/live': { target: process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000', ws: true },
        '^/api(?!/[^?]+\\.(?:js|mjs)(?:\\?|$))': (process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000'),
        '/lib': (process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000'),
        '/models': (process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000'),
        '/assets': {
          target: process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000',
          bypass(req) { if (existsSync(frontendRoot + decodeURIComponent(req.url.split('?')[0]))) return req.url; }
        },
        '/live2d-core.js': (process.env.TS_PREVIEW_API || 'http://127.0.0.1:3000')
      }
    },
    build: {
      target: ['chrome99', 'edge99', 'firefox102', 'safari15.4'],
      cssTarget: ['chrome99', 'edge99', 'firefox102', 'safari15.4'],
      modulePreload: {
        // WebKit 270357 can retain failed modulepreloads even after a reload.
        // These entrances expose a reload action. Retain CSS preloads but let
        // their scripts use normal module loading so retry can recover.
        resolveDependencies(filename, dependencies) {
          return /(?:^|\/)(?:Hub|Room)Page-/.test(filename)
            ? dependencies.filter(dependency => dependency.endsWith('.css'))
            : dependencies;
        }
      },
      outDir: fileURLToPath(new URL('./dist/frontend', import.meta.url)),
      emptyOutDir: true,
      cssCodeSplit: true,
      rollupOptions: {
        input: { index: frontendRoot + '/index.html', compat: frontendRoot + '/compat/index.html' },
        output: {
          // Keep Vue independently cacheable. Collect only the static dependency tree
          // of main.js. Routes, optional timelines and the WebGL renderer stay lazy.
          codeSplitting: {
            groups: [
              { name: 'vue-vendor', test: /\/node_modules\/(?:vue|@vue|vue-router)\//, priority: 20, includeDependenciesRecursively: false },
              { name: 'index', test: /\/src\/frontend\/main\.js$/, includeDependenciesRecursively: true }
            ]
          }
        }
      }
    }
  };
});
