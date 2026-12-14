<script setup>
import { RouterLink } from 'vue-router';
import { useCompactLayout } from '../composables/useCompactLayout';
import { imagePreview } from '../utils/imagePreview.mjs';
import { useUploadPicker } from '../composables/useUploadPicker';
import { FocusScope, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useDropZone } from '@vueuse/core';
import { siteArt } from '../data/siteArt';
import TsIconButton from '../components/TsIconButton.vue';
import LikeButton from '../components/LikeButton.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsPageHeader from '../components/TsPageHeader.vue';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import UploadProgress from '../components/UploadProgress.vue';
import { useUploadProgress } from '../composables/useUploadProgress';

import { computed, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { apiFetch, apiUrl, authFetch, authHeaders, getSession, noStoreUrl, parseResponse } from '../api/client';
import TsIcon from '../components/TsIcon.vue';
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { useUserLevels } from '../composables/useUserLevels';
import { uploadJson } from '../api/upload-json.mjs';
import { compressImage } from '../utils/image';
import { applyGrowthResult } from '../services/userGrowth';
import { isEnglishSite } from '../utils/siteVariant';
import { useModalDialog } from '../composables/useModalDialog';

const emit = defineEmits(['go']);
const props = defineProps({
  routeName: { type: String, default: '' },
  lang: { type: String, default: 'zh' }
});
const compact = useCompactLayout();
const englishSite = isEnglishSite();
const siteLanguage = computed(() => englishSite ? 'en' : props.lang);
const { hydrateUserLevels, userLevel } = useUserLevels();
const selectImage = useUploadPicker('fileInput', 'image/*', uploadFile);
const searchInput = ref(null);
const tagMenu = ref(null);
// A shared image opens directly in the viewer. Resolve it before requesting
// the rest of the shelf, and keep the shelf mounted after the first close.
const showThumbnails = ref(!new URLSearchParams(window.location.search).get('image'));
const imageUpload = useUploadProgress();
const session = ref(getSession());
const t = (zh, en, ja = zh) => siteLanguage.value === 'en' ? en : siteLanguage.value === 'ja' ? ja : zh;
let listRequestId = 0;
let randomRequestId = 0;
let linkedRequestId = 0;

const state = reactive({
  loading: true,
  uploading: false,
  message: '',
  messageType: 'success',
  loadError: '',
  images: [],
  search: '',
  appliedSearch: '',
  requestedPage: 1,
  previewFailed: false,
  page: 1,
  totalPages: 1,
  total: 0,
  category: '',
  sort: 'latest',
  columns: 4,
  randomLoading: false,
  imageSize: '',
  selected: null,
  liking: {},
  likedResults: {},
  likeError: '',
  avatarFailures: {}
});

const isAuthed = computed(() => Boolean(session.value));
const isManageMode = computed(() => props.routeName === 'galleryManage');
const canManageAllImages = computed(() => Boolean(session.value?.admin || ['admin', 'super_admin'].includes(session.value?.user?.role)));
const currentUserId = computed(() => session.value?.user?.id || '');
const manageScopeLabel = computed(() => {
  if (!isAuthed.value) return '登录后管理';
  return canManageAllImages.value ? '全部图库' : '我的图库';
});
const shownImages = computed(() => state.images);
const hasFilters = computed(() => Boolean(state.appliedSearch || state.category));
const filters = computed(() => [
  { value: '', label: t('全部图片', 'All images') },
  { value: 'wallpaper', label: t('壁纸', 'Wallpapers') },
  { value: 'screenshot', label: t('截图', 'Screenshots') },
  { value: 'character', label: t('角色', 'Characters') }
]);
const extraTags = computed(() => siteLanguage.value === 'en' ? ['Yachiyo', 'Moon', 'Night', 'Stars'] : ['八千代', '月读', '星空', '夜景']);
const selectedIndex = computed(() => shownImages.value.findIndex(asset => asset.id === state.selected?.id));
const canBrowseSelection = computed(() => selectedIndex.value >= 0 && shownImages.value.length > 1);

function imageName(asset) {
  return asset.metadata?.title || asset.metadata?.fileName || asset.metadata?.alt || asset.storage_key?.split('/').pop() || asset.id;
}

function imageUrl(asset) {
  return asset?.thumbnail_url || imagePreview(asset?.preview_url || asset?.access_url || asset?.display_url || asset?.url);
}

function reliableImageUrl(asset) {
  return asset?.access_url || asset?.display_url || asset?.markdown_url || asset?.url || asset?.preview_url;
}

function handleImageError(event, asset, preview = false) {
  const image = event.currentTarget;
  const fallback = asset?.fallback_url || reliableImageUrl(asset);
  if (fallback && image.dataset.fallbackAttempted !== 'true' && image.getAttribute('src') !== fallback) {
    image.dataset.fallbackAttempted = 'true';
    image.src = fallback;
    return;
  }
  if (preview) state.previewFailed = true;
  else image.hidden = true;
}

function imageTitle(asset) {
  const metadata = asset.metadata || {};
  const generated = /^(?:(?:img|image|dsc|pxl|screenshot|截屏|屏幕截图|微信图片|mmexport)[_ .-]*\d|\d{7,}|[\da-f]{20,}(?:-|$)|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$)/i;
  const placeholder = /^(?:图库图片|图片|gallery image|image)$/i;
  for (const field of [metadata.title, metadata.fileName, metadata.alt]) {
    const name = String(field || '').trim().replace(/\.(?:png|jpe?g|webp|gif|avif|heic)$/i, '');
    if (name && !generated.test(name) && !placeholder.test(name)) return name;
  }
  return [uploaderName(asset), imageDate(asset)].filter(Boolean).join(' · ');
}

function imageTags(asset) {
  const tags = asset?.metadata?.tags;
  return Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string').slice(0, 12) : [];
}

function rememberDimensions(event, asset) {
  const image = event.currentTarget;
  if (state.selected?.id === asset.id && image.naturalWidth && image.naturalHeight) {
    state.imageSize = `${image.naturalWidth} × ${image.naturalHeight}`;
  }
}

function imageDate(asset) {
  const value = asset.created_at || asset.updated_at;
  if (!value) return '';
  return String(value).slice(0, 10);
}

function uploaderName(asset) {
  return String(asset?.owner_nickname || asset?.owner_username || '').trim() || t('站点归档', 'Site archive');
}

function uploaderPath(asset) {
  const username = String(asset?.owner_username || '').trim();
  return username ? `/users/${encodeURIComponent(username)}` : '';
}

function uploaderInitial(asset) {
  return Array.from(uploaderName(asset))[0]?.toUpperCase() || '月';
}

function uploaderAvatarKey(asset) {
  return [asset?.owner_username, asset?.owner_avatar_updated_at, asset?.owner_avatar_url].join(':');
}

function uploaderAvatarUrl(asset) {
  const directUrl = String(asset?.owner_avatar_url || '').trim();
  if (/^https:\/\//i.test(directUrl)) return directUrl;
  const username = String(asset?.owner_username || '').trim();
  if (!asset?.owner_has_avatar || !username) return '';
  const version = String(asset?.owner_avatar_updated_at || '').trim();
  const query = version ? `?v=${encodeURIComponent(version)}` : '';
  return apiUrl(`/api/user/public/${encodeURIComponent(username)}/avatar${query}`);
}

function showUploaderAvatar(asset) {
  return Boolean(uploaderAvatarUrl(asset) && !state.avatarFailures[uploaderAvatarKey(asset)]);
}

function markUploaderAvatarFailed(asset) {
  state.avatarFailures[uploaderAvatarKey(asset)] = true;
}

function canDeleteImage(asset) {
  return canManageAllImages.value || (asset.owner_id && asset.owner_id === currentUserId.value);
}

function showMessage(message, type = 'success') {
  state.message = message;
  state.messageType = type;
}

function applyImageLikes(asset, atStart) {
  const saved = state.likedResults[asset.id];
  // Let a fresh response replace our local count. A write that finished during
  // this read still wins over its older snapshot.
  const local = state.liking[asset.id] || (saved !== atStart?.[asset.id] ? saved : null);
  return local ? { ...asset, ...local } : asset;
}

async function likeImage(asset) {
  if (!isAuthed.value) {
    go(`/login?redirect=${encodeURIComponent(`/gallery?image=${asset.id}`)}`);
    return;
  }
  if (state.liking[asset.id]) return;
  const owner = currentUserId.value;
  const previous = { viewer_liked: Boolean(asset.viewer_liked), like_count: Number(asset.like_count || 0) };
  const liking = !previous.viewer_liked;
  state.liking[asset.id] = { viewer_liked: liking, like_count: Math.max(0, previous.like_count + (liking ? 1 : -1)) };
  const settle = change => {
    state.images = state.images.map(item => item.id === asset.id ? { ...item, ...change } : item);
    if (state.selected?.id === asset.id) state.selected = { ...state.selected, ...change };
  };
  settle(state.liking[asset.id]);
  state.likeError = '';
  try {
    const response = await authFetch(`/api/assets/gallery/${encodeURIComponent(asset.id)}/like`, { method: liking ? 'POST' : 'DELETE' });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || t('点赞操作失败，请稍后重试', 'Unable to update your like. Please try again.'));
    if (owner !== currentUserId.value) return;
    const saved = { viewer_liked: result.data.viewer_liked ?? liking, like_count: result.data.like_count };
    state.likedResults[asset.id] = saved;
    settle(saved);
    return liking && saved.viewer_liked && result.data.changed !== false;
  } catch (error) {
    if (owner !== currentUserId.value) return;
    settle(previous);
    state.likeError = error.message;
    showMessage(error.message, 'error');
  } finally {
    if (owner === currentUserId.value) delete state.liking[asset.id];
  }
}

async function openLinkedImage() {
  if (!galleryActive) return;
  const id = new URLSearchParams(window.location.search).get('image');
  if (!id || id.length > 200) return;
  const requestId = ++linkedRequestId;
  const atStart = { ...state.likedResults };
  try {
    const listed = state.images.find(item => item.id === id);
    let asset = listed;
    if (!asset) {
      const result = await parseResponse(await readGalleryImage(id));
      if (!result.success) throw new Error(result.message || t('图片已删除或未公开', 'This image is unavailable.'));
      asset = result.data;
    }
    if (!galleryActive || requestId !== linkedRequestId) return;
    state.selected = listed || applyImageLikes(asset, atStart);
    hydrateUserLevels([asset.owner_id]).catch(() => {});
  } catch (error) {
    if (requestId === linkedRequestId) showMessage(error.message, 'error');
  }
}

function readGalleryImage(id) {
  // Keep account state on the authenticated API, outside the overseas public
  // translation service, which intentionally never forwards browser sessions.
  return fetch(apiUrl(noStoreUrl(`/api/assets/gallery/${encodeURIComponent(id)}`)), { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } });
}

