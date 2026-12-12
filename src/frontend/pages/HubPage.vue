<script setup>
import { onBeforeRouteLeave, RouterLink } from 'vue-router';
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { apiFetch, apiUrl, loadPublicSettings, parseResponse } from '../api/client';
import { loadStageArticles } from '../services/stageArticles';
import { announcementContent } from '../../../shared/notice-content.mjs';
import { siteArt } from '../data/siteArt';
import { activeSeason } from '../composables/useSeasonTheme';
import { storeRoomEntryDraft } from '../services/roomEntryDraft.mjs';
import { nameInitial } from '../utils/userName.mjs';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import TsIcon from '../components/TsIcon.vue';
import HubHeroScene from '../components/HubHeroScene.vue';
import wikiArt from '../assets/navigation/wiki-study.webp';
import gameArt from '../assets/navigation/kaguya-run.webp';
import driftArt from '../assets/drift/lantern/lake-wide.webp';
const props = defineProps({ lang: { type: String, default: 'zh' }, t: Object });
const emit = defineEmits(['go']);
const noticeExpanded = ref(false);
const tr = (zh, en, ja) => props.lang === 'en' ? en : props.lang === 'ja' ? ja : zh;
const draft = ref(''), draftError = ref(false);
const content = ref(null), articles = ref([]), notice = shallowRef(null);
const loading = ref(true), refreshing = ref(false), error = ref(false), storiesError = ref(false);
const messages = computed(() => Array.isArray(content.value?.messages) ? content.value.messages.slice(0, 3) : []);
const suggestions = computed(() => [
  tr('今天好吗？', 'Hi!', '元気？'),
  tr('聊聊天吧', 'Let’s chat', '話そう'),
  tr('鼓励我吧', 'Cheer me up', '励まして')
]);
const season = computed(() => ({
  spring: tr('春日来信', 'SPRING', '春の便り'),
  summer: tr('夏夜晚风', 'SUMMER', '夏の夜風'),
  autumn: tr('秋月来信', 'AUTUMN', '秋月の便り'),
  winter: tr('冬日灯火', 'WINTER', '冬の灯り')
}[activeSeason.value]));
const featured = computed(() => content.value?.article || articles.value[0]);
const latest = computed(() => articles.value.filter(article => String(article.id) !== String(featured.value?.id)).slice(0, 4));
const places = computed(() => [
  { path: '/gallery', title: tr('光影收藏', 'Collected light', '光のコレクション'), label: tr('图库', 'GALLERY', 'ギャラリー'), desc: tr('收藏那些让人停留的瞬间。', 'A place for images that stay with you.', '心に残る一瞬を集めて。'), image: content.value?.gallery?.url || siteArt.galleryCover, fallback: siteArt.galleryCover },
  { path: '/pixel', title: tr('像素里的宇宙', 'Little pixel worlds', 'ドット絵の宇宙'), label: tr('像素画工坊', 'PIXEL STUDIO', 'ドット絵工房'), desc: tr('一格一格，把想象画成真。', 'Give your imagination a little room.', 'ひとマスずつ、想像を形に。'),
    image: content.value?.pixel ? apiUrl(`/api/pixel-art/${encodeURIComponent(content.value.pixel.id)}/image.png?v=${encodeURIComponent(content.value.pixel.updated_at || content.value.pixel.created_at || content.value.pixel.id)}`) : siteArt.pixelCover,
    pixel: content.value?.pixel, alt: content.value?.pixel?.title || '', fallback: siteArt.pixelCover },
  { path: '/wiki', title: tr('走进月读世界', 'The world of Tsukuyomi', '月読の世界へ'), label: tr('百科', 'WIKI', '百科事典'), desc: tr('人物、音乐，还有故事的另一面。', 'Characters, music and untold stories.', '登場人物や音楽、物語の裏側まで。'), image: wikiArt },
  { path: '/game', title: tr('一起玩一会儿', 'A little time to play', '少し遊ぼう'), label: tr('游戏中心', 'PLAY', 'ゲーム'), desc: tr('暂时放下忙碌，来一局吧。', 'Take a break. Share a game.', 'ひと息ついて、一緒に遊ぼう。'), image: gameArt }
]);
const discoveryRail = ref(null);
const currentPlace = ref(0);
function updateCurrentPlace() {
  const rail = discoveryRail.value;
  if (rail.scrollWidth <= rail.clientWidth) { currentPlace.value = 0; return; }
  const stride = rail.children[1].offsetLeft - rail.children[0].offsetLeft;
  currentPlace.value = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1
    ? places.value.length - 1 : Math.round(rail.scrollLeft / stride);
}
function showPlace(index) {
  const rail = discoveryRail.value;
  rail.scrollTo({ left: rail.children[index].offsetLeft - rail.children[0].offsetLeft });
}
const articlePath = article => article?.id ? `/articles/${encodeURIComponent(article.id)}${article.slug ? `/${encodeURIComponent(article.slug)}` : ''}` : '/stage';
const published = article => article.published_at || article.created_at || article.publish_date;
const date = value => String(value || '').slice(0, 10).replaceAll('-', '.');
const author = article => article?.author_nickname || article?.author_username || article?.author || tr('月下旅人', 'Moonlit traveler', '月下の旅人');
let loadedAt = 0, requestId = 0, refreshOnReturn = false;
async function load() {
  const run = ++requestId;
  refreshing.value = true;
  // The optional announcement shouldn't delay stories or the community preview.
  loadPublicSettings().then(async settings => {
    if (run !== requestId) return;
    const text = announcementContent(settings);
    if (!text) {
      notice.value = null;
      noticeExpanded.value = false;
      return;
    }
    // Warming the Hub from another route must not download the Markdown parser.
    const [markdown, view] = await Promise.all([
      import('../../../shared/notice-markdown.mjs'),
      import('../components/NoticeMarkdown.vue')
    ]).catch(() => []);
    if (run !== requestId) return;
    notice.value = {
      content: text,
      title: markdown ? markdown.noticeSummary(text) : Array.from(text).slice(0, 100).join(''),
      renderer: view?.default
    };
  }).catch(() => {});

  const [preview, listing] = await Promise.allSettled([
    apiFetch('/api/hub-preview', { headers: { Accept: 'application/json' } }).then(parseResponse),
    loadStageArticles({ sort: 'latest', limit: 6 })
  ]);
  if (run !== requestId) return;
  const data = preview.status === 'fulfilled' && preview.value?.success && preview.value.data;
  error.value = !data;
  storiesError.value = listing.status === 'rejected';
  // Keep either source usable when its counterpart fails, including a cached return.
  if (data) content.value = data;
  if (!storiesError.value) articles.value = listing.value.articles;
  loading.value = false;
  refreshing.value = false;
  loadedAt = Date.now();
}
async function retry(event) {
  if (refreshing.value) return;
  const button = event.currentTarget;
  const heading = button.closest('section').querySelector('h2');
  const hadFocus = document.activeElement === button;
  await load();
  await nextTick();
  if (hadFocus && heading.isConnected && document.activeElement === document.body) {
    (button.isConnected ? button : heading).focus({ preventScroll: true });
  }
}
function enterRoom(text = draft.value) {
  draftError.value = !storeRoomEntryDraft(text);
  if (!draftError.value) emit('go', '/room');
}
function restoreCover(event, fallback) {
  const image = event.currentTarget;
  if (!fallback || image.getAttribute('src') === fallback) return;
  image.alt = '';
  image.src = fallback;
}
onMounted(load);
onBeforeRouteLeave(to => { refreshOnReturn = to.path === '/pixel'; });
onActivated(() => { if (refreshOnReturn || (loadedAt && Date.now() - loadedAt > 30000)) { refreshOnReturn = false; load(); } });
onBeforeUnmount(() => { requestId++; });
watch(() => props.lang, load);
</script>

