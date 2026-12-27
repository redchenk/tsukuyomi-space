<script setup>
import { useUploadPicker } from '../composables/useUploadPicker';
import TsButtonLink from '../components/TsButtonLink.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsIcon from '../components/TsIcon.vue';
import TsIconButton from '../components/TsIconButton.vue';
import TsArtwork from '../components/TsArtwork.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import { uiText } from '../i18n/runtime';
import TsButton from '../components/TsButton.vue';
import UploadProgress from '../components/UploadProgress.vue';
import { useUploadProgress } from '../composables/useUploadProgress';

import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { authFetch, authHeaders, getSession, loadCurrentSession, noStoreUrl, parseResponse } from '../api/client';
import { uploadAttachment, ATTACHMENT_ACCEPT, hasUnlimitedAttachmentSize } from '../api/attachments';

const props = defineProps({ user: Object });
const route = useRoute();
const session = ref(getSession());
const checking = ref(!session.value);
let sessionRevision = 0;

const state = reactive({
  loading: Boolean(session.value),
  uploading: false,
  deleting: new Set(),
  missing: new Set(),
  pendingUploads: [],
  message: '',
  messageType: 'success',
  loadError: '',
  assets: [],
  search: '',
  appliedSearch: '',
  requestedPage: 1,
  type: 'all',
  scope: 'mine',
  page: 1,
  totalPages: 1
});

const types = computed(() => [
  ['all', uiText('全部')], ['image', uiText('图片')], ['video', uiText('视频')],
  ['audio', uiText('音频')], ['document', uiText('文档')], ['file', uiText('文件')]
]);

function filter(type) {
  if (!type || type === state.type) return;
  state.type = type;
  loadAssets(1);
}

const isAuthed = computed(() => Boolean(session.value));
const canManageAllAssets = computed(() => Boolean(session.value?.admin || ['admin', 'super_admin'].includes(session.value?.user?.role)));
const selectAsset = useUploadPicker('fileInput', ATTACHMENT_ACCEPT, uploadAsset);
const unlimitedAttachmentSize = computed(() => hasUnlimitedAttachmentSize(session.value?.user?.role));
const assetUpload = useUploadProgress();
let uploadController = null;
let assetLoadController = null;
let assetLoadSequence = 0;

function assetPageSize() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 36;
  return window.matchMedia('(max-width: 760px)').matches ? 18 : 36;
}

function syncDefaultScope() {
  state.scope = canManageAllAssets.value && route.query.scope === 'all' ? 'all' : 'mine';
}

function assetAuthHeaders(extra = {}) {
  return authHeaders(extra);
}

function showMessage(message, type = 'success') {
  state.message = message;
  state.messageType = type;
}

function assetName(asset) {
  return asset.metadata?.title || asset.metadata?.fileName || asset.metadata?.alt || asset.storage_key?.split('/').pop() || asset.id;
}

function assetUrl(asset) {
  return asset.access_url || asset.display_url || asset.url;
}

function assetMarkdownUrl(asset) {
  return asset.markdown_url || asset.display_url || asset.url;
}

function markdownFor(asset) {
  const alt = String(asset.metadata?.alt || assetName(asset)).replace(/[\]\r\n]/g, ' ');
  const url = assetMarkdownUrl(asset);
  const mimeType = String(asset.mime_type || '');
  if (mimeType.startsWith('image/')) return `![${alt}](${url})`;
  if (mimeType.startsWith('video/')) return `\n::media[${alt}](${url} "video")\n`;
  if (mimeType.startsWith('audio/')) return `\n::media[${alt}](${url} "audio")\n`;
  return `[${alt}](${url})`;
}

function resetFilters() {
  state.type = 'all';
  state.search = '';
  loadAssets(1);
}

async function loadAssets(page = 1, search = state.search.trim()) {
  if (!isAuthed.value) return;
  const loadSequence = ++assetLoadSequence;
  assetLoadController?.abort();
  const controller = new AbortController();
  assetLoadController = controller;
  state.requestedPage = page;
  state.appliedSearch = search;
  state.totalPages = 1;
  state.loading = true;
  state.loadError = '';
  try {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(assetPageSize()),
      type: state.type,
      search
    });
    if (canManageAllAssets.value && state.scope === 'all') params.set('scope', 'all');
    const response = await authFetch(noStoreUrl(`/api/assets?${params}`), {
      headers: assetAuthHeaders(),
      cache: 'no-store',
      signal: controller.signal
    });
    const result = await parseResponse(response);
    if (loadSequence !== assetLoadSequence) return;
    if (!result.success) throw new Error(result.message || '附件读取失败');
    state.assets = result.data?.assets || [];
    state.missing.clear();
    state.page = result.data?.pagination?.page || 1;
    state.totalPages = result.data?.pagination?.totalPages || 1;
  } catch (error) {
    if (error?.name === 'AbortError' || loadSequence !== assetLoadSequence) return;
    state.assets = [];
    state.loadError = error.message || '附件读取失败';
  } finally {
    if (loadSequence === assetLoadSequence) {
      state.loading = false;
      if (assetLoadController === controller) assetLoadController = null;
    }
  }
}

