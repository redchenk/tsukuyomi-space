<script setup>
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import KaguyaSourceArticle from '../components/KaguyaSourceArticle.vue';
import { useStorage } from '@vueuse/core';
import ArchiveActions from '../components/ArchiveActions.vue';
import TsIconButton from '../components/TsIconButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsExhibit from '../components/TsExhibit.vue';
import kaguya from '../assets/portraits/still-kaguya.webp';
import iroha from '../assets/portraits/still-iroha.webp';
import yachiyo from '../assets/portraits/still-yachiyo.webp';
import akira from '../assets/portraits/still-akira.webp';
import TsIcon from '../components/TsIcon.vue';
import {
  entrySongs,
  getWikiEntry,
  relatedWikiEntries,
  wikiEntryPath
} from '../data/cosmicKaguyaWikiEntries';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import { localizeWikiData } from '../services/wikiLocalization';
import wikiMetadata from '../../../shared/wiki-search.cjs';
import { applySeo } from '../utils/seo';
import { decodeWikiHash, trustedWikiAssetPath, trustedWikiSourceUrl } from '../utils/wikiSecurity';

const props = defineProps({
  kind: { type: String, required: true },
  slug: { type: String, required: true }
});

const sourceEntry = computed(() => getWikiEntry(props.kind, props.slug));
const entry = computed(() => localizeWikiData(sourceEntry.value));
const related = computed(() => localizeWikiData(relatedWikiEntries(sourceEntry.value)));
const songs = computed(() => localizeWikiData(entrySongs(sourceEntry.value)));
const trustedMoegirlUrl = computed(() => trustedWikiSourceUrl(entry.value?.moegirl?.url));
const trustedSourceLinks = computed(() => (entry.value?.sourceLinks || [])
  .map((source) => ({ ...source, url: trustedWikiSourceUrl(source.url) }))
  .filter((source) => source.url));
const activeImageVariantId = ref(null);
const scenes = { kaguya, iroha, yachiyo, akira };
const scene = computed(() => scenes[entry.value?.slug]);
const savedSize = useStorage('tsukuyomi_reading_size_v1', 17, undefined, { writeDefaults: false });
const size = computed({
  get: () => [15,17,19,21,23].includes(savedSize.value) ? savedSize.value : 17,
  set: n => { savedSize.value = n; }
});
const imageVariants = computed(() => {
  const current = entry.value, choices = [...(current?.imageVariants || [])];
  if (choices.length && current.guide) {
    choices.push({ ...current.guide, id: 'guide', label: uiText('设定图'), imageAlt: current.title + ' · ' + uiText('设定图') });
  }
  if (scene.value) choices.push({ id: 'frame', label: uiText('剧照'), imageAlt: current.title + ' · ' + uiText('剧照') });
  return choices;
});
const activeImage = computed(() => {
  if (!entry.value) return null;
  const variant = imageVariants.value.find((item) => item.id === activeImageVariantId.value) || imageVariants.value[0];
  return variant || {
    image: entry.value.image,
    imageAlt: entry.value.imageAlt,
    imageLayout: entry.value.imageLayout,
    imageSource: entry.value.imageSource
  };
});
const artUrl = computed(() => activeImage.value?.id === 'frame' ? scene.value : trustedWikiAssetPath(activeImage.value?.image));
const sectionLinks = computed(() => {
  if (!entry.value) return [];
  const links = entry.value.sourceSectionLinks
    ? [...entry.value.sourceSectionLinks]
    : entry.value.sections.map((section, index) => ({ id: `section-${index + 1}`, label: section[0] }));
  if (!entry.value.sourceArticle) links.unshift({ id: 'basic-profile', label: '基本资料' });
  if (!entry.value.sourceArticle && entry.value.spoiler.length) links.push({ id: 'spoiler', label: '剧透经历' });
  if (related.value.length) links.push({ id: 'related', label: '关联词条' });
  if (entry.value.kind === 'character') links.push({ id: 'moegirl', label: '萌娘百科' });
  else links.push({ id: 'gallery', label: '图片资料' });
  links.push({ id: 'sources', label: '资料来源' });
  return links;
});

