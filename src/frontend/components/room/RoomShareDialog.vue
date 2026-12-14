<script setup>
import TsButton from '../TsButton.vue';
import { FocusScope } from 'reka-ui';
import { useModalDialog } from '../../composables/useModalDialog';
import { computed, ref, shallowRef, watch } from 'vue';
import TsField from '../TsField.vue';
import { uiText } from '../../i18n/runtime';
import { publicScene } from '../../services/room/shareScene.mjs';
import { apiUrl, authFetch, authHeaders, parseResponse } from '../../api/client';
import { uploadJson } from '../../api/upload-json.mjs';
import { useUploadProgress } from '../../composables/useUploadProgress';
import UploadProgress from '../UploadProgress.vue';
import SocialShareActions from '../SocialShareActions.vue';
import TsIcon from '../TsIcon.vue';
import { renderRoomShareCard } from '../../services/room/roomShareCard';
import { applyGrowthResult } from '../../services/userGrowth';

const props = defineProps({
  open: { type: Boolean, default: false },
  turn: { type: Object, default: null },
  scene: { type: Object, default: () => ({}) },
  lang: { type: String, default: 'zh' }
});

const emit = defineEmits(['close']);
const title = ref('');
const previewUrl = ref('');
const generatingPreview = ref(false);
const publishing = ref(false);
const error = ref('');
const share = ref(null);
const shareUpload = useUploadProgress();
const modal = useModalDialog(() => props.open);
const available = shallowRef({});
const locationScope = ref('hidden');
const scene = computed(() => publicScene(available.value, locationScope.value));
const place = computed(() => scene.value.address || scene.value.city);
const draft = computed(() => ({
  title: title.value.trim(), scene: scene.value,
  userMessage: props.turn?.userMessage, assistantMessage: props.turn?.assistantMessage
}));
let rendered, revision = 0;

const shareUrl = computed(() => share.value?.path ? new URL(share.value.path, location.origin).href : '');
const shareImageUrl = computed(() => share.value?.ogImageUrl ? new URL(share.value.ogImageUrl, location.origin).href : previewUrl.value);
const downloadName = computed(() => `tsukuyomi-room-${props.turn?.turnId || 'memory'}.jpg`);

function defaultTitle() {
  const city = scene.value.city;
  return city ? uiText('{0} · 与八千代的一次对话', [city]) : uiText('与八千代的一次对话');
}

function selectLocation(event) {
  const automatic = title.value.trim() === defaultTitle();
  locationScope.value = event.currentTarget.value;
  if (automatic) title.value = defaultTitle();
  refreshPreview();
}

async function refreshPreview() {
  if (!props.turn) return;
  const version = ++revision;
  const input = draft.value;
  generatingPreview.value = true;
  previewUrl.value = '';
  error.value = '';
  try {
    const image = await renderRoomShareCard(input);
    if (version !== revision) return;
    rendered = input;
    previewUrl.value = image;
  } catch (err) {
    if (version === revision) error.value = err.message || '无法生成分享卡';
  } finally {
    if (version === revision) generatingPreview.value = false;
  }
}

async function publishShare() {
  if (!props.turn?.turnId || publishing.value || !draft.value.title || generatingPreview.value) return;
  publishing.value = true;
  error.value = '';
  let uploadedAssetId = '';
  try {
    if (!previewUrl.value || rendered !== draft.value) await refreshPreview();
    if (!previewUrl.value || rendered !== draft.value) throw new Error('分享卡尚未生成');

    shareUpload.start({ name: downloadName.value });
    const assetResponse = await uploadJson(apiUrl, '/api/assets', {
        dataUrl: previewUrl.value,
        fileName: `${downloadName.value}`,
        mimeType: 'image/jpeg',
        alt: rendered.title,
        storage: 'auto',
        collection: 'share-card'
      }, { headers: authHeaders(), onProgress: shareUpload.update });
    const assetResult = await parseResponse(assetResponse);
    if (!assetResponse.ok || !assetResult.success) throw new Error(assetResult.message || '分享卡上传失败');
    uploadedAssetId = assetResult.data?.id || '';
    shareUpload.update(100, '图片已保存，正在创建分享链接…', { stage: 'processing' });

    const response = await authFetch('/api/room/shares', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        turnId: props.turn.turnId,
        title: rendered.title,
        ogImageAssetId: uploadedAssetId,
        scene: rendered.scene
      })
    });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || '分享链接创建失败');
    if (result.growth) applyGrowthResult(result.growth);
    share.value = result.data;
    shareUpload.complete('分享卡已上传');
  } catch (err) {
    shareUpload.fail(err);
    if (uploadedAssetId) {
      authFetch(`/api/assets/${encodeURIComponent(uploadedAssetId)}`, {
        method: 'DELETE', headers: authHeaders()
      }).catch(() => {});
    }
    error.value = err.message || '分享失败';
  } finally {
    publishing.value = false;
  }
}

