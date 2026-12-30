<script setup>
import { useVisibleOnce } from '../composables/useVisibleOnce';
import { imagePreview, recoverImage } from '../utils/imagePreview.mjs';
import { articlePath } from '../utils/articlePath.mjs';
import { RouterLink } from 'vue-router';
import LoadingSkeleton from '../components/LoadingSkeleton.vue';
import { computed, defineAsyncComponent, h, onDeactivated, ref, watch } from 'vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { uiText } from '../i18n/runtime';
import { useStoryActions } from '../composables/useStoryActions';
import TsSectionLabel from '../components/TsSectionLabel.vue';
import StoryRow from '../components/StoryRow.vue';
import StoryPeek from '../components/StoryPeek.vue';
import StoryTile from '../components/StoryTile.vue';
import { localizedCast } from '../data/castPortraits';
import { clearPlazaMessageCache } from '../services/plazaMessages';
import { applyGrowthResult } from '../services/userGrowth';
import { authFetch, authHeaders, parseResponse, apiUrl } from '../api/client';
import { useHubContent } from '../composables/useHubContent';
import { siteArt } from '../data/siteArt';
import { activeArtwork, isNewYear } from '../composables/useSeasonTheme';
import { NEW_YEAR } from '../services/seasonTheme.mjs';
import { newYearArt } from '../data/newYearArt';
import { storeRoomEntryDraft } from '../services/roomEntryDraft.mjs';
import { nameInitial } from '../utils/userName.mjs';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsIcon from '../components/TsIcon.vue';
import HubHeroScene from '../components/HubHeroScene.vue';
import NewYearGreeting from '../components/NewYearGreeting.vue';
import wikiArt from '../assets/navigation/wiki-study.webp';
import gameArt from '../assets/navigation/kaguya-run.webp';
import driftArt from '../assets/drift/lantern/lake-wide.webp';
const props = defineProps({ lang: { type: String, default: 'zh' }, theme: { type: String, default: 'light' }, t: Object, user: Object });
const emit = defineEmits(['go']);
const {
  content, featured, latest, messages, storiesLoading, messagesLoading,
  notice, noticeExpanded, error, storiesError, retryPreview, retryStories, refreshMessages
} = useHubContent(() => props.lang);
const tr = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const draft = ref(''), draftError = ref(false);
const suggestions = computed(() => [
  tr('今天好吗？', 'Hi!', '元気？'),
  tr('聊聊天吧', 'Let’s chat', '話そう'),
  tr('鼓励我吧', 'Cheer me up', '励まして')
]);
const season = computed(() => ({
  [NEW_YEAR]: props.theme === 'dark' ? tr('跨年花火', 'Fireworks', '年越し花火') : tr('湖畔初日', 'Sunrise', '初日の出'),
  spring: tr('春日来信', 'SPRING', '春の便り'),
  summer: tr('夏夜晚风', 'SUMMER', '夏の夜風'),
  autumn: tr('秋月来信', 'AUTUMN', '秋月の便り'),
  winter: tr('冬日灯火', 'WINTER', '冬の灯り')
}[activeArtwork.value]));
const heroAlt = computed(() => isNewYear.value
  ? (props.theme === 'dark'
    ? tr('跨年烟花照亮湖畔，身穿朱红振袖的八千代回眸微笑', 'Yachiyo in a vermilion kimono under midnight fireworks by the lake', '湖畔の花火を背に、朱色の振袖でほほえむヤチヨ')
    : tr('元旦晨光映着雪山，身穿朱红振袖的八千代在湖畔回眸微笑', 'Yachiyo in a vermilion kimono at the first sunrise over the snowy lake', '雪山に昇る初日の出を背に、朱色の振袖でほほえむヤチヨ'))
  : tr('月光湖畔的八千代', 'Yachiyo by the moonlit lake', '月明かりの湖畔の八千代'));
