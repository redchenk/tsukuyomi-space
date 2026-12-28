<script setup>
import { usePublishedTopics } from '../composables/useContentAnalysis';
import TopicFilter from '../components/TopicFilter.vue';
import { galleryChanged, galleryRevision } from '../services/galleryRevision';
import { readGalleryListing } from '../services/galleryEntry';
import galleryLayout from '../../../shared/gallery-layout.json';
import { uiText } from '../i18n/runtime';
import { useWarmImage } from '../composables/useWarmImage';
import TsArtwork from '../components/TsArtwork.vue';
import GalleryDiscussion from '../components/GalleryDiscussion.vue';
import { useUploadPicker } from '../composables/useUploadPicker';
import { FocusScope, ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import { useDropZone, useSwipe } from '@vueuse/core';
import TsIconButton from '../components/TsIconButton.vue';
import LikeButton from '../components/LikeButton.vue';
import TsToggle from '../components/TsToggle.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import { useContentTranslationRefresh } from '../composables/useContentTranslationRefresh';
import UploadProgress from '../components/UploadProgress.vue';
import { useUploadProgress } from '../composables/useUploadProgress';

import { computed, defineAsyncComponent, shallowRef, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { apiFetch, apiUrl, authFetch, authHeaders, getSession, noStoreUrl, parseResponse } from '../api/client';
import TsIcon from '../components/TsIcon.vue';
import ContentAnalysisLine from '../components/ContentAnalysisLine.vue';
import UserLevelBadge from '../components/UserLevelBadge.vue';
import { useUserLevels } from '../composables/useUserLevels';
import { uploadArtwork } from '../services/uploadArtwork';
import { useRoute, useRouter } from 'vue-router';
import { applyGrowthResult } from '../services/userGrowth';
import { isEnglishSite } from '../utils/siteVariant';
import { useModalDialog } from '../composables/useModalDialog';

const emit = defineEmits(['go', 'reset']);
const props = defineProps({
  user: Object,
  spotlight: Boolean,
  spotlightLimit: { type: Number, default: 0 },
  highlights: Array,
  selection: { type: String, default: '' },
  routeName: { type: String, default: '' },
  lang: { type: String, default: 'zh' }
});
const ArtworkForm = defineAsyncComponent(() => import('../components/GalleryArtworkForm.vue'));
const pendingWork = shallowRef(null);
const workError = ref('');
let revision = galleryRevision.value;
const preload = useWarmImage();
const photoPanel = ref(null);
const interaction = ref(null);
const commentMode = ref(false);
const metadataRevision = ref(0);
const drafts = reactive(new Map());
const frame = ref(null);
const zoom = ref(false);
const urlQuery = new URLSearchParams(window.location.search);
const anchor = computed(() => state.selected?.id === urlQuery.get('image') && /^\d{1,15}$/.test(urlQuery.get('comment'))
  ? urlQuery.get('comment') : '');
const englishSite = isEnglishSite();
const siteLanguage = computed(() => englishSite ? 'en' : props.lang);
const { hydrateUserLevels, userLevel } = useUserLevels();
const UploadPrompt = defineAsyncComponent(() => import('../components/MobileSheet.vue'));
const route = useRoute(), router = useRouter();
const askingUpload = computed(() => !props.spotlight && route.path === '/gallery' && route.query.upload === '1');
function dismissUpload() {
  if (askingUpload.value) router.replace({ path: '/gallery', query: { ...route.query, upload: undefined } });
}
function beginUpload() {
  if (!isAuthed.value) return go('/login?redirect=%2Fgallery%3Fupload%3D1');
  selectImage();
}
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
  readingReactions: false,
  reactionsUnavailable: false,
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
  category: props.selection,
  listing: 'all',
  changes: new Set(),
  sort: 'latest',
  columns: props.routeName === 'galleryManage' ? 4 : 3,
  savedOnly: false,
  saving: {},
  previewReady: false,
  underlay: '',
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
const listingTabs = computed(() => [
  ['all', uiText('全部')], ['listed', uiText('展示中')], ['hidden', uiText('已隐藏')]
]);
const isHidden = asset => asset?.metadata?.galleryListing === 'hidden';
function selectListing(value) {
  if (!value || state.listing === value) return;
  state.listing = value;
  loadImages(1);
}
const shownImages = computed(() => state.images);
const hasFilters = computed(() => Boolean(state.appliedSearch || state.category || state.savedOnly || state.listing !== 'all'));
const filters = computed(() => [
  { value: '', label: uiText('全部') },
  { value: 'illustration', label: uiText('插画') },
  { value: 'scene', label: uiText('场景') },
  { value: 'still', label: uiText('剧照') }
]);
const legacyFilters = computed(() => [
  { value: 'wallpaper', label: t('壁纸', 'Wallpapers') },
  { value: 'screenshot', label: t('截图', 'Screenshots') },
  { value: 'character', label: t('角色', 'Characters') }
]);
const topicFilter = ref(null), activeTag = ref('');
const selectedIndex = computed(() => shownImages.value.findIndex(asset => asset.id === state.selected?.id));
const canBrowseSelection = computed(() => selectedIndex.value >= 0 && shownImages.value.length > 1);

function imageName(asset) {
  return asset.metadata?.title || asset.metadata?.fileName || asset.metadata?.alt || asset.storage_key?.split('/').pop() || asset.id;
}

function fullImage(asset) {
  return asset?.metadata?.storage === 'oss' ? (asset?.preview_url || asset?.access_url || reliableImageUrl(asset)) : reliableImageUrl(asset);
}

const density = computed(() => state.columns === 3 ? galleryLayout.spacious : galleryLayout.compact);

function imageCategory(asset) {
  const category = asset.metadata?.category;
  if (category === 'illustration') return { text: uiText('插画') };
  if (category === 'scene') return { text: uiText('场景'), color: 'sea' };
  if (category === 'still') return { text: uiText('剧照'), color: 'gold' };
  const text = [asset.metadata?.category, ...imageTags(asset), asset.metadata?.title, asset.metadata?.fileName].join(' ');
  if (/剧照|截图|截屏|screenshot|\bstill\b/i.test(text)) return { text: uiText('剧照'), color: 'gold' };
  if (/场景|风景|背景|夜景|scene/i.test(text)) return { text: uiText('场景'), color: 'sea' };
  if (/插画|绘画|同人绘|立绘|illustration/i.test(text)) return { text: uiText('插画') };
  if (/壁纸|wallpaper/i.test(text)) return { text: uiText('壁纸'), color: 'sea' };
  return { text: imageTags(asset)[0] || uiText('图片'), color: 'sea' };
}

function reliableImageUrl(asset) {
  return asset?.access_url || asset?.display_url || asset?.markdown_url || asset?.url || asset?.preview_url;
}

function handleImageError(event, asset) {
  const image = event.currentTarget;
  const urls = [...new Set([fullImage(asset), asset?.fallback_url, reliableImageUrl(asset)].filter(Boolean))];
  const step = urls.indexOf(image.getAttribute('src'));
  if (step >= 0 && urls[step + 1]) image.src = urls[step + 1];
  else state.previewFailed = true;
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
    state.previewReady = true;
    if (canBrowseSelection.value && showThumbnails.value) {
      const next = shownImages.value[(selectedIndex.value + 1) % shownImages.value.length];
      preload.warm(next.thumbnail_large_url || next.thumbnail_url);
    }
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

function askLogin(asset) {
  go('/login?redirect=' + encodeURIComponent('/gallery?image=' + encodeURIComponent(asset.id)));
}

const followPublication = usePublishedTopics('gallery', () => currentUserId.value, (id, info) => {
  const item = state.images.find(row => row.id === id);
  if (item) patchImage(id, { ai_tags: info.tags, metadata: { ...item.metadata, category: info.current, categorySource: info.automatic ? 'auto' : 'manual' } });
  topicFilter.value?.refresh();
});
function applyClassification(info) {
  if (state.selected?.id !== info.id) return;
  if (info.state === 'ready' && !state.selected.ai_tags) topicFilter.value?.refresh();
  patchImage(info.id, { ai_tags: info.tags, metadata: {
    ...state.selected.metadata, category: info.current, categorySource: info.automatic ? 'auto' : 'manual'
  } });
}

function patchImage(id, patch) {
  for (const item of state.images) if (item.id === id) Object.assign(item, patch);
  if (state.selected?.id === id) Object.assign(state.selected, patch);
}

async function bookmark(asset) {
  if (!isAuthed.value) return askLogin(asset);
  if (state.saving[asset.id]) return;
  const user = currentUserId.value;
  const save = !asset.viewer_bookmarked;
  state.saving[asset.id] = true;
  state.likeError = '';
  try {
    const result = await parseResponse(await authFetch(`/api/assets/gallery/${encodeURIComponent(asset.id)}/bookmark`,
      { method: save ? 'POST' : 'DELETE' }));
    if (user !== currentUserId.value) return;
    if (!result.success) throw new Error(result.message);
    patchImage(asset.id, { viewer_bookmarked: result.data.viewer_bookmarked });
    if (!save && state.savedOnly) loadImages(state.page);
  } catch (error) {
    if (user !== currentUserId.value) return;
    state.likeError = error.message;
    showMessage(error.message, 'error');
  } finally {
    if (user === currentUserId.value) delete state.saving[asset.id];
  }
}

function draftFor(id) {
  if (!drafts.has(id)) drafts.set(id, { text: '', reply: null, sending: false });
  return drafts.get(id);
}

function openPhoto(asset, comment = false) {
  if (!asset) return;
  commentMode.value = comment;
  state.selected = asset;
}

async function openLinkedImage() {
  if (!galleryActive || props.spotlight) return;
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

function highlightCards() {
  return props.highlights.map(({ title, category, tags, author, username, avatar, ...item }) => ({
    ...item, metadata: { title, category, tags },
    owner_username: username, owner_nickname: author, owner_avatar_url: avatar
  }));
}

async function reactionStates(assets) {
  const ids = assets.map(asset => asset.id).join(',');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await authFetch(noStoreUrl(`/api/assets/gallery-likes?ids=${encodeURIComponent(ids)}&details=1`), {
      cache: 'no-store', signal: controller.signal
    });
    const result = await parseResponse(response);
    if (!result.success || !Array.isArray(result.data)) throw new Error('Unable to read reactions');
    return result.data;
  } finally {
    clearTimeout(timer);
  }
}

// Public artwork can paint before the private, per-account state is known.
// A delayed read cannot reset a comment count, replace a different selection,
// or undo a like that finished while these cards were being refreshed.
async function readReactions(requestId, atStart = { ...state.likedResults }) {
  state.readingReactions = true;
  state.reactionsUnavailable = false;
  try {
    const results = await reactionStates(state.images);
    if (requestId !== listRequestId) return;
    for (const { id, viewer_liked, viewer_bookmarked, like_count } of results) {
      const patch = applyImageLikes({ id, viewer_liked, like_count }, atStart);
      if (!state.saving[id]) patch.viewer_bookmarked = viewer_bookmarked;
      patchImage(id, patch);
    }
  } catch {
    if (requestId === listRequestId) state.reactionsUnavailable = true;
  } finally {
    if (requestId === listRequestId) state.readingReactions = false;
  }
}
const reactionsDisabled = computed(() => state.readingReactions || state.reactionsUnavailable);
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
    const asset = result.data?.assets?.[0];
    if (asset && isAuthed.value) Object.assign(asset, (await reactionStates([asset]))[0]);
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

function toggleSaved(value) {
  if (!isAuthed.value) return go('/login?redirect=/gallery');
  if (activeTag.value) activeTag.value = state.search = '';
  state.savedOnly = value;
  loadImages(1);
}

function selectFilter(category) {
  if (activeTag.value) activeTag.value = state.search = '';
  state.category = category;
  loadImages(1);
}
function followTopic(tag) {
  closeViewer();
  selectTag(tag);
}
function selectTag(tag) {
  const showing = topicFilter.value?.$el;
  if (showing?.getBoundingClientRect?.().top < 0) showing.scrollIntoView({ block: 'center' });
  activeTag.value = tag;
  state.search = tag ? uiText(tag) : '';
  state.category = '';
  state.savedOnly = false;
  loadImages(1);
}
function browseSelection(direction) {
  if (!canBrowseSelection.value) return;
  const index = (selectedIndex.value + direction + shownImages.value.length) % shownImages.value.length;
  openPhoto(shownImages.value[index]);
}
useSwipe(frame, {
  threshold: 54,
  onSwipeEnd(event, direction) {
    if (!zoom.value && !event.target.closest?.('button') && ['left', 'right'].includes(direction)) {
      browseSelection(direction === 'left' ? 1 : -1);
    }
  }
});
function viewerKeydown(event) {
  if (zoom.value || event.isComposing || event.target.closest('textarea, input, [contenteditable], select')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    browseSelection(event.key === 'ArrowRight' ? 1 : -1);
  }
}
function closeViewer() { state.selected = null; commentMode.value = false; }
const viewer = useModalDialog(() => Boolean(state.selected));
const pinnedTitle = ref(false);
function updateViewerHeading() {
  // The dialog scrolls on phones. On wide screens the description and
  // discussion have their own scroller next to the fixed image.
  const top = viewer.value?.scrollTop || 0;
  pinnedTitle.value = top > 0
    ? top >= (frame.value?.offsetHeight || 0) - 56
    : (photoPanel.value?.scrollTop || 0) > 48;
}
watch(() => state.selected?.id, id => {
  pinnedTitle.value = false;
  if (!id) showThumbnails.value = true;
  preload.cancel();
  zoom.value = state.previewReady = false;
  const warm = state.selected?.thumbnail_large_url || state.selected?.thumbnail_url;
  state.underlay = preload.warmed(warm) ? warm : '';
  if (id) nextTick(() => {
    if (photoPanel.value && !commentMode.value) photoPanel.value.scrollTop = 0;
    if (viewer.value) viewer.value.scrollTop = 0;
    if (commentMode.value || anchor.value) interaction.value?.focusInput();
  });
  state.likeError = '';
  state.imageSize = '';
  state.previewFailed = false;
});

watch(() => props.user?.id, () => { session.value = getSession(); });
watch(currentUserId, () => {
  drafts.clear();
  pendingWork.value = null;
  state.saving = {};
  state.savedOnly = false;
  state.likedResults = {};
  state.liking = {};
  state.images = state.images.map(item => ({ ...item, viewer_liked: false, viewer_bookmarked: false }));
  if (state.selected) state.selected = { ...state.selected, viewer_liked: false, viewer_bookmarked: false };
  if (galleryActive) { loadImages(state.page); openLinkedImage(); }
});

let galleryLoadedAt = 0;
let galleryActive = true;
let galleryWasDeactivated = false;
async function loadImages(page = 1, { background = false, search = state.search.trim() } = {}) {
  const requestId = ++listRequestId;
  state.readingReactions = state.reactionsUnavailable = false;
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
    if (activeTag.value) {
      params.set('tag', activeTag.value);
      params.set('search', activeTag.value);
    }
    if (props.spotlight) params.set('limit', String(props.spotlightLimit || (state.category ? 4 : 3)));
    if (isManageMode.value) {
      params.set('scope', canManageAllImages.value ? 'all' : 'mine');
      params.set('listing', state.listing);
    }
    else if (state.savedOnly) params.set('scope', 'saved');
    const personal = isManageMode.value || state.savedOnly;
    const fromHub = props.spotlight && page === 1 && !state.category && !search && Array.isArray(props.highlights);
    let result;
    if (fromHub) result = { success: true, data: { assets: highlightCards() } };
    else if (personal) {
      const response = await fetch(apiUrl(noStoreUrl(`/api/assets/gallery?${params}`)), {
        credentials: 'include', headers: authHeaders(),
        cache: 'no-store'
      });
      result = await parseResponse(response);
    } else {
      result = await readGalleryListing(`/api/assets/gallery?${params}`, isAuthed.value);
    }
    if (!result.success) throw new Error(result.message || '图库读取失败');
    const images = result.data?.assets || [];
    if (requestId !== listRequestId) return;
    state.loadError = '';
    state.images = images.map(asset => applyImageLikes(asset, atStart));
    hydrateUserLevels(state.images.map((asset) => asset.owner_id)).catch(() => {});
    state.page = result.data?.pagination?.page || 1;
    state.totalPages = result.data?.pagination?.totalPages || 1;
    state.total = result.data?.pagination?.total || state.images.length;
    galleryLoadedAt = Date.now();
    if (images.length && !personal && isAuthed.value && (englishSite || fromHub)) readReactions(requestId, atStart);
  } catch (error) {
    if (requestId !== listRequestId) return;
    if (background) return;
    state.images = [];
    state.loadError = error.message || '图库读取失败';
  } finally {
    if (requestId === listRequestId) state.loading = false;
  }
}

function uploadFile(file) {
  if (!file || state.uploading) return;
  if (!isAuthed.value) {
    showMessage('请先登录，然后从「图库管理」入口上传图片。', 'error');
    return;
  }
  if (!file.type.startsWith('image/')) {
    showMessage('图库只支持上传图片文件', 'error');
    return;
  }
  if (pendingWork.value) return;
  imageUpload.clear();
  workError.value = '';
  dismissUpload();
  pendingWork.value = { file };
}

function editWork(asset) {
  if (!isManageMode.value || !canDeleteImage(asset) || pendingWork.value || state.uploading) return;
  if (state.selected) closeViewer();
  workError.value = '';
  pendingWork.value = { asset };
}

async function saveWork(artwork) {
  if (state.uploading || !pendingWork.value) return;
  const work = pendingWork.value;
  const { file, asset } = work;
  state.uploading = true;
  workError.value = '';
  if (asset) {
    try {
      const result = await parseResponse(await authFetch(`/api/assets/gallery/${encodeURIComponent(asset.id)}/details`, {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(artwork)
      }));
      if (!result.success) throw new Error(result.message || uiText('作品资料更新失败'));
      galleryChanged();
      if (pendingWork.value !== work) return;
      const metadata = { ...asset.metadata, ...artwork };
      if (Object.hasOwn(artwork, 'category')) {
        const automatic = !artwork.category || artwork.category === 'auto';
        metadata.categorySource = automatic ? 'auto' : 'manual';
        if (automatic) metadata.category = '';
      }
      patchImage(asset.id, { metadata });
      metadataRevision.value++;
      pendingWork.value = null;
      showMessage(uiText('作品资料已保存'));
      if (hasFilters.value) await loadImages(state.page, { search: state.appliedSearch });
    } catch (error) {
      workError.value = error.message;
    } finally { state.uploading = false; }
    return;
  }
  try {
    const result = await uploadArtwork(file, artwork, imageUpload, () => pendingWork.value === work);
    if (pendingWork.value !== work) return;
    pendingWork.value = null;
    if (result.growth) applyGrowthResult(result.growth);
    imageUpload.complete('图片已加入图库');
    showMessage('图片已加入图库');
    activeTag.value = state.search = '';
    state.category = '';
    state.sort = 'latest';
    state.listing = 'all';
    state.savedOnly = false;
    await loadImages(1);
    if (result.data?.id) followPublication(result.data.id);
  } catch (error) {
    if (pendingWork.value === work) imageUpload.fail(error);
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

async function toggleListing(asset) {
  const user = currentUserId.value;
  if (!isManageMode.value || !canDeleteImage(asset) || state.changes.has(asset.id)) return;
  const listing = isHidden(asset) ? 'listed' : 'hidden';
  state.changes.add(asset.id);
  try {
    const response = await authFetch(`/api/assets/gallery/${encodeURIComponent(asset.id)}/listing`, {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ listing })
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || uiText('展示状态更新失败'));
    if (user !== currentUserId.value) return;
    galleryChanged();
    patchImage(asset.id, { metadata: { ...asset.metadata, galleryListing: listing } });
    showMessage(listing === 'hidden' ? uiText('已从画廊隐藏，原图链接仍可访问。') : uiText('已恢复公开展示'));
    if (state.listing !== 'all') {
      if (state.selected?.id === asset.id) closeViewer();
      await loadImages(state.images.length === 1 ? Math.max(1, state.page - 1) : state.page, { search: state.appliedSearch });
    }
  } catch (error) {
    if (user === currentUserId.value) {
      state.likeError = error.message;
      showMessage(error.message, 'error');
    }
  } finally { state.changes.delete(asset.id); }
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
    galleryChanged();
    if (state.selected?.id === asset.id) state.selected = null;
    showMessage('图片已删除');
    await loadImages(state.page);
  } catch (error) {
    showMessage(error.message || '图片删除失败', 'error');
  }
}

function resetSearch(all = true) {
  activeTag.value = '';
  state.search = '';
  if (props.spotlight) return emit('reset');
  if (all) { state.category = ''; state.savedOnly = false; state.listing = 'all'; }
  searchInput.value?.focus({ preventScroll: true });
  loadImages(1);
}

function go(path) {
  emit('go', path);
}

onMounted(async () => {
  session.value = getSession();
  // Fetch a deep-linked photo independently of the shelf. Its full-resolution
  // request has the bandwidth to itself until the viewer is dismissed.
  loadImages();
  await openLinkedImage();
  if (!state.selected) showThumbnails.value = true;
});
onActivated(() => {
  galleryActive = true;
  session.value = getSession();
  if (!props.spotlight && revision !== galleryRevision.value) {
    revision = galleryRevision.value;
    loadImages(state.requestedPage, { search: state.appliedSearch });
  } else if (!state.loading && Date.now() - galleryLoadedAt > 30000) loadImages(state.requestedPage, { background: true, search: state.appliedSearch });
  if (galleryWasDeactivated) openLinkedImage();
});
onDeactivated(() => {
  galleryActive = false;
  galleryWasDeactivated = true;
  pendingWork.value = null;
  ++linkedRequestId;
  ++randomRequestId;
  state.randomLoading = false;
  closeViewer();
});

onUnmounted(() => {
  ++listRequestId;
  ++randomRequestId;
  ++linkedRequestId;
});
watch(() => props.highlights, () => {
  if (props.spotlight && !state.category && galleryActive) loadImages(1, { background: true });
});
watch(() => props.selection, value => { if (props.spotlight) selectFilter(value); });
useContentTranslationRefresh(() => { if (!isManageMode.value) loadImages(state.page); });
</script>

<template>
  <component :is="spotlight ? 'div' : 'main'" data-ui-layout="content"
    :class="[spotlight ? 'hub-spotlight' : 'page edition-page gallery-page', { 'gallery-page-manage': isManageMode }]" :aria-busy="state.loading || state.uploading || state.readingReactions">
    <section v-if="isManageMode && !isAuthed" class="panel gallery-empty ui-empty ui-panel">
      <TsSectionHeading :title="uiText('画廊管理')" prefix="Gallery" section="Desk" />
      <p>{{ t('登录后上传图片、管理自己的图库，或复制图片 Markdown。公开图库无需登录即可浏览。', 'Sign in to upload images, manage your gallery and copy image Markdown. The public gallery is open to everyone.') }}</p>
      <div class="gallery-empty-actions ui-actions">
        <TsButton variant="primary" class="primary-btn" type="button" @click="go('/login?redirect=/gallery/manage')">{{ t('去登录', 'Sign in') }}</TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="go('/gallery')">{{ t('查看公开图库', 'Browse gallery') }}</TsButton>
      </div>
    </section>
    <div v-else class="gallery-main">
      <div v-if="!spotlight" class="gallery-heading">
        <header class="section-heading">
          <TsSectionHeading v-if="isManageMode" :title="uiText('画廊管理')" prefix="Gallery" section="Desk" />
          <TsSectionHeading v-else :title="uiText('月读画廊')" section="Gallery" />
          <div class="heading-tools">
            <TsButtonLink v-if="!isManageMode" variant="ghost" to="/gallery/manage">
              <TsIcon name="folderOpen" :size="17" />{{ uiText('管理') }}
            </TsButtonLink>
            <TsButton variant="primary" class="gallery-publish" :loading="state.uploading" @click="beginUpload">
              <TsIcon name="upload" :size="17" />{{ isManageMode ? uiText('添加画作') : uiText('上传图片') }}
            </TsButton>
            <TsButton v-if="!isManageMode" class="gallery-slides" :aria-label="uiText('幻灯大图')" :disabled="state.loading || !shownImages.length" @click="openPhoto(shownImages[0])">
              <TsIcon name="maximize" :size="16" /><span>{{ uiText('幻灯大图') }}</span>
            </TsButton>
          </div>
        </header>
        <input ref="fileInput" class="gallery-file-input" type="file" :disabled="state.uploading" :aria-label="t('选择图库图片', 'Choose gallery image')">
      </div>
      <UploadPrompt v-if="askingUpload && !pendingWork" open :title="uiText('上传图片')" :close-label="uiText('关闭')" @close="dismissUpload">
        <p>{{ uiText('选择图片后，可填写标题和说明，再发布到公开画廊。') }}</p>
        <TsButton variant="primary" @click="beginUpload"><TsIcon name="upload" :size="17" />{{ uiText('选择图片') }}</TsButton>
      </UploadPrompt>
      <ArtworkForm v-if="pendingWork" v-bind="pendingWork" :busy="state.uploading" :progress="imageUpload.state" :error="workError"
        @save="saveWork" @close="pendingWork = null; imageUpload.clear()" @dismiss="imageUpload.clear" />
      <UploadProgress v-else :state="imageUpload.state" @dismiss="imageUpload.clear" />
      <div v-if="state.message" class="gallery-notice ui-inline-message" :class="{ error: state.messageType === 'error' }" role="status">
        <span>{{ state.message }}</span>
        <TsButton variant="icon" class="gallery-icon-button" type="button" :aria-label="t('关闭提示', 'Dismiss message')" @click="state.message = ''">
          <TsIcon name="x" :size="16" />
        </TsButton>
      </div>
      <section v-if="!spotlight" class="gallery-discovery" :aria-label="uiText('图库筛选')">
        <ToggleGroupRoot v-if="isManageMode" class="gallery-filter-group edition-segment" type="single"
          :aria-label="uiText('展示状态')" :model-value="state.listing" @update:model-value="selectListing">
          <ToggleGroupItem v-for="[key,label] in listingTabs" :key="key" data-ui="choice" :value="key">{{ label }}</ToggleGroupItem>
        </ToggleGroupRoot>
        <ToggleGroupRoot v-else type="single" class="gallery-filter-group edition-segment" :aria-label="uiText('按名称与描述筛选')"
          :model-value="state.category" @update:model-value="category => { if (category !== undefined) selectFilter(category) }">
          <ToggleGroupItem v-for="filter in filters" :key="filter.value" class="gallery-filter-button" data-ui="choice" :value="filter.value">
            {{ filter.label }}
          </ToggleGroupItem>
        </ToggleGroupRoot>
        <div class="discovery-tools">
          <form autocomplete="off" class="gallery-search-field edition-search" :class="{ filled: state.search || state.appliedSearch }" role="search" @submit.prevent="loadImages(1)">
            <TsIcon name="search" :size="16" />
            <input ref="searchInput" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
              data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="gallery-page-state-search-query"
              v-model="state.search" @input="activeTag = ''" type="search" maxlength="80" :aria-label="uiText('搜索图库')" :placeholder="uiText('搜索图库')">
            <TsIconButton v-if="state.search || state.appliedSearch" size="sm" :label="uiText('清空搜索')" icon="x" @click="resetSearch(false)" />
            <TsIconButton type="submit" size="sm" :label="uiText('搜索')" icon="arrowRight" />
          </form>
          <details v-menu-details class="gallery-more-tags" @toggle="$event.currentTarget.open && tagMenu?.scrollIntoView({ block: 'nearest' })">
            <summary class="edition-sort">
              <TsIcon name="listFilter" :size="15" />
              <span>{{ state.sort === 'oldest' ? uiText('最早上传') : uiText('默认排序') }}</span>
            </summary>
            <div ref="tagMenu" class="gallery-tag-options">
              <div class="gallery-view-options">
                <label class="gallery-sort-control edition-sort">
                  {{ state.sort === 'oldest' ? uiText('最早上传') : uiText('最新上传') }}
                  <TsIcon name="chevronDown" :size="14" />
                  <select v-model="state.sort" :aria-label="uiText('图片排序')" @change="loadImages(1)">
                    <option value="latest">{{ uiText('最新上传') }}</option>
                    <option value="oldest">{{ uiText('最早上传') }}</option>
                  </select>
                </label>
                <ToggleGroupRoot type="single" class="gallery-column-toggle edition-segment" :model-value="state.columns"
                  @update:model-value="value => { if (value) state.columns = value }" :aria-label="uiText('图库视图')">
                  <ToggleGroupItem :value="3" data-ui="choice" :aria-label="uiText('宽松三列视图')">3</ToggleGroupItem>
                  <ToggleGroupItem :value="4" data-ui="choice" :aria-label="uiText('紧凑四列视图')">4</ToggleGroupItem>
                </ToggleGroupRoot>
              </div>
              <p>{{ uiText('按图片名称、标签与描述查找') }}</p>
              <div class="gallery-tag-list">
                <TsToggle v-for="filter in isManageMode ? [...filters.slice(1), ...legacyFilters] : legacyFilters" :key="filter.value" size="sm" variant="choice"
                  :pressed="state.category === filter.value" @update:pressed="selectFilter($event ? filter.value : '')">{{ filter.label }}</TsToggle>
              </div>
              <div v-if="!isManageMode" class="gallery-tag-list">
                <TsToggle size="sm" variant="ghost" :pressed="state.savedOnly" @update:pressed="toggleSaved">
                  <TsIcon name="bookmark" :size="16" />{{ uiText('我的收藏') }}
                </TsToggle>
                <TsButton size="sm" variant="ghost" class="gallery-random-button" :loading="state.randomLoading" @click="browseRandom">
                  <TsIcon name="compass" :size="16" />{{ uiText('随机看看') }}
                </TsButton>
              </div>
            </div>
          </details>
          <TsButtonLink v-if="isManageMode" variant="ghost" to="/gallery" class="gallery-back">
            <TsIcon name="arrowLeft" :size="16" />{{ uiText('返回画廊') }}
          </TsButtonLink>
        </div>
        <div v-if="state.appliedSearch || state.savedOnly || legacyFilters.some(f => f.value === state.category)" class="gallery-extra-filter">
          <TsButton variant="choice" size="sm" @click="resetSearch()">
            {{ [state.appliedSearch, state.savedOnly && uiText('我的收藏'), legacyFilters.find(f => f.value === state.category)?.label].filter(Boolean).join(' · ') }}
            <TsIcon name="x" :size="14" />
          </TsButton>
        </div>
      </section>
      <TopicFilter v-if="!spotlight && !isManageMode" ref="topicFilter" collection="gallery" :active="activeTag" @select="selectTag" />
      <div v-if="isManageMode" ref="dropTarget" class="gallery-dropzone" :class="{ 'is-drag-active': isOverDropZone && !state.uploading }">
        <TsIcon name="image" :size="18" />
        <span>{{ canManageAllImages ? uiText('正在管理全部画作。') : '' }}{{ uiText('拖入图片即可公开展示。隐藏后，文章和原图链接仍可访问。') }}</span>
      </div>
      <TsButton v-if="state.reactionsUnavailable" variant="quiet" @click="readReactions(listRequestId)">
        <TsIcon name="refresh" :size="16" />{{ uiText('重新同步点赞与收藏') }}
      </TsButton>
      <slot v-if="!state.loading && state.loadError" name="unavailable" />
      <LoadingSkeleton v-if="state.loading" variant="gallery" class="gallery-grid artwork-grid" :class="{ 'gallery-grid-spacious': !spotlight && state.columns === 3 }" :count="spotlight ? spotlightLimit || 4 : 12" :label="t('正在读取图库…', 'Loading gallery…')" />
      <div v-else-if="state.loadError" class="panel gallery-empty ui-empty" role="alert">
        <TsIcon name="image" :size="30" />
        <h2>{{ t('图片暂时没能加载', 'Unable to load images') }}</h2>
        <p>{{ state.loadError }}</p>
        <TsButton @click="loadImages(state.requestedPage, { search: state.appliedSearch })"><TsIcon name="refresh" :size="16" />{{ t('重新加载', 'Try again') }}</TsButton>
      </div>
      <slot v-else-if="spotlight && !shownImages.length && !state.category" name="fallback" />
      <div v-else-if="!shownImages.length" class="panel gallery-empty ui-empty" role="status">
        <TsIcon :name="hasFilters ? 'search' : 'image'" :size="30" />
        <h2>{{ hasFilters ? t('没有找到匹配的图片', 'No matching images') : isManageMode ? uiText('这里还没有画作') : t('还没有图片', 'No images yet') }}</h2>
        <p>{{ hasFilters ? t('筛选会匹配图片的名称、标签和描述。试试其他关键词，或查看全部图片。', 'Filters match image names, tags and descriptions. Try another keyword, or browse all images.') : isManageMode ? uiText('挑选一张图片，写下标题与说明。') : t('从「上传图片」开始，分享喜欢的画面。', 'Upload an image to share a favourite moment.') }}</p>
        <TsButton v-if="hasFilters || state.page > 1" @click="resetSearch()">{{ t('查看全部图片', 'Show all images') }}</TsButton>
        <TsButton v-else :loading="state.uploading" @click="beginUpload">
          <TsIcon name="upload" :size="17" />{{ t('上传图片', 'Upload image') }}
        </TsButton>
      </div>
      <div v-else class="gallery-grid artwork-grid" :class="{ 'gallery-grid-spacious': !spotlight && state.columns === 3 }">
        <slot name="story" />
        <template v-for="(asset, index) in shownImages" :key="asset.id">
          <article class="gallery-card artwork-card">
            <div class="gallery-thumb artwork-frame">
              <TsArtwork :source="asset" :alt="imageTitle(asset)" :sizes="spotlight ? '(max-width: 920px) 46vw, (max-width: 1440px) 23vw, 315px' : density" :paused="!showThumbnails" :priority="spotlight ? !!spotlightLimit && index === 0 : index < 2" />
              <TsIcon class="gallery-placeholder" name="image" :size="28" />
              <TsButton data-ui-part="media" class="gallery-open artwork-hit"
                :aria-label="uiText('查看大图：{0}', [imageTitle(asset)])" @click="openPhoto(asset)" />
              <span v-if="isHidden(asset)" class="gallery-hidden-label"><TsIcon name="eyeOff" :size="15" />{{ uiText('已隐藏') }}</span>
              <TsToggle v-else data-ui-part="media" class="gallery-save frame-action" :disabled="reactionsDisabled || !!state.saving[asset.id]"
                :pressed="!!asset.viewer_bookmarked" :aria-label="asset.viewer_bookmarked ? uiText('取消收藏') : uiText('收藏图片')"
                @update:pressed="bookmark(asset)"><TsIcon name="bookmark" :size="17" /></TsToggle>
            </div>
            <div class="gallery-card-body artwork-details">
              <h3 class="gallery-card-title artwork-title" :title="imageTitle(asset)">{{ imageTitle(asset) }}</h3>
              <div class="gallery-card-meta artwork-credits">
                <span class="edition-topic" :data-hue="imageCategory(asset).color">{{ imageCategory(asset).text }}</span>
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
                <time :datetime="imageDate(asset)">{{ imageDate(asset) }}</time>
                <LikeButton v-if="!isHidden(asset)" class="gallery-like-button photo-reaction" data-ui-part="media" :class="{ 'is-liked': asset.viewer_liked }"
                  :icon-size="16" :aria-label="uiText('点赞：{0}', [imageTitle(asset)])" :pressed="!!asset.viewer_liked"
                  :disabled="reactionsDisabled || !!state.liking[asset.id]" :toggle="() => likeImage(asset)">
                  <span class="ts-visually-hidden">{{ asset.viewer_liked ? uiText('已赞') : uiText('点赞') }}</span>
                  <span class="gallery-like-count">{{ asset.like_count || 0 }}</span>
                </LikeButton>
                <TsButton v-if="!isHidden(asset)" data-ui-part="media" class="photo-count photo-reaction" :aria-label="uiText('图片评论 {0} 条', [asset.comment_count || 0])" @click="openPhoto(asset, true)">
                  <TsIcon name="message" :size="15" />{{ asset.comment_count || 0 }}
                </TsButton>
              </div>
              <div v-if="!spotlight && !isManageMode && asset.ai_tags?.length" class="card-topics">
                <TsButton v-for="tag in asset.ai_tags.slice(0,3)" :key="tag" size="sm" variant="quiet" @click="selectTag(tag)">#{{ uiText(tag) }}</TsButton>
              </div>
              <div v-if="isManageMode" class="gallery-card-actions">
                <TsButton v-if="canDeleteImage(asset)" variant="ghost" size="sm" :disabled="state.changes.has(asset.id)" @click="editWork(asset)">
                  <TsIcon name="penLine" :size="15" />{{ uiText('编辑') }}
                </TsButton>
                <TsButton v-if="canDeleteImage(asset)" variant="ghost" size="sm" :loading="state.changes.has(asset.id)"
                  class="gallery-listing" @click="toggleListing(asset)">
                  <TsIcon :name="isHidden(asset) ? 'eye' : 'eyeOff'" :size="16" />
                  {{ isHidden(asset) ? uiText('恢复展示') : uiText('隐藏') }}
                </TsButton>
                <TsButton variant="ghost" size="sm" @click="copyMarkdown(asset)">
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
          <slot name="after-artwork" :index="index" :total="shownImages.length" />
        </template>
      </div>
      <footer v-if="!spotlight && !state.loadError && shownImages.length" class="gallery-results-footer">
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
        <dialog ref="viewer" class="gallery-viewer" :aria-label="imageTitle(state.selected)" @cancel.prevent="closeViewer" @click="($event.target === viewer) && closeViewer()" @keydown="viewerKeydown" @scroll.passive="updateViewerHeading">
          <div class="gallery-viewer-bar" :class="{ pinned: pinnedTitle }">
            <span v-if="pinnedTitle" aria-hidden="true">{{ imageTitle(state.selected) }}</span>
            <TsIconButton data-ui-part="media" data-modal-close class="frame-action gallery-viewer-close"
              :label="uiText('关闭图片预览')" icon="x" @click="closeViewer" />
          </div>
          <div class="gallery-viewer-stage" ref="frame">
            <div class="gallery-viewer-image" :class="{ zoomed: zoom }"
              :style="!state.previewReady && !state.previewFailed && state.underlay ? { backgroundImage: 'url(' + JSON.stringify(state.underlay) + ')' } : null">
              <div v-if="state.previewFailed" class="gallery-preview-error" role="alert">
                <p>{{ uiText('图片暂时没能加载') }}</p>
                <TsButton @click="state.previewFailed = false"><TsIcon name="refresh" :size="16" />{{ uiText('重新加载') }}</TsButton>
              </div>
              <template v-else>
                <div v-if="!state.previewReady && !state.underlay" class="preview-wait" role="status">
                  <TsIcon name="loader" :size="24" />{{ uiText('正在加载原图…') }}
                </div>
                <img :key="state.selected.id" :src="fullImage(state.selected)" :alt="imageName(state.selected)"
                  :class="{ ready: state.previewReady }" fetchpriority="high" decoding="async" data-image-bloom
                  @click="zoom = !zoom" @error="handleImageError($event, state.selected)" @load="rememberDimensions($event, state.selected)">
              </template>
            </div>
            <template v-if="canBrowseSelection">
              <TsIconButton data-ui-part="media" class="frame-action photo-back" icon="chevronLeft" :label="uiText('上一张图片')" @click="browseSelection(-1)" />
              <TsIconButton data-ui-part="media" class="frame-action photo-next" icon="chevronRight" :label="uiText('下一张图片')" @click="browseSelection(1)" />
              <span class="gallery-position" aria-live="polite">{{ String(selectedIndex + 1).padStart(2,'0') }} / {{ shownImages.length }}</span>
            </template>
            <TsIconButton v-if="state.previewReady" data-ui-part="media" class="frame-action photo-zoom"
              :icon="zoom ? 'zoomOut' : 'zoomIn'" :label="zoom ? uiText('适应窗口') : uiText('放大图片')" @click="zoom = !zoom" />
          </div>
          <div class="gallery-viewer-footer" ref="photoPanel" @scroll.passive="updateViewerHeading">
            <TsButton v-if="state.reactionsUnavailable" variant="quiet" @click="readReactions(listRequestId)">
              <TsIcon name="refresh" :size="16" />{{ uiText('重新同步点赞与收藏') }}
            </TsButton>
            <p v-if="state.likeError" class="gallery-like-error" role="alert">{{ state.likeError }}</p>
            <div class="gallery-viewer-info">
              <span class="picture-number">{{ imageCategory(state.selected).text }} <template v-if="selectedIndex >= 0">/ {{ String(selectedIndex + 1).padStart(2,'0') }}</template></span>
              <h2>{{ imageTitle(state.selected) }}</h2>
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
              <ContentAnalysisLine v-if="!isHidden(state.selected)" :key="metadataRevision" kind="gallery" :id="state.selected.id" @classified="applyClassification" @topic="followTopic" />
              <p v-if="state.selected.metadata?.description" class="gallery-caption">{{ state.selected.metadata.description }}</p>
              <div v-if="imageTags(state.selected).length" class="gallery-viewer-tags">
                <span v-for="tag in imageTags(state.selected)" :key="tag">{{ tag }}</span>
              </div>
            </div>
            <div class="gallery-viewer-actions">
              <LikeButton v-if="!isHidden(state.selected)" :key="state.selected.id" data-ui-part="media" :icon-size="16" class="gallery-like-button photo-reaction"
                :class="{ 'is-liked': state.selected.viewer_liked }" :aria-label="uiText('点赞：{0}', [imageTitle(state.selected)])"
                :pressed="!!state.selected.viewer_liked" :disabled="reactionsDisabled || !!state.liking[state.selected.id]" :toggle="() => likeImage(state.selected)">
                <span class="ts-visually-hidden">{{ state.selected.viewer_liked ? uiText('已赞') : uiText('点赞') }}</span>
                <span class="gallery-like-count">{{ state.selected.like_count || 0 }}</span>
              </LikeButton>
              <TsToggle v-if="!isHidden(state.selected)" variant="icon" :pressed="!!state.selected.viewer_bookmarked" :disabled="reactionsDisabled || !!state.saving[state.selected.id]"
                :aria-label="state.selected.viewer_bookmarked ? uiText('取消收藏') : uiText('收藏图片')" @update:pressed="bookmark(state.selected)"><TsIcon name="bookmark" :size="17" /></TsToggle>
              <TsButtonLink variant="icon" :href="reliableImageUrl(state.selected)" target="_blank" rel="noopener noreferrer" :aria-label="uiText('打开原图')" :title="uiText('打开原图')">
                <TsIcon name="external" :size="16" />
              </TsButtonLink>
              <TsButtonLink variant="icon" :href="reliableImageUrl(state.selected)" :download="imageName(state.selected)"
                target="_blank" rel="noopener noreferrer" :title="uiText('下载')" :aria-label="uiText('下载')">
                <TsIcon name="download" :size="16" />
              </TsButtonLink>
              <TsButton v-if="!isHidden(state.selected)" variant="ghost" size="sm" @click="interaction?.focusInput()">{{ uiText('{0} 条评论', [state.selected.comment_count || 0]) }}</TsButton>
            </div>
            <div v-if="isManageMode" class="gallery-card-actions">
              <TsButton v-if="canDeleteImage(state.selected)" variant="ghost" size="sm" :disabled="state.changes.has(state.selected.id)" @click="editWork(state.selected)">
                <TsIcon name="penLine" :size="15" />{{ uiText('编辑') }}
              </TsButton>
              <TsButton v-if="canDeleteImage(state.selected)" variant="ghost" size="sm" :loading="state.changes.has(state.selected.id)"
                class="gallery-listing" @click="toggleListing(state.selected)">
                <TsIcon :name="isHidden(state.selected) ? 'eye' : 'eyeOff'" :size="16" />
                {{ isHidden(state.selected) ? uiText('恢复展示') : uiText('隐藏') }}
              </TsButton>
              <TsButton variant="ghost" size="sm" @click="copyMarkdown(state.selected)">
                <TsIcon name="copy" :size="16" /> Markdown
              </TsButton>
              <TsButton v-if="canDeleteImage(state.selected)" variant="danger" size="sm" @click="deleteImage(state.selected)">
                <TsIcon name="trash" :size="16" /> {{ uiText('删除图片') }}
              </TsButton>
            </div>
            <p v-if="isHidden(state.selected)" class="gallery-hidden-help">{{ uiText('已从画廊隐藏，原图链接仍可访问。') }}</p>
            <GalleryDiscussion v-else ref="interaction" :key="JSON.stringify([state.selected.id,currentUserId])" :user-id="currentUserId"
              :asset-id="state.selected.id" :draft="draftFor(state.selected.id)" :admin="canManageAllImages" :anchor="anchor"
              @count="patchImage(state.selected.id, { comment_count: $event })" @login="askLogin(state.selected)" @profile="closeViewer" />
          </div>
        </dialog>
      </FocusScope>
    </Teleport>
  </component>
</template>
