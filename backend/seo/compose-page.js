const { parseDocument, DomUtils } = require('htmlparser2');
const { safeJsonForHtml } = require('../services/html-sanitizer');

// Keep public text and links readable during boot. With scripting enabled
// the HTML preload scanner must not fetch a second set of full-size images
// or players before the application has chosen the appropriate rendition.
function readingView(body) {
    if (!/<(?:img|picture|iframe|video|audio)\b/i.test(body)) return body;
    const tree = parseDocument(body, { withStartIndices: true, withEndIndices: true });
    const media = DomUtils.findAll(node => ['img', 'picture', 'iframe', 'video', 'audio'].includes(node.name), tree.children);
    let offset = 0;
    const parts = [];
    for (const player of media) {
        if (player.startIndex < offset || player.endIndex == null) continue;
        parts.push(body.slice(offset, player.startIndex), '<noscript>', body.slice(player.startIndex, player.endIndex + 1), '</noscript>');
        offset = player.endIndex + 1;
    }
    return parts.join('') + body.slice(offset);
}

function composePage(indexHtml, renderedHtml) {
    if (!indexHtml) return renderedHtml;
    const head = renderedHtml.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
    const body = renderedHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
    const metadata = (head.match(/<title>[\s\S]*?<\/title>|<meta\b[^>]*>|<link\b[^>]*>|<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi) || [])
        .filter(tag => !/charset=|name="viewport"|rel="icon"|rel="apple-touch-icon"/i.test(tag))
        .map(tag => tag.replace(/<script /i, '<script data-seo-json="page" ')).join('\n');
    const stripped = indexHtml
        .replace(/<title>[\s\S]*?<\/title>/gi, '')
        .replace(/<meta\b[^>]*(?:name="(?:description|keywords|robots|twitter:[^"]*)"|property="og:[^"]*")[^>]*>/gi, '')
        .replace(/<link\b[^>]*rel="(?:canonical|alternate)"[^>]*>/gi, '')
        .replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, '');
    // Fallback styles are scoped and cannot affect the interactive site.
    const styles = '<style>[data-seo-fallback]{max-width:1100px;margin:0 auto;padding:clamp(16px,4vw,48px) 24px;line-height:1.8;color:var(--text-main,#30334d);background:var(--card-bg,#fff);border:1px solid var(--border-color,#e3dff1);border-radius:24px;font-family:system-ui,sans-serif}[data-seo-fallback] img{max-width:100%;height:auto}[data-seo-fallback] .grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}[data-seo-fallback] a{color:var(--primary,#7457ad)}[data-seo-fallback] .card{padding:16px;border:1px solid var(--border-color,#e3dff1);border-radius:20px}[data-seo-fallback] .actions{display:flex;gap:16px;flex-wrap:wrap}</style>';
    return stripped.replace('</head>', () => `${metadata}\n${styles}</head>`)
        .replace(/<div\s+id=["']app["']\s*>\s*<\/div>/i, () => `<div id="app"><div data-seo-fallback>${readingView(body)}</div></div>`);
}

function addDiscovery(html) {
    const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1];
    if (!canonical) return html;
    const parsed = new URL(canonical.replace(/&amp;/g, '&'));
    const origin = parsed.origin;
    const pathname = parsed.pathname + parsed.search;
    const website = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${origin}/#website`, name: '月读空间', alternateName: 'Tsukuyomi Space', url: `${origin}/`, inLanguage: 'zh-CN' };
    const title = html.match(/<title>([^<]*)<\/title>/i)?.[1] || '';
    const pageName = DomUtils.textContent(parseDocument(title)).replace(/ \| 月读空间$/, '');
    const breadcrumb = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: '月读空间', item: `${origin}/` }, ...(pathname === '/' ? [] : [{ '@type': 'ListItem', position: 2, name: pageName || '公开内容', item: parsed.href }])] };
    const scripts = [website, breadcrumb].map((value, i) => `<script type="application/ld+json" data-seo-json="${i ? 'breadcrumb' : 'website'}">${safeJsonForHtml(value)}</script>`).join('\n');
    const alternates = ['zh-Hans', 'en', 'x-default'].map((lang, i) => `<link rel="alternate" hreflang="${lang}" href="${i ? 'https://tsukuyomi-space.com' : origin}${pathname.replace(/&/g, '&amp;')}">`).join('\n');
    const paired = (Object.hasOwn(require('../../shared/seo-pages.json'), pathname)
        && !['/privacy', '/delete-account'].includes(pathname)) || /^\/(?:topics\/[a-z0-9-]+|wiki\/(?:characters|terms)\/[a-z0-9-]+)$/.test(pathname);
    return html.replace('</head>', () => `${scripts}\n${paired ? alternates : ''}\n<link rel="alternate" type="application/rss+xml" title="月读空间公开动态" href="${origin}/rss.xml"></head>`);
}
module.exports = { composePage, addDiscovery };