const places = computed(() => [
  { path: '/gallery', title: tr('光影收藏', 'Collected light', '光のコレクション'), label: tr('图库', 'GALLERY', 'ギャラリー'), desc: tr('收藏那些让人停留的瞬间。', 'A place for images that stay with you.', '心に残る一瞬を集めて。'), image: content.value?.gallery?.url || siteArt.galleryCover, fallback: siteArt.galleryCover },
  { path: '/pixel', title: tr('像素里的宇宙', 'Little pixel worlds', 'ドット絵の宇宙'), label: tr('像素画工坊', 'PIXEL STUDIO', 'ドット絵工房'), desc: tr('一格一格，把想象画成真。', 'Give your imagination a little room.', 'ひとマスずつ、想像を形に。'),
    image: content.value?.pixel ? apiUrl(`/api/pixel-art/${encodeURIComponent(content.value.pixel.id)}/image.png?v=${encodeURIComponent(content.value.pixel.updated_at || content.value.pixel.created_at || content.value.pixel.id)}`) : siteArt.pixelCover,
    pixel: content.value?.pixel, alt: content.value?.pixel?.title || '', fallback: siteArt.pixelCover },
  { path: '/wiki', title: tr('走进月读世界', 'The world of Tsukuyomi', '月読の世界へ'), label: tr('百科', 'WIKI', '百科事典'), desc: tr('人物、音乐，还有故事的另一面。', 'Characters, music and untold stories.', '登場人物や音楽、物語の裏側まで。'), image: wikiArt },
  { path: '/game', title: tr('一起玩一会儿', 'A little time to play', '少し遊ぼう'), label: tr('游戏中心', 'PLAY', 'ゲーム'), desc: tr('暂时放下忙碌，来一局吧。', 'Take a break. Share a game.', 'ひと息ついて、一緒に遊ぼう。'), image: gameArt }
]);
const featuredPlaces = computed(() => [places.value[2], places.value[1], places.value[0], places.value[3]]);
const discoveryRail = ref(null);
const discoveryVisible = useVisibleOnce(() => messagesLoading.value ? null : discoveryRail.value);
const driftCover = ref(null);
const showDriftCover = useVisibleOnce(driftCover);

