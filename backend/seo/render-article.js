const config = require('../config');
const { articleSearch } = require('./article-search');
const pageCopy = require('../../shared/seo-pages.json');
const { renderMarkdown: renderMarkdownContent } = require('../../shared/markdown.cjs');
const { renderMediaCard, renderIframeEmbed, sanitizeMarkdownUrl } = require('../../shared/markdown-media.cjs');
const markdownStyles = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../shared/article-markdown.css'), 'utf8');
const { safeJsonForHtml, sanitizeRenderedHtml } = require('../services/html-sanitizer');

const SITE_NAME = '月读空间';
const DEFAULT_DESCRIPTION = '月读空间是一个融合文章、留言广场、Live2D 房间与互动工具的二次元个人站。';
const DEFAULT_IMAGE = `${config.publicSiteUrl}/assets/icons/icon-512.png`;
const TOPIC_LINKS = [
    { href: '/topics/chou-kaguya-hime', title: '超时空辉夜姬资源', text: '小说、电影、二创与图库入口' },
    { href: '/topics/yachiyo-live2d', title: '八千代 Live2D 房间', text: 'Live2D、语音与角色互动体验' },
    { href: '/topics/ai-character-room', title: '月读空间 AI 角色互动', text: 'AI 聊天、TTS、记忆与房间设置' },
    { href: '/topics/kaguya-yachiyo', title: '超时空辉夜姬 八千代', text: '八千代相关内容与现实锚点' },
    { href: '/topics/cosmic-princess-kaguya-wiki', title: '角色与世界观 Wiki', text: '全部角色、设定和音乐词条' },
    { href: '/topics/pixel-art-community', title: '192×108 在线像素画', text: '像素创作、分享、点赞与导出' }
];

function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
    return escapeHtml(value).replace(/`/g, '&#96;');
}

function stripMarkdown(value) {
    return String(value || '')
        .replace(/^::(?:bilibili|media|iframe)\[([^\]]*)]\([^)]+\)\s*$/gim, '$1')
        .replace(/!\[[^\]]*]\([^)]+\)/g, '')
        .replace(/\[[^\]]+]\([^)]+\)/g, match => match.replace(/^\[|\]\([^)]+\)$/g, ''))
        .replace(/[#>*_`~|]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function plainArticleContent(article) {
    if (article?.content_format === 'block') {
        try {
            const blocks = JSON.parse(String(article.content || '[]'));
            if (Array.isArray(blocks)) {
                return blocks.map(block => block?.text || block?.content || block?.title || block?.description || block?.url || '').join('\n\n');
            }
        } catch (_) {
            return article.content || '';
        }
    }
    if (article?.content_format === 'html') {
        return String(article.content || '').replace(/<[^>]+>/g, ' ');
    }
    return article?.content || '';
}

function renderBlockContent(content) {
    let blocks = [];
    try {
        blocks = JSON.parse(String(content || '[]'));
    } catch (_) {
        return renderMarkdownContent(content);
    }
    if (!Array.isArray(blocks)) return '';
    return sanitizeRenderedHtml(blocks.map(block => {
        const type = String(block?.type || '').toLowerCase();
        const text = block?.text || block?.content || block?.title || block?.description || '';
        const url = sanitizeMarkdownUrl(block?.url || '');
        if (type === 'heading') return `<h2>${escapeHtml(text)}</h2>`;
        if (type === 'image' && url) return `<figure class="markdown-image"><img src="${escapeAttr(url)}" alt="${escapeAttr(block?.alt || text)}" loading="lazy" decoding="async"></figure>`;
        if ((type === 'video' || type === 'audio') && url) return renderMediaCard(url, text, type);
        if (type === 'iframe' && url) return renderIframeEmbed(url, text || '嵌入内容', block?.height || '');
        return renderMarkdownContent(text);
    }).join('\n'));
}

function renderArticleBody(article) {
    const content = article?.content || '';
    if (article?.content_format === 'html') {
        return sanitizeRenderedHtml(content, { imageContext: `《${article.title}》正文配图` });
    }
    if (article?.content_format === 'block') {
        return renderBlockContent(content);
    }
    return renderMarkdownContent(content);
}

function parseTags(value) {
    if (Array.isArray(value)) return value.filter(Boolean).map(String);
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.filter(Boolean).map(String);
    } catch (_) {
        // Support older comma-separated tag values.
    }
    return String(value).split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
}

