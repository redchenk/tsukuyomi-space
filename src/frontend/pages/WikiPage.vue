<script setup>
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import TsExhibit from '../components/TsExhibit.vue';
import singer from '../assets/walk/singer.webp';
import singerPreview from '../assets/walk/singer.webp?banner';
import ArchiveActions from '../components/ArchiveActions.vue';
import WikiWalk from '../components/WikiWalk.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsArtwork from '../components/TsArtwork.vue';
import TsIconButton from '../components/TsIconButton.vue';
import { archiveWalk } from '../data/archiveWalk';
import { useVisibleOnce } from '../composables/useVisibleOnce';
import { useElementVisibility, useEventListener, useResizeObserver } from '@vueuse/core';
import TsIcon from '../components/TsIcon.vue';
import { getWikiEntry, wikiEntryPath } from '../data/cosmicKaguyaWikiEntries';
import { decodeWikiHash, trustedWikiAssetPath, trustedWikiSourceUrl } from '../utils/wikiSecurity';
import * as sourceWiki from '../data/cosmicKaguyaWiki';
import { localizeWikiData } from '../services/wikiLocalization';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import kaguya from '../assets/portraits/still-kaguya.webp?banner';
import iroha from '../assets/portraits/still-iroha.webp?banner';
import yachiyo from '../assets/portraits/still-yachiyo.webp?banner';
import akira from '../assets/portraits/still-akira.webp?banner';

const highlights = { kaguya, iroha, yachiyo, akira };
const stops = computed(archiveWalk);
const route = useRoute(), router = useRouter();
const indexInput = ref(null);
const songInput = ref('');
const chapter = ref('');
const currentStop = ref('gate');
const chapters = computed(() => [...localizedWiki.value.tocEntries, { id: 'walk', index: '09', label: uiText('世界漫游') }]);
const chapterUrl = id => ({ path: '/wiki', query: { chapter: id } });
const chapterInfo = computed(() => chapters.value.find(item => item.id === chapter.value));
const nextChapter = computed(() => chapters.value[(chapters.value.indexOf(chapterInfo.value) + 1) % chapters.value.length]);
const full = computed(() => chapter.value === 'full');
const shows = id => full.value || chapter.value === id;
const slugFor = character => character.id.slice(6);
const portraitFor = character => highlights[slugFor(character)] || trustedWikiAssetPath(character.image);
const termArt = id => trustedWikiAssetPath(getWikiEntry('term', id)?.image);
function clearInput() {
  searchQuery.value = '';
  indexInput.value?.focus({ preventScroll: true });
}
const localizedWiki = computed(() => localizeWikiData(sourceWiki));
const { verifiedAt } = sourceWiki;
const findTerm = id => localizeWikiData(sourceWiki.findTerm(id));

const activeSection = ref('overview');
const characterGrid = ref(null);
const showPortraits = useVisibleOnce(characterGrid, 480);
const currentSection = computed(() => localizedWiki.value.tocEntries.find(entry => entry.id === activeSection.value));
const searchQuery = ref('');
const activeCharacterGroup = ref('all');
const activeMusicGroup = ref('all');
const activeTerm = ref(null);
const topSentinel = ref(null);
const mobileToc = ref(null);
const articleRef = ref(null);
const topVisible = useElementVisibility(topSentinel, { initialValue: true });
const showBackToTop = computed(() => !topVisible.value);
let trackedSections = [];
let sectionGeometry = [];
let sectionSyncFrame = 0;
let sectionGeometryFrame = 0;

const SECTION_ANCHOR_RATIO = 0.2;

const normalizedSearch = computed(() => searchQuery.value.trim().toLocaleLowerCase());
function match(words, query) {
  const text = words.flat(Infinity).join(' ').toLocaleLowerCase().replace(/\s+/g, '');
  return query.toLocaleLowerCase().split(/\s+/).every(word => text.includes(word));
}
const songTerms = song => [song.title, song.type, song.creator, song.performer, song.note];
const indexItems = computed(() => {
  const data = localizedWiki.value;
  return [
    ...data.quickEntries.map((entry, i) => {
      const character = data.characters.find(person => person.id === entry.id);
      const original = sourceWiki.quickEntries[i];
      return { ...entry, keywords: [...entry.keywords, original.label, ...original.keywords],
        image: character ? portraitFor(character) : termArt(entry.id.slice(6)), icon: character ? 'user' : 'book' };
    }),
    ...data.music.map((song,i) => ({
      id: song.id, label: song.title, meta: song.type + ' · ' + song.performer, icon: 'music',
      route: { ...chapterUrl('music'), hash: '#' + song.id }, keywords: [...songTerms(song), ...songTerms(sourceWiki.music[i])]
    })),
    ...chapters.value.map(item => ({
      id: item.id, label: item.label, meta: uiText('百科目录') + ' · ' + item.index,
      route: chapterUrl(item.id), icon: 'list', keywords: [item.id, ...(item.id === 'staff-cast' ? data.staff : [])]
    })),
    ...stops.value.map(place => ({
      id: place.slug, label: place.name, meta: uiText('世界漫游'), icon: 'compass', image: place.thumb,
      route: { path: '/wiki', query: { chapter: 'walk', stop: place.slug } }, keywords: [place.description]
    }))
  ];
});
const searchResults = computed(() => {
  if (!normalizedSearch.value) return [];
  return indexItems.value.filter(item => match([item.label, item.meta, ...item.keywords], normalizedSearch.value));
});
function firstResult() {
  if (searchResults.value.length) router.push(searchResults.value[0].route);
}
const filteredCharacters = computed(() => activeCharacterGroup.value === 'all'
  ? localizedWiki.value.characters
  : localizedWiki.value.characters.filter((character) => character.groups.includes(activeCharacterGroup.value)));