// Load the same card, viewer and moderation client as the full gallery only
// when a visitor approaches this row and the site has gallery content.
const GallerySelection = defineAsyncComponent({
  loader: async () => {
    const [module] = await Promise.all([import('./GalleryPage.vue'), import('../styles/routes/gallery.css')]);
    return module.default;
  },
  delay: 0,
  loadingComponent: () => h(LoadingSkeleton, { class: 'artwork-grid', variant: 'gallery', count: 4 })
});
const picks = ref(null);
const showPicks = useVisibleOnce(picks, 220);
const selection = ref('mix');
const choices = computed(() => [
  ['mix', uiText('推荐')], ['articles', uiText('文章')], ['illustration', uiText('插画')],
  ['scene', uiText('场景')], ['still', uiText('剧照')]
]);
const showArt = computed(() => selection.value !== 'articles' && content.value?.gallery);
const flow = ref('all');
const peek = ref(null);
const quick = ref(''), sending = ref(false), feedback = ref(''), failed = ref(false);
watch(() => props.user?.id, () => { quick.value = feedback.value = ''; failed.value = false; });
async function sendQuick() {
  const owner = props.user?.id, content = quick.value.trim();
  if (!owner || !content || sending.value) return;
  sending.value = true;
  feedback.value = '';
  failed.value = false;
  try {
    const result = await parseResponse(await authFetch('/api/messages', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content, category: 'auto' })
    }));
    if (props.user?.id !== owner) return;
    if (!result.success) throw new Error(result.message || props.t.publishFailed);
    quick.value = '';
    if (result.growth) applyGrowthResult(result.growth);
    if (result.moderation?.status === 'pending' || result.data?.status === 'pending') {
      feedback.value = uiText('已提交，等待审核');
    } else {
      feedback.value = uiText('已发布到月读广场');
      clearPlazaMessageCache();
      flow.value = 'messages';
      refreshMessages();
    }
  } catch (error) {
    if (owner === props.user?.id) {
      feedback.value = error.message || props.t.publishFailed;
      failed.value = true;
    }
  } finally { sending.value = false; }
}
const articles = computed(() => [featured.value, ...latest.value].filter(Boolean));
const actions = useStoryActions(() => articles.value, () => props.user?.id);
const people = computed(() => localizedCast(tr));
function explore() {
  picks.value?.focus({ preventScroll: true });
  picks.value?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
onDeactivated(() => { peek.value = null; });
const published = article => article.published_at || article.created_at || article.publish_date;
const date = value => String(value || '').slice(0, 10).replaceAll('-', '.');
const author = article => article?.author_nickname || article?.author_username || article?.author || tr('月下旅人', 'Moonlit traveler', '月下の旅人');
function enterRoom(text = draft.value) {
  draftError.value = !storeRoomEntryDraft(text);
  if (!draftError.value) emit('go', '/room');
}
</script>

<template>
  <main data-ui-layout="scene" class="hub" :aria-busy="storiesLoading || messagesLoading">
    <HubHeroScene :art="siteArt.hero" :season="activeArtwork" :lang="lang" :season-name="season" :alt="heroAlt"
      :special="isNewYear ? newYearArt[theme] : null">
      <div class="home-hero-content">
        <NewYearGreeting v-if="isNewYear" />
        <h1 id="home-title"><span>{{ t.title }}</span></h1>
        <p class="hero-description">{{ tr('《超时空辉夜姬！》非官方同人社区', 'An unofficial Cosmic Princess Kaguya fan community', '『超かぐや姫！』非公式ファンコミュニティ') }}</p>
        <div class="hero-actions">
          <TsButtonLink variant="primary" to="/room"><TsIcon name="message" :size="18" />{{ uiText('与八千代聊天') }}</TsButtonLink>
          <TsButton @click="explore">{{ uiText('探索月读') }}<TsIcon name="arrowDown" :size="16" /></TsButton>
        </div>
      </div>
    </HubHeroScene>
    <div class="home-content">
      <section id="picks" ref="picks" class="home-picks" tabindex="-1" aria-labelledby="picks-title">
        <header class="edition-bar">
          <TsSectionLabel id="picks-title" icon="sparkles">{{ uiText('月下精选') }}</TsSectionLabel>
          <ToggleGroupRoot type="single" class="edition-segment" :aria-label="uiText('月下精选')"
            :model-value="selection" @update:model-value="value => { if (value) selection = value }">
            <ToggleGroupItem v-for="[key,label] in choices" :key="key" :value="key" data-ui="choice">{{ label }}</ToggleGroupItem>
          </ToggleGroupRoot>
          <RouterLink class="edition-more" :to="selection === 'mix' ? '/picks' : selection === 'articles' ? '/stage' : '/gallery'">
            {{ uiText('查看全部') }}<TsIcon name="arrowRight" :size="15" />
          </RouterLink>
        </header>
        <LoadingSkeleton v-if="!showPicks || (messagesLoading && selection !== 'articles')" class="artwork-grid" variant="gallery" :count="4" :label="t.loading" />
        <GallerySelection v-else-if="showArt" spotlight :highlights="content?.highlights" :user="user" :lang="lang" :selection="selection === 'mix' ? '' : selection"
          @reset="selection = 'mix'" @go="emit('go', $event)">
          <template v-if="selection === 'mix' && featured" #story>
            <StoryTile :article="featured" :actions="actions" :to="articlePath(featured)" @preview="peek = $event" />
          </template>
          <template #fallback><TsButtonLink to="/gallery">{{ uiText('月读画廊') }}</TsButtonLink></template>
        </GallerySelection>
        <div v-else-if="articles.length" class="artwork-grid">
          <StoryTile v-for="item in articles.slice(0,4)" :key="item.id" :article="item" :actions="actions" :to="articlePath(item)" @preview="peek = $event" />
        </div>
        <LoadingSkeleton v-else-if="storiesLoading" class="artwork-grid" variant="gallery" :count="4" :label="t.loading" />
        <TsButtonLink v-else to="/gallery">{{ uiText('月读画廊') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
      </section>

      <div class="edition-columns home-columns">
        <section id="under-the-moon" tabindex="-1" class="home-feed" aria-labelledby="journal-title">
          <header class="edition-bar">
            <TsSectionLabel id="journal-title" icon="message" tone="sea" tabindex="-1">{{ uiText('月读动态') }}</TsSectionLabel>
            <ToggleGroupRoot type="single" class="edition-segment" :aria-label="uiText('月读动态')"
              :model-value="flow" @update:model-value="value => { if (value) flow = value }">
              <ToggleGroupItem value="all" data-ui="choice">{{ uiText('全部') }}</ToggleGroupItem>
              <ToggleGroupItem value="articles" data-ui="choice">{{ uiText('文章') }}</ToggleGroupItem>
              <ToggleGroupItem value="messages" data-ui="choice">{{ uiText('广场') }}</ToggleGroupItem>
            </ToggleGroupRoot>
          </header>
          <div v-if="flow !== 'articles'" class="quick-note edition-panel">
            <form v-if="user?.id" :aria-label="uiText('快速留言')" @submit.prevent="sendQuick">
              <textarea v-model="quick" rows="2" maxlength="300" :disabled="sending" :aria-label="uiText('快速留言')"
                :placeholder="uiText('在月读广场分享近况…')" @input="feedback = ''"
                @keydown.ctrl.enter.prevent="sendQuick" @keydown.meta.enter.prevent="sendQuick"></textarea>
              <div class="ui-actions">
                <small>{{ quick.length }} / 300</small>
                <TsButtonLink size="sm" variant="ghost" to="/plaza?compose=1" v-if="!quick"><TsIcon name="image" :size="16" />{{ uiText('发动态') }}</TsButtonLink>
                <TsButton size="sm" type="submit" variant="primary" :disabled="sending || !quick.trim()" :loading="sending">
                  <TsIcon name="send" :size="15" />{{ uiText('快速留言') }}
                </TsButton>
              </div>
              <p v-if="feedback" :role="failed ? 'alert' : 'status'">{{ feedback }}</p>
            </form>
            <div v-else class="ui-actions">
              <TsIcon name="message" :size="18" /><span>{{ uiText('在月读广场分享近况…') }}</span>
              <TsButtonLink variant="primary" size="sm" to="/login?redirect=%2Fhub%23under-the-moon">{{ uiText('快速留言') }}</TsButtonLink>
            </div>
          </div>
          <div v-if="flow !== 'messages'" class="home-journal" :aria-busy="storiesLoading">
            <LoadingSkeleton v-if="storiesLoading" variant="stage" :count="2" :label="t.loading" />
            <div v-else-if="articles.length" class="home-stories">
              <StoryRow v-for="(article,index) in articles.slice(0,flow === 'all' ? 2 : 5)" :key="article.id" home
                :featured="index === 0" :to="articlePath(article)" :actions="actions" :article="article" :lang="lang" @preview="peek = $event" />
              <div v-if="storiesError" class="ui-inline-message" role="alert">
                {{ tr('文章加载失败', 'Unable to load recent stories.', '最近の記事を読み込めません。') }}
                <TsButton @click="retryStories">{{ uiText('重试') }}</TsButton>
              </div>
            </div>
        <div v-else-if="storiesError" class="ui-inline-message home-error" role="alert">
          {{ tr('文章加载失败', 'Unable to load stories.', '記事を読み込めません。') }}
          <TsButton @click="retryStories">{{ tr('重试', 'Try again', '再試行') }}</TsButton>
        </div>
        <div v-else class="ui-empty home-state">
          <TsIcon name="book" :size="28" />
          <p>{{ tr('还没有文章，写下第一篇故事吧。', 'No stories yet. Write the first one.', 'まだ記事がありません。最初の物語を書いてみませんか。') }}</p>
          <TsButtonLink to="/editor">{{ tr('写文章', 'Write a story', '記事を書く') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        </div>
          </div>
        <div v-if="flow !== 'articles'" class="home-messages" :aria-busy="messagesLoading">
          <LoadingSkeleton v-if="messagesLoading" variant="list" :count="3" :label="tr('正在加载留言', 'Loading messages', 'メッセージを読み込んでいます')" />
          <div v-else-if="error && !content" class="ui-inline-message home-error" role="alert">
            {{ tr('广场留言暂时无法加载。', 'Plaza messages are unavailable.', '広場のメッセージを読み込めません。') }}
            <TsButton @click="retryPreview">{{ tr('重试', 'Try again', '再試行') }}</TsButton>
          </div>
          <div v-else-if="!messages.length" class="ui-empty home-state">
            <TsIcon name="message" :size="28" />
            <p>{{ tr('安静的广场，等你留下第一句问候。', 'A quiet plaza, waiting for your first hello.', '静かな広場で、最初の挨拶を待っています。') }}</p>
          </div>
          <template v-else>
            <RouterLink v-for="message in messages.slice(0,flow === 'all' ? 2 : 3)" :key="message.id" :to="`/plaza#msg-${message.id}`" class="home-message">
              <span class="message-avatar" aria-hidden="true">
                <span>{{ nameInitial(author(message)) }}</span>
                <img v-if="message.avatar" :key="message.avatar" :src="imagePreview(message.avatar, 320)" alt="" loading="lazy" @error="recoverImage($event, message.avatar)">
              </span>
              <div>
                <div class="message-byline"><strong>{{ author(message) }}</strong><time v-if="message.created_at">{{ date(message.created_at) }}</time></div>
                <p>{{ message.content }}</p>
              </div>
            </RouterLink>
          </template>
        </div>

          <TsButtonLink class="home-all" :to="flow === 'articles' ? '/stage' : '/plaza'">
            {{ flow === 'articles' ? uiText('全部文章') : uiText('前往月读广场') }}<TsIcon name="arrowRight" :size="17" />
          </TsButtonLink>
        </section>

        <aside class="home-discover" aria-labelledby="discover-title">
          <header class="edition-bar">
            <TsSectionLabel id="discover-title" icon="compass" tone="gold">{{ uiText('漫游月读') }}</TsSectionLabel>
          </header>
          <div ref="discoveryRail" class="discovery-grid">
            <RouterLink v-for="(place,i) in featuredPlaces.slice(0,2)" :key="place.path" :to="place.path" class="discovery-item edition-invite">
              <img :key="place.image" :src="discoveryVisible ? imagePreview(place.image) : undefined" :alt="place.alt || ''"
                :class="{ 'pixel-preview': place.pixel }" :style="place.pixel ? { backgroundColor: place.pixel.background_color } : undefined"
                width="600" height="260" loading="lazy" decoding="async" @error="recoverImage($event, place.image, place.fallback)">
              <div class="discovery-title">
                <span>{{ i ? 'Pixel studio' : 'World guide' }}</span>
                <h3>{{ i ? uiText('月光像素工坊') : uiText('从鸟居到主街') }}</h3>
              </div>
              <TsIcon name="arrowUpRight" :size="19" />
            </RouterLink>
          </div>
          <nav class="portrait-links edition-panel" :aria-label="uiText('月读百科')">
            <RouterLink v-for="person in people" :key="person.slug" :to="'/wiki/characters/' + person.slug" :title="person.name">
              <img :src="person.thumb" :style="{ objectPosition: person.face + ' center' }" width="96" height="60" loading="lazy" alt="">
              <span>{{ person.name }}</span>
            </RouterLink>
          </nav>
          <section class="home-inbox" aria-labelledby="room-draft-heading">
            <TsSectionLabel id="room-draft-heading" icon="moon">{{ uiText('与八千代聊天') }}</TsSectionLabel>
        <form class="hero-composer" @submit.prevent="enterRoom()">
          <TsIcon name="message" :size="21" />
          <label class="sr-only" for="home-chat">{{ tr('和八千代说点什么', 'Say something to Yachiyo', '八千代に話しかける') }}</label>
          <input id="home-chat" v-model="draft" maxlength="2000" autocomplete="off" enterkeyhint="go" :aria-describedby="draftError ? 'home-chat-error' : undefined" @input="draftError = false" :placeholder="tr('和八千代说点什么…', 'Say something to Yachiyo…', '八千代に話しかけて…')">
          <TsButton variant="primary" type="submit" :aria-label="tr('带着这句话进入房间', 'Enter the room with your message', 'メッセージを持って部屋へ')"><TsIcon name="arrowRight" :size="22" /></TsButton>
        </form>
        <p v-if="draftError" id="home-chat-error" class="hero-draft-error" role="alert">
          {{ tr('浏览器暂时无法保存草稿，请进入房间后输入。', 'Draft storage is unavailable. Please type in the room.', '下書きを保存できません。部屋に入ってから入力してください。') }}
          <RouterLink to="/room">{{ tr('进入房间', 'Enter the room', '部屋に入る') }} <TsIcon name="arrowRight" :size="16" /></RouterLink>
        </p>
        <div class="hero-suggestions">
          <TsButton v-for="text in suggestions" :key="text" variant="secondary" size="sm" @click="enterRoom(text)">
            {{ text }}<TsIcon name="arrowUpRight" :size="13" />
          </TsButton>
        </div>
          </section>
      <details v-if="notice" class="home-notice" @toggle="noticeExpanded = $event.currentTarget.open">
        <summary>
          <span class="notice-label"><TsIcon name="bell" :size="16" />{{ tr('月读公告', 'NOTICE', 'お知らせ') }}</span>
          <span class="notice-title">{{ notice.title }}</span>
          <span class="notice-more">
            <span class="notice-expand">{{ tr('展开', 'Read', '開く') }}</span>
            <span class="notice-collapse">{{ tr('收起', 'Close', '閉じる') }}</span>
            <TsIcon name="chevronDown" :size="16" />
          </span>
        </summary>
        <p v-if="!notice.renderer" class="home-notice-content">{{ notice.content }}</p>
        <component v-else-if="noticeExpanded" :is="notice.renderer" class="home-notice-content" :content="notice.content" />
      </details>
          <nav class="discovery-dots" :aria-label="uiText('更多')">
            <RouterLink v-for="place in featuredPlaces.slice(2)" :key="place.path" :to="place.path" class="discovery-item">
              <img v-if="place.path === '/gallery' && content?.gallery?.url" :src="discoveryVisible ? imagePreview(place.image, 320) : undefined"
                alt="" width="26" height="26" decoding="async" loading="lazy" @error="recoverImage($event, place.image, place.fallback)">
              {{ place.label }}<TsIcon name="arrowUpRight" :size="15" />
            </RouterLink>
            <RouterLink to="/drift" class="home-letter">
              <img ref="driftCover" :src="showDriftCover ? driftArt : undefined" width="48" height="30" alt="" loading="lazy">
              {{ tr('星海来信', 'Drift', '星海の手紙') }} <TsIcon name="arrowUpRight" :size="15" />
            </RouterLink>
          </nav>
        </aside>
      </div>
    </div>
    <StoryPeek :story="peek" :to="articlePath(peek)" @close="peek = null" />
  </main>
</template>
