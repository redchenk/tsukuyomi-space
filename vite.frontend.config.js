import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import englishPageCopy from './shared/seo-pages-en.json';
import guide from './shared/public-guide.cjs';
import { fingerprintedBrandAssets } from './scripts/brand-assets.mjs';
import { settingsPanels } from './scripts/settings-panels.mjs';
import { artworkSizes } from './scripts/artwork-sizes.mjs';
import { precompressAssets } from './scripts/precompress.mjs';
import { browserCssCompat } from './scripts/browser-css-compat.mjs';
import { interfaceLocalization } from './scripts/i18n-plugin.mjs';
import { fileURLToPath, URL } from 'node:url';
import { existsSync } from 'node:fs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const frontendRoot = fileURLToPath(new URL('./src/frontend', import.meta.url));

function englishSiteHtml(englishSite) {
  return {
    name: 'tsukuyomi-english-site-html',
    generateBundle() {
      // Public HTML comes from the English rendering service. Static discovery
      // files need to live alongside the shell on the overseas host.
      if (englishSite) this.emitFile({ type: 'asset', fileName: 'llms.txt', source: guide.publicGuide('en') });
    },
    transformIndexHtml(html) {
      if (!englishSite) return html;
      const { title, description } = englishPageCopy['/'];
      const keywords = 'Tsukuyomi Space, Cosmic Princess Kaguya wiki, Yachiyo Runami, Live2D AI, anime fan wiki, fan art gallery, pixel art community';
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
        '<meta property="og:locale" content="en_US">',
        '<link rel="alternate" hreflang="en" href="https://tsukuyomi-space.com/">',
        '<link rel="alternate" hreflang="zh-Hans" href="https://yachiyo.hk/">',
        '<link rel="alternate" hreflang="x-default" href="https://tsukuyomi-space.com/">'
      ].join('\n    ');
      return html
        .replace(/<html\s+lang="[^"]*"/, '<html lang="en"')
        .replaceAll('https://yachiyo.hk', 'https://tsukuyomi-space.com')
        .replace('<span class="site-wordmark">月读空间</span>', '<span class="site-wordmark">Tsukuyomi Space</span>')
        .replace('重新加载 · Reload', 'Reload')
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
        .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${description}">`)
        .replace(/<meta\s+name="keywords"[^>]*>/i, `<meta name="keywords" content="${keywords}">`)
        .replace(/<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="noindex,follow">')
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
    plugins: [interfaceLocalization(), artworkSizes(), settingsPanels(), vue(), englishSiteHtml(englishSite), fingerprintedBrandAssets(englishSite), precompressAssets()],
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
              // Cache the stable Three.js primitives independently from the
              // lazily loaded shrine renderer, shaders and authored geometry.
              { name: 'three-core', test: /\/node_modules\/three\/build\/three\.core\.js$/, priority: 20, includeDependenciesRecursively: false },
              { name: 'index', test: /\/src\/frontend\/main\.js$/, includeDependenciesRecursively: true }
            ]
          }
        }
      }
    }
  };
});
