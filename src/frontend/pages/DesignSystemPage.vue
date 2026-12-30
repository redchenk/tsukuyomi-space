<script setup>
import { ToggleGroupRoot } from 'reka-ui';
import '../styles/jingyue/reading-preview.css';
import { computed, ref } from 'vue';
import { interfaceLanguage } from '../i18n/runtime';
import TsButton from '../components/TsButton.vue';
import TsIcon from '../components/TsIcon.vue';
import ReadingSpecimen from '../components/ReadingSpecimen.vue';
import DesignFoundations from '../components/DesignFoundations.vue';
import DesignSwatches from '../components/DesignSwatches.vue';
import TsToggle from '../components/TsToggle.vue';
import ThemeLens from '../components/ThemeLens.vue';
import TsPageHeader from '../components/TsPageHeader.vue';
import { siteArt } from '../data/siteArt';
import SeasonDotPlate from '../components/SeasonDotPlate.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsFilterChip from '../components/TsFilterChip.vue';
import LikeButton from '../components/LikeButton.vue';
import TsField from '../components/TsField.vue';
import { activeSeason, newYearAvailable, useSeasonTheme } from '../composables/useSeasonTheme';
import { NEW_YEAR } from '../services/seasonTheme.mjs';

defineProps({ theme: String });
const emit = defineEmits(['toggle-theme']);
const { selection, setPreference } = useSeasonTheme();
const regular = { spring: '春樱', summer: '夏海', autumn: '秋枫', winter: '冬雪' };
const seasons = computed(() => newYearAvailable.value ? { ...regular, [NEW_YEAR]: '2027' } : regular);
const seasonKeys = computed(() => Object.keys(seasons.value));
const seasonIndex = computed(() => seasonKeys.value.indexOf(selection.value.artwork));
function nextSeason() {
  setPreference({ mode: seasonKeys.value[(seasonIndex.value + 1) % seasonKeys.value.length] });
}
const sections = [
  ['controls', '操作与表单'], ['state-title', '状态卡片'], ['palette', '四季配色'],
  ['foundations', '字体'], ['space-title', '间距'], ['reading-spec', '辅助栏对照']
];
const messageStates = [
  { label: '访客', title: '登录后查看站内信', detail: '登录后可以阅读回复和系统通知。', action: '前往登录', to: '/login?redirect=/notifications' },
  { label: '无权限', title: '这个入口仅对管理成员开放', detail: '你仍可以返回广场，查看公开内容。', action: '返回广场', to: '/plaza' },
  { label: '加载失败', title: '站内信暂时没能载入', detail: '连接恢复后可以重新读取，已读状态会保留。', action: '重试示例' },
  { label: '空列表', title: '还没有站内信', detail: '收到第一条回复或系统通知后，它会出现在这里。' }
];
const stateIndex = ref(0);
const messageState = computed(() => messageStates[stateIndex.value]);
const favourite = ref(false);
function toggleFavourite() {
  favourite.value = !favourite.value;
  return favourite.value;
}
const customLabel = ref('');

const copy = {
  zh: { primary: '保存设置', secondary: '查看详情', danger: '删除草稿', quiet: '取消', filters: ['全部', '未读', '已收藏'], long: '保存当前房间的语音、字幕与对话偏好设置', field: '房间名称', value: '八千代的房间' },
  en: { primary: 'Save settings', secondary: 'View details', danger: 'Delete draft', quiet: 'Cancel', filters: ['All', 'Unread', 'Saved'], long: 'Save voice, caption and conversation preferences for this room', field: 'Room name', value: 'Yachiyo’s room' },
  ja: { primary: '設定を保存', secondary: '詳細を見る', danger: '下書きを削除', quiet: 'キャンセル', filters: ['すべて', '未読', '保存済み'], long: 'この部屋の音声・字幕・会話に関する設定をまとめて保存する', field: '部屋の名前', value: '八千代の部屋' }
};
const language = ref(interfaceLanguage.value);
const t = computed(() => copy[language.value]);
const choice = ref(0), roomName = ref(t.value.value), feedback = ref(''), narrow = ref(false), busy = ref(false);
function selectLanguage(event) {
  language.value = event.target.value;
  roomName.value = t.value.value;
  feedback.value = '';
}
</script>

