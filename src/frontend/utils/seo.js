import { documentLanguage } from '../i18n';
import pageCopy from '../../../shared/seo-pages.json';
import englishPageCopy from '../../../shared/seo-pages-en.json';
import { isEnglishSite } from './siteVariant';

const ENGLISH_SITE = isEnglishSite();
const SITE_NAME = ENGLISH_SITE ? 'Tsukuyomi Space' : '月读空间';
const SITE_URL = ENGLISH_SITE ? 'https://tsukuyomi-space.com' : 'https://yachiyo.hk';
const DEFAULT_DESCRIPTION = ENGLISH_SITE
  ? englishPageCopy['/'].description
  : '月读空间是一个融合文章、留言广场、Live2D 房间与互动工具的二次元个人站。';
const DEFAULT_IMAGE = `${SITE_URL}/assets/icons/icon-512.png`;
const DEFAULT_KEYWORDS = ENGLISH_SITE
  ? ['Tsukuyomi Space', 'Cosmic Princess Kaguya wiki', 'Yachiyo Runami', 'Live2D AI', 'anime fan wiki', 'fan art gallery', 'pixel art community']
  : ['月读空间', 'Tsukuyomi Space', '超时空辉夜姬', 'Live2D', '二次元个人站'];

const ENGLISH_ROUTE_SEO = Object.freeze({
  playTestApply: ['Google Play Test Application', 'Apply to test Tsukuyomi Space on Android. Follow the opt-in, installation and feedback guide.'],
  playTestAdmin: ['Google Play Test Applications', 'Private tester application management.'],
  access: ['Tsukuyomi Space | Live2D, Wiki and Creative Community', 'Enter Tsukuyomi Space and explore its Live2D room, creative wiki, articles, public gallery and pixel-art community.'],
  accessAlias: ['Tsukuyomi Space | Live2D, Wiki and Creative Community', 'Enter Tsukuyomi Space and explore its Live2D room, creative wiki, articles, public gallery and pixel-art community.'],
  hub: ['Central Hub', 'Browse the latest articles, gallery images, plaza messages, pixel art and updates from Yachiyo’s room.'],
  login: ['Sign in', 'Sign in to your Tsukuyomi Space account.'],
  register: ['Create account', 'Create a Tsukuyomi Space account.'],
  stage: ['Main Stage Articles', 'Browse public announcements, technical notes, fan works, translations and creative journals.'],
  article: ['Article', 'Read a public Tsukuyomi Space article and its comments.'],
  articleDetail: ['Article', 'Read a public Tsukuyomi Space article and its comments.'],
  wiki: ['Cosmic Princess Kaguya Wiki', 'Explore an unofficial fan archive of characters, music, releases and the world of Tsukuyomi.'],
  wikiCharacter: ['Character Entry', 'Read a character profile with history, relationships, music, images and sources.'],
  wikiTerm: ['World and Lore Entry', 'Explore terms, music and lore from the world of Tsukuyomi.'],
  room: ['Yachiyo Runami Live2D AI Room', 'Enter Yachiyo’s Live2D room for AI chat, voice, long-term memory and character knowledge.'],
  roomSettings: ['Room Settings', 'Configure the room’s LLM, TTS, MCP tools, knowledge base and long-term memory.'],
  live2d: ['Live2D Preview', 'Hidden Live2D preview page.'],
  plaza: ['Tsukuyomi Plaza', 'Browse public messages, join conversations and meet visitors and creators.'],
  friendLinks: ['Partner Sites', 'Discover approved independent sites, blogs and creative partners.'],
  friendLinkApply: ['Apply for a Link Exchange', 'Submit a partner-site application and check its review status.'],
  reality: ['About & Credits', 'Learn about the project’s sources, open-source work, privacy and limits of responsibility.'],
  editor: ['Article Editor', 'Edit and publish a Tsukuyomi Space article.'],
  attachments: ['Attachments', 'Manage article images and personal uploads.'],
  gallery: ['Public Gallery', 'Browse public illustrations, fan art, site images and other creative media.'],
  galleryManage: ['Manage Gallery', 'Manage images you uploaded to the public gallery.'],
  mine: ['My library', 'Your saved, liked and published articles and artwork.'],
  userCenter: ['User Center', 'Manage your Tsukuyomi Space account and profile.'],
  userProfile: ['Creator Profile', 'View a creator’s public profile, articles and connections.'],
  notifications: ['Notifications', 'View replies, likes and account notifications.'],
  admin: ['Content Management', 'Review articles, messages, gallery images and attachments.'],
  terminal: ['Administration Terminal', 'Tsukuyomi Space administration terminal.'],
  pixel: ['Moonlit Pixel Workshop | Online Pixel Art Editor', 'Create pixel art with multiple canvas sizes, brushes, fill tools and palettes. Import images, save drafts, export PNG files and share artwork with the community.'],
  game: ['Kaguya Run Rhythm Game', 'Play Kaguya Run with desktop keyboard, mobile touch and fullscreen controls.']
});

