const copy = require('../../shared/seo-pages.json');
const articles = require('../repositories/article-repository');
const { readArticlePage } = require('../services/article-list');
const messages = require('../repositories/message-repository');
const social = require('../repositories/social-repository');
const { profileDescription } = require('../../shared/profile-search.cjs');
const { articlePath } = require('./render-article');
const { renderSeoCollectionPage } = require('./render-pages');
const { normalizeAppRelease } = require('../../shared/native-app-release.cjs');
const appReleaseFallback = normalizeAppRelease(require('../../shared/native-app-release.json'));

const destinations = Object.entries(copy).filter(([path]) => path !== '/').map(([href, value]) => ({ href, title: value.title, description: value.description }));
function articleItems(rows) { return rows.map(a => ({ href: articlePath(a), title: a.title, description: a.excerpt, meta: `${a.author_nickname || a.author_username || '月读空间'} · ${a.published_at || a.created_at || a.publish_date || ''}`, image: a.cover_image })); }
function renderPublicPage(path, appRelease = appReleaseFallback) {
    if (path === '/privacy' || path === '/delete-account') {
        const policy = require('../../shared/privacy-policy.json');
        const deleting = path === '/delete-account';
        return renderSeoCollectionPage({ path, ...copy[path],
            sections: deleting ? policy.zh.sections.slice(7, 10) : policy.zh.sections,
            facts: [['适用应用', policy.app], ['更新日期', policy.updatedAt], ['隐私联系邮箱', policy.contact]],
            actions: [{ href: deleting ? '/login?redirect=/delete-account' : '/delete-account', label: deleting ? '登录后在线申请' : '申请注销账号' }, { href: '/privacy', label: '完整隐私政策' }]
        });
    }
    let items = destinations;
    if (path === '/hub' || path === '/') items = [...destinations, ...articleItems(articles.listRecentPublishedArticles(8))];
    if (path === '/pages') items = destinations.filter(item => item.href !== path);
    if (path === '/picks') items = [
        ...destinations.filter(item => ['/stage', '/gallery'].includes(item.href)),
        ...articleItems(articles.listRecentPublishedArticles(8))
    ];
    if (path === '/plaza') items = messages.listRecentPublicMessages(12).map(m => ({ href: `/plaza#message-${m.id}`, title: `${m.author_nickname || m.author}的公开留言`, description: m.content, meta: m.created_at }));
    if (path === '/room') items = [
        { href: '/room/settings', title: '连接聊天模型与语音', description: '选择模型服务商、配置 API 端点与密钥，并测试连接。语音可按需开启，未配置时仍可使用文字聊天。' },
        { href: '/wiki/characters/yachiyo', title: '了解月见八千代', description: '查看原作角色资料与来源。房间中的八千代属于 AI 角色体验，生成回复可能存在错误。' },
        { href: '/about#privacy', title: '记忆、日记与隐私', description: '长期记忆支持本地语义检索和重要度、置信度管理。日记记录对话；登录后可以同步账号数据，私人内容不会进入公开页面。' }
    ];
    if (path === '/about') items = [
        ...destinations.filter(item => ['/hub', '/privacy', '/pages'].includes(item.href)),
        { href: 'https://blog.redchenk.top/', title: 'Redchenk 的博客', description: '月读空间的开发与创作记录。' },
        { href: 'https://github.com/MmzMing/my-blog', title: 'Firefly-Mod', description: '关于月读页面的四季拼图与图文布局参考。' },
        { href: 'https://github.com/redchenk/tsukuyomi-space', title: '项目源码与说明', description: '月读空间网站的开源仓库，包含使用说明、部署方式与项目致谢。' },
        { href: 'https://github.com/astrbotdevs/astrbot', title: 'AstrBot', description: '感谢 AstrBot 的聊天与 Agent 协议设计参考。' },
        { href: 'https://github.com/mem0ai/mem0', title: 'Mem0', description: '感谢 Mem0 的长期记忆设计参考与开源贡献。' },
        { href: '/wiki', title: '作品资料与版权', description: '本站是非官方粉丝项目，角色与作品版权归原作者和权利人所有。公开创作请注明来源与授权；AI 输出需自行判断。' }
    ];
    if (path === '/download') {
        const release = appRelease;
        const packages = [
            ['windows', 'Windows 10 / 11 x64', '普通用户选择 EXE 安装器。便携 ZIP 用于解压运行。'],
            ['macos', 'macOS 通用版', '同一个 DMG 支持 Apple Silicon 与 Intel，将应用拖入 Applications。'],
            ['android', 'Android 常见手机', 'ARM64 APK 适合绝大多数手机；x86_64 文件用于对应模拟器。'],
            ['ohos', '鸿蒙 HarmonyOS 自签包', '适用于 HarmonyOS 6.0.2 / API 22 及以上 ARM64 设备。未签名 HAP 需要使用 DevEco Studio 自行签名后安装，不能直接安装。'],
            ['linux', 'Linux x64', 'Ubuntu 22.04 / 兼容 Debian 环境推荐 DEB 安装包。'],
            ['ios', 'iPhone / iPad 自签包', '未签名 IPA 需要自己的 Apple 账号或证书签名，不能直接安装。']
        ];
        items = packages.filter(([key]) => release.assets[key]).map(([key, title, description]) => ({
            title, description, meta: release.tag, href: release.assets[key].href
        }));
        return renderSeoCollectionPage({ path, ...copy[path], items,
            facts: [['当前版本', release.tag], ['下载来源', '最新安装包由官方下载服务器提供，历史版本可在 GitHub 查看。']],
            actions: [
                { href: release.url, label: 'GitHub 版本说明' },
                { href: release.guideUrl, label: '安装说明' },
                { href: release.assets.checksums.href, label: 'SHA-256 校验清单' },
                ...(release.assets.ohos ? [
                    { href: release.assets.ohosInstall.href, label: '鸿蒙安装与签名说明' },
                    { href: release.assets.ohosChecksums.href, label: '鸿蒙 SHA-256 校验清单' }
                ] : [])
            ] });
    }
    return renderSeoCollectionPage({ path, ...copy[path], items });
}
function renderStagePage(query = {}) {
    const page = Math.min(10000, Math.max(1, Number.parseInt(query.page, 10) || 1));
    const params = new URLSearchParams();
    if (page > 1) params.set('page', page);
    const sort = ['latest', 'pinned', 'featured', 'daily'].includes(query.sort) ? query.sort : 'featured';
    const category = typeof query.category === 'string' ? query.category.slice(0, 80) : '';
    const search = typeof query.q === 'string' ? query.q.slice(0, 120) : '';
    const { data: stories, pagination } = readArticlePage({ limit: 6, page, sort, category, q: search });
    const noindex = Boolean(search || category || sort !== 'featured' || (page > 1 && !stories.length));
    const actions = [{ href: '/stage', label: '主舞台首页' }, ...(page > 1 ? [{ href: page === 2 ? '/stage' : `/stage?page=${page - 1}`, label: '上一页' }] : []), ...(pagination.totalPages > page ? [{ href: `/stage?page=${page + 1}`, label: '下一页' }] : [])];
    let html = renderSeoCollectionPage({ path: `/stage${params.size ? `?${params}` : ''}`, ...copy['/stage'], title: copy['/stage'].title + (page > 1 ? `｜第 ${page} 页` : ''), items: articleItems(stories), actions });
    if (noindex) html = html.replace(/content="index,follow[^"]*"/, 'content="noindex,follow"');
    return { html, noindex };
}
function renderProfilePage(username) {
    const user = social.findUserByUsername(username);
    if (!user) return null;
    const name = user.nickname || user.username;
    const works = social.listPublicArticlesByAuthor(user.id, { limit: 12 });
    return renderSeoCollectionPage({
        path: `/users/${encodeURIComponent(user.username)}`, title: `${name}的公开主页`, description: profileDescription(user, works),
        heading: `${name}的公开主页`, items: articleItems(works),
        actions: [{ href: '/stage', label: '浏览主舞台' }]
    });
}
module.exports = { renderPublicPage, renderStagePage, renderProfilePage };