<template>
  <main data-ui-layout="content" class="ui-page ui-stack samples-page">
    <TsPageHeader class="samples-hero" title="月读设计系统" description="月白纸面与四季插画承托作品，宋体标出章节，黑体照顾每一行信息。" :art="siteArt.galleryCover">
      <template #actions>
        <TsButtonLink to="/plaza" variant="primary">查看广场实页<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        <TsToggle variant="secondary" :pressed="theme === 'dark'" @click="emit('toggle-theme', $event)">{{ theme === 'dark' ? '切为浅色' : '切为深色' }}</TsToggle>
      </template>
    </TsPageHeader>
    <nav class="spec-nav" aria-label="展示页目录">
      <a v-for="[id, title] in sections" :key="id" :href="'#' + id" data-native-navigation>{{ title }}</a>
    </nav>
    <section id="controls" tabindex="-1">
      <div class="samples-section-head"><h2>操作与表单</h2>
        <div class="ui-actions samples-controls">
          <label>示例语言 <select class="ui-field" :value="language" @change="selectLanguage"><option value="zh">中文</option><option value="en">English</option><option value="ja">日本語</option></select></label>
          <label><input type="checkbox" v-model="narrow"> 窄栏预览</label>
          <label><input type="checkbox" v-model="busy"> 忙碌状态</label>
        </div>
      </div>
      <p class="spec-component-note">按 Tab 键查看焦点，进入筛选组后用方向键移动，按空格选中。切换语言、栏宽或忙碌状态，检查文字与按钮的排列。</p>
      <div class="ui-grid" :lang="language" :class="{ 'samples-narrow': narrow }">
        <section class="ui-panel ui-stack">
          <h3>按钮与尺寸</h3>
          <div class="ui-actions"><TsButton variant="primary" size="lg" :loading="busy" @click="feedback = t.primary">{{ t.primary }}</TsButton><TsButton @click="feedback = t.secondary">{{ t.secondary }}</TsButton><TsButton size="sm" variant="ghost" @click="feedback = t.quiet">{{ t.quiet }}</TsButton></div>
          <div class="ui-actions"><LikeButton :pressed="favourite" data-ui="ghost" class="ts-button" :toggle="toggleFavourite">{{ language === 'en' ? 'Favourite' : language === 'ja' ? 'お気に入り' : '收藏' }}</LikeButton><TsButton variant="danger" @click="feedback = t.danger">{{ t.danger }}</TsButton></div>
          <div class="ui-actions"><TsButtonLink variant="accent" to="/payments"><TsIcon name="creditCard" :size="17" />{{ language === 'en' ? 'Payments' : language === 'ja' ? 'お支払い' : '支付中心' }}</TsButtonLink><TsButton disabled>{{ t.primary }}</TsButton></div>
        </section>
        <section class="ui-panel ui-stack">
          <h3>筛选与提交</h3>
          <ToggleGroupRoot class="ui-actions" type="single" aria-label="收件箱筛选" :model-value="choice"
            @update:model-value="index => { if (index !== undefined) choice = index }">
            <TsFilterChip v-for="(item, i) in t.filters" :key="i" :value="i">{{ item }}</TsFilterChip>
          </ToggleGroupRoot>
          <form class="ui-stack" @submit.prevent="feedback = roomName">
            <TsField v-model="roomName" :label="t.field" required maxlength="72" />
            <TsField id="test-action-label" v-model="customLabel" label="试用长按钮文字" maxlength="320" :placeholder="t.long" />
            <div class="ui-modal-footer"><TsButton variant="primary" type="submit" :loading="busy"><TsIcon name="check" :size="18" /><span>{{ customLabel || t.long }}</span></TsButton></div>
          </form>
        </section>
      </div>
      <output class="samples-feedback" aria-live="polite">{{ feedback }}</output>
    </section>
    <section class="spec-foundations" aria-labelledby="state-title">
      <h2 id="state-title" tabindex="-1">状态卡片</h2>
      <p>只在成功读取后显示空列表。遇到访问限制或加载失败，卡片说明原因并提供可执行的下一步。</p>
      <ToggleGroupRoot class="ui-actions spec-state-tabs" type="single" aria-label="卡片状态" :model-value="stateIndex"
        @update:model-value="index => { if (index !== undefined) stateIndex = index }">
        <TsFilterChip v-for="(state, index) in messageStates" :key="state.label" :value="index">{{ state.label }}</TsFilterChip>
      </ToggleGroupRoot>
      <div class="read-support-card spec-state-card" aria-live="polite">
        <h3 class="read-group-title">{{ messageState.title }}</h3>
        <p class="read-description">{{ messageState.detail }}</p>
        <TsButtonLink v-if="messageState.to" :to="messageState.to">{{ messageState.action }}</TsButtonLink>
        <TsButton v-else-if="messageState.action" @click="stateIndex = 3">{{ messageState.action }}</TsButton>
      </div>
    </section>
    <section id="palette" tabindex="-1" class="samples-palette spec-foundations">
      <h2>颜色 Token</h2><p>纸面、正文、说明和操作各有固定用途。切换季节或深浅色，可查看该主题实际使用的色值。</p>
        <div class="samples-instrument">
          <div class="samples-plate">
            <div class="samples-plate-caption">
              <h2>四季配色</h2><span>{{ String(seasonIndex + 1).padStart(2, '0') }} / {{ String(seasonKeys.length).padStart(2, '0') }}</span>
            </div>
            <SeasonDotPlate :season="activeSeason" />
            <div class="samples-plate-controls">
              <span aria-live="polite">{{ $ui(seasons[selection.artwork]) }}</span>
              <TsButton size="sm" @click="nextSeason">下一季<TsIcon name="arrowRight" :size="16" /></TsButton>
            </div>
          </div>
          <div class="samples-season-actions ui-actions">
            <ToggleGroupRoot class="ui-actions" type="single" aria-label="季节" :model-value="selection.artwork"
              @update:model-value="mode => { if (mode) setPreference({ mode }) }">
              <TsFilterChip v-for="(label, key) in seasons" :key="key" size="sm" :value="key">{{ $ui(label) }}</TsFilterChip>
            </ToggleGroupRoot>
            <TsToggle :pressed="theme === 'dark'" aria-label="夜间模式" @click="emit('toggle-theme', $event)"><ThemeLens :dark="theme === 'dark'" />夜间模式</TsToggle>
          </div>
        </div>
      <DesignSwatches />
    </section>
    <ReadingSpecimen :theme="theme" />
    <DesignFoundations />
  </main>