function applyEntrySeo() {
  if (!entry.value) {
    applySeo({
      title: '词条未找到 - 超辉夜姬！Wiki',
      description: '请求的超时空辉夜姬 Wiki 词条不存在。',
      path: window.location.pathname,
      noindex: true
    });
    return;
  }
  const path = wikiEntryPath(entry.value.kind, entry.value.slug);
  const search = wikiMetadata.wikiSearch(entry.value, interfaceLanguage.value);
  const keywords = [
    entry.value.title,
    entry.value.original,
    ...entry.value.aliases,
    ...entry.value.tags,
    entry.value.kind === 'character' ? '超时空辉夜姬角色' : '超时空辉夜姬世界观',
    '超辉夜姬 Wiki'
  ].filter(Boolean);
  applySeo({
    ...search,
    keywords,
    path,
    image: entry.value.image || undefined,
    type: 'article',
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: `${entry.value.title} - ${entry.value.kindLabel}`,
      description: search.description,
      image: entry.value.image ? [`https://yachiyo.hk${entry.value.image}`] : undefined,
      mainEntityOfPage: `https://yachiyo.hk${path}`,
      inLanguage: interfaceLanguage.value === 'ja' ? 'ja' : interfaceLanguage.value === 'en' ? 'en' : 'zh-CN',
      keywords: keywords.join(', '),
      citation: trustedSourceLinks.value.map(source => source.url),
      about: entry.value.title
    }
  });
}

const mobileContents = ref(null);
function scrollToSection(id, event) {
  if (mobileContents.value) mobileContents.value.open = false;
  event?.preventDefault();
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.history.replaceState(window.history.state, '', `#${id}`);
  target.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  nextTick(() => target.focus({ preventScroll: true }));
}

function focusInitialHash() {
  const id = decodeWikiHash(window.location.hash);
  if (!id) return;
  const target = document.getElementById(id);
  if (target) window.requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
}

watch(entry, () => {
  activeImageVariantId.value = imageVariants.value.find(pic => pic.id === 'tsukuyomi')?.id || imageVariants.value[0]?.id || null;
  applyEntrySeo();
  nextTick(focusInitialHash);
}, { immediate: true });

onMounted(() => {
  document.body.classList.add('wiki-entry-open');
  focusInitialHash();
});

onUnmounted(() => document.body.classList.remove('wiki-entry-open'));
</script>