async function revokeShare() {
  if (!share.value?.shareKey || publishing.value) return;
  publishing.value = true;
  error.value = '';
  try {
    const response = await authFetch(`/api/room/shares/${encodeURIComponent(share.value.shareKey)}`, {
      method: 'DELETE', headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || '撤销失败');
    share.value = null;
  } catch (err) {
    error.value = err.message || '撤销失败';
  } finally {
    publishing.value = false;
  }
}

watch(() => props.open, open => {
  if (!open || !props.turn || publishing.value || share.value) return;
  shareUpload.clear();
  // Freeze the preview's scene. A weather refresh during upload must not
  // silently add a city or address the author did not see.
  available.value = publicScene(props.scene, 'address');
  locationScope.value = available.value.city ? 'city' : 'hidden';
  title.value = defaultTitle();
  refreshPreview();
}, { immediate: true });
</script>

<template>
  <Teleport to="body">
    <FocusScope as-child loop v-if="open" @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="modal" data-menu-surface class="room-share-overlay ts-modal-overlay" aria-labelledby="room-share-title" @cancel.prevent="emit('close')" @click.self="emit('close')">
        <section class="room-share-dialog" data-material="popover" aria-labelledby="room-share-title" :aria-busy="generatingPreview || publishing">
          <header>
            <div>
              <span>ROOM MEMORY</span>
              <h2 id="room-share-title">对话分享卡</h2>
            </div>
            <TsButton variant="icon" data-modal-close class="room-share-close" type="button" aria-label="关闭" @click="emit('close')">
              <TsIcon name="x" :size="18" />
            </TsButton>
          </header>

          <TsField v-model="title" label="标题" maxlength="80" :disabled="publishing || Boolean(share)" />
          <div v-if="!share && (available.city || available.address)" class="ui-field-group">
            <label for="room-share-scope">分享地点</label>
            <select id="room-share-scope" class="ui-field" :value="locationScope" :disabled="publishing"
              aria-describedby="room-share-place room-share-audience" @change="selectLocation">
              <option value="hidden">隐藏地点</option>
              <option v-if="available.city" value="city">只显示城市</option>
              <option v-if="available.address" value="address">显示详细地点</option>
            </select>
            <small id="room-share-place" class="form-hint" role="status">
              {{ place ? $ui('将显示 {0}', [place]) : $ui('卡片和场景均隐藏地点。') }}
            </small>
          </div>
          <p v-if="!share" id="room-share-audience" class="room-share-audience">
            公开链接包含本轮问答和场景。分享前请检查标题与对话中的个人信息。
          </p>

          <div class="room-share-preview" :aria-busy="generatingPreview">
            <StatusLoader v-if="generatingPreview" compact label="正在生成分享卡" />
            <img v-else-if="previewUrl" :src="previewUrl" :alt="title">
          </div>

          <UploadProgress :state="shareUpload.state" @dismiss="shareUpload.clear" />
          <div v-if="error" class="room-share-error" role="alert">{{ error }}</div>

          <SocialShareActions
            v-if="share"
            :title="share.title"
            :text="share.assistantMessage"
            :url="shareUrl"
            :image-url="shareImageUrl"
            :download-url="previewUrl"
            :download-name="downloadName"
            :lang="lang"
          />
          <div v-else class="room-share-publish-row ui-actions">
            <TsButton variant="primary" type="button" :disabled="publishing || generatingPreview || !draft.title" @click="publishShare">
              <TsIcon :class="{ 'ts-status-loader-icon': publishing }" :name="publishing ? 'loader' : 'external'" :size="17" />
              <span>{{ publishing ? '正在创建' : '创建公开链接' }}</span>
            </TsButton>
            <TsButton variant="secondary" type="button" :disabled="publishing || generatingPreview" @click="refreshPreview">
              <TsIcon name="refresh" :size="17" />
              <span>更新预览</span>
            </TsButton>
          </div>
          <TsButton variant="danger" v-if="share" class="room-share-revoke" type="button" :disabled="publishing" @click="revokeShare">撤销公开链接</TsButton>
        </section>
      </dialog>
    </FocusScope>
  </Teleport>
</template>

<style scoped>
.room-share-overlay {
  margin: auto;
  width: min(620px, calc(100vw - 32px));
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--r-panel);
  color: var(--ink);
  background: var(--surface);
  box-shadow: var(--shadow);
}
.room-share-overlay::backdrop { background: color-mix(in srgb, var(--art-indigo) 58%, transparent); }
.room-share-dialog {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ui-stack);
  padding: var(--ui-stack);
  max-height: calc(100dvh - 2rem);
  overflow: auto;
  overscroll-behavior: contain;
}
.room-share-dialog header { display: flex; align-items: center; justify-content: space-between; gap: var(--ui-gap); }
.room-share-dialog header span { color: var(--accent); font-size: var(--ts-font-size-xs); letter-spacing: .12em; }
.room-share-dialog h2 { font: 600 var(--ui-subheading)/1.4 var(--display); }
.room-share-audience { color: var(--muted); font-size: var(--ui-control-type); line-height: 1.6; }
.room-share-preview {
  aspect-ratio: 1200 / 630;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: var(--r-media);
  background: var(--soft);
}
.room-share-preview img { display: block; width: 100%; height: auto; }
.room-share-error { color: var(--danger); font-size: var(--ui-control-type); }
.room-share-publish-row button { flex: 1 1 9rem; }
.room-share-revoke { justify-self: center; }
@media (max-width: 480px) {
  .room-share-overlay { width: 100%; max-height: 94dvh; margin-bottom: 0; border-radius: var(--r-panel) var(--r-panel) 0 0; }
  .room-share-dialog { max-height: 94dvh; padding-bottom: calc(var(--ui-stack) + var(--safe-b)); }
}
</style>