function absoluteUrl(pathname) {
    if (!pathname) return config.publicSiteUrl;
    if (/^https?:\/\//i.test(pathname)) return pathname;
    return `${config.publicSiteUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function articlePath(article) {
    return `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}`;
}

function articleUrl(article) {
    return absoluteUrl(articlePath(article));
}

function renderPlainContent(content, limit = 12) {
    return stripMarkdown(content)
        .split(/\n{2,}/)
        .map(line => line.trim())
        .filter(Boolean)
        .slice(0, limit)
        .map(line => `<p>${escapeHtml(line)}</p>`)
        .join('\n');
}

function isoDate(value) {
    if (!value) return undefined;
    const text = String(value);
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00Z` : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : text.replace(' ', 'T') + 'Z');
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function articleSchema(article, description) {
    const url = articleUrl(article);
    const tags = parseTags(article.tags);
    return {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: article.title,
        description,
        image: [absoluteUrl(article.cover_image || DEFAULT_IMAGE)],
        datePublished: isoDate(article.published_at || article.created_at || article.publish_date),
        dateModified: isoDate(article.updated_at || article.published_at || article.created_at || article.publish_date),
        author: (article.author_nickname || article.author_username) ? {
            '@type': 'Person',
            name: article.author_nickname || article.author_username,
            ...(article.author_username ? { url: absoluteUrl(`/users/${encodeURIComponent(article.author_username)}`) } : {})
        } : undefined,
        publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            logo: {
                '@type': 'ImageObject',
                url: DEFAULT_IMAGE
            }
        },
        mainEntityOfPage: url,
        inLanguage: 'zh-CN',
        keywords: tags.join(','),
        articleSection: article.category || ''
    };
}