<template>
  <main data-ui-layout="content" class="page wiki-entry-page edition-page archive-entry">
    <div v-if="entry" class="wiki-entry-shell">
      <nav class="wiki-entry-breadcrumb archive-crumbs" aria-label="面包屑导航">
        <RouterLink to="/wiki"><TsIcon name="arrowLeft" :size="16" />{{ uiText('月读百科') }}</RouterLink>
        <TsIcon name="chevronRight" :size="13" />
        <RouterLink :to="entry.kind === 'character' ? '/wiki?chapter=characters' : '/wiki?chapter=world'">
          {{ entry.kind === 'character' ? uiText('登场人物') : uiText('世界观与术语') }}
        </RouterLink>
        <TsIcon name="chevronRight" :size="13" /><b>{{ entry.title }}</b>
        <ArchiveActions />
      </nav>
      <div class="entry-spread" :style="{ '--wiki-size': size / 16 + 'rem' }">
        <figure
          class="wiki-entry-hero-visual"
          :class="{ 'is-cutout': ['reality','tsukuyomi'].includes(activeImage?.id), 'is-scene': activeImage?.id === 'frame' }"
          :data-entry="entry.slug" :data-kind="entry.kind"
          :style="{
            '--entry-image-ratio': activeImage?.imageLayout?.ratio || '4 / 5',
            '--entry-image-fit': activeImage?.imageLayout?.fit || 'cover',
            '--entry-image-position': activeImage?.imageLayout?.position || 'center center'
          }"
        >
          <div class="wiki-entry-image-frame">
            <TsExhibit v-if="artUrl" :label="uiText('放大查看{0}', [activeImage.imageAlt])" :caption="activeImage.imageAlt" :src="artUrl">
              <span v-if="['reality','tsukuyomi'].includes(activeImage?.id)" class="entry-orbit" aria-hidden="true"></span>
              <img :key="artUrl" :src="artUrl" :alt="activeImage.imageAlt" decoding="async" fetchpriority="high" data-image-bloom>
            </TsExhibit>
            <div v-else class="wiki-entry-image-placeholder" role="img" :aria-label="`${entry.title}图片预留位置`">
              <TsIcon :name="entry.kind === 'character' ? 'user' : 'image'" :size="38" />
              <strong>{{ entry.title }}</strong>
              <span>{{ $ui('暂无可用图片') }}</span>
            </div>
          </div>
          <ToggleGroupRoot v-if="imageVariants.length > 1" class="wiki-entry-image-variants edition-segment" type="single"
            :aria-label="uiText('{0}形象切换',[entry.title])"
            :model-value="activeImageVariantId" @update:model-value="value => { if (value) activeImageVariantId = value }">
            <ToggleGroupItem v-for="variant in imageVariants" :key="variant.id" :value="variant.id" data-ui="choice">
              {{ variant.id === 'tsukuyomi' ? uiText('月读') : $ui(variant.label) }}
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <div class="entry-shortcuts">
            <TsButtonLink v-if="entry.slug === 'yachiyo'" to="/room" variant="ghost"><TsIcon name="message" :size="15" />{{ uiText('进入八千代房间') }}</TsButtonLink>
            <TsExhibit v-if="scene" :src="scene" :caption="entry.title" :label="uiText('查看主视觉')"><TsIcon name="image" :size="16" />{{ uiText('查看主视觉') }}</TsExhibit>
            <TsButtonLink v-else :to="entry.kind === 'character' ? '/wiki?chapter=characters' : '/wiki?chapter=world'" variant="ghost">
              <TsIcon name="list" :size="16" />{{ entry.kind === 'character' ? uiText('登场人物') : uiText('全部术语') }}
            </TsButtonLink>
          </div>
          <figcaption v-if="activeImage?.imageSource && !entry.sourceArticle">
            图源：{{ activeImage.imageSource.title }}<template v-if="activeImage.imageSource.page"> {{ $ui('第 {0} 页', [activeImage.imageSource.page]) }}</template>
          </figcaption>
        </figure>

      <div class="wiki-entry-layout" :class="{ 'wiki-entry-layout-source': entry.sourceArticle }">
        <header class="wiki-entry-hero-copy">
          <div class="entry-overline">
            <p><span v-if="!entry.sourceArticle">{{ $ui(entry.kindLabel) }}</span><template v-else>{{ $ui(entry.kindLabel) }}</template>　/　{{ entry.original }}</p>
            <div role="group" :aria-label="uiText('字体与字号')">
              <TsIconButton icon="minus" :label="uiText('缩小字号')" :disabled="size <= 15" @click="size -= 2" />
              <output aria-live="polite">{{ size }}</output>
              <TsIconButton icon="plus" :label="uiText('增大字号')" :disabled="size >= 23" @click="size += 2" />
            </div>
          </div>
          <h1 class="ui-page-title">{{ entry.title }}</h1>
          <div class="entry-tags"><strong v-if="entry.cv">CV　{{ entry.cv }}</strong>{{ entry.tags.join(' ／ ') }}</div>
          <p class="wiki-entry-headline">{{ entry.summary || entry.headline }}</p>
        </header>
        <details ref="mobileContents" class="wiki-mobile-contents"><summary>本页目录</summary>
          <nav aria-label="词条章节"><a v-for="link in sectionLinks" :key="link.id" :href="'#' + link.id" @click="scrollToSection(link.id, $event)">{{ $ui(link.label) }}</a></nav>
        </details>
        <aside class="wiki-entry-toc" data-material="sidebar">
          <nav aria-label="词条目录">
            <a v-for="link in sectionLinks" :key="link.id" :href="`#${link.id}`" @click="scrollToSection(link.id, $event)">
              {{ $ui(link.label) }}
            </a>
          </nav>
        </aside>

        <aside v-if="!entry.sourceArticle" class="wiki-entry-infobox" id="basic-profile" tabindex="-1" data-material="sidebar" aria-label="词条基本资料">
          <div><small>BASIC PROFILE</small><strong>基本资料</strong></div>
          <dl>
            <div><dt>名称</dt><dd>{{ entry.title }}</dd></div>
            <div><dt>原名／别名</dt><dd>{{ entry.aliases.join('／') }}</dd></div>
            <div v-for="([label, value]) in entry.facts" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div>
          </dl>
          <span>非官方粉丝整理</span>
        </aside>
        <article class="wiki-entry-article" data-material="content">
          <div v-if="!entry.sourceArticle" class="wiki-entry-notice" role="note">
            <TsIcon name="note" :size="20" />
            <p>本页依据官方资料与所列参考来源整理。原文名称与引用以来源为准。</p>
          </div>

          <KaguyaSourceArticle v-if="entry.sourceArticle" :source-key="entry.sourceArticle" />
          <template v-else>
            <section
              v-for="([title, paragraphs], index) in entry.sections"
              :id="`section-${index + 1}`"
              :key="title"
              class="wiki-entry-section"
              tabindex="-1"
            >
              <div class="wiki-entry-section-title"><span>{{ String(index + 1).padStart(2, '0') }}</span><h2>{{ title }}</h2></div>
              <p v-for="paragraph in paragraphs" :key="paragraph">{{ paragraph }}</p>
            </section>

            <section v-if="entry.spoiler.length" id="spoiler" class="wiki-entry-section" tabindex="-1">
              <div class="wiki-entry-section-title"><span>!</span><h2>剧透经历</h2></div>
              <details class="wiki-entry-spoiler">
                <summary><TsIcon name="shield" :size="18" /> 展开身份与结局相关内容</summary>
                <div><strong>严重剧透警告</strong><p v-for="paragraph in entry.spoiler" :key="paragraph">{{ paragraph }}</p></div>
              </details>
            </section>
          </template>

          <section v-if="related.length || songs.length" id="related" class="wiki-entry-section" tabindex="-1">
            <div class="wiki-entry-section-title"><span>∞</span><h2>关联词条</h2></div>
            <div class="wiki-entry-related-grid">
              <RouterLink v-for="item in related" :key="`${item.kind}-${item.slug}`" :to="wikiEntryPath(item.kind, item.slug)">
                <small>{{ item.kind === 'character' ? '角色' : '名词' }}</small>
                <strong>{{ item.label }}</strong>
                <TsIcon name="arrowRight" :size="15" />
              </RouterLink>
            </div>
            <div v-if="songs.length" class="wiki-entry-song-list">
              <h3>关联音乐</h3>
              <div v-for="song in songs" :key="song.id"><strong>{{ song.title }}</strong><span>{{ song.creator }}</span></div>
            </div>
          </section>

          <section v-if="entry.kind === 'character' && trustedMoegirlUrl" id="moegirl" class="wiki-entry-section wiki-entry-moegirl-section" tabindex="-1">
            <div class="wiki-entry-section-title"><span>↗</span><h2>外部百科</h2></div>
            <a
              class="wiki-entry-moegirl-card"
              :href="trustedMoegirlUrl"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="`跳转至萌娘百科：${entry.title}`"
            >
              <span class="wiki-entry-moegirl-icon"><TsIcon name="book" :size="32" /></span>
              <span class="wiki-entry-moegirl-copy">
                <small>MOEGIRL ENCYCLOPEDIA</small>
                <strong>跳转至萌娘百科</strong>
                <span>{{ entry.moegirl.standalone ? `打开${entry.title}的独立角色词条` : '该角色暂无独立词条，打开作品“主要角色”目录' }}</span>
              </span>
              <span class="wiki-entry-moegirl-action">新标签打开 <TsIcon name="external" :size="17" /></span>
            </a>
          </section>

          <section v-else id="gallery" class="wiki-entry-section" tabindex="-1">
            <div class="wiki-entry-section-title"><span>▣</span><h2>图片资料</h2></div>
            <p class="wiki-entry-gallery-intro">更多图片将在取得使用许可并确认来源后添加。</p>
            <div class="wiki-entry-gallery">
              <div v-for="slot in entry.gallerySlots" :key="slot.label" class="wiki-entry-gallery-slot">
                <TsIcon name="image" :size="28" />
                <strong>{{ $ui(slot.label) }}</strong>
                <span>{{ $ui('暂无可用图片') }}</span>
                <small>等待补充授权清晰的图片</small>
              </div>
            </div>
          </section>

          <section id="sources" class="wiki-entry-section" tabindex="-1">
            <div class="wiki-entry-section-title"><span>※</span><h2>资料来源与编辑说明</h2></div>
            <ul class="wiki-entry-sources">
              <li v-for="source in trustedSourceLinks" :key="source.url"><a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.label }} <TsIcon name="external" :size="14" /></a></li>
            </ul>
            <p class="wiki-entry-source-note"><a rel="bookmark" :href="wikiEntryPath(entry.kind, entry.slug)"><span>引用本词条</span> · <cite>{{ entry.title }}</cite></a></p>
            <p class="wiki-entry-source-note">核验日期：{{ entry.verifiedAt }}。图片、截图与角色立绘的著作权归原权利方；图片使用条件以所列来源为准。</p>
          </section>
        </article>

      </div>
      </div>
    </div>

    <section v-else class="wiki-entry-not-found" data-material="content">
      <TsIcon name="search" :size="42" />
      <h1 class="ui-page-title">没有找到这个词条</h1>
      <p>链接可能已更名，或者词条仍在整理中。</p>
      <RouterLink to="/wiki">返回超辉夜姬！Wiki</RouterLink>
    </section>
  </main>
</template>