</template>

<style scoped>
.samples-page { max-width: 72rem; gap: var(--ui-section); }
.samples-hero { min-height: clamp(14rem, 21vw, 18rem); }
.samples-instrument { display: flex; flex-wrap: wrap; gap: var(--ui-stack); align-items: center; justify-content: space-between; padding-block: var(--ui-stack); }
.samples-plate {
  --plate-accent: var(--accent-ink);
  flex: 1 1 23rem; display: flex; flex-wrap: wrap; align-items: center; gap: var(--ui-stack);
  min-width: 0; padding-block: var(--ui-gap); color: var(--ink);
}
.samples-plate .season-dot-plate { width: clamp(7.5rem, 14vw, 11rem); }
.samples-plate-caption, .samples-plate-controls { display: grid; gap: .25rem; }
.samples-plate-controls { display: flex; align-items: center; flex-wrap: wrap; gap: var(--ui-gap); }
.samples-plate-caption h2, .samples-plate-controls > span { font: 500 var(--ui-control-type)/1.5 var(--sans); }
.samples-plate-caption > span { font: var(--ui-control-type)/1.5 var(--mono); color: var(--muted); }
@media (max-width: 640px) {
  .samples-hero { min-height: auto; }
  .samples-plate { gap: var(--ui-gap); justify-content: space-between; }
}
.samples-section-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--ui-stack); margin-bottom: 1.25rem; }
.samples-section-head h2, .ui-panel h3 { font: 500 clamp(1.25rem, 1rem + .8vw, 1.75rem)/1.4 var(--serif); }
.samples-palette { padding-bottom: var(--ui-stack); border-bottom: 1px solid var(--line); }
.samples-controls label { display: inline-flex; align-items: center; gap: var(--ui-gap); }
.samples-controls { column-gap: var(--ui-stack); }
.samples-narrow { inline-size: min(100%, 20rem); }
.samples-feedback { display: block; margin-top: var(--ui-gap); overflow-wrap: anywhere; color: var(--muted); }
</style>