function renderArticleHtml(article, search = articleSearch(article)) {
    const title = search.title.includes(SITE_NAME) ? search.title : `${search.title} | ${SITE_NAME}`;
    const { description } = search;
    const url = articleUrl(article);
    const image = absoluteUrl(article.cover_image || DEFAULT_IMAGE);
    const keywords = [...new Set([...parseTags(article.tags), article.category, article.title, '月读空间文章'].filter(Boolean))];
    const body = renderArticleBody(article) || renderPlainContent(plainArticleContent(article) || article.excerpt || '');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="keywords" content="${escapeHtml(keywords.join(', '))}">
  <meta name="robots" content="${search.noindex ? 'noindex' : 'index'},follow">
  <link rel="canonical" href="${escapeHtml(url)}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/icon-180.png">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:image" content="${escapeHtml(image)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(image)}">
  <script type="application/ld+json">${safeJsonForHtml(articleSchema(article, description))}</script>
  <style>
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#24324a;background:#f7fbff;line-height:1.78}
    main{width:min(860px,calc(100% - 32px));margin:48px auto;padding:32px;border:1px solid rgba(132,167,205,.35);border-radius:24px;background:rgba(255,255,255,.84);box-shadow:0 24px 80px rgba(79,109,150,.14)}
    a{color:#3a5bb5} h1{margin:0 0 12px;font-size:clamp(2rem,5vw,3.4rem);line-height:1.18}.meta{color:#5f7088;margin-bottom:24px}.cover{width:100%;border-radius:18px;margin:20px 0;object-fit:cover}.summary{font-size:1.04rem;color:#40516c}.article-body{margin-top:26px}.article-body h1,.article-body h2,.article-body h3,.article-body h4{line-height:1.25;margin:1.5em 0 .55em}.article-body p{margin:0 0 1em}.article-body img,.article-body video{display:block;max-width:min(100%,720px);max-height:520px;margin:0 auto;border-radius:16px}.article-body audio{width:100%}.article-body figure{margin:24px 0}.article-body figcaption{margin-top:8px;text-align:center;color:#64748b;font-size:.92rem}.article-body pre{overflow:auto;padding:16px;border-radius:14px;background:#132035;color:#eef6ff}.article-body blockquote{margin:18px 0;padding:12px 16px;border-left:4px solid #8ea2ff;background:rgba(126,151,235,.1);border-radius:12px}.markdown-media-card-player,.markdown-iframe{display:grid;place-items:center}.markdown-iframe iframe{width:min(100%,720px);border:0;border-radius:16px}.enter{display:inline-flex;margin-top:24px;padding:10px 16px;border-radius:999px;background:#4d59ad;color:white;text-decoration:none}
    ${markdownStyles}
  </style>
</head>
<body>
  <main>
    <article>
      <h1>${escapeHtml(article.title)}</h1>
      <div class="meta">${escapeHtml(article.category || '文章')} · ${escapeHtml(article.published_at || article.created_at || article.publish_date || '')} · ${escapeHtml(article.author_nickname || article.author_username || '未署名')}</div>
      ${article.cover_image ? `<img class="cover" src="${escapeHtml(article.cover_image)}" alt="${escapeHtml(article.title)}" loading="eager" decoding="async">` : ''}
      <p class="summary"><strong>${escapeHtml(description)}</strong></p>
      <section class="article-body">
        ${body}
      </section>
      <a class="enter" href="${escapeHtml(articlePath(article))}#article-comments">查看评论与参与讨论</a>
    </article>
  </main>
</body>
</html>`;
}

function renderStageHtml(articles = []) {
    const title = `${pageCopy['/stage'].title} | ${SITE_NAME}`;
    const description = '浏览月读空间的文章、公告、技术记录、二创作品与创作日志，内容包括 Live2D、AI 角色、个人网站开发、二次元网页设计与日常记录。';
    const url = absoluteUrl('/stage');
    const itemList = articles.map((article, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: articleUrl(article),
        name: article.title
    }));
    const listHtml = articles.map(article => `
      <a class="card" href="${escapeHtml(articlePath(article))}">
        ${article.cover_image ? `<img src="${escapeHtml(article.cover_image)}" alt="${escapeHtml(article.title)}" loading="lazy" decoding="async">` : ''}
        <span class="meta">${escapeHtml(article.category || '文章')} · ${escapeHtml(article.published_at || article.created_at || article.publish_date || '')}</span>
        <h2>${escapeHtml(article.title)}</h2>
        <p>${escapeHtml(articleSearch(article).description)}</p>
      </a>
    `).join('');
    const topicHtml = TOPIC_LINKS.map(topic => `
      <a class="topic" href="${escapeAttr(topic.href)}">
        <strong>${escapeHtml(topic.title)}</strong>
        <span>${escapeHtml(topic.text)}</span>
      </a>
    `).join('');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="keywords" content="月读空间文章, 主舞台, 超时空辉夜姬二创, Live2D 技术, 创作日志">
  <meta name="robots" content="index,follow">
  <link rel="canonical" href="${escapeHtml(url)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:image" content="${escapeHtml(DEFAULT_IMAGE)}">
  <script type="application/ld+json">${safeJsonForHtml({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: title,
        description,
        url,
        inLanguage: 'zh-CN',
        mainEntity: {
            '@type': 'ItemList',
            itemListElement: itemList
        }
    })}</script>
  <style>
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#25314a;background:#f5f8ff;line-height:1.7}
    main{width:min(1060px,calc(100% - 32px));margin:48px auto}.hero{padding:32px;border:1px solid rgba(132,167,205,.32);border-radius:24px;background:rgba(255,255,255,.82);box-shadow:0 24px 80px rgba(79,109,150,.13)}
    h1{margin:0 0 10px;font-size:clamp(2rem,5vw,3.8rem);line-height:1.12}.topics{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:22px}.topic{display:grid;gap:4px;padding:14px;border:1px solid rgba(132,167,205,.28);border-radius:16px;background:rgba(255,255,255,.66);color:inherit;text-decoration:none}.topic span{color:#62708a;font-size:.92rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin-top:24px}.card{display:grid;gap:10px;min-height:210px;padding:18px;border:1px solid rgba(132,167,205,.28);border-radius:20px;background:rgba(255,255,255,.76);color:inherit;text-decoration:none;overflow:hidden}.card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:14px}.card h2{margin:0;font-size:1.12rem}.card p{margin:0;color:#62708a}.meta{color:#536179;font-size:.82rem}.enter{display:inline-flex;margin-top:18px;padding:10px 16px;border-radius:999px;background:#4d59ad;color:white;text-decoration:none}
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <h1>主舞台</h1>
      <p>${escapeHtml(description)}</p>
      <a class="enter" href="/stage?spa=1">进入互动主舞台</a>
      <nav class="topics" aria-label="月读空间专题入口">
        ${topicHtml}
      </nav>
    </section>
    <section class="grid" aria-label="月读空间文章列表">
      ${listHtml || '<p>暂时还没有公开文章。</p>'}
    </section>
  </main>
</body>
</html>`;
}

function renderTopicLandingHtml(topic, articles = [], galleryAssets = []) {
    const title = topic.title.includes(SITE_NAME) ? topic.title : `${topic.title} | ${SITE_NAME}`;
    const url = absoluteUrl(topic.path);
    const primaryImage = topic.image || (galleryAssets[0] ? galleryImageUrl(galleryAssets[0]) : DEFAULT_IMAGE);
    const articleCards = articles.slice(0, 12).map(article => `
      <a class="card" href="${escapeAttr(articlePath(article))}">
        ${article.cover_image ? `<img src="${escapeAttr(article.cover_image)}" alt="${escapeAttr(article.title)}" loading="lazy" decoding="async">` : ''}
        <span class="meta">${escapeHtml(article.category || '文章')} · ${escapeHtml(article.published_at || article.created_at || article.publish_date || '')}</span>
        <h2>${escapeHtml(article.title)}</h2>
        <p>${escapeHtml(articleSearch(article).description)}</p>
      </a>
    `).join('');
    const galleryHtml = galleryAssets.slice(0, 6).map((asset, index) => `
      <figure class="image-card">
        <img src="${escapeAttr(galleryImageUrl(asset))}" alt="${escapeAttr(galleryImageAlt(asset, index))}" loading="lazy" decoding="async">
      </figure>
    `).join('');
    const actionHtml = topic.actions.map(action => `<a class="action" href="${escapeAttr(action.href)}">${escapeHtml(action.label)}</a>`).join('');
    const schema = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: title,
        description: topic.description,
        url,
        inLanguage: 'zh-CN',
        keywords: topic.keywords.join(','),
        primaryImageOfPage: primaryImage,
        mainEntity: {
            '@type': 'ItemList',
            itemListElement: articles.slice(0, 12).map((article, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                url: articleUrl(article),
                name: article.title
            }))
        },
        breadcrumb: {
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: SITE_NAME, item: absoluteUrl('/') },
                { '@type': 'ListItem', position: 2, name: '专题', item: absoluteUrl('/stage') },
                { '@type': 'ListItem', position: 3, name: topic.title, item: url }
            ]
        }
    };

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(topic.description)}">
  <meta name="keywords" content="${escapeHtml(topic.keywords.join(','))}">
  <meta name="robots" content="index,follow,max-image-preview:large">
  <link rel="canonical" href="${escapeHtml(url)}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/icon-180.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(topic.description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:image" content="${escapeHtml(primaryImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(topic.description)}">
  <meta name="twitter:image" content="${escapeHtml(primaryImage)}">
  <script type="application/ld+json">${safeJsonForHtml(schema)}</script>
  <style>
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#24324a;background:#f6f9ff;line-height:1.72}
    main{width:min(1120px,calc(100% - 32px));margin:48px auto}.hero,.section{padding:30px;border:1px solid rgba(132,167,205,.32);border-radius:24px;background:rgba(255,255,255,.84);box-shadow:0 24px 80px rgba(79,109,150,.13)}.section{margin-top:22px}
    h1{margin:0 0 12px;font-size:clamp(2rem,5vw,3.7rem);line-height:1.12}h2{margin:0 0 14px}.lead{font-size:1.05rem;color:#43536e}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}.action{display:inline-flex;padding:10px 15px;border-radius:999px;background:#4d59ad;color:white;text-decoration:none}.points{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:20px}.point{padding:14px;border-radius:16px;background:rgba(126,151,235,.1);border:1px solid rgba(132,167,205,.24)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.card{display:grid;gap:10px;min-height:210px;padding:16px;border:1px solid rgba(132,167,205,.28);border-radius:18px;background:rgba(255,255,255,.76);color:inherit;text-decoration:none;overflow:hidden}.card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px}.card h2{font-size:1.08rem;margin:0}.card p{margin:0;color:#62708a}.meta{color:#536179;font-size:.82rem}.images{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.image-card{margin:0;overflow:hidden;border-radius:16px;background:#fff}.image-card img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <h1>${escapeHtml(topic.title)}</h1>
      <p class="lead">${escapeHtml(topic.description)}</p>
      <div class="actions">${actionHtml}</div>
      <div class="points">
        ${topic.points.map(point => `<div class="point">${escapeHtml(point)}</div>`).join('')}
      </div>
    </section>
    <section class="section">
      <h2>相关内容</h2>
      <div class="grid">${articleCards || '<p>相关内容正在整理中。</p>'}</div>
    </section>
    ${galleryHtml ? `<section class="section"><h2>图库影像</h2><div class="images">${galleryHtml}</div></section>` : ''}
  </main>
</body>
</html>`;
}

function galleryImageUrl(asset) {
    return absoluteUrl(asset?.display_url || asset?.access_url || asset?.url || '');
}

function galleryImageAlt(asset, index) {
    const metadata = asset?.metadata || {};
    return metadata.alt || metadata.title || metadata.description || `月读空间图库图片 ${index + 1}`;
}

function renderGalleryHtml(assets = []) {
    const title = `${pageCopy['/gallery'].title} | ${SITE_NAME}`;
    const description = pageCopy['/gallery'].description;
    const url = absoluteUrl('/gallery');
    const images = assets
        .filter(asset => asset?.url || asset?.display_url || asset?.access_url)
        .slice(0, 48);
    const primaryImage = images[0] ? galleryImageUrl(images[0]) : DEFAULT_IMAGE;
    const imageObjects = images.slice(0, 24).map((asset, index) => ({
        '@type': 'ImageObject',
        position: index + 1,
        contentUrl: galleryImageUrl(asset),
        name: galleryImageAlt(asset, index),
        uploadDate: asset.created_at || asset.updated_at || undefined
    }));
    const gridHtml = images.map((asset, index) => `
      <figure class="gallery-card">
        <img src="${escapeAttr(galleryImageUrl(asset))}" alt="${escapeAttr(galleryImageAlt(asset, index))}" loading="${index < 4 ? 'eager' : 'lazy'}" decoding="async">
      </figure>
    `).join('');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="keywords" content="月读空间图库, 超时空辉夜姬图片, 二次元插画, 公开图片画廊, 用户创作图片">
  <meta name="robots" content="index,follow,max-image-preview:large">
  <link rel="canonical" href="${escapeHtml(url)}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/icons/icon-180.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:image" content="${escapeHtml(primaryImage)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(primaryImage)}">
  <script type="application/ld+json">${safeJsonForHtml({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: title,
        description,
        url,
        inLanguage: 'zh-CN',
        primaryImageOfPage: primaryImage,
        mainEntity: {
            '@type': 'ImageGallery',
            name: title,
            image: imageObjects
        }
    })}</script>
  <style>
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#24324a;background:#f7fbff;line-height:1.7}
    main{width:min(1120px,calc(100% - 32px));margin:48px auto}.hero{padding:32px;border:1px solid rgba(132,167,205,.32);border-radius:24px;background:rgba(255,255,255,.84);box-shadow:0 24px 80px rgba(79,109,150,.13)}
    h1{margin:0 0 10px;font-size:clamp(2rem,5vw,3.8rem);line-height:1.12}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:24px}.gallery-card{margin:0;overflow:hidden;border-radius:20px;border:1px solid rgba(132,167,205,.26);background:#fff;box-shadow:0 18px 48px rgba(67,92,130,.11)}.gallery-card img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}.enter{display:inline-flex;margin-top:18px;padding:10px 16px;border-radius:999px;background:#4d59ad;color:white;text-decoration:none}
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <h1>图库</h1>
      <p>${escapeHtml(description)}</p>
      <a class="enter" href="/gallery?spa=1">进入互动图库</a>
    </section>
    <section class="grid" aria-label="月读空间公开图库">
      ${gridHtml || '<p>暂时还没有公开图库图片。</p>'}
    </section>
  </main>
</body>
</html>`;
}