export function canonicalSeoPath(value = '/') {
  const url = new URL(value, SITE_URL);
  if (ENGLISH_SITE && /^\/articles\/\d+/.test(url.pathname)) return url.pathname.match(/^\/articles\/\d+/)[0];
  if (url.pathname === '/pixel' && /^[1-9]\d*$/.test(url.searchParams.get('art') || '')) return `/pixel?art=${url.searchParams.get('art')}`;
  if (url.pathname === '/stage') {
    const page = Number.parseInt(url.searchParams.get('page'), 10);
    return page > 1 ? `/stage?page=${Math.min(page, 10000)}` : '/stage';
  }
  return url.pathname;
}

function absoluteUrl(path = '/') {
  try {
    return new URL(path || '/', SITE_URL).toString();
  } catch (_) {
    return SITE_URL;
  }
}

function upsertMeta(selector, attrs) {
  let node = document.head.querySelector(selector);
  if (!node) {
    node = document.createElement('meta');
    document.head.appendChild(node);
  }
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
}

function upsertLink(rel, href) {
  let node = document.head.querySelector(`link[rel="${rel}"]`);
  if (!node) {
    node = document.createElement('link');
    node.setAttribute('rel', rel);
    document.head.appendChild(node);
  }
  node.setAttribute('href', href);
}

function upsertAlternate(language, href) {
  let node = document.head.querySelector(`link[rel="alternate"][hreflang="${language}"]`);
  if (!node) {
    node = document.createElement('link');
    node.setAttribute('rel', 'alternate');
    node.setAttribute('hreflang', language);
    document.head.appendChild(node);
  }
  node.setAttribute('href', href);
}

function removeStructuredData(id) {
  document.head.querySelectorAll(`script[data-seo-json="${id}"]`).forEach(node => node.remove());
}

function upsertStructuredData(id, payload) {
  removeStructuredData(id);
  if (!payload) return;
  const node = document.createElement('script');
  node.type = 'application/ld+json';
  node.dataset.seoJson = id;
  node.textContent = JSON.stringify(payload);
  document.head.appendChild(node);
}