async function loadPendingUploads() {
  const revision = sessionRevision;
  if (!session.value) return;
  try {
    const result = await parseResponse(await authFetch('/api/assets/uploads', { cache: 'no-store' }));
    if (result.success && revision === sessionRevision) state.pendingUploads = result.data || [];
  } catch (_) { /* The normal library remains usable while offline. */ }
}

async function cancelPendingUpload(upload) {
  try {
    const result = await parseResponse(await authFetch(`/api/assets/uploads/${encodeURIComponent(upload.id)}`, { method: 'DELETE' }));
    if (!result.success) throw new Error(result.message);
    await loadPendingUploads();
  } catch (error) { showMessage(error.message, 'error'); }
}

async function uploadAsset(file) {
  if (!file || state.uploading) return;
  state.uploading = true;
  state.message = '';
  assetUpload.start(file);
  uploadController = new AbortController();
  try {
    await uploadAttachment(file, {
      ownerId: session.value?.user?.id, signal: uploadController.signal,
      onProgress: assetUpload.update
    });
    assetUpload.complete('附件已上传');
    showMessage('附件已上传');
    await loadAssets(1);
  } catch (error) { assetUpload.fail(error); if (error.name !== 'AbortError') showMessage(error.message || '附件上传失败', 'error'); }
  finally {
    uploadController = null;
    state.uploading = false;
    await loadPendingUploads();
  }
}

async function copyMarkdown(asset) {
  const text = markdownFor(asset);
  try {
    await navigator.clipboard.writeText(text);
    showMessage('Markdown 已复制，可以直接粘贴到文章正文');
  } catch (_) {
    showMessage(text, 'success');
  }
}