function renderArticleSpaHtml(indexHtml, article) {
    const englishSite = /<html\s+lang="en"/i.test(indexHtml);
    const siteName = englishSite ? 'Tsukuyomi Space' : SITE_NAME;
    const search = articleSearch(article);
    const title = escapeHtml(`${englishSite ? article.title : search.title} | ${siteName}`);
    const description = escapeHtml(search.description);
    const url = escapeHtml(articleUrl(article));
    const image = escapeHtml(absoluteUrl(article.cover_image || DEFAULT_IMAGE));
    const metadata = articleSchema(article, search.description);
    metadata.inLanguage = englishSite ? 'en' : 'zh-CN';
    metadata.publisher.name = siteName;
    const schema = safeJsonForHtml(metadata);
    return String(indexHtml)
        .replace(/<meta\s+name="robots"[^>]*>/i, () => `<meta name="robots" content="${search.noindex ? 'noindex' : 'index'},follow">`)
        .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${title}</title>`)
        .replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${description}">`)
        .replace(/<link\s+rel="canonical"[^>]*>/i, () => `<link rel="canonical" href="${url}">`)
        .replace(/<meta\s+property="og:type"[^>]*>/i, '<meta property="og:type" content="article">')
        .replace(/<meta\s+property="og:title"[^>]*>/i, () => `<meta property="og:title" content="${title}">`)
        .replace(/<meta\s+property="og:description"[^>]*>/i, () => `<meta property="og:description" content="${description}">`)
        .replace(/<meta\s+property="og:url"[^>]*>/i, () => `<meta property="og:url" content="${url}">`)
        .replace(/<meta\s+property="og:image"[^>]*>/i, () => `<meta property="og:image" content="${image}">`)
        .replace(/<meta\s+name="twitter:title"[^>]*>/i, () => `<meta name="twitter:title" content="${title}">`)
        .replace(/<meta\s+name="twitter:description"[^>]*>/i, () => `<meta name="twitter:description" content="${description}">`)
        .replace(/<meta\s+name="twitter:image"[^>]*>/i, () => `<meta name="twitter:image" content="${image}">`)
        .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i, () => `<script type="application/ld+json">${schema}</script>`);
}

