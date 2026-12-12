<script setup>
import { computed } from 'vue';
import akiraSource from '../data/wiki-sources/akira.mediawiki?raw';
import irohaSource from '../data/wiki-sources/iroha.mediawiki?raw';
import kaguyaSource from '../data/wiki-sources/kaguya.mediawiki?raw';
import mamiSource from '../data/wiki-sources/mami.mediawiki?raw';
import noiSource from '../data/wiki-sources/noi.mediawiki?raw';
import raiSource from '../data/wiki-sources/rai.mediawiki?raw';
import rokaSource from '../data/wiki-sources/roka.mediawiki?raw';
import yachiyoSource from '../data/wiki-sources/yachiyo.mediawiki?raw';
import { parseKaguyaMediaWiki, parseMediaWikiArticle } from '../utils/mediaWikiArticle';
import { localizeWikiSourceArticle } from '../services/wikiSourceLocalization';

const props = defineProps({
  sourceKey: { type: String, required: true }
});

const sourceMap = {
  akira: akiraSource,
  iroha: irohaSource,
  kaguya: kaguyaSource,
  mami: mamiSource,
  noi: noiSource,
  rai: raiSource,
  roka: rokaSource,
  yachiyo: yachiyoSource
};

const article = computed(() => localizeWikiSourceArticle(props.sourceKey === 'kaguya'
  ? parseKaguyaMediaWiki(sourceMap[props.sourceKey])
  : parseMediaWikiArticle(sourceMap[props.sourceKey] || '')));
// The source may start with fields, before its first group heading.
const profileGroups = computed(() => {
  const groups = [];
  for (const row of article.value.profileRows) {
    if (row.group || !groups.length) groups.push({ title: row.group ? row.label : '', rows: [] });
    if (!row.group) groups.at(-1).rows.push(row);
  }
  return groups;
});
const visibleSections = computed(() => article.value.sections.filter((section) => section.id !== 'source-notes'));
</script>

<template>
  <section id="source-profile" class="wiki-entry-section wiki-source-profile" tabindex="-1">
    <div class="wiki-entry-section-title"><span>00</span><h2>基本资料（源条目）</h2></div>
    <template v-for="(group, index) in profileGroups" :key="index">
      <h3 v-if="group.title" class="wiki-source-profile-group">{{ group.title }}</h3>
      <dl v-if="group.rows.length">
        <div v-for="row in group.rows" :key="`${row.label}-${row.valueHtml}`" class="wiki-source-profile-row">
          <dt>{{ row.label }}</dt>
          <dd v-html="row.valueHtml"></dd>
        </div>
      </dl>
    </template>
  </section>

  <section
    v-for="(section, index) in visibleSections"
    :id="section.id"
    :key="section.id"
    class="wiki-entry-section wiki-source-section"
    tabindex="-1"
  >
    <div class="wiki-entry-section-title"><span>{{ String(index + 1).padStart(2, '0') }}</span><h2>{{ section.title }}</h2></div>
    <div class="wiki-source-content" v-html="section.html"></div>
  </section>
</template>