async function personalizeImages(assets) {
  if (!englishSite || !isAuthed.value || !assets.length) return assets;
  const ids = assets.map(asset => asset.id).join(',');
  const result = await parseResponse(await authFetch(noStoreUrl(`/api/assets/gallery-likes?ids=${encodeURIComponent(ids)}`), { cache: 'no-store' }));
  if (!result.success) throw new Error(result.message || 'Unable to read likes');
  const states = new Map(result.data.map(item => [item.id, item]));
  return assets.map(asset => ({ ...asset, ...states.get(asset.id) }));
}
// Random browsing is requested by the user; there is no background image polling.
async function browseRandom() {
  if (state.randomLoading) return;
  const requestId = ++randomRequestId;
  const atStart = { ...state.likedResults };
  state.randomLoading = true;
  try {
    const response = await apiFetch('/api/assets/gallery/public?limit=1&random=1', { headers: { Accept: 'application/json' } });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || t('无法读取随机图片', 'Unable to load a random image'));
    const asset = (await personalizeImages(result.data?.assets || []))[0];
    if (!galleryActive || requestId !== randomRequestId) return;
    if (!asset) { showMessage(t('图库暂时还没有图片', 'No images in the gallery yet')); return; }
    state.selected = applyImageLikes(asset, atStart);
    hydrateUserLevels([asset.owner_id]).catch(() => {});
  } catch (error) {
    if (requestId === randomRequestId) showMessage(error.message, 'error');
  } finally {
    if (requestId === randomRequestId) state.randomLoading = false;
  }
}

