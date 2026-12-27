<script setup>
import { ref } from 'vue';
import { uiText } from '../i18n/runtime';
import { apiFetch, parseResponse } from '../api/client';
import TsArtwork from './TsArtwork.vue';
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';

defineProps({ disabled: Boolean, t: { type: Object, required: true } });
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
    <TsButton v-else variant="ghost" :disabled="disabled" :aria-expanded="pickerOpen" @click="pickerOpen ? pickerOpen = false : gallery()">
      <TsIcon name="image" :size="16" />{{ uiText('添加配图') }}
    </TsButton>
    <section v-if="pickerOpen" :aria-busy="busy">
      <p>{{ uiText('从公开画廊选择') }}</p>
      <LoadingSkeleton v-if="busy" variant="gallery" :count="4" class="post-pictures" :label="t.loading" />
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
