<script setup>
import { FocusScope } from 'reka-ui';
import { useModalDialog } from '../composables/useModalDialog';
import { uiText } from '../i18n/runtime';
import TsArtwork from './TsArtwork.vue';
import TsButtonLink from './TsButtonLink.vue';
import TsIcon from './TsIcon.vue';
import TsIconButton from './TsIconButton.vue';

const props = defineProps({ story: Object, to: String });
const emit = defineEmits(['close']);
const dialog = useModalDialog(() => Boolean(props.story));
</script>

<template>
  <Teleport to="body">
    <FocusScope v-if="story" as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="dialog" class="story-peek" aria-labelledby="peek-title" @cancel.prevent="emit('close')" @click.self="emit('close')">
        <div>
          <TsIconButton data-modal-close class="peek-close" icon="x" :label="uiText('关闭')" @click="emit('close')" />
          <TsArtwork v-if="story.cover_image" :source="story.cover_image" sizes="(max-width: 720px) 92vw, 630px" priority />
          <section>
            <span class="edition-topic">{{ story.category || uiText('文章') }}</span>
            <h2 id="peek-title">{{ story.title }}</h2>
            <p v-if="story.excerpt">{{ story.excerpt }}</p>
            <TsButtonLink :to="to" variant="primary" @click="emit('close')">{{ uiText('阅读全文') }}<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
          </section>
        </div>
      </dialog>
    </FocusScope>
  </Teleport>
</template>