function selectFilter(category) {
  state.category = category;
  loadImages(1);
}
function selectTag(tag, event) {
  event?.currentTarget?.closest('details')?.removeAttribute('open');
  state.search = tag;
  state.category = '';
  loadImages(1);
}
function browseSelection(direction) {
  if (!canBrowseSelection.value) return;
  const index = (selectedIndex.value + direction + shownImages.value.length) % shownImages.value.length;
  state.selected = shownImages.value[index];
}
function viewerKeydown(event) {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    browseSelection(event.key === 'ArrowRight' ? 1 : -1);
  }
}
function closeViewer() { state.selected = null; }
const viewer = useModalDialog(() => Boolean(state.selected));
watch(() => state.selected?.id, id => {
  if (!id) showThumbnails.value = true;
  state.likeError = '';
  state.imageSize = '';
  state.previewFailed = false;
});

watch(currentUserId, () => {
  state.likedResults = {};
  state.liking = {};
  state.images = state.images.map(item => ({ ...item, viewer_liked: false }));
  if (state.selected) state.selected = { ...state.selected, viewer_liked: false };
  if (galleryActive) { loadImages(state.page); openLinkedImage(); }
});

let galleryLoadedAt = 0;
let galleryActive = true;
let galleryWasDeactivated = false;
async function loadImages(page = 1, { background = false, search = state.search.trim() } = {}) {
  const requestId = ++listRequestId;
  const atStart = { ...state.likedResults };
  if (isManageMode.value && !isAuthed.value) {
    state.images = [];
    state.page = 1;
    state.totalPages = 1;
    state.total = 0;
    state.loading = false;
    return;
  }
  if (!background) {
    state.loading = true;
    state.loadError = '';
    state.appliedSearch = search;
    state.requestedPage = page;
  }
  try {
    const params = new URLSearchParams({
      page: String(page),
      limit: '12',
      search,
      category: state.category,
      sort: state.sort
    });
    if (isManageMode.value) params.set('scope', canManageAllImages.value ? 'all' : 'mine');
    const response = isManageMode.value
      ? await authFetch(noStoreUrl(`/api/assets/gallery?${params}`), {
        headers: authHeaders(),
        cache: 'no-store'
      })
      : await apiFetch(`/api/assets/gallery?${params}`, {
        headers: { Accept: 'application/json' }
      });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '图库读取失败');
    const images = await personalizeImages(result.data?.assets || []);
    if (requestId !== listRequestId) return;
    state.loadError = '';
    state.images = images.map(asset => applyImageLikes(asset, atStart));
    hydrateUserLevels(state.images.map((asset) => asset.owner_id)).catch(() => {});
    state.page = result.data?.pagination?.page || 1;
    state.totalPages = result.data?.pagination?.totalPages || 1;
    state.total = result.data?.pagination?.total || state.images.length;
    galleryLoadedAt = Date.now();
  } catch (error) {
    if (requestId !== listRequestId) return;
    if (background) return;
    state.images = [];
    state.loadError = error.message || '图库读取失败';
  } finally {
    if (requestId === listRequestId) state.loading = false;
  }
}