function seoDate(value) {
  if (!value) return undefined;
  const text = String(value);
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00Z` : /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : text.replace(' ', 'T') + 'Z');
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function normalizeTags(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter(Boolean).map(String);
  } catch (_) {
    // Support older comma-separated tag values.
  }
  return String(value).split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
}

function normalizeKeywords(value) {
  const keywords = normalizeTags(value)
    .map((keyword) => keyword.trim())
    .filter(Boolean);
  return [...new Set(keywords)].slice(0, 32).join(', ');
}

function activeDocumentLanguage() {
  if (ENGLISH_SITE) return 'en';
  try {
    return documentLanguage(localStorage.getItem('lang'));
  } catch (_) {
    return documentLanguage(document.documentElement.lang);
  }
}

export function applySeo({
  title = SITE_NAME,
  description = DEFAULT_DESCRIPTION,
  keywords = DEFAULT_KEYWORDS,
  path = window.location.pathname + window.location.search,
  image = DEFAULT_IMAGE,
  type = 'website',
  noindex = false,
  structuredData = null,
  language = activeDocumentLanguage()
} = {}) {
  const pageTitle = String(title || SITE_NAME).trim() || SITE_NAME;
  const pageDescription = String(description || DEFAULT_DESCRIPTION).trim() || DEFAULT_DESCRIPTION;
  const fullTitle = pageTitle.includes(SITE_NAME) ? pageTitle : `${pageTitle} | ${SITE_NAME}`;
  const keywordContent = normalizeKeywords(keywords) || normalizeKeywords(DEFAULT_KEYWORDS);
  const canonicalPath = canonicalSeoPath(path);
  const url = absoluteUrl(canonicalPath);
  const imageUrl = absoluteUrl(image);

  document.title = fullTitle;
  document.documentElement.lang = documentLanguage(language);
  upsertMeta('meta[name="description"]', { name: 'description', content: pageDescription });
  upsertMeta('meta[name="keywords"]', { name: 'keywords', content: keywordContent });
  upsertMeta('meta[name="robots"]', { name: 'robots', content: noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large' });
  upsertLink('canonical', url);

  upsertMeta('meta[property="og:type"]', { property: 'og:type', content: type });
  upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name', content: SITE_NAME });
  upsertMeta('meta[property="og:title"]', { property: 'og:title', content: fullTitle });
  upsertMeta('meta[property="og:description"]', { property: 'og:description', content: pageDescription });
  upsertMeta('meta[property="og:url"]', { property: 'og:url', content: url });
  upsertMeta('meta[property="og:image"]', { property: 'og:image', content: imageUrl });
  upsertMeta('meta[property="og:locale"]', { property: 'og:locale', content: ENGLISH_SITE ? 'en_US' : 'zh_CN' });

  upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card', content: 'summary_large_image' });
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: fullTitle });
  upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: pageDescription });
  upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: imageUrl });

  const pairedPage = !noindex && !['/privacy', '/delete-account'].includes(canonicalPath) && (Object.hasOwn(pageCopy, canonicalPath)
    || /^\/wiki\/(?:characters|terms)\/[a-z0-9-]+$/.test(canonicalPath));
  if (pairedPage) {
    upsertAlternate('zh-Hans', new URL(canonicalPath, 'https://yachiyo.hk').href);
    upsertAlternate('en', new URL(canonicalPath, 'https://tsukuyomi-space.com').href);
    upsertAlternate('x-default', new URL(canonicalPath, 'https://tsukuyomi-space.com').href);
  } else {
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach(node => node.remove());
  }

  upsertStructuredData('breadcrumb', noindex ? null : {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: SITE_NAME, item: absoluteUrl('/') },
      ...(canonicalPath === '/' ? [] : [{ '@type': 'ListItem', position: 2, name: pageTitle, item: url }])
    ]
  });
  const serverSchema = document.head.querySelector('script[data-seo-json="page"]');
  if (!structuredData && serverSchema && !noindex) {
    try {
      const existing = JSON.parse(serverSchema.textContent);
      if ((existing.url || existing.mainEntityOfPage) === url) return;
    } catch (_) { /* Replace invalid metadata with the current page. */ }
  }
  upsertStructuredData('page', structuredData || (!noindex && {
    '@context': 'https://schema.org', '@type': 'WebPage', name: fullTitle,
    description: pageDescription, url, inLanguage: document.documentElement.lang
  }));
}

export function applyRouteSeo(route) {
  const meta = route.meta || {};
  const english = ENGLISH_SITE ? ENGLISH_ROUTE_SEO[route.name] : null;
  const publicCopy = (ENGLISH_SITE ? englishPageCopy : pageCopy)[route.path];
  const page = route.path === '/stage' ? Number.parseInt(route.query?.page, 10) : 1;
  const routeTitle = publicCopy?.title || english?.[0] || meta.title || SITE_NAME;
  applySeo({
    title: page > 1 ? `${routeTitle}｜${ENGLISH_SITE ? 'Page ' + Math.min(page, 10000) : '第 ' + Math.min(page, 10000) + ' 页'}` : routeTitle,
    description: publicCopy?.description || english?.[1] || meta.description || DEFAULT_DESCRIPTION,
    keywords: ENGLISH_SITE ? DEFAULT_KEYWORDS : (meta.keywords || DEFAULT_KEYWORDS),
    path: route.fullPath || route.path || '/',
    noindex: Boolean(meta.noindex || route.path === '/access'
      || (ENGLISH_SITE && ['/privacy', '/delete-account'].includes(route.path)) || (route.path === '/stage' && (route.query.q || route.query.category || (route.query.sort && route.query.sort !== 'featured'))))
  });
}

export function articleSeo(article, path) {
  const search = ENGLISH_SITE ? null : article?.search;
  const title = search?.title || String(article?.title || '文章').trim();
  const descriptionText = String(article?.excerpt || article?.content || DEFAULT_DESCRIPTION)
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/[#>*_`~\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 170) || DEFAULT_DESCRIPTION;
  const author = article?.author_nickname || article?.author_username || SITE_NAME;
  const context = ENGLISH_SITE ? `${title}: a public ${article?.category || 'community'} article by ${author}. Read the full article, view the author and join the discussion.` : `${title}：${author}的${article?.category || '公开'}文章，可阅读正文、查看作者并参与评论。`;
  const description = search?.description || (descriptionText.length < 60 ? `${descriptionText} ${context}`.slice(0, 170) : descriptionText);
  const image = article?.cover_image || DEFAULT_IMAGE;
  const canonicalPath = canonicalSeoPath(path);
  const url = absoluteUrl(canonicalPath);
  const tags = normalizeTags(article?.tags);
  return {
    title,
    description,
    noindex: article?.search?.noindex === true,
    keywords: tags.length ? tags : [title, article?.category, ENGLISH_SITE ? 'Tsukuyomi Space article' : '月读空间文章'].filter(Boolean),
    path,
    image,
    type: 'article',
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: article?.title || title,
      description,
      image: [absoluteUrl(image)],
      datePublished: seoDate(article?.published_at || article?.created_at || article?.publish_date),
      dateModified: seoDate(article?.updated_at || article?.published_at || article?.created_at || article?.publish_date),
      author: (article?.author_nickname || article?.author_username) ? {
        '@type': 'Person',
        name: article.author_nickname || article.author_username,
        ...(article?.author_username ? { url: absoluteUrl(`/users/${encodeURIComponent(article.author_username)}`) } : {})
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
      inLanguage: ENGLISH_SITE ? 'en' : 'zh-CN',
      keywords: tags.join(','),
      articleSection: article?.category || ''
    }
  };
}
