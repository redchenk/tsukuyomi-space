const copy = {
  zh: {
    payments: '支付中心', topUp: '充值',
    search: '搜索月读空间', searchHint: '搜索页面、文章…', account: '账号菜单', enterRoom: '进入房间',
    explore: '探索', exploreTitle: '跟着 Fushi 逛月读', discover: '阅读与发现', create: '创作与游玩', spaces: '更多空间', friendLinks: '友情链接',
    rss: 'RSS 订阅', download: '应用下载', downloadCta: '下载 App', menuLabels: { discover: '发现', create: '创作', spaces: '空间' },
    shortcuts: '页面入口', articles: '公开文章', searchTitle: '想找些什么？', close: '关闭搜索',
    loading: '正在查找文章…', empty: '没有找到匹配内容，换个关键词试试。', failed: '文章暂时加载失败，页面入口仍可使用。',
    allArticles: '查看全部文章结果', retry: '重试', searchHelp: '搜索公开文章或快速前往页面',
    shortLabels: { hub: '中枢', room: '房间', plaza: '广场', stage: '舞台' },
    descriptions: { room: '去湖边的小屋找八千代聊天', picks: '从本站精选中发现好作品', payments: '充值余额、查看订单与 AI 用量', chatroom: '实时频道，与大家和八千代聊天', drift: '把一句心事交给潮汐，遇见另一端的某个人。', download: '手机与电脑原生应用', stage: '文章、故事与创作手记', plaza: '留言、回复与社区日常', growth: '签到、任务与成长记录', rss: '用 RSS 阅读器接收公开动态', wiki: '角色、音乐与月读世界', gallery: '收集与分享喜欢的创作', pixel: '把灵感画进小小像素', game: '和八千代一起，轻松玩一局', roam: '探索月读的 80 个地点，与同行者实时聊天', agentOs: '打开你的智能工作空间', about: '关于本站与开源项目', friendLinks: '去看看同频的小站' }
  },
  en: {
    payments: 'Payments', topUp: 'Top up',
    search: 'Search Tsukuyomi', searchHint: 'Search pages and articles…', account: 'Account menu', enterRoom: 'Enter room',
    explore: 'Explore', exploreTitle: 'Explore with Fushi', discover: 'Read & discover', create: 'Create & play', spaces: 'More spaces', friendLinks: 'Partner Sites',
    rss: 'RSS feed', download: 'App download', downloadCta: 'Get App', menuLabels: { discover: 'Discover', create: 'Create', spaces: 'Spaces' },
    shortcuts: 'Pages', articles: 'Public articles', searchTitle: 'What are you looking for?', close: 'Close search',
    loading: 'Searching articles…', empty: 'No matches. Try another keyword.', failed: 'Articles could not be loaded. Page shortcuts are still available.',
    allArticles: 'View all article results', retry: 'Retry', searchHelp: 'Find public articles or jump to a page',
    shortLabels: { hub: 'Hub', room: 'Room', plaza: 'Plaza', stage: 'Stage' },
    descriptions: { room: 'Talk to Yachiyo by the lake', picks: 'Highlights from the community', payments: 'Top up your balance and view orders and AI usage', chatroom: 'Live channels with Yachiyo', drift: 'Send a thought, meet a stranger', download: 'Native apps for phone and desktop', stage: 'Stories, articles and creative journals', plaza: 'Conversations and community moments', growth: 'Check-ins, tasks and your progress', rss: 'Follow public updates in your RSS reader', wiki: 'Characters, music and worlds', gallery: 'Discover and share artwork', pixel: 'Turn ideas into tiny pixels', game: 'Play a game with Yachiyo', roam: 'Explore 80 locations and chat with fellow visitors', agentOs: 'Your intelligent workspace', about: 'About this site and its sources', friendLinks: 'Visit neighboring spaces' }
  },
  ja: {
    payments: 'お支払い', topUp: 'チャージ',
    search: '月読空間を検索', searchHint: 'ページ・記事を検索…', account: 'アカウント', enterRoom: '部屋に入る',
    explore: '探索', exploreTitle: 'Fushi と月読を巡る', discover: '読む・見つける', create: 'つくる・遊ぶ', spaces: 'ほかの空間', friendLinks: 'リンク集',
    rss: 'RSS フィード', download: 'アプリを入手', downloadCta: 'アプリを入手', menuLabels: { discover: '発見', create: '創作', spaces: '空間' },
    shortcuts: 'ページ', articles: '公開記事', searchTitle: '何を探していますか？', close: '検索を閉じる',
    loading: '記事を検索中…', empty: '見つかりませんでした。別の言葉で検索してください。', failed: '記事を読み込めません。ページへの移動は利用できます。',
    allArticles: '記事の検索結果をすべて見る', retry: '再試行', searchHelp: '公開記事を検索、またはページへ移動',
    shortLabels: { hub: 'ホーム', room: '部屋', plaza: '広場', stage: '舞台' },
    descriptions: { room: '湖畔の部屋でヤチヨと話そう', picks: '月読のおすすめ作品', payments: '残高のチャージ、注文履歴と AI 使用量の確認', chatroom: '八千代とみんなのライブチャット', drift: '想いを流して、誰かと出会う', download: 'スマートフォンと PC のアプリ', stage: '記事・物語・創作ノート', plaza: 'メッセージ・返信・日々の交流', growth: 'チェックイン・タスク・成長記録', rss: 'RSS リーダーで公開更新を読む', wiki: 'キャラクター・音楽・世界観', gallery: '好きな作品を見つけて共有', pixel: '小さなピクセルで描こう', game: 'ヤチヨと一緒に遊ぼう', roam: '月読の80か所を巡り、旅人とチャット', agentOs: 'インテリジェントな作業空間', about: 'このサイトとオープンソース', friendLinks: 'つながるサイトを訪ねよう' }
  }
};