async function uploadFile(file) {
  if (!file || state.uploading) return;
  if (!isAuthed.value) {
    showMessage('请先登录，然后从「图库管理」入口上传图片。', 'error');
    return;
  }
  if (!file.type.startsWith('image/')) {
    showMessage('图库只支持上传图片文件', 'error');
    return;
  }
  state.uploading = true;
  imageUpload.start(file, '正在压缩图片…');
  try {
    const dataUrl = await compressImage(file, { maxWidth: 2200, maxHeight: 1800, quality: 0.86 });
    imageUpload.update(null, '正在上传…');
    const response = await uploadJson(
      apiUrl, '/api/assets',
      {
        dataUrl,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        alt: '图库图片',
        collection: 'gallery'
      },
      { headers: authHeaders(), onProgress: imageUpload.update }
    );
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '图片上传失败');
    if (result.growth) applyGrowthResult(result.growth);
    imageUpload.complete('图片已加入图库');
    showMessage('图片已加入图库');
    state.search = '';
    state.category = '';
    state.sort = 'latest';
    await loadImages(1);
  } catch (error) {
    imageUpload.fail(error);
    showMessage(error.message || '图片上传失败', 'error');
  } finally {
    state.uploading = false;
  }
}

const dropTarget = ref(null);
const { isOverDropZone } = useDropZone(dropTarget, {
  preventDefaultForUnhandled: true,
  onDrop(files) {
    if (isManageMode.value && !state.uploading && files?.length) return uploadFile(files[0]);
  }
});


async function copyMarkdown(asset) {
  const alt = imageTitle(asset).replace(/[\]\r\n]/g, ' ');
  const url = asset.markdown_url || asset.display_url || asset.url;
  const text = `![${alt}](${url})`;
  try {
    await navigator.clipboard.writeText(text);
    showMessage('图片 Markdown 已复制');
  } catch (_) {
    showMessage(text);
  }
}