<template>
  <main data-ui-layout="scene" class="hub" :aria-busy="loading">
    <HubHeroScene :art="siteArt.hero" :season="activeSeason" :alt="tr('月光湖畔的八千代', 'Yachiyo by the moonlit lake', '月明かりの湖畔の八千代')">
      <div class="home-hero-content">
        <p class="hero-eyebrow"><span></span> {{ season }}</p>
        <h1 id="home-title">{{ tr('给日常', 'A little light,', '日々に、') }}<br>{{ tr('留一点月光。', 'a little closer.', '月明かりを。') }}</h1>
        <p class="hero-description">{{ tr('故事、灵感，还有一直等你的八千代。', 'Stories, little discoveries, and Yachiyo waiting for you.', '物語とひらめき、そしてあなたを待つ八千代。') }}<br>{{ tr('在这里，慢一点也没关系。', 'There’s no hurry here.', 'ここでは、ゆっくりでいい。') }}</p>
        <form class="hero-composer" data-ui-tone="inverse" @submit.prevent="enterRoom()">
          <TsIcon name="message" :size="21" />
          <label class="sr-only" for="home-chat">{{ tr('和八千代说点什么', 'Say something to Yachiyo', '八千代に話しかける') }}</label>
          <input id="home-chat" v-model="draft" maxlength="2000" autocomplete="off" enterkeyhint="go" :aria-describedby="draftError ? 'home-chat-error' : undefined" @input="draftError = false" :placeholder="tr('和八千代说点什么…', 'Say something to Yachiyo…', '八千代に話しかけて…')">
          <TsButton variant="icon" type="submit" :aria-label="tr('带着这句话进入房间', 'Enter the room with your message', 'メッセージを持って部屋へ')"><TsIcon name="arrowRight" :size="22" /></TsButton>
        </form>
        <p v-if="draftError" id="home-chat-error" class="hero-draft-error" role="alert">
          {{ tr('浏览器暂时无法保存草稿，请进入房间后输入。', 'Draft storage is unavailable. Please type in the room.', '下書きを保存できません。部屋に入ってから入力してください。') }}
          <RouterLink to="/room">{{ tr('进入房间', 'Enter the room', '部屋に入る') }} <TsIcon name="arrowRight" :size="16" /></RouterLink>
        </p>
        <div class="hero-suggestions" data-ui-tone="inverse"><TsButton variant="secondary" size="sm" v-for="text in suggestions" :key="text" @click="enterRoom(text)">{{ text }}<TsIcon name="arrowUpRight" :size="13" /></TsButton></div>
      </div>
      <div class="hero-footnote"><span><i></i> {{ tr('月见八千代', 'TSUKIMI YACHIYO', '月見ヤチヨ') }}</span><a href="#under-the-moon">{{ tr('向下，发现更多', 'A little more to discover', '下にスクロールしてもっと見る') }}<TsIcon name="chevronDown" :size="17" /></a></div>
    </HubHeroScene>

    <div class="home-content">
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
      <section id="under-the-moon" class="home-section home-journal" aria-labelledby="journal-title">
        <header class="home-section-heading">
          <div>
            <span class="eyebrow" aria-hidden="true">01 — UNDER THE MOON</span>
            <h2 id="journal-title" tabindex="-1">{{ tr('月下新鲜事', 'Under the moon', '月の下の新着') }}</h2>
            <p>{{ tr('把值得记录的日常，变成值得阅读的故事。', 'Everyday moments, made into stories worth keeping.', '日々の出来事を、心に残る物語に。') }}</p>
          </div>
          <TsButtonLink variant="secondary" to="/stage" class="ghost-btn">{{ tr('全部文章', 'All stories', '記事一覧') }}<TsIcon name="arrowRight" :size="18" /></TsButtonLink>
        </header>
        <LoadingSkeleton v-if="loading" variant="hub" :count="2" :label="tr('正在加载文章', 'Loading stories', '記事を読み込んでいます')" />
        <div v-else-if="featured" class="home-stories" :class="{ 'single-story': !latest.length && !storiesError }">
          <RouterLink class="featured-story" :to="articlePath(featured)">
            <div class="media-frame">
              <img :src="featured.cover_image || siteArt.articleCover" alt="" loading="lazy" width="960" height="540" @error="restoreCover($event, siteArt.articleCover)">
            </div>
            <span class="story-category">{{ featured.category || tr('月读手记', 'JOURNAL', '月読ノート') }}</span>
            <h3>{{ featured.title }}</h3>
            <p v-if="featured.excerpt">{{ featured.excerpt }}</p>
            <div class="story-byline">
              <span>{{ author(featured) }}</span>
              <time v-if="published(featured)">{{ date(published(featured)) }}</time>
              <TsIcon name="arrowUpRight" :size="18" />
            </div>
          </RouterLink>
          <div v-if="latest.length" class="latest-stories">
            <div class="latest-label">{{ tr('最近写下', 'Recent stories', '最近の記事') }}</div>
            <RouterLink v-for="(article, index) in latest" :key="article.id" class="latest-story" :to="articlePath(article)">
              <span class="story-number" aria-hidden="true">0{{ index + 1 }}</span>
              <div>
                <span v-if="article.category" class="story-category">{{ article.category }}</span>
                <h3>{{ article.title }}</h3>
                <p>{{ author(article) }} <time v-if="published(article)">{{ date(published(article)) }}</time></p>
              </div>
              <TsIcon name="arrowUpRight" :size="18" />
            </RouterLink>
          </div>
          <div v-else-if="storiesError" class="ui-empty home-state" role="alert">
            {{ tr('文章加载失败', 'Unable to load recent stories.', '最近の記事を読み込めません。') }}
            <TsButton :loading="refreshing" @click="retry">{{ tr('重试', 'Try again', '再試行') }}</TsButton>
          </div>
        </div>
        <div v-else-if="storiesError" class="ui-inline-message home-error" role="alert">
          {{ tr('文章加载失败', 'Unable to load stories.', '記事を読み込めません。') }}
          <TsButton :loading="refreshing" @click="retry">{{ tr('重试', 'Try again', '再試行') }}</TsButton>
        </div>
        <div v-else class="ui-empty home-state">
          <TsIcon name="book" :size="28" />
          <p>{{ tr('还没有文章，写下第一篇故事吧。', 'No stories yet. Write the first one.', 'まだ記事がありません。最初の物語を書いてみませんか。') }}</p>
          <TsButtonLink to="/editor">{{ tr('写文章', 'Write a story', '記事を書く') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        </div>
      </section>
      <section class="home-section home-discover" aria-labelledby="discover-title">
        <header class="home-section-heading"><div><span class="eyebrow" aria-hidden="true">02 — WANDER A LITTLE</span><h2 id="discover-title">{{ tr('随心逛逛', 'Follow your curiosity', '気ままに歩こう') }}</h2></div><p>{{ tr('喜欢的事，都能在这里找到一席之地。', 'A little space for everything you love.', '好きなものがきっと見つかる。') }}</p></header>
        <div ref="discoveryRail" class="discovery-grid" @scroll.passive="updateCurrentPlace">
          <RouterLink v-for="place in places" :key="place.path" :to="place.path" class="discovery-item">
            <div class="media-frame">
              <img :key="place.image" :src="place.image" :alt="place.alt || ''"
                :class="{ 'pixel-preview': place.pixel }" :style="place.pixel ? { backgroundColor: place.pixel.background_color } : undefined" loading="lazy" width="480" height="600"
                @error="restoreCover($event, place.fallback)">
              <span>{{ place.label }}</span>
            </div>
            <div class="discovery-title">
              <div><h3>{{ place.title }}</h3><p>{{ place.desc }}</p></div>
              <TsIcon name="arrowUpRight" :size="19" />
            </div>
          </RouterLink>
        </div>
        <div class="discovery-dots" role="group" :aria-label="tr('浏览入口', 'Browse destinations', '行き先を選ぶ')">
          <TsButton v-for="(place, index) in places" :key="place.path" variant="icon"
            :aria-label="place.title" :aria-current="index === currentPlace ? 'true' : undefined" @click="showPlace(index)"><span class="discovery-mark" aria-hidden="true"></span></TsButton>
        </div>
      </section>
      <section class="home-section home-community" aria-labelledby="community-title">
        <div class="community-intro">
          <span class="eyebrow" aria-hidden="true">03 — SMALL MOMENTS, SHARED</span>
          <h2 id="community-title" tabindex="-1">{{ tr('月光下的声音', 'Meet under the moon', '月明かりの下の声') }}</h2>
          <p>{{ tr('今天的小事、想分享的心情，', 'Small moments, little thoughts,', '今日の出来事も、誰かに伝えたい気持ちも、') }}<br>{{ tr('总有人愿意听。', 'and someone who’s here to listen.', '誰かが耳を傾けてくれる。') }}</p>
          <TsButtonLink to="/plaza" variant="primary">{{ tr('去广场坐坐', 'Visit the plaza', '広場に行く') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        </div>
        <div class="home-messages">
          <LoadingSkeleton v-if="loading" variant="list" :count="3" :label="tr('正在加载留言', 'Loading messages', 'メッセージを読み込んでいます')" />
          <div v-else-if="error && !content" class="ui-inline-message home-error" role="alert">
            {{ tr('广场留言暂时无法加载。', 'Plaza messages are unavailable.', '広場のメッセージを読み込めません。') }}
            <TsButton :loading="refreshing" @click="retry">{{ tr('重试', 'Try again', '再試行') }}</TsButton>
          </div>
          <div v-else-if="!messages.length" class="ui-empty home-state">
            <TsIcon name="message" :size="28" />
            <p>{{ tr('安静的广场，等你留下第一句问候。', 'A quiet plaza, waiting for your first hello.', '静かな広場で、最初の挨拶を待っています。') }}</p>
          </div>
          <template v-else>
            <RouterLink v-for="message in messages" :key="message.id" to="/plaza" class="home-message">
              <span class="message-avatar" aria-hidden="true">
                <span>{{ nameInitial(author(message)) }}</span>
                <img v-if="message.avatar" :key="message.avatar" :src="message.avatar" alt="" loading="lazy" @error="$event.currentTarget.hidden = true">
              </span>
              <div>
                <div class="message-byline"><strong>{{ author(message) }}</strong><time v-if="message.created_at">{{ date(message.created_at) }}</time></div>
                <p>{{ message.content }}</p>
              </div>
            </RouterLink>
          </template>
        </div>
      </section>
      <RouterLink to="/drift" class="home-letter"><img :src="driftArt" alt="" loading="lazy"><div><span class="eyebrow">{{ tr('写给远方的某个人', 'A LETTER TO SOMEONE, SOMEWHERE', 'どこかの誰かへの手紙') }}</span><h2>{{ tr('把心事，交给星海。', 'Let a little thought drift away.', '想いを星の海に。') }}</h2><p>{{ tr('写一封信，让月光带它去遇见一个陌生人。', 'Write a letter. Let the moon find someone to read it.', '月明かりに手紙を託して、まだ見ぬ誰かへ。') }}</p></div><span class="letter-arrow"><TsIcon name="arrowUpRight" :size="28" /></span></RouterLink>
    </div>
  </main>
</template>
