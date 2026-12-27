// An editorial index of stable, public documents. Do not derive this from
// the router: it also contains personal workspaces and token-bearing URLs.
const destinations = [
    ['作品与设定', 'Film and characters', [
        ['/wiki', '超时空辉夜姬 Wiki', 'Cosmic Princess Kaguya! Wiki'],
        ['/wiki/characters/kaguya', '辉夜', 'Kaguya'],
        ['/wiki/characters/iroha', '酒寄彩叶', 'Iroha Sakayori'],
        ['/wiki/characters/yachiyo', '月见八千代', 'Yachiyo Runami'],
        ['/wiki/characters/akira', '帝アキラ', 'Akira Mikado'],
        ['/wiki/terms/tsukuyomi', '原作中的虚拟空间「月读」', 'Tsukuyomi, the virtual world in the film'],
        ['/wiki/terms/yachiyo-cup', '八千代杯', 'Yachiyo Cup']
    ]],
    ['社区与创作', 'Community and creation', [
        ['/hub', '月读空间大厅', 'Community hub'],
        ['/pages', '全部页面', 'Site directory'],
        ['/about', '关于月读', 'About the fan community'],
        ['/picks', '月下精选', 'Featured writing and artwork'],
        ['/stage', '主舞台公开文章', 'Public articles on the Stage'],
        ['/gallery', '公开图库', 'Public gallery'],
        ['/pixel', '月光像素画工坊', 'Pixel art studio'],
        ['/room', '八千代 Live2D 房间介绍', 'About the Yachiyo Live2D room'],
        ['/download', '原生应用与安装说明', 'Native apps and installation guides'],
        ['/reality', '项目来源、致谢与隐私说明', 'Project background, credits and privacy']
    ]],
    ['更新与索引', 'Feeds and indexes', [
        ['/rss.xml', '最近发布的文章', 'Recent articles'],
        ['/sitemap.xml', '公开网页索引', 'Public sitemap'],
        ['/sitemap-images.xml', '公开作品图片索引', 'Public image sitemap']
    ]]
];

function publicGuide(language) {
    const en = language === 'en';
    const origin = en ? 'https://tsukuyomi-space.com' : 'https://yachiyo.hk';
    const lines = en ? [
        '# Tsukuyomi Space',
        '',
        '> Tsukuyomi Space (月读空间) is an independent fan community for Cosmic Princess Kaguya! (超かぐや姫！). It is unaffiliated with the filmmakers.',
        '',
        'The wiki is community edited and includes source links. Fan works and AI character replies are not official story material. Cite individual articles and their credited authors.',
        '',
        '[中文页面](https://yachiyo.hk/)'
    ] : [
        '# 月读空间',
        '',
        '> 月读空间（Tsukuyomi Space）是《超时空辉夜姬！》（超かぐや姫！ / Cosmic Princess Kaguya!）爱好者创建的非官方同人社区，与电影制作方无隶属关系。',
        '',
        'Wiki 由社区整理，词条内附资料来源。二次创作和 AI 角色回复不代表原作设定。引用文章时请标注作者和文章原页。',
        '',
        '[English edition](https://tsukuyomi-space.com/)'
    ];
    for (const [zh, english, pages] of destinations) {
        lines.push('', '## ' + (en ? english : zh), '');
        for (const [route, label, name] of pages) lines.push('- [' + (en ? name : label) + '](' + origin + route + ')');
    }
    return lines.join('\n') + '\n';
}

module.exports = { publicGuide };
