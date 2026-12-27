<script setup>
import { computed } from 'vue';
import TsArtwork from './TsArtwork.vue';
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';
import TsToggle from './TsToggle.vue';
import LikeButton from './LikeButton.vue';
import { uiText } from '../i18n/runtime';
import { siteArt } from '../data/siteArt';
const emit = defineEmits(['preview']);
const props = defineProps({ article: Object, actions: Object, to: String });
const state = computed(() => props.actions.entry(props.article));
const toggle = action => props.actions.toggle(props.article, action, props.to);
</script>
<template>
  <article class="artwork-card story-tile">
    <div class="artwork-frame">
      <TsArtwork :source="article.cover_image || siteArt.articleCover" :fallback="siteArt.articleCover"
        sizes="(max-width: 920px) 46vw, (max-width: 1440px) 23vw, 315px" />
      <RouterLink class="artwork-hit" :to="to" :aria-label="article.title" tabindex="-1" />
      <TsButton class="tile-peek" data-ui-part="media" @click="emit('preview', article)"><TsIcon name="eye" :size="14" />{{ uiText('快速预览') }}</TsButton>
      <TsToggle data-ui-part="media" class="frame-action" :pressed="state.bookmarked" :disabled="!!state.pending || state.syncing"
        :aria-label="state.bookmarked ? uiText('取消收藏') : uiText('收藏文章')" @update:pressed="toggle('bookmarked')">
        <TsIcon name="bookmark" :size="17" />
      </TsToggle>
    </div>
    <div class="artwork-details">
      <h3 class="artwork-title"><RouterLink :to="to">{{ article.title }}</RouterLink></h3>
      <div class="artwork-credits">
        <span class="edition-topic">{{ article.category || uiText('文章') }}</span>
        <span class="gallery-uploader"><span class="gallery-uploader-name">{{ article.author_nickname || article.author_username || article.author }}</span></span>
        <LikeButton class="photo-reaction" data-ui-part="media" :pressed="state.liked" :disabled="!!state.pending || state.syncing"
          :toggle="() => toggle('liked')" :aria-label="uiText('点赞：{0}', [article.title])">{{ state.likes }}</LikeButton>
        <RouterLink class="photo-reaction" :aria-label="uiText('{0} 条评论', [article.comment_count || 0])" :to="to + '#article-comments'">
          <TsIcon name="message" :size="15" />{{ article.comment_count || 0 }}
        </RouterLink>
      </div>
      <p v-if="state.error" class="entry-feedback" role="alert">{{ state.error }}</p>
    </div>
  </article>
</template>