const filteredMusic = computed(() => localizedWiki.value.music.filter(song =>
  (activeMusicGroup.value === 'all' || song.category === activeMusicGroup.value) && match(songTerms(song), songInput.value.trim())));
const trustedReferences = computed(() => localizedWiki.value.references
  .map((reference) => ({ ...reference, url: trustedWikiSourceUrl(reference.url) }))
  .filter((reference) => reference.url));

function setActiveSection(id) {
  activeSection.value = id;
}

function openTerm(id) {
  activeTerm.value = findTerm(id) || null;
}

function scrollToTop() {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
}

function scrollToInitialHash() {
  const id = decodeWikiHash(window.location.hash);
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  window.requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
}

function syncActiveSection() {
  sectionSyncFrame = 0;
  if (!sectionGeometry.length) return;

  const anchor = window.scrollY + window.innerHeight * SECTION_ANCHOR_RATIO;
  let low = 0;
  let high = sectionGeometry.length - 1;
  let activeIndex = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (sectionGeometry[middle].top <= anchor) {
      activeIndex = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  const root = document.documentElement;
  if (window.scrollY + window.innerHeight >= root.scrollHeight - 2) {
    activeIndex = sectionGeometry.length - 1;
  }
  const nextSectionId = sectionGeometry[activeIndex]?.id;
  if (nextSectionId && activeSection.value !== nextSectionId) {
    activeSection.value = nextSectionId;
  }
}

function queueActiveSectionSync() {
  if (sectionSyncFrame) return;
  sectionSyncFrame = window.requestAnimationFrame(syncActiveSection);
}

function refreshSectionGeometry() {
  sectionGeometryFrame = 0;
  const scrollTop = window.scrollY;
  sectionGeometry = trackedSections
    .map((section) => ({
      id: section.id,
      top: scrollTop + section.getBoundingClientRect().top
    }))
    .sort((left, right) => left.top - right.top);
  queueActiveSectionSync();
}

function queueSectionGeometryRefresh() {
  if (sectionGeometryFrame) return;
  sectionGeometryFrame = window.requestAnimationFrame(refreshSectionGeometry);
}

useEventListener('scroll', queueActiveSectionSync, { passive: true });
useEventListener('resize', queueSectionGeometryRefresh, { passive: true });
useEventListener('load', queueSectionGeometryRefresh, { passive: true, once: true });
useResizeObserver(articleRef, queueSectionGeometryRefresh);

function trackSections() {
  trackedSections = Array.from(articleRef.value?.querySelectorAll('[data-wiki-section]') || []);
  queueSectionGeometryRefresh();
  scrollToInitialHash();
}
function updateChapter() {
  if (route.name !== 'wiki') return;
  const requested = route.query.chapter;
  // Preserve the original full document and old links to sections and sources.
  chapter.value = chapters.value.some(item => item.id === requested) ? requested
    : requested === 'full' || (route.hash && route.hash !== '#wiki-article') ? 'full' : '';
  currentStop.value = stops.value.find(place => place.slug === route.query.stop)?.slug || 'gate';
  if (route.hash.startsWith('#song-')) {
    songInput.value = '';
    activeMusicGroup.value = 'all';
  }
}
function navigateReference(event) {
  const href = event.target.closest('a')?.getAttribute('href');
  if (!href?.startsWith('#') || full.value || event.defaultPrevented || event.metaKey || event.ctrlKey) return;
  const id = decodeWikiHash(href);
  if (!id || document.getElementById(id)) return;
  event.preventDefault();
  const page = id.startsWith('ref-') ? 'references' : id.startsWith('song-') ? 'music' : 'full';
  router.push({ ...chapterUrl(page), hash: href });
}
updateChapter();
onMounted(trackSections);
watch(() => [route.name, route.query.chapter, route.query.stop, route.hash], async () => {
  if (route.name !== 'wiki') return;
  const before = chapter.value;
  updateChapter();
  activeTerm.value = null;
  await nextTick();
  if (chapter.value !== before && !route.hash) window.scrollTo({ top: 0, behavior: 'instant' });
  trackSections();
});

onBeforeUnmount(() => {
  if (sectionSyncFrame) window.cancelAnimationFrame(sectionSyncFrame);
  if (sectionGeometryFrame) window.cancelAnimationFrame(sectionGeometryFrame);
  sectionSyncFrame = 0;
  sectionGeometryFrame = 0;
  trackedSections = [];
  sectionGeometry = [];
});
</script>

<template>
  <main data-ui-layout="content" id="wiki-main" class="page wiki-page edition-page archive" :class="{ 'archive-book': chapter, 'archive-complete': full }">
    <TsButtonLink class="ts-skip-link" data-native-navigation href="#wiki-article">跳至 Wiki 正文</TsButtonLink>
    <span ref="topSentinel" class="wiki-top-sentinel" aria-hidden="true"></span>

    <div class="wiki-shell" :id="chapter ? undefined : 'wiki-article'" tabindex="-1" :inert="activeTerm ? true : undefined">
      <template v-if="!chapter">
        <header class="section-heading archive-title">
          <TsSectionHeading :title="uiText('月读百科')" section="Archive" />
          <form class="archive-find" role="search" @submit.prevent="firstResult">
            <TsIcon name="search" :size="18" />
            <input id="wiki-search" ref="indexInput" v-model="searchQuery" name="wiki-page-searchquery-query" type="search"
              :aria-label="uiText('词条速查')" :placeholder="uiText('搜角色、声优、术语或歌曲')" autocomplete="off" autocapitalize="off"
              autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" @keydown.esc.prevent="clearInput">
            <TsIconButton v-if="searchQuery" icon="x" :label="uiText('清空输入')" @click="clearInput" />
          </form>
        </header>

        <section v-if="normalizedSearch" class="archive-hits wiki-matches">
          <header class="archive-row">
            <h2 aria-live="polite">{{ uiText('找到 {0} 项', [searchResults.length]) }}</h2>
            <TsButton variant="ghost" @click="clearInput">{{ uiText('返回目录') }}</TsButton>
          </header>
          <div v-if="searchResults.length" class="archive-results">
            <RouterLink v-for="entry in searchResults" :key="entry.id" :to="entry.route">
              <TsArtwork v-if="entry.image" :source="entry.image" sizes="68px" />
              <span v-else class="archive-result-symbol"><TsIcon :name="entry.icon" :size="20" /></span>
              <span><strong>{{ entry.label }}</strong><small>{{ entry.meta }}</small></span>
              <TsIcon name="arrowUpRight" :size="15" />
            </RouterLink>
          </div>
          <div v-else class="ui-empty" role="status">
            <h3>{{ uiText('未找到匹配词条') }}</h3><p>{{ uiText('试试「彩 P」「早见沙织」或「八千代杯」。') }}</p>
          </div>
        </section>
        <template v-else>
          <section class="archive-guide" :aria-label="uiText('作品导览')">
            <div class="archive-scene">
              <img :src="'/assets/images/wiki/wiki-hero-original.webp'" alt="原创月夜虚拟舞台插画：新月传送门与星空城市"
                width="1200" height="630" fetchpriority="high" decoding="async" data-image-bloom>
              <span lang="ja">超かぐや姫！</span>
              <h2>{{ uiText('从东京到月读') }}</h2>
              <p>{{ uiText('彩叶拾起辉夜的那一晚，') }}<br>{{ uiText('一个古老的故事有了新的开头。') }}</p>
              <RouterLink :to="chapterUrl('story')">{{ uiText('读故事简介') }}<TsIcon name="arrowRight" :size="17" /></RouterLink>
            </div>
            <nav class="archive-index" :aria-label="uiText('百科目录')">
              <RouterLink v-for="entry in chapters" :key="entry.id" :to="chapterUrl(entry.id)">
                <span>{{ entry.index }}</span>{{ $ui(entry.label) }}<TsIcon name="chevronRight" :size="14" />
              </RouterLink>
            </nav>
          </section>
          <section id="wiki-index-characters">
            <header class="archive-row">
              <h2>{{ uiText('登场人物') }}<small role="status" aria-live="polite" :aria-label="uiText('显示 {0} 位角色',[filteredCharacters.length])">{{ String(filteredCharacters.length).padStart(2,'0') }}</small></h2>
              <ToggleGroupRoot class="wiki-filter-bar edition-segment" type="single" :aria-label="uiText('角色筛选')"
                :model-value="activeCharacterGroup" @update:model-value="value => { if (value) activeCharacterGroup = value }">
                <ToggleGroupItem v-for="group in localizedWiki.characterGroups" :key="group.id" :value="group.id"
                  data-ui="choice">{{ $ui(group.label) }}</ToggleGroupItem>
              </ToggleGroupRoot>
            </header>
            <div class="archive-cast">
              <RouterLink v-for="person in filteredCharacters" :key="person.id" class="archive-person"
                :to="wikiEntryPath('character', slugFor(person))" :aria-label="uiText('查看{0}角色词条', [person.name])"
                :data-person="slugFor(person)" :class="{ 'still-frame': highlights[slugFor(person)] }">
                <span class="archive-portrait">
                  <TsArtwork v-if="portraitFor(person)" :source="portraitFor(person)" sizes="(max-width: 680px) 46vw, 310px" />
                </span>
                <b>{{ person.name }}<TsIcon name="arrowUpRight" :size="16" /></b><small>CV　{{ person.cv }}</small>
              </RouterLink>
            </div>
          </section>
          <section>
            <header class="archive-row">
              <h2>{{ uiText('世界观与术语') }}<small>{{ String(localizedWiki.terms.length).padStart(2,'0') }}</small></h2>
              <RouterLink :to="chapterUrl('world')">{{ uiText('词条列表') }}<TsIcon name="arrowRight" :size="16" /></RouterLink>
            </header>
            <div class="archive-terms">
              <div v-for="term in localizedWiki.terms" :key="term.id" class="archive-term">
                <RouterLink :to="wikiEntryPath('term', term.id)">
                  <TsArtwork v-if="termArt(term.id)" :source="termArt(term.id)" sizes="90px" />
                  <span><b>{{ term.label }}</b><small>{{ term.aliases.join(' / ') }}</small></span>
                </RouterLink>
                <TsIconButton class="wiki-term-link" icon="eye" :label="uiText('快速查看{0}', [term.label])" @click="openTerm(term.id)" />
              </div>
            </div>
          </section>
          <section>
            <header class="archive-row">
              <h2>{{ uiText('世界漫游') }}</h2>
              <RouterLink :to="chapterUrl('walk')">{{ uiText('从第一站出发') }}<TsIcon name="arrowRight" :size="16" /></RouterLink>
            </header>
            <WikiWalk :stops="stops" />
          </section>
          <div class="archive-full-link">
            <RouterLink :to="chapterUrl('full')"><TsIcon name="book" :size="17" />{{ uiText('完整百科') }}<TsIcon name="arrowRight" :size="16" /></RouterLink>
          </div>
        </template>
      </template>
      <template v-else>
        <div class="archive-crumbs">
          <RouterLink to="/wiki" :aria-label="uiText('返回月读百科')"><TsIcon name="arrowLeft" :size="16" />{{ uiText('月读百科') }}</RouterLink>
          <TsIcon name="chevronRight" :size="14" />
          <h1>{{ chapterInfo?.label || uiText('完整百科') }}</h1>
          <ArchiveActions />
        </div>
        <details v-menu-details ref="mobileToc" class="wiki-mobile-toc" data-material="content">
          <summary><TsIcon name="list" :size="18" /><span>页面目录</span>
            <span class="wiki-current-section">{{ (full ? currentSection : chapterInfo)?.label }}</span>
            <TsIcon name="chevronDown" :size="16" />
          </summary>
          <nav :aria-label="uiText('百科目录')">
            <RouterLink v-for="entry in full ? localizedWiki.tocEntries : chapters" :key="entry.id"
              :to="full ? { ...chapterUrl('full'), hash: '#'+entry.id } : chapterUrl(entry.id)"
              :aria-current="(full ? activeSection : chapter) === entry.id ? 'location' : undefined"
              @click="mobileToc.open = false">{{ entry.index }} {{ $ui(entry.label) }}</RouterLink>
            <RouterLink v-if="!full" :to="chapterUrl('full')" @click="mobileToc.open = false">{{ uiText('完整百科') }}</RouterLink>
          </nav>
        </details>
      <div class="wiki-layout">
        <aside class="wiki-left-column">
          <div class="wiki-toc-panel" data-material="sidebar">
            <div class="wiki-panel-heading">
              <TsIcon name="list" :size="18" />
              <strong>{{ uiText('百科目录') }}</strong>
            </div>
            <nav class="wiki-toc" aria-label="超辉夜姬 Wiki 目录">
              <template v-if="full">
                <a v-for="entry in localizedWiki.tocEntries" :key="entry.id" :href="'#' + entry.id"
                  :class="{ active: activeSection === entry.id }"
                  :aria-current="activeSection === entry.id ? 'location' : undefined"
                  @click="setActiveSection(entry.id)"><span>{{ entry.index }}</span>{{ $ui(entry.label) }}</a>
              </template>
              <template v-else>
                <RouterLink v-for="entry in chapters" :key="entry.id" :to="chapterUrl(entry.id)"
                  :class="{ active: chapter === entry.id }" :aria-current="chapter === entry.id ? 'page' : undefined">
                  <span>{{ entry.index }}</span>{{ $ui(entry.label) }}<TsIcon name="chevronRight" :size="14" />
                </RouterLink>
              </template>
            </nav>
            <RouterLink v-if="!full" class="archive-entire" :to="chapterUrl('full')"><TsIcon name="book" :size="16" />{{ uiText('完整百科') }}</RouterLink>
          </div>
        </aside>

        <article id="wiki-article" ref="articleRef" tabindex="-1" class="wiki-article" data-material="content" @click="navigateReference">
          <section v-if="chapter === 'walk'" class="wiki-section">
            <div class="wiki-section-heading"><span>09</span><h2>{{ uiText('世界漫游') }}</h2></div>
            <WikiWalk :stops="stops" :stop="currentStop" />
          </section>
          <div v-if="full || chapter === 'references'" class="wiki-notice" role="note">
            <div><span>粉丝整理</span><strong>非官方网站</strong></div>
            <p>正文为依据公开资料重新撰写的中文摘要，包含轻度剧透；完整结局默认折叠。页面标题依用户指定，角色中文名为本站通行译法，日文原名为准。资料核验至 {{ verifiedAt }}{{ interfaceLanguage === 'en' ? '.' : '。' }}</p>
            <a class="wiki-source-link" href="https://www.cho-kaguyahime.com/" target="_blank" rel="noopener noreferrer">官方网站 <TsIcon name="external" :size="15" /></a>
          </div>

          <section v-if="shows('overview')" id="overview" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>01</span><div><small>OVERVIEW</small><h2>本作介绍</h2></div></div>
            <p v-if="interfaceLanguage === 'en'">Cosmic Princess Kaguya! (超かぐや姫！) is an original animated feature inspired by <a class="wiki-text-link" href="#term-taketori">The Tale of the Bamboo Cutter</a>. It brings the bamboo-born child, rapid growth and return to the moon into the near future. Seventeen-year-old Iroha Sakayori meets Kaguya, who emerges from a rainbow-lit utility pole. In <button data-ui-part="disclosure" class="wiki-term-link" type="button" @click="openTerm('tsukuyomi')">virtual Tsukuyomi</button>, they become creative partners: Kaguya sings on camera while Iroha writes music as her producer.</p><p v-else>《超かぐや姫！》是一部长篇原创动画电影，以古典<a class="wiki-text-link" href="#term-taketori">《竹取物语》</a>为母题，把“竹中诞生、迅速成长、月之迎接”移入稍近未来。17 岁的酒寄彩叶遇见从虹光电线杆中出现的辉夜，两人在<button data-ui-part="disclosure" class="wiki-term-link" type="button" @click="openTerm('tsukuyomi')">虚拟空间“月读”</button>组成创作搭档：辉夜站上镜头前唱歌，彩叶则以制作人的身份写下旋律。</p>
            <p>作品将网络直播、虚拟偶像与 VOCALOID 创作文化写进人物关系，让“相遇与离别”不只发生在月球和地球之间，也发生在创作者与观众、现实身份与虚拟人格之间。动画由 STUDIO COLORIDO 与 STUDIO CHROMATO 制作，山下清悟执导。<sup><a href="#ref-official">[1]</a></sup></p>
            <p>本作于 2025 年 11 月首次公开预告与视觉图，2026 年 1 月由 Netflix 全球上线，并在同年 2 月进入日本院线、3 月扩大至全国上映。音乐创作阵容汇集 ryo（supercell）、kz（livetune）、40mP、HoneyWorks、Aqu3ra 与 yuigot，让网络音乐本身成为剧情推进的一部分。</p>
            <div class="wiki-work-highlights" role="group" aria-label="作品亮点">
              <div><span>叙事母题</span><strong>《竹取物语》的网络时代改写</strong></div>
              <div><span>核心舞台</span><strong>现实东京 × 虚拟空间“月读”</strong></div>
              <div><span>音乐阵容</span><strong>六组 VOCALOID 创作者参与</strong></div>
            </div>
            <ol class="wiki-timeline" aria-label="作品时间线">
              <li v-for="item in localizedWiki.timeline" :key="item.date"><time>{{ item.date }}</time><div><strong>{{ item.label }}</strong><span>{{ item.detail }}</span></div></li>
            </ol>
          </section>

          <section v-if="shows('story')" id="story" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>02</span><div><small>STORY</small><h2>故事简介</h2></div></div>
            <blockquote v-if="full" class="wiki-story-lede">梦与希望汇聚的虚拟空间“月读”。少女们的相遇，以及为离别而设的舞台，就此拉开序幕。</blockquote>
            <p>酒寄彩叶一边读书，一边打工负担自己的生活。她最放松的时刻，是进入月读观看月见八千代的直播，或在游戏中赚取一点收入。一次夜归，她遇见散发虹光的奇异电线杆，其中出现的婴儿转眼成长为与她年纪相仿的少女。</p>
            <figure v-if="!full" class="archive-figure">
              <TsExhibit :src="singer" :label="uiText('舞台灯光下的月见八千代')" :caption="uiText('《超时空辉夜姬！》影片画面')">
                <TsArtwork :source="singerPreview" :alt="uiText('舞台灯光下的月见八千代')" priority sizes="(max-width: 880px) 100vw, 830px" />
              </TsExhibit>
              <figcaption>{{ uiText('《超时空辉夜姬！》影片画面') }}</figcaption>
            </figure>
            <p>彩叶称她为“辉夜”。向往好玩事物的辉夜决定成为主播，彩叶也重拾搁置的音乐才能。她们参加<button data-ui-part="disclosure" class="wiki-term-link" type="button" @click="openTerm('yachiyo-cup')">八千代杯</button>、挑战<button data-ui-part="disclosure" class="wiki-term-link" type="button" @click="openTerm('black-onyx')">Black onyX</button>，逐渐成为彼此不可替代的人。然而辉夜姬的故事始终绕不开回月之日：一首歌，能否抵达无法相见的时间？</p>

            <details class="wiki-spoiler">
              <summary><span><TsIcon name="shield" :size="19" /> 展开完整剧情与结局剧透</span><TsIcon class="wiki-spoiler-chevron" name="chevronDown" :size="18" /></summary>
              <div class="wiki-spoiler-warning"><strong>严重剧透警告</strong><span>以下内容揭示角色身份、离别、时间循环与最终结局。</span></div>
              <ol class="wiki-spoiler-steps">
                <li v-for="([title, detail], index) in localizedWiki.spoilerSteps" :key="title"><span>{{ index + 1 }}</span><div><strong>{{ title }}</strong><p>{{ detail }}</p></div></li>
              </ol>
              <p class="wiki-analysis-note"><strong>考察边界：</strong>最后舞台中实体辉夜与虚拟八千代同时出现的机制存在不同理解，本页只描述演出表现，不将人格副本等二手推测写成官方设定。</p>
            </details>
          </section>

          <section v-if="shows('characters')" id="characters" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>03</span><div><small>CHARACTERS</small><h2>登场人物</h2></div></div>
            <ToggleGroupRoot class="wiki-filter-bar edition-segment" type="single" aria-label="角色筛选"
              :model-value="activeCharacterGroup" @update:model-value="value => { if (value) activeCharacterGroup = value }">
              <ToggleGroupItem v-for="group in localizedWiki.characterGroups" :key="group.id" :value="group.id"
                data-ui="choice">{{ $ui(group.label) }}</ToggleGroupItem>
            </ToggleGroupRoot>
            <p class="wiki-result-count" aria-live="polite">显示 {{ filteredCharacters.length }} 位角色</p>
            <div ref="characterGrid" class="wiki-character-grid">
              <article
                v-for="character in filteredCharacters"
                :id="character.id"
                :key="character.id"
                class="wiki-character-card"
                tabindex="-1"
              >
                <img v-if="showPortraits && trustedWikiAssetPath(character.image)" :src="trustedWikiAssetPath(character.image)" width="160" height="160" :alt="character.imageAlt" loading="lazy" decoding="async" data-image-bloom>
                <div v-else class="wiki-character-placeholder" aria-hidden="true">{{ character.name.slice(0, 1) }}</div>
                <div class="wiki-character-copy">
                  <div class="wiki-character-title">
                    <div>
                      <h3><RouterLink class="wiki-character-link" :to="wikiEntryPath('character', character.id.replace(/^entry-/, ''))"
                        :aria-label="`查看${character.name}角色词条`">{{ character.name }}</RouterLink></h3>
                      <span>{{ character.original }}</span>
                    </div>
                    <small>CV {{ character.cv }}</small>
                  </div>
                  <div class="wiki-tag-row"><span v-for="tag in character.tags" :key="tag">{{ tag }}</span></div>
                  <p>{{ character.description }}</p>
                  <div v-if="character.relatedTerms.length" class="wiki-related-links">
                    <span>相关：</span>
                    <TsButton v-for="termId in character.relatedTerms" :key="termId" size="sm" aria-haspopup="dialog"
                      @click="openTerm(termId)">{{ findTerm(termId)?.label }}</TsButton>
                  </div>
                </div>
              </article>
            </div>
          </section>

          <section v-if="shows('world')" id="world" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>04</span><div><small>GLOSSARY</small><h2>世界观与术语</h2></div></div>
            <p>点击正文中带颜色的词条可快速查看解释；这里保留完整词条位置，方便复制链接和交叉阅读。</p>
            <div class="wiki-term-grid">
              <article v-for="term in localizedWiki.terms" :id="term.target" :key="term.id" class="wiki-term-card" tabindex="-1">
                <h3>{{ term.label }}</h3>
                <p>{{ term.summary }}</p>
                <div><span v-for="alias in term.aliases" :key="alias">{{ alias }}</span></div>
                <RouterLink class="wiki-entry-card-link" :to="wikiEntryPath('term', term.id)">查看独立词条 <TsIcon name="arrowRight" :size="14" /></RouterLink>
              </article>
            </div>
          </section>

          <section v-if="shows('music')" id="music" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>05</span><div><small>MUSIC</small><h2>相关音乐</h2></div></div>
            <p>电影把网络音乐文化直接写入叙事。这里仅整理歌名、创作者、演唱角色与剧情位置，不提供音频或歌词全文；官方试听请前往作品 Music 页面。<sup><a href="#ref-music">[2]</a></sup></p>
            <ToggleGroupRoot class="wiki-filter-bar edition-segment" type="single" aria-label="音乐筛选"
              :model-value="activeMusicGroup" @update:model-value="value => { if (value) activeMusicGroup = value }">
              <ToggleGroupItem v-for="group in localizedWiki.musicGroups" :key="group.id" :value="group.id"
                data-ui="choice">{{ $ui(group.label) }}</ToggleGroupItem>
            </ToggleGroupRoot>
            <p class="wiki-result-count" aria-live="polite">显示 {{ filteredMusic.length }} 首曲目</p>
            <div class="archive-find song-find" role="search">
              <TsIcon name="search" :size="17" />
              <input v-model="songInput" type="search" :aria-label="uiText('搜索曲目')" :placeholder="uiText('歌名、作者或演唱角色')" @keydown.esc="songInput = ''">
              <TsIconButton v-if="songInput" icon="x" :label="uiText('清空输入')" @click="songInput = ''" />
            </div>
            <p v-if="!filteredMusic.length" role="status">{{ uiText('没有找到曲目') }}</p>
            <div class="wiki-music-list">
              <article v-for="song in filteredMusic" :id="song.id" :key="song.id" class="wiki-music-row" tabindex="-1">
                <div><span>{{ song.type }} · {{ song.category === 'cover' ? 'COVER' : song.category === 'remix' ? 'REMIX' : 'ORIGINAL' }}</span><h3>{{ song.title }}</h3></div>
                <dl><div><dt>{{ $ui('音乐创作人员') }}</dt><dd>{{ song.creator }}</dd></div><div><dt>演唱</dt><dd>{{ song.performer }}</dd></div></dl>
                <p>{{ song.note }}</p>
              </article>
            </div>
            <a class="wiki-source-link" href="https://www.cho-kaguyahime.com/music/" target="_blank" rel="noopener noreferrer">前往官方 Music <TsIcon name="external" :size="16" /></a>
          </section>

          <section v-if="shows('staff-cast')" id="staff-cast" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>06</span><div><small>CREDITS</small><h2>制作与配音</h2></div></div>
            <div class="wiki-credit-grid">
              <div><h3>STAFF</h3><dl><div v-for="([role, person]) in localizedWiki.staff" :key="role"><dt>{{ role }}</dt><dd>{{ person }}</dd></div></dl></div>
              <div><h3>CAST</h3><dl><div v-for="([role, person]) in localizedWiki.cast" :key="role"><dt>{{ role }}</dt><dd>{{ person }}</dd></div></dl></div>
            </div>
          </section>

          <section v-if="shows('release')" id="release" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>07</span><div><small>RELEASE &amp; MEDIA</small><h2>上映、票房与衍生作品</h2></div></div>
            <p>网络上线后，作品从日本限定上映逐步扩大至全国院线，并陆续推出漫画、小说、公式指南书及动画 BD。以下节点依据用户提供的主条目源文件整理，金额为累计票房。</p>
            <div class="wiki-release-grid">
              <div class="wiki-box-office-card">
                <div class="wiki-subsection-title"><span>BOX OFFICE</span><h3>日本院线票房节点</h3></div>
                <ol>
                  <li v-for="milestone in localizedWiki.boxOfficeMilestones" :key="milestone.day"><span>{{ milestone.day }}</span><strong>{{ milestone.gross }}</strong></li>
                </ol>
              </div>
              <div class="wiki-release-note">
                <span>HOME VIDEO</span>
                <strong>动画 BD</strong>
                <time datetime="2026-09-09">2026 年 9 月 9 日</time>
                <p>收录电影正片的实体影像版本预定于该日发售。</p>
              </div>
            </div>
            <div class="wiki-derivative-grid" role="group" aria-label="衍生作品">
              <article v-for="work in localizedWiki.derivativeWorks" :key="work.type" class="wiki-derivative-card">
                <img v-if="trustedWikiAssetPath(work.image)" :src="trustedWikiAssetPath(work.image)" :alt="work.imageAlt" loading="lazy" decoding="async" data-image-bloom>
                <span>{{ work.type }}</span>
                <h3>{{ work.title }}</h3>
                <p>{{ work.detail }}</p>
                <dl>
                  <div><dt>制作</dt><dd>{{ work.credits }}</dd></div>
                  <div><dt>{{ $ui('出版方') }}</dt><dd>{{ work.publisher }}</dd></div>
                  <div><dt>{{ $ui('发行日期') }}</dt><dd>{{ work.release }}</dd></div>
                  <div><dt>ISBN</dt><dd>{{ work.isbn }}</dd></div>
                </dl>
              </article>
            </div>
          </section>

          <section v-if="shows('references')" id="references" class="wiki-section" data-wiki-section tabindex="-1">
            <div class="wiki-section-heading"><span>08</span><div><small>SOURCES</small><h2>资料与版权说明</h2></div></div>
            <div class="wiki-copyright-note">
              <TsIcon name="shield" :size="22" />
              <div><strong>非官方网站／非官方百科</strong><p>本页为粉丝制作的资料导航，正文为原创归纳，不代表 Netflix、Colorido、Twin Engine 或作品权利方立场。页面主视觉为本站原创生成插画，不含官方角色图、截图、Logo 或商品扫描；作品名称与资料仅用于介绍和评论。</p></div>
            </div>
            <ol class="wiki-reference-list">
              <li v-for="(reference, index) in trustedReferences" :id="reference.id" :key="reference.id">
                <span>[{{ index + 1 }}]</span>
                <div><a class="wiki-source-link" :href="reference.url" target="_blank" rel="noopener noreferrer">{{ reference.label }} <TsIcon name="external" :size="14" /></a><p>{{ reference.scope }} <span>{{ $ui('核验日期：{0}', [verifiedAt]) }}</span></p></div>
              </li>
            </ol>
            <p class="wiki-image-credit">{{ uiText('本站为非官方粉丝站。角色图像、影片画面及设定资料版权归原权利方所有。') }}</p>
          </section>

          <RouterLink v-if="!full" class="chapter-next" :to="chapterUrl(nextChapter.id)">
            <span>{{ uiText('下一章') }}</span><b>{{ nextChapter.label }}</b><TsIcon name="arrowRight" :size="18" />
          </RouterLink>
          <nav v-else class="wiki-navigation-template" aria-label="相关词条导航">
            <div class="wiki-template-title"><span>超辉夜姬！Wiki</span><strong>相关词条索引</strong></div>
            <div v-for="group in localizedWiki.navigationGroups" :key="group.title" class="wiki-template-group">
              <strong>{{ $ui(group.title) }}</strong>
              <div>
                <RouterLink v-for="link in group.links.filter((item) => item.route)" :key="link.target" :to="link.route">{{ link.label }}</RouterLink>
                <a v-for="link in group.links.filter((item) => !item.route)" :key="link.target" :href="`#${link.target}`">{{ link.label }}</a>
              </div>
            </div>
          </nav>
        </article>

        <aside v-if="shows('overview')" class="wiki-info-panel" data-material="sidebar" aria-label="作品信息">
          <div class="wiki-info-head"><span>作品档案</span><strong>超かぐや姫！</strong></div>
          <dl><div v-for="([label, value]) in localizedWiki.infoRows" :key="label"><dt>{{ $ui(label) }}</dt><dd>{{ value }}</dd></div></dl>
          <a class="wiki-source-link" href="https://www.netflix.com/sg-zh/title/81756595" target="_blank" rel="noopener noreferrer">Netflix 作品页 <TsIcon name="external" :size="15" /></a>
          <small>资料核验至 {{ verifiedAt }}</small>
        </aside>
      </div>
      </template>
    </div>

    <TsButton variant="icon" v-if="showBackToTop" class="wiki-back-to-top" type="button" aria-label="返回页面顶部" @click="scrollToTop"><TsIcon name="chevronUp" :size="20" /></TsButton>

    <DialogRoot :open="Boolean(activeTerm)" @update:open="open => { if (!open) activeTerm = null }">
      <DialogPortal v-if="activeTerm">
        <DialogOverlay class="wiki-term-scrim" />
        <DialogContent class="wiki-term-drawer" data-material="popover">
          <div class="wiki-term-drawer-head">
            <span>词条速览</span>
            <DialogClose data-ui="icon" aria-label="关闭词条速览"><TsIcon name="x" :size="18" /></DialogClose>
          </div>
          <DialogTitle>{{ activeTerm.label }}</DialogTitle>
          <DialogDescription>{{ activeTerm.summary }}</DialogDescription>
          <div class="wiki-tag-row"><span v-for="alias in activeTerm.aliases" :key="alias">{{ alias }}</span></div>
          <DialogClose as-child>
            <RouterLink :to="wikiEntryPath('term', activeTerm.id)">打开独立词条 <TsIcon name="arrowRight" :size="15" /></RouterLink>
          </DialogClose>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </main>
</template>
