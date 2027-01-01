import { computed } from 'vue';
import { useAsyncState, watchOnce } from '@vueuse/core';
import { readPublicJson } from '../../api/client';
import { RIB_COUNT } from './parasol';
import { uiText } from '../../i18n/runtime';

export function useGuideContent(visible, repo) {
  const feed = useAsyncState(async () => {
    const result = await readPublicJson('/api/site-feed?limit=6', { anonymous: true });
    return result.data;
  }, null, {
    immediate: false,
    // VueUse retains the error. Keep the illustrated counters on a failed or
    // cancelled public read instead of reporting a global page error.
    onError() {}
  });
  watchOnce(() => visible.value, inView => { if (inView) void feed.execute(); });
  const community = computed(() => {
    const source = feed.state.value?.stats;
    if (!source) return [];
    const entries = [
      ['articles', uiText('公开文章'), 'book'], ['galleryItems', uiText('画廊作品'), 'image'],
      ['pixelArtworks', uiText('像素画'), 'palette'], ['plazaMessages', uiText('广场留言'), 'message'],
      ['users', uiText('注册成员'), 'users'], ['todayVisitors', uiText('今日访客'), 'activity']
    ];
    return entries.every(([key]) => Number.isSafeInteger(source[key]) && source[key] >= 0)
      ? entries.map(([key, label, icon]) => [label, source[key], icon]) : [];
  });
  const behindScenes = computed(() => [
    [uiText('封面卡片'), 36, 'layers'], [uiText('拼图片数'), 24, 'grid'], [uiText('四季画片'), 4, 'image'],
    [uiText('和伞伞骨'), RIB_COUNT, 'umbrella'], [uiText('行记画面'), 7, 'book'], [uiText('飞鸟'), 17, 'feather']
  ]);
  const latest = computed(() => {
    const item = feed.state.value?.items?.find(entry => entry.title && entry.url);
    if (!item) return null;
    try {
      // Keep links local even when the feed advertises the canonical origin.
      const { pathname, search, hash } = new URL(item.url);
      if (!/^\/(articles|gallery|plaza|pixel)(\/|$)/.test(pathname)) return null;
      return { title: item.title, path: pathname + search + hash };
    } catch { return null; }
  });
  const routes = computed(() => [
    [uiText('主舞台'), '/stage', 'articleCover', uiText('读一篇观影手记，看看别人记住了哪一幕。')],
    [uiText('画廊'), '/gallery', 'galleryCover', uiText('翻看大家笔下的辉夜、彩叶和八千代。')],
    [uiText('湖畔工坊'), '/pixel', 'pixelCover', uiText('从一扇亮着灯的窗，画起自己的像素小屋。')]
  ]);
  const links = computed(() => [
    [uiText('月读订阅'), '/rss.xml', 'rss', 'var(--accent-ink)', uiText('用阅读器接收新文章、作品和留言')],
    [uiText('广场留言'), '/plaza', 'messages', 'var(--lagoon)', uiText('聊聊电影，也可以只道一声晚安')],
    [uiText('提交反馈'), repo + '/issues', 'message', 'var(--coral)', uiText('附上页面地址和复现步骤')],
    ['GitHub', repo, 'github', 'var(--print)', uiText('查看源码，参与月读的开发')],
    [uiText('作者博客'), 'https://blog.redchenk.top/', 'feather', 'var(--accent-ink)', uiText('读 Redchenk 的开发随笔')],
    [uiText('支持月读'), '#support', 'heart', 'var(--coral)', uiText('投稿、分享，或支持站点运行')]
  ]);
  return { community, behindScenes, latest, routes, links };
}
