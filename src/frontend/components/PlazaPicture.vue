<script setup>
import { nextTick, ref, shallowRef, onUnmounted } from 'vue';
import { useObjectUrl } from '@vueuse/core';
import { useUploadPicker } from '../composables/useUploadPicker';
import { useUploadProgress } from '../composables/useUploadProgress';
import { uploadArtwork } from '../services/uploadArtwork';
import { applyGrowthResult } from '../services/userGrowth';
import UploadProgress from './UploadProgress.vue';
import { uiText } from '../i18n/runtime';
import { apiFetch, parseResponse } from '../api/client';
import TsArtwork from './TsArtwork.vue';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';

defineProps({ disabled: Boolean, t: { type: Object, required: true } });
const emit = defineEmits(['attaching']);
const confirmPanel = ref(null);
const pending = shallowRef(null), title = ref(''), uploading = ref(false);
const preview = useObjectUrl(pending);
const progress = useUploadProgress();
const choose = useUploadPicker('localArt', 'image/*', file => {
  if (uploading.value) return;
  progress.clear();
  if (!file.type.startsWith('image/')) return progress.fail(new Error(uiText('图库只支持上传图片文件')));
  pending.value = file;
  title.value = file.name.replace(/\.[^.]+$/, '').slice(0,60);
  emit('attaching', true);
  nextTick(() => confirmPanel.value?.scrollIntoView({ block: 'nearest' }));
});
function cancel() {
  pending.value = null;
  emit('attaching', false);
  progress.clear();
}
onUnmounted(cancel);
async function attach() {
  const file = pending.value;
  if (uploading.value || !file || !title.value.trim()) return;
  uploading.value = true;
  try {
    const result = await uploadArtwork(file, { title: title.value.trim(), description: '', category: 'auto' },
      progress, () => pending.value === file);
    if (pending.value !== file) return;
    if (result.growth) applyGrowthResult(result.growth);
    if (!result.data?.id) throw new Error(uiText('图片上传失败'));
    selectPicture(result.data);
    cancel();
  } catch (error) {
    if (pending.value === file) progress.fail(error);
  } finally { uploading.value = false; }
}
const picture = defineModel({ type: Object, default: null });
const pickerOpen = ref(false), pictures = ref([]), paging = ref({}), busy = ref(false), failed = ref(false);
async function gallery(page = 1) {
  if (busy.value) return;
  pickerOpen.value = busy.value = true;
  failed.value = false;
  try {
    const result = await parseResponse(await apiFetch('/api/assets/gallery?page=' + page + '&limit=8&sort=latest'));
    if (!result.success) throw new Error();
    pictures.value = result.data.assets;
    paging.value = result.data.pagination;
  } catch { failed.value = true; }
  finally { busy.value = false; }
}
function selectPicture(asset) {
  picture.value = asset;
  pickerOpen.value = false;
}
</script>

<template>
  <div class="post-illustration">
    <div v-if="picture" class="ui-actions">
      <TsArtwork :source="picture" sizes="88px" :alt="picture.metadata?.title || ''" />
      <TsButton :disabled="disabled" variant="ghost" @click="selectPicture(null)"><TsIcon name="x" :size="16" />{{ uiText('移除配图') }}</TsButton>
    </div>
    <TsButton v-else variant="ghost" :disabled="disabled || uploading" :aria-expanded="pickerOpen" @click="pickerOpen ? (cancel(), pickerOpen = false) : gallery()">
      <TsIcon name="image" :size="16" />{{ uiText('添加配图') }}
    </TsButton>
    <input ref="localArt" type="file" hidden accept="image/*" :aria-label="uiText('选择图片')">
    <section v-if="pickerOpen" :aria-busy="busy">
      <div class="ui-actions">
        <TsButton variant="secondary" :disabled="disabled || uploading" @click="choose"><TsIcon name="upload" :size="16" />{{ uiText('上传图片') }}</TsButton>
        <span v-if="!pending">{{ uiText('从公开画廊选择') }}</span>
      </div>
      <UploadProgress :state="progress.state" @dismiss="progress.clear" />
      <div ref="confirmPanel" v-if="pending" class="plaza-upload">
        <img :src="preview" alt="" width="88" height="88">
        <label>{{ uiText('作品标题') }}<input class="ui-field" v-model="title" maxlength="60" :disabled="uploading"></label>
        <small>{{ uiText('图片将公开发布到画廊。取消动态不会删除已上传的图片。') }}</small>
        <div class="ui-actions">
          <TsButton variant="primary" :disabled="!title.trim() || disabled || uploading" :loading="uploading" @click="attach">{{ uiText('上传并添加配图') }}</TsButton>
          <TsButton variant="ghost" :disabled="uploading" @click="cancel">{{ uiText('取消') }}</TsButton>
        </div>
      </div>
      <LoadingSkeleton v-else-if="busy" variant="gallery" :count="4" class="post-pictures" :label="t.loading" />
      <div v-else-if="failed" class="ui-actions" role="alert">{{ t.loadFailed }}<TsButton @click="gallery()">{{ uiText('重试') }}</TsButton></div>
      <p v-else-if="!pictures.length">{{ uiText('暂无配图') }}</p>
      <template v-else>
        <div class="post-pictures">
          <button v-for="(asset,i) in pictures" :key="asset.id" type="button" data-ui-part="media" :disabled="disabled" @click="selectPicture(asset)">
            <TsArtwork :source="asset" :alt="asset.metadata?.title || (uiText('添加配图') + ' ' + (i+1))" sizes="(max-width:600px) 24vw, 154px" />
          </button>
        </div>
        <div v-if="paging.totalPages > 1" class="post-paging">
          <TsButton variant="ghost" :disabled="paging.page <= 1" @click="gallery(paging.page - 1)">{{ uiText('上一页') }}</TsButton>
          <span>{{ paging.page }} / {{ paging.totalPages }}</span>
          <TsButton variant="ghost" :disabled="paging.page >= paging.totalPages" @click="gallery(paging.page + 1)">{{ uiText('下一页') }}</TsButton>
        </div>
      </template>
    </section>
  </div>
</template>