const aliases = {
  roam: '潮镜漫游 月读漫游 漫游月读 自由漫游 月读空间 多人联机 实时交流 3D 三维 WebGL 飞行 地图 tide mirror roam 潮鏡 散策',
  payments: '支付 充值 余额 订单 账单 钱包 payment payments top up top-up wallet balance billing credits orders チャージ 支払い 決済 残高',
  chatroom: '聊天室 实时 频道 八千代 chatroom channels discord コミュニティ',
  drift: '星海来信 漂流瓶 私信 回信 starlit letters bottle drift tide', rss: 'rss 订阅 订閱 フィード feed subscribe subscription', hub: '中枢 大厅 首页 home hub', room: '房间 私人居所 八千代 yachiyo chat room',
  stage: '文章 主舞台 创作 article stage', plaza: '广场 留言 评论 community plaza',
  wiki: '百科 角色 音乐 wiki', gallery: '图库 图片 插画 gallery', pixel: '像素 工坊 pixel arena',
  game: '游戏中心 五子棋 八千代 辉夜快跑 game center gomoku yachiyo kaguya run 五目並べ ゲーム', friendLinks: '友链 友情链接 friends', about: '现实锚点 现实回廊 关于 联系 反馈 支持 隐私 致谢 感谢 about /reality credits contact privacy support 謝辞 お問い合わせ',
  notifications: '通知 站内信 inbox notifications', account: '用户 个人中心 account profile',
  growth: '成长 月契 bond growth', attachments: '附件 上传 attachment', agentOs: 'agent os 智能 工作空间',
  download: '下载 原生 应用 安装 flutter app download windows macos android linux ios インストール アプリ ダウンロード'
};

export function navigationCopy(lang) { return copy[lang] || copy.zh; }

export function filterNavigationItems(items, query) {
  const terms = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(item => {
    const haystack = `${item.label} ${item.path} ${aliases[item.key] || ''}`.toLocaleLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

// The front door and the main navigation use the same destinations and names.
export function editorialLinks(lang, t, current) {
  const labels = lang === 'en' ? ['Read', 'Plaza'] : lang === 'ja' ? ['読む', '広場'] : ['阅读', '广场'];
  return [
    { key: 'stage', label: labels[0], icon: 'book', related: ['article', 'articleDetail', 'editor'] },
    { key: 'gallery', label: t.gallery, icon: 'image', related: ['galleryManage'] },
    { key: 'plaza', label: labels[1], icon: 'plaza' },
    { key: 'wiki', label: t.wiki, icon: 'crown', related: ['wikiCharacter', 'wikiTerm'] }
  ].map(({ key, label, icon, related = [] }) => ({
    key, label, icon, path: '/' + key, active: current === key || related.includes(current), spa: true
  }));
}
