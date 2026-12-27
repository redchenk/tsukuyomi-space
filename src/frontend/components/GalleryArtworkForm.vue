<script setup>
import { computed, ref } from 'vue';
import { useObjectUrl } from '@vueuse/core';
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription, ToggleGroupRoot, ToggleGroupItem } from 'reka-ui';
import TsField from './TsField.vue';
import TsButton from './TsButton.vue';
import TsIconButton from './TsIconButton.vue';
import TsArtwork from './TsArtwork.vue';
import TsIcon from './TsIcon.vue';
import UploadProgress from './UploadProgress.vue';
import { useAutomaticCategories } from '../composables/useContentAnalysis';
import { uiText } from '../i18n/runtime';

const props = defineProps({
  file: File, asset: Object, busy: Boolean, error: String, progress: Object
});
const emit = defineEmits(['close', 'save', 'dismiss']);
const preview = useObjectUrl(() => props.file);
const previous = props.asset?.metadata || {};
const name = previous.title || previous.fileName || props.file?.name || '';
const title = ref(Array.from(name.replace(/\.(png|jpe?g|gif|heic|webp|avif)$/i, '')).slice(0, 60).join(''));
const description = ref(previous.description || '');
const automatic = useAutomaticCategories();
const types = computed(() => [
  ...(automatic.value ? [['auto', uiText('自动分类')]] : []),
  ['illustration', uiText('插画')], ['scene', uiText('场景')], ['still', uiText('剧照')]
]);
const choice = ref('');
const assigned = previous.categorySource !== 'auto' && types.value.some(t => t[0] === previous.category) ? previous.category : '';
const category = computed(() => choice.value || assigned || (automatic.value ? 'auto' : previous.category || ''));
const valid = computed(() => !props.busy && title.value.trim() && Array.from(title.value.trim()).length <= 60 && Array.from(description.value).length <= 300);
function save() {
  if (!valid.value) return;
  // Don't turn a slow capability check into a manual “scene” on an upload
  // or overwrite the current decision on a caption-only edit.
  const artwork = { title: title.value.trim(), description: description.value.trim() };
  if (choice.value || !props.asset) artwork.category = choice.value || (automatic.value ? 'auto' : '');
  emit('save', artwork);
}
</script>

<template>
  <DialogRoot :open="true" @update:open="value => { if (!value && !busy) emit('close') }">
    <DialogPortal>
      <DialogOverlay class="art-edit-shade" />
      <DialogContent class="art-edit-dialog" @pointer-down-outside.prevent>
        <header>
          <DialogTitle>{{ asset ? uiText('编辑画作') : uiText('添加画作') }}</DialogTitle>
          <TsIconButton icon="x" :label="uiText('关闭')" :disabled="busy" @click="emit('close')" />
        </header>
        <DialogDescription class="ts-visually-hidden">{{ uiText('作品标题、分类与说明') }}</DialogDescription>
        <form class="art-edit-form" :aria-busy="busy" @submit.prevent="save">
          <div class="art-edit-preview">
            <TsArtwork v-if="asset" :source="asset" :alt="title" priority sizes="(max-width:560px) 87vw, 438px" />
            <img v-else-if="preview" :src="preview" :alt="title" decoding="async">
          </div>
          <TsField v-model="title" type="text" id="workTitle" autocomplete="off" :disabled="busy" :label="uiText('作品标题')" maxlength="60" required />
          <div class="art-edit-type">
            <span>{{ uiText('分类') }}</span>
            <ToggleGroupRoot class="edition-segment" type="single" :model-value="category" :disabled="busy"
              :aria-label="uiText('分类')" @update:model-value="value => { if (value) choice = value }">
              <ToggleGroupItem v-for="[value,label] in types" :key="value" :value="value" data-ui="choice">{{ label }}</ToggleGroupItem>
            </ToggleGroupRoot>
          </div>
          <small v-if="category === 'auto'" class="classification-hint">{{ uiText('发布后根据画面和说明分类，可随时改选') }}</small>
          <label class="art-edit-description">
            <span>{{ uiText('作品说明') }}<small>{{ Array.from(description).length }} / 300</small></span>
            <textarea v-model="description" :placeholder="uiText('这张画里有什么故事？')" :disabled="busy" maxlength="300" rows="3"></textarea>
          </label>
          <UploadProgress v-if="file" :state="progress" @dismiss="emit('dismiss')" />
          <p v-if="error" class="form-message error" role="alert">{{ error }}</p>
          <TsButton variant="primary" type="submit" :disabled="!valid" :loading="busy">
            <TsIcon :name="asset ? 'check' : 'upload'" :size="17" />{{ asset ? uiText('保存更改') : uiText('发布到画廊') }}
          </TsButton>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
