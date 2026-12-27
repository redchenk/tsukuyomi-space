<script setup>
import { computed } from 'vue';
import { uiText } from '../i18n/runtime';
import { nameInitial } from '../utils/userName.mjs';
import { formatDateMinute } from '../utils/time';
import { readingTimeLabel } from '../utils/reading';
import TsArtwork from './TsArtwork.vue';
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';
import TsToggle from './TsToggle.vue';
import LikeButton from './LikeButton.vue';
import UserLevelBadge from './UserLevelBadge.vue';

const props = defineProps({
  article: { type: Object, required: true },
  to: { type: String, required: true },
  actions: { type: Object, required: true },
  lang: { type: String, default: 'zh' },
  level: [Number, Object], priority: Boolean, home: Boolean, featured: Boolean
});
const emit = defineEmits(['preview']);
const state = computed(() => props.actions.entry(props.article));
const disabled = computed(() => !!state.value.pending || state.value.syncing);
const author = computed(() => props.article.author_nickname || props.article.author_username || props.article.author || uiText('月下旅人'));
const publishedAt = article => article?.published_at || article?.created_at || article?.publish_date;
const published = computed(() => publishedAt(props.article));
const date = computed(() => published.value && formatDateMinute(published.value, props.lang === 'en' ? 'en-US' : props.lang === 'ja' ? 'ja-JP' : 'zh-CN'));
const toggle = action => props.actions.toggle(props.article, action, props.to);
</script>

<template>
  <article :data-article-id="article.id" class="journal-row edition-row" :class="{ 'has-media': article.cover_image }">
    <div class="journal-copy entry-text">
      <div class="journal-byline entry-byline">
        <component :is="article.author_username ? 'RouterLink' : 'span'" :to="article.author_username ? '/users/' + encodeURIComponent(article.author_username) : undefined" class="journal-author">
          <span class="journal-avatar">
            <span>{{ nameInitial(author) }}</span>
            <img v-if="article.author_avatar" :src="article.author_avatar" alt="" width="26" height="26" loading="lazy" decoding="async" @error="$event.target.hidden = true">
          </span>
          <span>{{ author }}</span>
        </component>
        <UserLevelBadge v-if="level" :level="level" :lang="lang" compact :show-title="false" />
        <span v-if="article.category" class="edition-topic" :data-hue="/评论|考察|分析|设定/.test(article.category) ? 'sea' : undefined">{{ article.category }}</span>
        <span v-if="article.pinned_at" class="journal-pinned"><TsIcon name="sparkles" :size="13" />{{ uiText('精选') }}</span>
        <time v-if="published" :datetime="published" :title="date">{{ date }}</time>
        <span v-if="!home" class="entry-duration">{{ readingTimeLabel(article, lang) }}</span>
      </div>
      <RouterLink :to="to" class="journal-title" :class="{ 'featured-story': featured }">
        <component :is="home ? 'h3' : 'h2'">{{ article.title }}</component>
      </RouterLink>
      <p v-if="article.excerpt" class="journal-excerpt">{{ article.excerpt }}</p>
      <div class="journal-engagement entry-reactions">
        <LikeButton data-ui-part="row" :pressed="state.liked" :disabled="disabled" :toggle="() => toggle('liked')" :icon-size="16"
          :aria-label="uiText('点赞：{0}', [article.title])">{{ state.likes }}</LikeButton>
        <RouterLink :to="to + '#article-comments'" :aria-label="uiText('{0} 条评论', [article.comment_count || 0])">
          <TsIcon name="message" :size="15" />{{ article.comment_count || 0 }}
        </RouterLink>
        <TsButton :aria-label="uiText('快速预览')" class="quick-read" data-ui-part="row" @click="emit('preview', article)">
          <TsIcon name="eye" :size="16" />{{ uiText('快速预览') }}
        </TsButton>
        <span v-if="!home" class="entry-views"><TsIcon name="book" :size="14" /> {{ article.view_count || 0 }}</span>
        <TsToggle data-ui-part="row" class="entry-save" :pressed="state.bookmarked" :disabled="disabled"
          :aria-label="state.bookmarked ? uiText('取消收藏') : uiText('收藏文章')" @update:pressed="toggle('bookmarked')">
          <TsIcon name="bookmark" :size="17" />
        </TsToggle>
      </div>
      <p v-if="state.error" class="entry-feedback" role="alert">{{ state.error }}</p>
    </div>
    <RouterLink v-if="article.cover_image" class="journal-cover entry-cover" :to="to" tabindex="-1" aria-hidden="true">
      <TsArtwork :source="article.cover_image" sizes="(max-width: 767px) 28vw, (max-width: 960px) 24vw, 230px"
        :width="400" :height="260" :priority="priority" />
      <TsIcon name="book" :size="24" />
    </RouterLink>
  </article>
</template>