// Missing links must work before Vue loads, even without the frontend bundle.
// All page text and destinations are static. Never echo an invalid URL or share key.
function renderNotFoundHtml(kind = 'article') {
    const pages = {
        article: ['文章不存在', '这篇文章可能已经离开月读空间。', '/stage', '返回主舞台'],
        pixel: ['没有找到这幅像素画', '作品可能已撤下，你可以继续浏览其他作品。', '/pixel', '返回像素画工坊'],
        wiki: ['没有找到这个词条', '可以在百科总览中查找相关人物或设定。', '/wiki', '返回百科总览'],
        profile: ['无法查看这个主页', '链接可能已失效，或这个主页暂时不可用。', '/plaza', '返回广场'],
        share: ['无法打开这段对话', '分享链接可能不完整或已失效。', '/room', '进入房间']
    };
    const [title, description, href, label] = Object.hasOwn(pages, kind) ? pages[kind] : pages.article;
    return `<!DOCTYPE html>
<html lang="zh-CN"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex,nofollow"><title>${title} | 月读空间</title>
<style>
:root{color-scheme:light dark;--paper:#f7f9fc;--ink:#202b46;--muted:#626e84;--accent:#ac4d6d}
@media(prefers-color-scheme:dark){:root{--paper:#151923;--ink:#edf0f7;--muted:#b5bccb;--accent:#e5a4bc}}
body{display:grid;min-height:100vh;min-height:100svh;place-items:center;margin:0;background:var(--paper);color:var(--ink);font:1rem/1.75 system-ui,sans-serif}
main{width:min(32rem,86%);padding-block:3rem}small{color:var(--accent);letter-spacing:.12em}
h1{font:600 clamp(1.75rem,5vw,2.5rem)/1.35 "Songti SC",serif;margin:1rem 0 .5rem}p{color:var(--muted);margin:0 0 1.75rem}
a{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1.25rem;border-radius:99rem;background:var(--ink);color:var(--paper);text-decoration:none}
a:focus-visible{outline:2px solid var(--accent);outline-offset:4px}a:hover{text-decoration:underline;text-underline-offset:.25em}
</style></head>
<body><main><small>月读空间 · 404</small><h1>${title}</h1><p>${description}</p><a href="${href}">${label}</a></main></body></html>`;
}

module.exports = {
    articlePath,
    articleUrl,
    renderArticleHtml,
    renderArticleSpaHtml,
    renderGalleryHtml,
    renderStageHtml,
    renderTopicLandingHtml,
    renderNotFoundHtml
};