async function deleteImage(asset) {
  if (!confirm(`删除这张图库图片？已经插入文章的图片链接可能会失效。`)) return;
  try {
    const response = await authFetch(`/api/assets/${encodeURIComponent(asset.id)}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '图片删除失败');
    if (state.selected?.id === asset.id) state.selected = null;
    showMessage('图片已删除');
    await loadImages(state.page);
  } catch (error) {
    showMessage(error.message || '图片删除失败', 'error');
  }
}

function resetSearch(all = true) {
  state.search = '';
  if (all) state.category = '';
  searchInput.value?.focus({ preventScroll: true });
  loadImages(1);
}

function go(path) {
  emit('go', path);
}

onMounted(async () => {
  session.value = getSession();
  const requestId = linkedRequestId;
  await loadImages();
  if (requestId === linkedRequestId) await openLinkedImage();
  if (!state.selected) showThumbnails.value = true;
});
onActivated(() => {
  galleryActive = true;
  session.value = getSession();
  if (!state.loading && Date.now() - galleryLoadedAt > 30000) loadImages(state.requestedPage, { background: true, search: state.appliedSearch });
  if (galleryWasDeactivated) openLinkedImage();
});
onDeactivated(() => {
  galleryActive = false;
  galleryWasDeactivated = true;
  ++linkedRequestId;
  ++randomRequestId;
  state.randomLoading = false;
  state.selected = null;
});

onUnmounted(() => {
  ++listRequestId;
  ++randomRequestId;
  ++linkedRequestId;
});
useContentTranslationRefresh(() => { if (!isManageMode.value) loadImages(state.page); });
</script>

<template>
  <main data-ui-layout="content" class="page gallery-page gallery-workspace" :class="{ 'gallery-page-manage': isManageMode }" :aria-busy="state.loading || state.uploading">
    <section v-if="isManageMode && !isAuthed" class="panel gallery-empty ui-empty ui-panel">
      <span class="gallery-kicker">GALLERY</span>
      <h1 class="ui-page-title">{{ t('我的图库', 'My gallery') }}</h1>
      <p>{{ t('登录后上传图片、管理自己的图库，或复制图片 Markdown。公开图库无需登录即可浏览。', 'Sign in to upload images, manage your gallery and copy image Markdown. The public gallery is open to everyone.') }}</p>
      <div class="gallery-empty-actions ui-actions">
        <TsButton variant="primary" class="primary-btn" type="button" @click="go('/login')">{{ t('去登录', 'Sign in') }}</TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="go('/gallery')">{{ t('查看公开图库', 'Browse gallery') }}</TsButton>
      </div>
    </section>
    <div v-else class="gallery-main">
      <div class="gallery-heading">
        <nav v-if="isManageMode" class="gallery-breadcrumb" :aria-label="t('当前位置', 'Breadcrumb')">
          <RouterLink to="/hub">{{ t('首页', 'Home') }}</RouterLink>
          <TsIcon name="chevronRight" :size="13" />
          <RouterLink to="/gallery">{{ t('图库', 'Gallery') }}</RouterLink>
          <TsIcon name="chevronRight" :size="13" />
          <span aria-current="page">{{ manageScopeLabel }}</span>
        </nav>
        <TsPageHeader :title="isManageMode ? manageScopeLabel : t('图库', 'Gallery')"
          :description="isManageMode ? t('上传喜欢的画面，管理图库里的每一张图片。', 'Upload favourite moments and manage your images.') : t('插画、截图和壁纸，来自月读的创作者。', 'Illustrations, screenshots and wallpapers from the community.', 'みんなのイラスト、スクリーンショット、壁紙。')" :art="compact ? undefined : siteArt.banner">
          <template #actions>
            <TsButtonLink :to="isManageMode ? '/gallery' : '/gallery/manage'">
              <TsIcon :name="isManageMode ? 'image' : 'grid'" :size="17" />
              {{ isManageMode ? t('公开图库', 'Public gallery') : t('我的图库', 'My gallery') }}
            </TsButtonLink>
            <TsButton variant="primary" :loading="state.uploading" @click="isAuthed ? selectImage() : go('/login')">
              <TsIcon name="upload" :size="17" />
              {{ t('上传图片', 'Upload image') }}
            </TsButton>
          </template>
        </TsPageHeader>
        <input ref="fileInput" class="gallery-file-input" type="file" :disabled="state.uploading" :aria-label="t('选择图库图片', 'Choose gallery image')">
      </div>
      <UploadProgress :state="imageUpload.state" @dismiss="imageUpload.clear" />
      <div v-if="state.message" class="gallery-notice ui-inline-message" :class="{ error: state.messageType === 'error' }" role="status">
        <span>{{ state.message }}</span>
        <TsButton variant="icon" class="gallery-icon-button" type="button" :aria-label="t('关闭提示', 'Dismiss message')" @click="state.message = ''">
          <TsIcon name="x" :size="16" />
        </TsButton>
      </div>
      <div v-if="isManageMode" ref="dropTarget" class="gallery-dropzone" :class="{ 'is-drag-active': isOverDropZone && !state.uploading }">
        <TsIcon name="upload" :size="20" />
        <p>{{ t('把图片拖到这里，或点击「上传图片」。图库图片将公开展示。', 'Drop an image here, or choose Upload image. Gallery uploads are public.') }}</p>
      </div>
      <section class="gallery-discovery ui-toolbar" :aria-label="t('图库筛选', 'Gallery filters')">
        <div class="gallery-discovery-top">
          <div class="gallery-result-title">
            <h2>{{ isManageMode ? t('管理图片', 'Manage images') : t('发现图片', 'Discover images') }}</h2>
            <span v-if="!state.loadError" role="status">{{ state.loading ? t('读取中…', 'Loading…') : t(`共 ${state.total} 张图片`, `${state.total} images`) }}</span>
          </div>
          <div class="gallery-discovery-actions">
            <form autocomplete="off" class="gallery-search-field shelf-field" role="search" @submit.prevent="loadImages(1)">
              <TsIcon name="search" :size="17" />
              <input ref="searchInput" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="gallery-page-state-search-query" v-model="state.search" type="search" maxlength="80" :aria-label="t('搜索图库', 'Search gallery')" :placeholder="t('搜索图库', 'Search gallery')">
              <TsButton variant="icon" v-if="state.search || state.appliedSearch" class="gallery-icon-button" type="button" :aria-label="t('清空搜索', 'Clear search')" @click="resetSearch(false)">
                <TsIcon name="x" :size="15" />
              </TsButton>
              <TsIconButton class="gallery-icon-button" type="submit" :label="t('搜索', 'Search')" icon="arrowRight" />
            </form>
            <TsButton v-if="!isManageMode" class="ghost-btn gallery-random-button" :aria-label="t('随机看看', 'Surprise me')" :loading="state.randomLoading" @click="browseRandom">
              <TsIcon name="compass" :size="17" />
              <span>{{ t('随机看看', 'Surprise me') }}</span>
            </TsButton>
          </div>
        </div>
        <div class="gallery-discovery-bottom">
          <ToggleGroupRoot class="gallery-filter-group" type="single" :aria-label="t('按名称与描述筛选', 'Filter by name and description')"
            :model-value="state.category" @update:model-value="category => { if (category !== undefined) selectFilter(category) }">
            <ToggleGroupItem v-for="filter in filters" :key="filter.value" class="gallery-filter-button" data-ui="choice" :value="filter.value">
              <TsIcon v-if="!filter.value" name="image" :size="15" />
              {{ filter.label }}
            </ToggleGroupItem>
            <details v-menu-details class="gallery-more-tags" @toggle="$event.currentTarget.open && tagMenu?.scrollIntoView({ block: 'nearest' })">
              <summary>
                {{ t('更多标签', 'More tags') }}
                <TsIcon name="chevronDown" :size="13" />
              </summary>
              <div ref="tagMenu" class="gallery-tag-options">
                <p>{{ t('按图片名称、标签与描述查找', 'Search image names, tags and descriptions') }}</p>
                <TsButton variant="choice" v-for="tag in extraTags" :key="tag" type="button" @click="selectTag(tag, $event)">{{ tag }}</TsButton>
              </div>
            </details>
          </ToggleGroupRoot>
          <div class="gallery-view-options">
            <div class="gallery-sort-control">
              <select v-model="state.sort" :aria-label="t('图片排序', 'Sort images')" @change="loadImages(1)">
                <option value="latest">{{ t('最新上传', 'Newest first') }}</option>
                <option value="oldest">{{ t('最早上传', 'Oldest first') }}</option>
              </select>
              <TsIcon class="gallery-sort-chevron" name="chevronDown" :size="14" />
            </div>
            <ToggleGroupRoot type="single" class="gallery-column-toggle" :model-value="state.columns"
              @update:model-value="value => { if (value) state.columns = value }" :aria-label="t('图库视图', 'Gallery view')">
              <ToggleGroupItem :value="4" data-ui="icon" data-size="sm" :aria-label="t('紧凑四列视图', 'Compact four column view')">
                <TsIcon name="grid" :size="16" />
              </ToggleGroupItem>
              <ToggleGroupItem :value="3" data-ui="icon" data-size="sm" :aria-label="t('宽松三列视图', 'Spacious three column view')">
                <TsIcon name="image" :size="16" />
              </ToggleGroupItem>
            </ToggleGroupRoot>
          </div>
        </div>
      </section>
      <LoadingSkeleton v-if="state.loading" variant="gallery" class="gallery-grid" :class="{ 'gallery-grid-spacious': state.columns === 3 }" :count="12" :label="t('正在读取图库…', 'Loading gallery…')" />
      <div v-else-if="state.loadError" class="panel gallery-empty ui-empty" role="alert">
        <TsIcon name="image" :size="30" />
        <h2>{{ t('图片暂时没能加载', 'Unable to load images') }}</h2>
        <p>{{ state.loadError }}</p>
        <TsButton @click="loadImages(state.requestedPage, { search: state.appliedSearch })"><TsIcon name="refresh" :size="16" />{{ t('重新加载', 'Try again') }}</TsButton>
      </div>
      <div v-else-if="!shownImages.length" class="panel gallery-empty ui-empty" role="status">
        <TsIcon :name="hasFilters ? 'search' : 'image'" :size="30" />
        <h2>{{ hasFilters ? t('没有找到匹配的图片', 'No matching images') : t('还没有图片', 'No images yet') }}</h2>
        <p>{{ hasFilters ? t('筛选会匹配图片的名称、标签和描述。试试其他关键词，或查看全部图片。', 'Filters match image names, tags and descriptions. Try another keyword, or browse all images.') : t('从「上传图片」开始，分享喜欢的画面。', 'Upload an image to share a favourite moment.') }}</p>
        <TsButton v-if="hasFilters || state.page > 1" @click="resetSearch()">{{ t('查看全部图片', 'Show all images') }}</TsButton>
        <TsButton v-else :loading="state.uploading" @click="isAuthed ? selectImage() : go('/login')">
          <TsIcon name="upload" :size="17" />{{ t('上传图片', 'Upload image') }}
        </TsButton>
      </div>
      <div v-else class="gallery-grid" :class="{ 'gallery-grid-spacious': state.columns === 3 }">
        <article v-for="(asset, index) in shownImages" :key="asset.id" class="gallery-card">
          <div class="gallery-thumb">
            <img :key="imageUrl(asset)" :src="showThumbnails ? imageUrl(asset) : undefined" :alt="imageName(asset)" :loading="index < 2 ? 'eager' : 'lazy'"
              decoding="async" data-image-bloom @error="handleImageError($event, asset)">
            <TsIcon class="gallery-placeholder" name="image" :size="28" />
            <span v-if="imageTags(asset).length" class="gallery-image-tag">{{ imageTags(asset)[0] }}</span>
            <TsButton class="gallery-open" variant="secondary" data-hit-area="parent" :aria-label="t(`查看大图：${imageTitle(asset)}`, `View image: ${imageTitle(asset)}`)" @click="state.selected = asset"><TsIcon name="maximize" :size="18" /></TsButton>
          </div>
          <div class="gallery-card-body">
            <h3 class="gallery-card-title" :title="imageTitle(asset)">{{ imageTitle(asset) }}</h3>
            <div class="gallery-card-meta">
              <a v-if="uploaderPath(asset)" class="gallery-uploader" :href="uploaderPath(asset)" :title="uploaderName(asset)" @click.prevent="go(uploaderPath(asset))">
                <span class="gallery-uploader-avatar" aria-hidden="true">
                  <span>{{ uploaderInitial(asset) }}</span>
                  <img v-if="showUploaderAvatar(asset)" :src="uploaderAvatarUrl(asset)" alt="" loading="lazy" decoding="async" @error="markUploaderAvatarFailed(asset)">
                </span>
                <span class="gallery-uploader-name">{{ uploaderName(asset) }}</span>
                <UserLevelBadge v-if="asset.owner_id" :level="userLevel(asset.owner_id)" :lang="siteLanguage" compact :show-title="false" />
              </a>
              <span v-else class="gallery-uploader">
                <span class="gallery-uploader-avatar" aria-hidden="true">{{ uploaderInitial(asset) }}</span>
                <span class="gallery-uploader-name">{{ uploaderName(asset) }}</span>
              </span>
              <time :datetime="imageDate(asset)">{{ imageDate(asset).slice(5).replace('-', ' / ') }}</time>
            </div>
            <div class="gallery-card-actions">
              <LikeButton data-ui="ghost" data-size="sm" :icon-size="15" class="ts-button gallery-like-button" :class="{ 'is-liked': asset.viewer_liked }" type="button" :aria-label="t(`${asset.viewer_liked ? '已点赞' : '点赞'}：${imageTitle(asset)}，${asset.like_count || 0} 个赞`, `${asset.viewer_liked ? 'Liked' : 'Like'}: ${imageTitle(asset)}, ${asset.like_count || 0} likes`)" :pressed="Boolean(asset.viewer_liked)" :aria-busy="Boolean(state.liking[asset.id])" :disabled="Boolean(state.liking[asset.id])" :toggle="() => likeImage(asset)">
                <span>{{ asset.viewer_liked ? t('已赞', 'Liked') : t('点赞', 'Like') }}</span>
                <span class="gallery-like-count">{{ asset.like_count || 0 }}</span>
              </LikeButton>
              <TsButton v-if="isManageMode" variant="ghost" size="sm" type="button" @click="copyMarkdown(asset)">
                <TsIcon name="copy" :size="15" />
                Markdown
              </TsButton>
              <TsButton variant="danger" v-if="isManageMode && canDeleteImage(asset)" size="sm" class="danger-btn" type="button" @click="deleteImage(asset)">
                <TsIcon name="trash" :size="15" />
                {{ t('删除图片', 'Delete image') }}
              </TsButton>
            </div>
          </div>
        </article>
      </div>
      <footer v-if="!state.loadError && shownImages.length" class="gallery-results-footer">
        <p>
          <TsIcon name="maximize" :size="15" />
          {{ t('点击图片查看大图，下载与图片信息都在预览中。', 'Open an image for a full preview, details and downloads.') }}
        </p>
        <nav class="gallery-pagination" :aria-label="t('图库分页', 'Gallery pages')">
          <TsButton variant="icon" class="gallery-icon-button" type="button" :disabled="state.loading || state.page <= 1" :aria-label="t('上一页', 'Previous page')" @click="loadImages(state.page - 1)">
            <TsIcon name="arrowLeft" :size="17" />
          </TsButton>
          <span>{{ state.page }} / {{ Math.max(1, state.totalPages) }}</span>
          <TsButton variant="icon" class="gallery-icon-button" type="button" :disabled="state.loading || state.page >= state.totalPages" :aria-label="t('下一页', 'Next page')" @click="loadImages(state.page + 1)">
            <TsIcon name="arrowRight" :size="17" />
          </TsButton>
        </nav>
      </footer>
    </div>
    <Teleport to="body">
      <FocusScope v-if="state.selected" as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
        <dialog ref="viewer" class="gallery-viewer" :aria-label="imageTitle(state.selected)" @cancel.prevent="closeViewer" @click="($event.target === viewer) && closeViewer()" @keydown="viewerKeydown">
          <header class="gallery-viewer-head">
            <span>{{ t('图片预览', 'Image preview') }}</span>
            <div class="gallery-viewer-controls">
              <template v-if="canBrowseSelection">
                <TsButton variant="icon" class="gallery-icon-button" type="button" :aria-label="t('上一张图片', 'Previous image')" @click="browseSelection(-1)">
                  <TsIcon name="arrowLeft" :size="18" />
                </TsButton>
                <span>{{ selectedIndex + 1 }} / {{ shownImages.length }}</span>
                <TsButton variant="icon" class="gallery-icon-button" type="button" :aria-label="t('下一张图片', 'Next image')" @click="browseSelection(1)">
                  <TsIcon name="arrowRight" :size="18" />
                </TsButton>
              </template>
              <TsButton variant="icon" data-modal-close class="gallery-icon-button gallery-viewer-close" type="button" :aria-label="t('关闭图片预览', 'Close image preview')" @click="closeViewer">
                <TsIcon name="x" :size="20" />
              </TsButton>
            </div>
          </header>
          <div class="gallery-viewer-image">
            <div v-if="state.previewFailed" class="gallery-preview-error" role="alert">
              <p>{{ t('图片暂时没能加载', 'Unable to load images') }}</p>
              <TsButton @click="state.previewFailed = false"><TsIcon name="refresh" :size="16" />{{ t('重新加载', 'Try again') }}</TsButton>
            </div>
            <img v-else :key="state.selected.id" :src="reliableImageUrl(state.selected)" :alt="imageName(state.selected)" decoding="async" data-image-bloom @error="handleImageError($event, state.selected, true)" @load="rememberDimensions($event, state.selected)">
          </div>
          <footer class="gallery-viewer-footer">
            <p v-if="state.likeError" class="gallery-like-error" role="alert">{{ state.likeError }}</p>
            <div class="gallery-viewer-info">
              <h2>{{ imageTitle(state.selected) }}</h2>
              <small v-if="state.selected.metadata?.fileName" class="gallery-source-name">{{ state.selected.metadata.fileName }}</small>
              <div class="gallery-viewer-meta">
                <a v-if="uploaderPath(state.selected)" class="gallery-uploader gallery-lightbox-uploader" :href="uploaderPath(state.selected)" @click.prevent="go(uploaderPath(state.selected)); closeViewer()">
                  <span class="gallery-uploader-avatar" aria-hidden="true">
                    <span>{{ uploaderInitial(state.selected) }}</span>
                    <img v-if="showUploaderAvatar(state.selected)" :src="uploaderAvatarUrl(state.selected)" alt="" decoding="async" @error="markUploaderAvatarFailed(state.selected)">
                  </span>
                  <span class="gallery-uploader-name">{{ uploaderName(state.selected) }}</span>
                  <UserLevelBadge v-if="state.selected.owner_id" :level="userLevel(state.selected.owner_id)" :lang="siteLanguage" compact :show-title="false" />
                </a>
                <span v-else>{{ uploaderName(state.selected) }}</span>
                <time :datetime="imageDate(state.selected)">{{ imageDate(state.selected) }}</time>
                <span v-if="state.imageSize">{{ state.imageSize }}</span>
              </div>
              <div v-if="imageTags(state.selected).length" class="gallery-viewer-tags">
                <span v-for="tag in imageTags(state.selected)" :key="tag">{{ tag }}</span>
              </div>
            </div>
            <div class="gallery-viewer-actions">
              <LikeButton :key="state.selected.id" data-ui="ghost" data-size="sm" :icon-size="16" class="ts-button gallery-like-button" :class="{ 'is-liked': state.selected.viewer_liked }" type="button" :aria-label="t(`${state.selected.viewer_liked ? '已点赞' : '点赞'}：${imageTitle(state.selected)}，${state.selected.like_count || 0} 个赞`, `${state.selected.viewer_liked ? 'Liked' : 'Like'}: ${imageTitle(state.selected)}, ${state.selected.like_count || 0} likes`)" :pressed="Boolean(state.selected.viewer_liked)" :aria-busy="Boolean(state.liking[state.selected.id])" :disabled="Boolean(state.liking[state.selected.id])" :toggle="() => likeImage(state.selected)">
                <span>{{ state.selected.viewer_liked ? t('已赞', 'Liked') : t('点赞', 'Like') }}</span>
                <span class="gallery-like-count">{{ state.selected.like_count || 0 }}</span>
              </LikeButton>
              <TsButton variant="secondary" v-if="isManageMode" class="ghost-btn" type="button" @click="copyMarkdown(state.selected)">
                <TsIcon name="copy" :size="16" />
                Markdown
              </TsButton>
              <TsButtonLink variant="secondary" class="ghost-btn" :href="reliableImageUrl(state.selected)" target="_blank" rel="noopener noreferrer">
                <TsIcon name="external" :size="16" />
                {{ t('打开原图', 'Open original') }}
              </TsButtonLink>
              <TsButtonLink variant="primary" class="primary-btn" :href="reliableImageUrl(state.selected)" :download="imageName(state.selected)" rel="noopener noreferrer">
                <TsIcon name="download" :size="16" />
                {{ t('下载', 'Download') }}
              </TsButtonLink>
              <TsButton variant="danger" v-if="isManageMode && canDeleteImage(state.selected)" class="danger-btn" type="button" @click="deleteImage(state.selected)">
                <TsIcon name="trash" :size="16" />
                {{ t('删除图片', 'Delete image') }}
              </TsButton>
            </div>
          </footer>
        </dialog>
      </FocusScope>
    </Teleport>
  </main>
</template>