async function deleteAsset(asset) {
  if (state.deleting.has(asset.id)) return;
  if (!confirm(`删除附件「${assetName(asset)}」？已经插入文章的图片链接可能会失效。`)) return;
  state.deleting.add(asset.id);
  try {
    const response = await authFetch(`/api/assets/${encodeURIComponent(asset.id)}`, {
      method: 'DELETE',
      headers: assetAuthHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '附件删除失败');
    showMessage('附件已删除');
    await loadAssets(state.assets.length === 1 ? Math.max(1, state.page - 1) : state.page, state.appliedSearch);
  } catch (error) {
    showMessage(error.message || '附件删除失败', 'error');
  } finally {
    state.deleting.delete(asset.id);
  }
}

function assetPreviewType(asset) {
  const mimeType = String(asset.mime_type || '');
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'file';
}

function showLibrary(next) {
  session.value = next;
  checking.value = false;
  state.assets = [];
  state.pendingUploads = [];
  state.message = '';
  if (!next) { state.loading = false; return; }
  syncDefaultScope();
  loadAssets();
  loadPendingUploads();
}

onMounted(async () => {
  // A cookie-only deep link has no localStorage until /me resolves.
  const revision = ++sessionRevision;
  const next = getSession() || await loadCurrentSession().catch(() => null);
  if (revision === sessionRevision) showLibrary(next);
});

watch(() => props.user?.id, id => {
  if (id === session.value?.user?.id) return;
  sessionRevision++;
  assetLoadSequence++;
  assetLoadController?.abort();
  uploadController?.abort();
  assetUpload.clear();
  const next = getSession();
  showLibrary(id && next?.user?.id === id ? next : null);
});

onBeforeUnmount(() => {
  sessionRevision++;
  uploadController?.abort();
  assetLoadSequence += 1;
  assetLoadController?.abort();
  assetLoadController = null;
});
</script>

<template>
  <main data-ui-layout="content" class="page edition-page attachments-page" :aria-busy="checking || state.loading || state.uploading">
    <div class="attachments-hero">
      <header class="section-heading">
        <TsSectionHeading :title="$ui('附件库')" prefix="Asset" section="Library" />
        <div v-if="isAuthed" class="heading-tools attachments-actions">
          <TsButton variant="primary" :disabled="state.uploading" :aria-busy="state.uploading" @click="selectAsset()">
            <TsIcon :name="state.uploading ? 'loader' : 'upload'" :size="16" />{{ state.uploading ? '上传中...' : '上传文件' }}
          </TsButton>
          <input ref="fileInput" type="file" hidden>
        </div>
      </header>
      <section v-if="isAuthed" class="attachments-toolbar">
        <ToggleGroupRoot class="edition-segment asset-types" type="single" :aria-label="$ui('附件类型')" :model-value="state.type" @update:model-value="filter">
          <ToggleGroupItem v-for="[value, label] in types" :key="value" :value="value" data-ui="choice">{{ label }}</ToggleGroupItem>
        </ToggleGroupRoot>
        <div class="attachments-search-tools">
          <form class="asset-search" role="search" @submit.prevent="loadAssets(1)">
            <TsIconButton icon="search" :label="$ui('搜索')" type="submit" />
            <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="attachments-page-state-search-query" v-model="state.search" type="search" aria-label="搜索文件名、路径或备注" placeholder="搜索文件名、路径或备注">
            <TsIconButton v-if="state.search || state.appliedSearch" :label="$ui('重置')" icon="x" type="button" @click="resetFilters" />
          </form>
          <TsButtonLink to="/editor" variant="ghost" class="asset-back">
            <TsIcon name="arrowLeft" :size="16" />{{ $ui('返回编辑器') }}
          </TsButtonLink>
        </div>
        <ToggleGroupRoot v-if="canManageAllAssets" class="attachments-scope-tools" aria-label="附件范围" type="single" :model-value="state.scope"
          @update:model-value="value => { if (value) { state.scope = value; loadAssets(1) } }">
          <ToggleGroupItem data-ui="choice" value="mine" class="chip" :class="{ active: state.scope === 'mine' }">我的附件</ToggleGroupItem>
          <ToggleGroupItem data-ui="choice" value="all" class="chip" :class="{ active: state.scope === 'all' }">全部附件</ToggleGroupItem>
        </ToggleGroupRoot>
      </section>
          <p v-if="isAuthed" class="asset-instructions">{{ unlimitedAttachmentSize ? '管理图片、音视频与文档，支持复制 Markdown 或从编辑器插入。管理员上传不限制文件大小，支持自动重试和断点续传。' : '管理图片、音视频与文档，支持复制 Markdown 或从编辑器插入。单文件最大 100 MB，支持自动重试和断点续传。' }}</p>
    </div>
    <LoadingSkeleton v-if="checking" variant="gallery" :count="8" label="正在加载附件" />
    <section v-else-if="!isAuthed" class="attachments-empty ui-empty">
      <TsIcon name="folderOpen" :size="30" />
      <p>登录后可以管理自己上传的图片附件。</p>
      <TsButtonLink variant="primary" to="/login?redirect=/attachments">去登录</TsButtonLink>
    </section>
    <template v-else>
      <UploadProgress :state="assetUpload.state" cancelable @cancel="uploadController?.abort()" @dismiss="assetUpload.clear" />

      <section v-if="state.pendingUploads.length && !state.uploading" class="panel attachments-pending ui-panel" aria-label="未完成的上传">
        <p>未完成的上传会保留 24 小时。点击“上传文件”重新选择同一文件，即可校验后继续。</p>
        <div v-for="upload in state.pendingUploads" :key="upload.id" class="attachments-pending-row">
          <div class="attachments-pending-info"><strong>{{ upload.fileName }}</strong><span>已确认 {{ Math.floor(upload.received / upload.size * 100) }}%{{ upload.processing ? ' · 正在保存' : '' }}</span></div>
          <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="upload.processing" @click="cancelPendingUpload(upload)">取消上传</TsButton>
        </div>
      </section>

      <details class="attachments-upload-options">
        <summary><TsIcon name="info" :size="15" />{{ $ui('存储与权限') }}</summary>
        <div>
          <strong>存储位置由站点统一管理</strong>
          <p>启用并配置 OSS 后，所有附件统一保存到对象存储；未启用时使用本地存储。</p>
        </div>
        <p>附件自动分类保存。你可以管理自己的文件，管理员可在全站附件管理中查看全部附件。</p>
      </details>

      <div v-if="state.message" class="form-message" :class="state.messageType" :role="state.messageType === 'error' ? 'alert' : 'status'">{{ state.message }}</div>

      <LoadingSkeleton v-if="state.loading" variant="gallery" :count="8" label="正在加载附件" />
      <section v-else-if="state.loadError" class="attachments-status ui-empty" role="alert">
        <p>{{ state.loadError }}</p>
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="loadAssets(state.requestedPage, state.appliedSearch)">重试</TsButton>
      </section>
      <section v-else-if="!state.assets.length" class="panel attachments-empty ui-panel ui-empty" role="status">
        <template v-if="state.appliedSearch || state.type !== 'all'">
          <h2>没有匹配的附件</h2>
          <TsButton variant="secondary" class="ghost-btn" type="button" @click="resetFilters">清除筛选</TsButton>
        </template>
        <template v-else>
          <h2>还没有附件</h2>
          <TsButton variant="primary" class="primary-btn" type="button" :disabled="state.uploading" @click="selectAsset()">上传文件</TsButton>
        </template>
      </section>
      <section v-else class="attachments-grid">
        <article v-for="(asset, index) in state.assets" :key="asset.id" class="attachments-card">
          <button v-if="assetPreviewType(asset) === 'image'" type="button" data-ui-part="media" class="asset-preview"
            :aria-label="uiText('复制 Markdown') + ' · ' + assetName(asset)" @click="copyMarkdown(asset)">
            <TsArtwork v-if="!state.missing.has(asset.id)" :source="assetUrl(asset)" :alt="assetName(asset)"
              sizes="(max-width: 700px) 45vw, (max-width: 1000px) 31vw, (max-width: 1440px) 23vw, 315px"
              :priority="index === 0" @failed="state.missing.add(asset.id)" />
            <span v-else class="asset-failed"><TsIcon name="image" :size="24" />{{ $ui('图片加载失败') }}</span>
            <span class="asset-copy"><TsIcon name="copy" :size="15" />{{ $ui('复制 Markdown') }}</span>
          </button>
          <video
            v-else-if="assetPreviewType(asset) === 'video'"
            :src="assetUrl(asset)"
            preload="none"
            controls
            playsinline
            webkit-playsinline
            disablepictureinpicture
            disableremoteplayback
            controlslist="nodownload noplaybackrate noremoteplayback"
          ></video>
          <audio v-else-if="assetPreviewType(asset) === 'audio'" :src="assetUrl(asset)" preload="none" controls></audio>
          <div v-else class="attachments-file-preview">
            <TsIcon name="fileText" :size="30" /><span>{{ asset.asset_type || 'file' }}</span>
          </div>
          <div class="attachments-card-body">
            <strong :title="assetName(asset)">{{ assetName(asset) }}</strong>
            <span>{{ asset.mime_type || asset.asset_type || 'file' }}</span>
          </div>
          <div class="attachments-card-actions">
            <TsIconButton icon="copy" :label="$ui('复制 Markdown')" :title="$ui('复制 Markdown')" @click="copyMarkdown(asset)" />
            <TsButtonLink variant="icon" :aria-label="$ui('打开')" :title="$ui('打开')" :href="assetUrl(asset)" target="_blank" rel="noopener noreferrer">
              <TsIcon name="external" :size="17" />
            </TsButtonLink>
            <TsIconButton icon="trash" :label="$ui('删除')" :title="$ui('删除')" :disabled="state.deleting.has(asset.id)" @click="deleteAsset(asset)" />
            <details v-if="asset.storage_key" class="asset-details">
              <summary :aria-label="$ui('文件信息')" :title="$ui('文件信息')"><TsIcon name="info" :size="17" /></summary>
              <div>
                <small v-if="['video','audio'].includes(assetPreviewType(asset))">可直接在文章中以播放器方式调用</small>
                <code>{{ asset.storage_key }}</code>
              </div>
            </details>
          </div>
        </article>
      </section>

      <div v-if="state.totalPages > 1" class="attachments-pager">
        <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="state.page <= 1" @click="loadAssets(state.page - 1, state.appliedSearch)">上一页</TsButton>
        <span>{{ state.page }} / {{ state.totalPages || 1 }}</span>
        <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="state.page >= state.totalPages" @click="loadAssets(state.page + 1, state.appliedSearch)">下一页</TsButton>
      </div>
    </template>
  </main>
</template>

<style scoped>
.attachments-pending { display: grid; gap: 12px; padding: 20px; }
.attachments-pending-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.attachments-pending-row span { min-width: 0; overflow-wrap: anywhere; }
.attachments-pending-row button { flex-shrink: 0; white-space: nowrap; }
</style>
