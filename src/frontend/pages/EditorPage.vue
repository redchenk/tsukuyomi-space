<script setup>
import { uiText } from '../i18n/runtime';
import { analysisAvailable, analysisItem } from '../composables/useContentAnalysis';
import { useArticleDraft } from '../composables/useArticleDraft';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import MobileSheet from '../components/MobileSheet.vue';
import TsIconButton from '../components/TsIconButton.vue';
import sampleImage from '../assets/writing/dusk.webp';
import sampleCover from '../assets/writing/dusk.webp?banner';
import sampleTile from '../assets/writing/dusk.webp?app-badge';
import { useUploadPicker } from '../composables/useUploadPicker';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import { useDebounceFn, useMediaQuery } from '@vueuse/core';
import {
  FocusScope, SplitterGroup, SplitterPanel, SplitterResizeHandle,
  ToggleGroupItem, ToggleGroupRoot, ToolbarRoot, ToolbarButton
} from 'reka-ui';
import { useModalDialog } from '../composables/useModalDialog';
import TsIcon from '../components/TsIcon.vue';
import UploadProgress from '../components/UploadProgress.vue';
import { useUploadProgress } from '../composables/useUploadProgress';

import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { apiUrl, authFetch, authHeaders, getSession, loadCurrentSession, noStoreUrl, parseResponse } from '../api/client';
import { uploadAttachment, ATTACHMENT_ACCEPT, hasUnlimitedAttachmentSize } from '../api/attachments';
import { uploadJson } from '../api/upload-json.mjs';
import { compressImage } from '../utils/image';
import { renderMarkdown, vMarkdownExtras } from '../utils/markdown';
import { handleMarkdownClick } from '../utils/markdownActions';
import { markdownTemplates, continueMarkdownList } from '../utils/markdownTemplates';
import { applyGrowthResult } from '../services/userGrowth';
import { useArticleCategories } from '../composables/useArticleCategories';

const props = defineProps({
  lang: { type: String, default: 'zh' },
  t: { type: Object, required: true }
});

const emit = defineEmits(['go', 'back']);
const assetUpload = useUploadProgress();
const coverPreparation = useUploadProgress();
const articleUpload = useUploadProgress();
const route = useRoute();
const editorCoverInput = ref(null);
const editorContentInput = ref(null);
const session = ref(getSession());
let editorRun = 0;
const categoryChanged = ref(false);
let preserveCategory = false;
const selectAsset = useUploadPicker('editorAssetUploadInput', ATTACHMENT_ACCEPT, uploadEditorAsset);
const unlimitedAttachmentSize = computed(() => hasUnlimitedAttachmentSize(session.value?.user?.role));
let assetUploadController = null;

const { categories, revision: categoryRevision, refresh: refreshCategories } = useArticleCategories();
const categoryLabelKeys = {
  '\u516c\u544a': 'editorCatAnnouncement', '\u4f20\u8bf4': 'editorCatLegend',
  '\u6280\u672f': 'editorCatTechnology', '\u4e8c\u521b': 'editorCatFanwork', '\u5176\u4ed6': 'editorCatOther'
};

const editor = reactive({
  coverImageBase64: null,
  coverImageAssetId: null,
  coverImageSize: 0,
  currentArticle: null,
  message: '',
  messageType: 'error',
  loadError: '',
  submitting: false,
  summarizing: false,
  summaryMessage: '',
  loading: true,
  assetPicker: {
    open: false,
    loading: false,
    uploading: false,
    mode: 'body',
    assets: [],
    search: '',
    message: '',
    loadError: ''
  },
  form: {
    title: '',
    category: '',
    readTime: '5 min',
    excerpt: '',
    content: ''
  }
});

const isAuthed = computed(() => Boolean(session.value));
const canModerateContent = computed(() => Boolean(session.value?.admin || ['admin', 'super_admin'].includes(session.value?.user?.role)));
const canPublishAnnouncement = computed(() => canModerateContent.value);
const availableCategories = computed(() => categories.value.filter((category) => canPublishAnnouncement.value || category.name !== '\u516c\u544a'));
const currentArticleId = computed(() => route.query.id || '');
const submitLabel = computed(() => {
  if (editor.submitting) return editor.currentArticle ? props.t.editorSaving : props.t.editorPublishing;
  return editor.currentArticle ? props.t.editorUpdate : props.t.editorSubmit;
});
const previewSource = ref('');
const stacked = useMediaQuery('(max-width: 760px)');
const editorView = ref(stacked.value ? 'write' : 'split');
const detailsOpen = ref(false);
const draft = useArticleDraft(editor);
const draftLabel = computed(() => ({
  session: uiText('仅此页面'), saving: uiText('正在保存'), saved: uiText('已存本机'),
  conflict: uiText('其他标签页已修改，请导出备份'), failed: uiText('本机存储受限，请导出备份')
})[draft.state.value] || uiText('本机草稿'));
const empty = computed(() => !editor.form.title && !editor.form.excerpt && !editor.form.content && !editor.coverImageBase64 && !editor.currentArticle);
const sample = computed(() => ({
  title: uiText('沿着湖畔，走到灯亮时'), excerpt: uiText('写给月读的一封短笺。'),
  content: uiText('## 日落以前\n\n约好在水边碰面的时候，八千代只说了一句，**见到第一盏水灯，就在那儿等我。**\n\n那一天天黑得很慢。起初，我以为远处的亮点是水面映出的晚霞。直到它晃了两下，露出方方的纸罩。\n\n> 你看，连天上的月亮也有了倒影。\n\n## 第一盏灯\n\n我蹲下来，指尖轻轻碰了一下水面。涟漪荡开，从这一盏，一直传到下一盏。')
}));
const importing = ref(false), sheet = ref(''), returnFocus = ref(null);
const published = ref(false);
const automatic = ref(false);
const minutes = computed(() => Math.max(1, Math.ceil(contentLength.value / 450)));
function openSheet(kind, event) {
  returnFocus.value = event?.currentTarget || document.activeElement;
  sheet.value = kind;
}
async function loadSample() {
  if (!empty.value || importing.value) return;
  const run = editorRun;
  importing.value = true;
  sheet.value = '';
  try {
    const response = await fetch(sampleImage);
    if (!response.ok) throw new Error();
    const cover = await compressImage(await response.blob(), { maxWidth: 1200, maxHeight: 630, quality: .82 });
    if (run !== editorRun || !empty.value) return;
    draft.replace({ ...sample.value, cover, asset: null, readTime: '1 min' });
    updatePreview();
    focusEditor();
  } catch {
    if (run === editorRun) showMessage('error', props.t.editorImageFailed);
  } finally { importing.value = false; }
}
function exportNote() {
  const { title, excerpt, content } = editor.form;
  const text = [title && '# ' + title, excerpt && '> ' + excerpt, content].filter(Boolean).join('\n\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type: 'text/markdown;charset=utf-8'}));
  link.download = (title.trim() || uiText('本机草稿')).replace(/[\\/:*?"<>|]/g,'-').slice(0,120) + '.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
function clearDraft() {
  draft.replace({ title: '', excerpt: '', content: '', cover: null, asset: null });
  sheet.value = '';
  editor.message = editor.summaryMessage = '';
  coverPreparation.clear();
  focusEditor();
}
function syncHistory(redo) {
  if (editor.submitting || published.value) return;
  draft.move(redo);
  updatePreview();
}
function draftShortcut(event) {
  if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 's') { event.preventDefault(); draft.save(); }
  if (key === 'z' || key === 'y') { event.preventDefault(); syncHistory(key === 'y' || event.shiftKey); }
}
function showDetails() {
  detailsOpen.value = !detailsOpen.value;
  if (editorView.value === 'preview') editorView.value = 'write';
}
function addFromHelp(snippet) {
  sheet.value = '';
  nextTick(() => insertSnippet(snippet));
}

async function focusEditor() {
  if (editorView.value === 'preview') editorView.value = stacked.value ? 'write' : 'split';
  await nextTick();
  editorContentInput.value?.focus();
}
const english = computed(() => props.lang === 'en');
const snippets = computed(() => markdownTemplates(english.value));
const copy = computed(() => english.value ? {
  write: 'Write', split: 'Split view', preview: 'Preview', insert: 'Insert a block…', help: 'Markdown guide',
  hint: 'Ctrl / ⌘ + B bold · I italic · K link · Shift + C code block. Lists continue with Enter.',
  empty: 'Your formatted article will appear here.', body: 'Article body', chars: 'characters',
  attachment: 'Upload / choose attachment',
  sync: 'Preview uses the same formatting as the published article.', examples: 'Insert example',
  assetHint: 'Choose files from your attachment library. Images, video and audio keep their original links.'
} : {
  write: '撰写', split: '分栏', preview: '预览', insert: '插入内容块…', help: 'Markdown 语法指南',
  hint: 'Ctrl / ⌘ + B 加粗 · I 斜体 · K 链接 · Shift + C 代码块；列表按 Enter 自动续写。',
  empty: '在左侧写下内容，这里会显示文章效果。', body: '文章正文', chars: '字符',
  attachment: '上传 / 选择附件',
  sync: '预览与发布后的文章使用同一套排版。', examples: '插入示例',
  assetHint: '可以上传或选择自己的附件；图片、视频和音频保留原始资源链接。'
});
const contentPreview = computed(() => renderMarkdown(empty.value ? sample.value.content : previewSource.value, { lang: props.lang }));
const contentLength = computed(() => Array.from(editor.form.content).length);
const toolbar = [
  { action: 'h2', icon: 'heading2', label: '二级标题' },
  { action: 'h3', icon: 'heading3', label: '三级标题' },
  { action: 'bold', icon: 'bold', label: '加粗', shortcut: 'B' },
  { action: 'italic', icon: 'italic', label: '斜体', shortcut: 'I' },
  { action: 'strike', icon: 'strikethrough', label: '删除线' },
  { action: 'mark', icon: 'highlighter', label: '高亮' },
  { action: 'spoiler', icon: 'eyeOff', label: '防剧透' },
  { action: 'quote', icon: 'quote', label: '引用' },
  { action: 'list', icon: 'list', label: '无序列表' },
  { action: 'ordered', icon: 'listOrdered', label: '有序列表' },
  { action: 'code', icon: 'code', label: '行内代码' },
  { action: 'link', icon: 'link', label: '链接', shortcut: 'K' },
  { action: 'hr', icon: 'minus', label: '分隔线' }
];
function updatePreview() { previewSource.value = serializeEditorContent(editor.form.content); }
const schedulePreview = useDebounceFn(updatePreview, 180);
watch(() => editor.form.content, () => { if (editorView.value !== 'write') schedulePreview(); });
watch(editorView, () => { schedulePreview.cancel(); updatePreview(); });
onBeforeUnmount(() => { ++editorRun; schedulePreview.cancel(); assetUploadController?.abort(); });

function maskEditorContentImages(content) {
  return String(content || '');
}

function serializeEditorContent(content) {
  return String(content || '');
}

function resetEditorForm(article = null) {
  editor.summaryMessage = '';
  editor.currentArticle = article;
  editor.coverImageBase64 = article?.cover_image || null;
  editor.coverImageAssetId = article?.cover_image_asset_id || null;
  editor.coverImageSize = 0;
  editor.form.title = article?.title || '';
  editor.form.category = article?.category || '';
  editor.form.readTime = article?.read_time || '5 min';
  editor.form.excerpt = article?.excerpt || '';
  editor.form.content = maskEditorContentImages(article?.content || '');
  if (editorCoverInput.value) editorCoverInput.value.value = '';
}

function showMessage(type, msg) {
  editor.message = msg;
  editor.messageType = type;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectedContentRange() {
  const input = editorContentInput.value;
  return {
    start: input?.selectionStart ?? editor.form.content.length,
    end: input?.selectionEnd ?? editor.form.content.length
  };
}

function replaceContentSelection(markdown, selectOffset = 0, selectLength = 0) {
  const { start, end } = selectedContentRange();
  const before = editor.form.content.slice(0, start);
  const after = editor.form.content.slice(end);
  const input = editorContentInput.value;
  input?.focus();
  input?.setSelectionRange(start, end);
  // Native insertion retains the browser's undo history for toolbar operations.
  let inserted = false;
  try { inserted = Boolean(input && document.execCommand('insertText', false, markdown)); } catch (_) { /* Use the controlled value below. */ }
  editor.form.content = inserted ? input.value : `${before}${markdown}${after}`;
  requestAnimationFrame(() => {
    const cursorStart = start + selectOffset;
    const cursorEnd = selectLength ? cursorStart + selectLength : start + markdown.length;
    editorContentInput.value?.focus();
    editorContentInput.value?.setSelectionRange(cursorStart, cursorEnd);
  });
}

function wrapContentSelection(before, after = before, placeholder = 'text') {
  const { start, end } = selectedContentRange();
  const selected = editor.form.content.slice(start, end) || placeholder;
  const markdown = `${before}${selected}${after}`;
  replaceContentSelection(markdown, before.length, selected.length);
}

function insertMarkdownBlock(prefix, placeholder = '内容') {
  const { start, end } = selectedContentRange();
  const selected = editor.form.content.slice(start, end) || placeholder;
  const needsLeadingBreak = start > 0 && !editor.form.content.slice(0, start).endsWith('\n') ? '\n' : '';
  const needsTrailingBreak = !editor.form.content.slice(end).startsWith('\n') ? '\n' : '';
  const markdown = `${needsLeadingBreak}${selected.split('\n').map((line) => `${prefix}${line}`).join('\n')}${needsTrailingBreak}`;
  replaceContentSelection(markdown, needsLeadingBreak.length + prefix.length, selected.length);
}

function insertMarkdownTemplate(type) {
  const actions = {
    h2: () => insertMarkdownBlock('## ', '小标题'),
    h3: () => insertMarkdownBlock('### ', '小标题'),
    bold: () => wrapContentSelection('**', '**', '加粗文字'),
    italic: () => wrapContentSelection('*', '*', '斜体文字'),
    quote: () => insertMarkdownBlock('> ', '引用内容'),
    list: () => insertMarkdownBlock('- ', '列表项'),
    ordered: () => insertMarkdownBlock('1. ', '列表项'),
    code: () => {
      const { start, end } = selectedContentRange();
      const selected = editor.form.content.slice(start, end);
      if (selected.includes('\n')) {
        replaceContentSelection(`\n\`\`\`\n${selected || 'code'}\n\`\`\`\n`, 5, selected.length || 4);
      } else {
        wrapContentSelection('`', '`', 'code');
      }
    },
    mark: () => wrapContentSelection('==', '==', english.value ? 'highlight' : '高亮文字'),
    spoiler: () => wrapContentSelection(':spoiler[', ']', english.value ? 'spoiler' : '隐藏的内容'),
    strike: () => wrapContentSelection('~~', '~~', english.value ? 'text' : '删除的文字'),
    link: () => wrapContentSelection('[', '](https://example.com)', english.value ? 'Link text' : '链接文字'),
    hr: () => replaceContentSelection('\n---\n')
  };
  if (editorView.value === 'preview') editorView.value = 'write';
  actions[type]?.();
}

function insertSnippet(snippet) {
  if (!snippet) return;
  if (editorView.value === 'preview') editorView.value = 'write';
  const { start, end } = selectedContentRange();
  const selected = editor.form.content.slice(start, end);
  let source = snippet.source;
  if (selected && snippet.id === 'codeblock') {
    const fence = '`'.repeat(Math.max(3, ...Array.from(selected.matchAll(/`+/g), match => match[0].length + 1)));
    source = fence + 'text\n' + selected + '\n' + fence;
  }
  if (selected && ['callout', 'details'].includes(snippet.id)) {
    const lines = source.split('\n'); source = lines[0] + '\n' + selected + '\n:::';
  }
  replaceContentSelection((start ? '\n\n' : '') + source + '\n\n');
}
function insertSelectedSnippet(event) {
  insertSnippet(snippets.value.find(item => item.id === event.target.value));
  event.target.value = '';
}
function handleContentKeydown(event) {
  if (event.isComposing) return;
  if (event.metaKey || event.ctrlKey) {
    const key = event.key.toLowerCase();
    if (event.altKey || !['b', 'i', 'k', 'c'].includes(key)) return;
    if (key === 'c' && !event.shiftKey) return;
    event.preventDefault();
    if (key === 'c') insertSnippet(snippets.value.find(item => item.id === 'codeblock'));
    else insertMarkdownTemplate({ b: 'bold', i: 'italic', k: 'link' }[key]);
  } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
    const { start, end } = selectedContentRange();
    const edit = continueMarkdownList(editor.form.content, start, end);
    if (!edit) return;
    event.preventDefault();
    editorContentInput.value.setSelectionRange(edit.start, edit.end);
    replaceContentSelection(edit.text);
  }
}

const sheetTitle = computed(() => ({
  tools: uiText('草稿与工具'), format: uiText('格式与示例'), clear: uiText('清空当前草稿？'),
  media: uiText('媒体卡片'), iframe: uiText('嵌入内容')
})[sheet.value]);
const embed = reactive({ url: '', title: '', description: '', height: 420 });
function chooseEmbed(type) {
  Object.assign(embed, { url: '', title: '', description: '', height: 420 });
  sheet.value = type;
}
function pasteEmbed(event) {
  if (sheet.value !== 'iframe') return;
  const raw = event.clipboardData?.getData('text/plain') || '';
  if (!/^\s*<iframe\b/i.test(raw)) return;
  const url = raw.match(/\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const target = url?.[1] || url?.[2] || url?.[3];
  if (!target?.startsWith('https://')) return;
  event.preventDefault();
  embed.url = target.replace(/&amp;/gi, '&');
}
function insertEmbed() {
  const isMedia = sheet.value === 'media';
  const title = (embed.title || sheetTitle.value).replace(/[\]\r\n]/g, ' ');
  const note = isMedia ? embed.description.replace(/["\r\n]/g, ' ') : String(embed.height);
  const link = embed.url.replace(/\)/g, '%29').replace(/\(/g, '%28').replace(/\s/g, '%20');
  sheet.value = '';
  if (editorView.value === 'preview') editorView.value = 'write';
  nextTick(() => replaceContentSelection(`\n::${isMedia ? 'media' : 'iframe'}[${title}](${link} "${note}")\n`));
}

async function handleEditorCoverUpload(event) {
  const file = event.target.files[0];
  if (!file || coverPreparation.state.active || editor.submitting) return;
  if (!file.type.startsWith('image/')) {
    showMessage('error', props.t.editorImageOnly);
    return;
  }

  coverPreparation.start(file, '正在处理封面图片…');
  try {
    editor.coverImageBase64 = await compressImage(file, { maxWidth: 1200, maxHeight: 630, quality: 0.72 });
    editor.coverImageAssetId = null;
    editor.coverImageSize = Math.round(editor.coverImageBase64.length * 3 / 4);
    coverPreparation.complete('封面已准备好，发布文章时上传');
    coverPreparation.state.progress = null;
  } catch (error) {
    coverPreparation.fail(error);
    showMessage('error', props.t.editorImageFailed);
  }
}

function assetDisplayName(asset) {
  return asset.metadata?.fileName || asset.metadata?.alt || asset.storage_key?.split('/').pop() || asset.id;
}

function assetUrl(asset) {
  return asset.access_url || asset.display_url || asset.url;
}

function assetMarkdownUrl(asset) {
  return asset.markdown_url || asset.display_url || asset.url;
}

const assetModal = useModalDialog(() => editor.assetPicker.open);

async function openAssetPicker(mode = 'body') {
  editor.assetPicker.open = true;
  editor.assetPicker.mode = mode;
  editor.assetPicker.message = '';
  await loadAssetPicker();
}

function closeAssetPicker() {
  assetUploadController?.abort();
  editor.assetPicker.open = false;
}

async function loadAssetPicker() {
  editor.assetPicker.loading = true;
  editor.assetPicker.loadError = '';
  try {
    const params = new URLSearchParams({
      type: editor.assetPicker.mode === 'cover' ? 'image' : 'all',
      limit: '60',
      search: editor.assetPicker.search.trim()
    });
    const response = await authFetch(noStoreUrl(`/api/assets?${params}`), {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || '附件读取失败');
    editor.assetPicker.assets = result.data?.assets || [];
  } catch (error) {
    editor.assetPicker.assets = [];
    editor.assetPicker.loadError = error.message || '附件读取失败';
  } finally {
    editor.assetPicker.loading = false;
  }
}

function useAsset(asset) {
  const url = assetMarkdownUrl(asset);
  if (editor.assetPicker.mode === 'cover') {
    editor.coverImageBase64 = url;
    editor.coverImageAssetId = asset.id;
    editor.coverImageSize = 0;
    closeAssetPicker();
    return;
  }
  const alt = assetDisplayName(asset).replace(/[\]\r\n]/g, ' ');
  const mimeType = String(asset.mime_type || '');
  if (mimeType.startsWith('image/')) {
    replaceContentSelection(`\n![${alt}](${url})\n`, 3, alt.length);
  } else if (mimeType.startsWith('video/')) {
    replaceContentSelection(`\n::media[${alt}](${url} "video")\n`);
  } else if (mimeType.startsWith('audio/')) {
    replaceContentSelection(`\n::media[${alt}](${url} "audio")\n`);
  } else {
    replaceContentSelection(`\n[${alt}](${url})\n`, 2, alt.length);
  }
  closeAssetPicker();
}

async function uploadEditorAsset(file) {
  if (!file) return;
  if (editor.assetPicker.mode === 'cover' && !file.type.startsWith('image/')) {
    editor.assetPicker.message = '封面只能选择图片';
    return;
  }
  if (editor.assetPicker.uploading) return;
  editor.assetPicker.uploading = true;
  assetUpload.start(file);
  editor.assetPicker.message = '';
  assetUploadController = new AbortController();
  try {
    const asset = await uploadAttachment(file, {
      ownerId: getSession()?.user?.id, signal: assetUploadController.signal,
      onProgress: assetUpload.update
    });
    assetUpload.complete();
    await loadAssetPicker();
    if (assetUploadController?.signal.aborted || !editor.assetPicker.open) return;
    useAsset(asset);
  } catch (error) { assetUpload.fail(error); if (error.name !== 'AbortError') editor.assetPicker.message = error.message || '附件上传失败'; }
  finally {
    assetUploadController = null;
    editor.assetPicker.uploading = false;
  }
}

function assetPreviewType(asset) {
  const mimeType = String(asset.mime_type || '');
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'file';
}

function removeEditorCover() {
  coverPreparation.clear();
  editor.coverImageBase64 = null;
  editor.coverImageAssetId = null;
  editor.coverImageSize = 0;
  if (editorCoverInput.value) editorCoverInput.value.value = '';
}

async function handleEditorSubmit() {
  if (published.value || editor.submitting || editor.summarizing || importing.value || coverPreparation.state.active) return;
  const title = editor.form.title.trim();
  const category = editor.form.category;
  const readTime = editor.form.readTime.trim();
  const excerpt = editor.form.excerpt.trim();
  const content = serializeEditorContent(editor.form.content).trim();

  if (!title || (!category && !automatic.value) || !readTime || !content) {
    if (!readTime) detailsOpen.value = true;
    editorView.value = 'write';
    showMessage('error', props.t.editorRequired);
    return;
  }

  const submitRun = editorRun;
  editor.submitting = true;
  articleUpload.start({ name: title, size: editor.coverImageBase64 ? coverPreparation.state.fileSize : 0 }, '正在准备文章…');
  try {
    const id = currentArticleId.value;
    const body = {
      title,
      ...(!categoryChanged.value && preserveCategory && category === (editor.currentArticle?.category || '其他') ? {} : { category }),
      read_time: readTime,
      excerpt,
      content,
      content_format: 'markdown',
      status: editor.currentArticle?.status || 'published',
      cover_image: editor.coverImageBase64,
      cover_image_asset_id: editor.coverImageAssetId || null
    };
    let url = '/api/articles';
    let method = 'POST';

    if (id) {
      if (session.value?.admin) {
        url = `/api/admin/articles/${id}`;
        method = 'PUT';
      } else if (canModerateContent.value) {
        url = `/api/moderation/articles/${id}/save`;
        method = 'POST';
      } else {
        url = `/api/user/articles/${id}`;
        method = 'PUT';
      }
    }

    const response = await uploadJson(apiUrl, url, body, { method, headers: authHeaders(), onProgress: articleUpload.update });
    const result = await parseResponse(response);
    if (!result.success) throw new Error(result.message || props.t.unknown);
    if (result.growth) applyGrowthResult(result.growth);
    if (submitRun !== editorRun) return;
    draft.close(true);
    published.value = true;
    articleUpload.complete(id ? props.t.editorSaved : props.t.editorPublished);
    showMessage('success', !category && automatic.value && body.status === 'published'
      ? uiText('已保存，AI 正在分类') : id ? props.t.editorSaved : props.t.editorPublished);
    const activeRun = editorRun;
    setTimeout(() => { if (activeRun === editorRun) emit('go', '/stage'); }, 1000);
  } catch (error) {
    if (submitRun !== editorRun) return;
    articleUpload.fail(error);
    showMessage('error', props.t.editorSubmitFailed + (error.message || props.t.editorNetworkFailed));
  } finally {
    if (submitRun === editorRun) editor.submitting = false;
  }
}

async function generateExcerpt() {
  if (editor.summarizing || editor.submitting) return;
  const content = serializeEditorContent(editor.form.content).trim();
  if (!content) {
    editor.summaryMessage = props.t.editorSummaryNeedsContent;
    return;
  }
  const previousExcerpt = editor.form.excerpt;
  const articleId = currentArticleId.value;
  editor.summarizing = true;
  editor.summaryMessage = '';
  try {
    const response = await authFetch(session.value?.admin ? '/api/admin/articles/summarize' : '/api/articles/summarize', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ content, content_format: 'markdown' })
    });
    const result = await parseResponse(response);
    if (articleId !== currentArticleId.value) return;
    if (!result.success) throw new Error(result.message || props.t.editorSummaryFailed);
    // A slow response must not replace newer typing or another article's form.
    if (content !== serializeEditorContent(editor.form.content).trim() || previousExcerpt !== editor.form.excerpt) {
      editor.summaryMessage = props.t.editorSummaryChanged;
      return;
    }
    editor.form.excerpt = result.data.excerpt;
    editor.summaryMessage = props.t.editorSummaryReady;
  } catch (error) {
    if (articleId === currentArticleId.value) editor.summaryMessage = error.message || props.t.editorSummaryFailed;
  } finally {
    editor.summarizing = false;
  }
}

async function initEditor() {
  draft.close();
  detailsOpen.value = published.value = editor.submitting = false;
  sheet.value = '';
  const run = ++editorRun;
  categoryChanged.value = false;
  preserveCategory = false;
  editor.loading = true;
  editor.loadError = '';
  editor.message = '';
  editor.messageType = 'error';
  // Direct bookmarks can arrive with only the HttpOnly session cookie.
  // Share the shell's in-flight identity request before offering sign-in.
  const identity = getSession() || await loadCurrentSession();
  if (run !== editorRun) return;
  session.value = identity;
  if (!session.value) {
    editor.loading = false;
    resetEditorForm();
    return;
  }

  const selection = currentArticleId.value
    ? analysisItem('article', currentArticleId.value, 1800).catch(() => null) : null;
  let analysis;
  try {
    const [, enabled, info] = await Promise.all([refreshCategories(), analysisAvailable(), selection]);
    if (run !== editorRun) return;
    automatic.value = Boolean(enabled || info?.automatic);
    // If the optional read fails, the server still knows the author's choice.
    // Omitting category preserves that choice, including automatic mode.
    preserveCategory = currentArticleId.value ? !info : enabled == null;
    analysis = info;
  }
  catch (error) {
    if (run !== editorRun) return;
    editor.loadError = props.t.editorLoadFailed + (error.message || props.t.editorNetworkFailed);
    editor.loading = false;
    return;
  }
  if (run !== editorRun) return;
  const id = currentArticleId.value;
  if (id) {
    try {
      const url = session.value.admin
        ? `/api/admin/articles/${id}`
        : (canModerateContent.value ? `/api/moderation/articles/${id}` : `/api/user/articles/${id}`);
      const response = await authFetch(noStoreUrl(url), {
        headers: authHeaders(),
        cache: 'no-store'
      });
      const result = await parseResponse(response);
      if (run !== editorRun) return;
      if (!result.success) throw new Error(result.message || props.t.unknown);
      const validCategories = categories.value.map((item) => item.name);
      resetEditorForm({
        ...result.data,
        category: automatic.value && analysis?.automatic ? ''
          : validCategories.includes(result.data.category) ? result.data.category : '\u5176\u4ed6'
      });
    } catch (error) {
      if (run !== editorRun) return;
      editor.loadError = props.t.editorLoadFailed + (error.message || props.t.editorNetworkFailed);
    }
  } else {
    resetEditorForm();
    if (!automatic.value && !canPublishAnnouncement.value) editor.form.category = '\u5176\u4ed6';
  }

  if (!editor.loadError) {
    draft.start(session.value.user, id, availableCategories.value);
    updatePreview();
  }
  editor.loading = false;
}

function go(path) {
  emit('go', path);
}

function cancelEdit() {
  draft.save();
  emit('back', '/stage');
}

onMounted(initEditor);
watch(categoryRevision, () => {
  if (editor.form.category && !categories.value.some((item) => item.name === editor.form.category)) {
    editor.form.category = '\u5176\u4ed6';
  }
});
watch(currentArticleId, initEditor);
</script>

<template>
  <main data-ui-layout="workspace" class="page editor-page writing-desk" :aria-busy="editor.loading || editor.submitting">
    <div class="editor-container">
      <header v-if="!editor.loading && (!isAuthed || editor.loadError)" class="editor-header">
        <TsSectionHeading :title="t.editorTitle" section="Editor" />
      </header>
      <LoadingSkeleton v-if="editor.loading" variant="editor" :count="1" :label="t.loading" />
      <div v-else-if="!isAuthed" class="panel editor-login-notice">
        <p>{{ t.editorNeedLogin }}</p>
        <TsButtonLink variant="primary" class="primary-btn" href="/login" @click.prevent="go('/login')">{{ t.editorLogin }}</TsButtonLink>
      </div>

      <div v-else-if="editor.loadError" class="editor-status error" role="alert">
        {{ editor.loadError }} <TsButton variant="secondary" @click="initEditor">{{ uiText('重试') }}</TsButton>
      </div>

      <form v-field-validation v-else class="editor-form" :aria-busy="editor.submitting" :data-view="editorView"
        @keydown="draftShortcut" @submit.prevent="handleEditorSubmit">
        <header class="desk-head">
          <div class="desk-heading">
            <TsIconButton icon="arrowLeft" :label="uiText('返回主舞台')" @click="cancelEdit" />
            <h1>{{ editor.currentArticle ? uiText('编辑文章') : t.editorTitle }}</h1>
            <span v-if="!published" class="draft-state" role="status"><TsIcon :name="draft.state.value === 'saved' ? 'check' : 'penLine'" :size="14" />{{ draftLabel }}</span>
          </div>
          <ToggleGroupRoot class="editor-view-switch edition-segment" type="single" :aria-label="copy.preview"
            :model-value="editorView" @update:model-value="value => { if (value) editorView = value }">
            <ToggleGroupItem data-ui="choice" v-for="view in stacked && editorView !== 'split' ? ['write', 'preview'] : ['write', 'split', 'preview']" :key="view" :value="view">{{ copy[view] }}</ToggleGroupItem>
          </ToggleGroupRoot>
          <div class="desk-actions">
            <TsIconButton icon="ellipsis" :label="uiText('草稿与工具')" @click="openSheet('tools',$event)" />
            <TsButton variant="primary" type="submit" class="primary-btn" :disabled="published || !editor.form.title.trim() || !editor.form.content.trim() || editor.submitting || editor.summarizing || importing || coverPreparation.state.active"
              :aria-label="submitLabel" :aria-busy="editor.submitting">
              <TsIcon name="send" :size="16" /><span>{{ stacked && !editor.submitting && !editor.currentArticle ? uiText('发布') : submitLabel }}</span>
            </TsButton>
          </div>
        </header>
        <div v-if="draft.state.value === 'failed' || draft.state.value === 'conflict'" role="alert" class="draft-warning">
          {{ draftLabel }} <TsButton variant="quiet" @click="exportNote">{{ uiText('导出草稿') }}</TsButton>
        </div>
        <div v-if="editor.message" class="form-message" :class="editor.messageType" role="status">{{ editor.message }}</div>
        <UploadProgress :state="articleUpload.state" @dismiss="articleUpload.clear" />
        <section class="editor-workbench" :inert="editor.submitting || published" :data-view="editorView" :aria-label="copy.body">
          <SplitterGroup class="editor-panes" :direction="stacked ? 'vertical' : 'horizontal'" :keyboard-resize-by="5">
            <SplitterPanel class="editor-source-pane" :min-size="30" :default-size="50">
              <div class="desk-sheet">
                <div class="editor-title-row">
                  <input id="editorTitle" v-model="editor.form.title" type="text" :aria-label="t.editorFieldTitle" :placeholder="uiText('文章标题')" required>
                  <div class="editor-meta-actions">
                    <label class="desk-category">
                      <select class="ui-field" :aria-label="t.editorFieldCategory" id="editorCategory" v-model="editor.form.category" :required="!automatic" @change="categoryChanged = true"
                        :title="automatic && !editor.form.category ? uiText('发布后根据标题和正文归类，可随时改选') : undefined">
                        <option value="">{{ automatic ? uiText('AI 自动分类') : t.editorCategorySelect }}</option>
                        <option v-for="category in availableCategories" :key="category.id" :value="category.name">
                          {{ t[categoryLabelKeys[category.name]] || category.name }}
                        </option>
                      </select>
                      <TsIcon name="chevronDown" :size="14" />
                    </label>
                    <TsButton variant="ghost" class="desk-add-cover" @click="detailsOpen = true; $nextTick(() => editorCoverInput?.click())">
                      <TsIcon name="image" :size="16" />{{ editor.coverImageBase64 ? uiText('更换封面') : uiText('添加封面') }}
                    </TsButton>
                    <TsButton variant="ghost" aria-controls="editor-details" :aria-expanded="detailsOpen" @click="showDetails">
                      <TsIcon name="list" :size="16" />{{ uiText('摘要与时长') }}
                      <TsIcon :name="detailsOpen ? 'chevronUp' : 'chevronDown'" :size="14" />
                    </TsButton>
                  </div>
                <div id="editor-details" class="editor-details" v-show="detailsOpen">
                  <div class="form-group ui-field-group">
                    <div class="editor-cover-heading">
                      <label for="editorCover">{{ t.editorFieldCover }}</label>
                      <TsButton class="editor-asset-library-btn" variant="quiet" type="button" :disabled="coverPreparation.state.active || editor.submitting" @click="openAssetPicker('cover')"><TsIcon name="image" :size="17" />从附件库选择封面</TsButton>
                    </div>
                    <UploadProgress :state="coverPreparation.state" @dismiss="coverPreparation.clear" />
                    <div class="editor-cover-upload" :class="{ 'has-image': editor.coverImageBase64 }">
                      <input
                        ref="editorCoverInput"
                        id="editorCover"
                        aria-describedby="editorCoverHint"
                        type="file"
                        accept="image/*"
                        :disabled="coverPreparation.state.active || editor.submitting"
                        @change="handleEditorCoverUpload"
                      >
                      <div>
                        <TsIcon v-if="!editor.coverImageBase64" name="upload" :size="24" />
                        <strong>{{ t.editorCoverPick }}</strong>
                        <div id="editorCoverHint" class="help-text">{{ t.editorCoverHint }}</div>
                      </div>
                      <img
                        v-if="editor.coverImageBase64"
                        class="editor-cover-preview show"
                        :src="editor.coverImageBase64"
                        alt=""
                        data-image-bloom
                      >
                      <TsButton variant="quiet"
                        v-if="editor.coverImageBase64"
                        type="button"
                        class="editor-cover-remove"
                        @click="removeEditorCover"
                      >
                        {{ t.editorRemove }}
                      </TsButton>
                    </div>
                  </div>

                  <div class="form-group ui-field-group">
                    <div class="editor-excerpt-heading">
                      <label for="editorExcerpt">{{ t.editorFieldExcerpt }}</label>
                      <TsButton variant="secondary" class="ghost-btn" type="button" :disabled="editor.summarizing || editor.submitting" :aria-busy="editor.summarizing" @click="generateExcerpt">
                        {{ editor.summarizing ? t.editorSummaryGenerating : t.editorSummaryGenerate }}
                      </TsButton>
                    </div>
                    <textarea class="ui-field"
                      id="editorExcerpt"
                      v-model="editor.form.excerpt"
                      maxlength="200"
                      aria-describedby="editorExcerptHint editorSummaryStatus"
                      :placeholder="t.editorExcerptPh"
                    ></textarea>
                    <div id="editorExcerptHint" class="help-text">{{ t.editorExcerptHint }}</div>
                    <div id="editorSummaryStatus" class="help-text" role="status" aria-live="polite">{{ editor.summaryMessage }}</div>
                  </div>
                  <div class="form-group ui-field-group">
                    <label for="editorReadTime">{{ t.editorFieldReadTime }}</label>
                    <input class="ui-field" id="editorReadTime" v-model="editor.form.readTime" type="text" :required="detailsOpen && editorView !== 'preview'" :placeholder="t.editorReadTimePh">
                  </div>
                </div>
                </div>
                <div class="desk-format">
                  <ToolbarRoot class="markdown-toolbar" aria-label="Markdown 工具栏">
                    <ToolbarButton v-for="tool in toolbar" :key="tool.action" type="button" data-ui="icon" :aria-label="$ui(tool.label)"
                      :title="$ui(tool.label) + (tool.shortcut ? ' · Ctrl / ⌘ + ' + tool.shortcut : '')"
                      :aria-keyshortcuts="tool.shortcut ? 'Control+' + tool.shortcut + ' Meta+' + tool.shortcut : undefined"
                      @click="insertMarkdownTemplate(tool.action)">
                      <TsIcon :name="tool.icon" :size="17" />
                    </ToolbarButton>
                    <ToolbarButton type="button" data-ui="icon" class="markdown-image-btn" :aria-label="copy.attachment" :title="copy.attachment"
                      @click="openAssetPicker('body')"><TsIcon name="image" :size="17" /></ToolbarButton>
                  </ToolbarRoot>
                  <TsIconButton class="desk-plus" icon="plus" :label="uiText('格式与示例')" @click="openSheet('format',$event)" />
                </div>
                <textarea id="editorContent" ref="editorContentInput" v-model="editor.form.content"
                  :required="editorView !== 'preview'" :placeholder="uiText('从第一句话写起…')" :aria-label="t.editorFieldContent" aria-describedby="editorMarkdownHint"
                  spellcheck="false" @keydown="handleContentKeydown"></textarea>
                <TsButton v-if="empty && editorView === 'write'" variant="ghost" class="desk-load" :loading="importing" @click="loadSample">
                  <img :src="sampleTile" loading="lazy" decoding="async" alt="">
                  <span><small>{{ uiText('试试 Markdown 排版') }}</small><b>{{ sample.title }}</b></span>
                  <TsIcon name="arrowUpRight" :size="16" />
                </TsButton>
              </div>
              <div class="editor-writing-status">
                <TsIconButton icon="undo" :label="uiText('撤销编辑')" :disabled="!draft.canUndo.value" @click="syncHistory(false)" />
                <TsIconButton icon="redo" :label="uiText('重做编辑')" :disabled="!draft.canRedo.value" @click="syncHistory(true)" />
                <TsButton variant="quiet" :aria-label="copy.help" @click="openSheet('format',$event)"><TsIcon name="helpCircle" :size="15" />Markdown</TsButton>
                <span id="editorMarkdownHint">{{ contentLength.toLocaleString() }} {{ uiText('字') }}　·　{{ uiText('{0} 分钟',[minutes]) }}</span>
              </div>
            </SplitterPanel>
            <SplitterResizeHandle v-if="!stacked && editorView === 'split'" class="editor-divider"
              aria-label="调整编辑区和预览区宽度">
              <TsIcon name="gripVertical" :size="16" />
            </SplitterResizeHandle>
            <SplitterPanel class="editor-preview-pane" :min-size="30" :default-size="50">
              <div v-if="editorView !== 'write'" class="desk-proof">
                <div class="editor-preview-head">
                  <strong><TsIcon name="book" :size="16" />{{ empty ? uiText('排版示例') : uiText('阅读预览') }}</strong>
                  <TsButton v-if="empty" variant="ghost" :loading="importing" @click="loadSample">{{ uiText('载入示例') }}<TsIcon name="arrowUpRight" :size="16" /></TsButton>
                  <TsButton v-else-if="editorView === 'preview'" variant="ghost" class="editor-jump" @click="focusEditor">{{ uiText('直接写正文') }}</TsButton>
                  <span v-else>{{ editor.form.category || (automatic ? uiText('AI 自动分类') : t.editorCategorySelect) }}　·　{{ editor.form.readTime }}</span>
                </div>
                <div v-if="empty" class="editor-preview-intro">
                  <h2>{{ sample.title }}</h2><p>{{ sample.excerpt }}</p><img :src="sampleCover" decoding="async" alt=""/>
                </div>
                <div v-else-if="editor.form.title || editor.form.excerpt || editor.coverImageBase64" class="editor-preview-intro">
                  <h2 v-if="editor.form.title">{{ editor.form.title }}</h2>
                  <p v-if="editor.form.excerpt">{{ editor.form.excerpt }}</p>
                  <img v-if="editor.coverImageBase64" :src="editor.coverImageBase64" alt="">
                </div>
                <section class="article-content editor-markdown-preview" :aria-label="copy.preview" @click="handleMarkdownClick" v-html="contentPreview" v-markdown-extras="contentPreview"></section>
                <p v-if="!empty && !previewSource.trim()" class="editor-preview-empty">{{ copy.empty }}</p>
              </div>
            </SplitterPanel>
          </SplitterGroup>
        </section>
      </form>
      <Teleport to="body">
        <MobileSheet v-if="sheet" open :return-focus="returnFocus" :title="sheetTitle" :close-label="uiText('关闭')" @close="sheet = ''">
          <div v-if="sheet === 'tools'" class="desk-tools">
            <span>{{ draftLabel }}</span>
            <TsButton v-if="stacked && editorView !== 'split'" variant="quiet" @click="editorView = 'split'; sheet = ''">{{ copy.split }}</TsButton>
            <TsButton v-if="empty" variant="quiet" @click="loadSample">{{ uiText('载入示例文章') }}</TsButton>
            <TsButton variant="quiet" @click="sheet = 'format'">{{ uiText('格式与示例') }}</TsButton>
            <TsButton variant="quiet" :disabled="empty" @click="exportNote"><TsIcon name="download" :size="16" />{{ uiText('导出草稿') }} · Markdown</TsButton>
            <TsButton variant="quiet" :disabled="empty" @click="sheet = 'clear'"><TsIcon name="trash" :size="16" />{{ uiText('清空草稿') }}</TsButton>
            <TsButton variant="secondary" @click="cancelEdit">{{ t.cancel }}</TsButton>
          </div>
          <div v-if="sheet === 'clear'" class="desk-tools">
            <p>{{ uiText('不影响已发布的文章。留在本页时可以撤销这次清空。') }}</p>
            <TsButton variant="primary" @click="clearDraft">{{ uiText('清空草稿') }}</TsButton>
            <TsButton variant="secondary" @click="sheet = ''">{{ t.cancel }}</TsButton>
          </div>
          <div v-if="sheet === 'format'" class="editor-markdown-help desk-tools">
            <p>{{ copy.hint }}</p>
            <p>{{ copy.assetHint }}</p>
            <select class="markdown-insert-select" :aria-label="copy.insert" @change="sheet = ''; insertSelectedSnippet($event)">
              <option value="">{{ copy.insert }}</option>
              <option v-for="snippet in snippets" :key="snippet.id" :value="snippet.id">{{ snippet.label }}</option>
            </select>
            <TsButton variant="secondary" @click="chooseEmbed('media')">{{ uiText('媒体卡片') }}</TsButton>
            <TsButton variant="secondary" @click="chooseEmbed('iframe')">iframe</TsButton>
            <p>{{ english ? 'Select a template to insert at the cursor, then replace the example content. Highlight: ==text== · Spoiler: :spoiler[text] · Inline math: $x^2$.' : '从工具栏选择内容块即可在光标处插入，再替换示例内容。高亮：==文字== · 防剧透：:spoiler[内容] · 行内公式：$x^2$。' }}</p>
            <div class="editor-syntax-grid">
              <article v-for="snippet in snippets" :key="snippet.id"><div><strong>{{ snippet.label }}</strong><TsButton variant="secondary" class="ghost-btn" type="button" @click="addFromHelp(snippet)">{{ copy.examples }}</TsButton></div><pre><code>{{ snippet.source }}</code></pre></article>
            </div>
          </div>
          <form v-if="sheet === 'media' || sheet === 'iframe'" class="desk-tools" @submit.prevent="insertEmbed">
            <label>{{ uiText('链接地址') }}<input class="ui-field" v-model.trim="embed.url" @paste="pasteEmbed" type="url" placeholder="https://" pattern="https://.+" required></label>
            <label>{{ t.editorFieldTitle }}<input v-model="embed.title" class="ui-field" maxlength="180"></label>
            <label v-if="sheet === 'media'">{{ uiText('卡片描述') }}<input v-model="embed.description" class="ui-field" maxlength="300"></label>
            <label v-else>{{ uiText('高度') }}<input v-model.number="embed.height" class="ui-field" type="number" min="220" max="900" required></label>
            <TsButton type="submit" variant="primary">{{ uiText('插入正文') }}</TsButton>
          </form>
        </MobileSheet>
      </Teleport>
      <Teleport to="body">
        <FocusScope as-child loop v-if="editor.assetPicker.open" @mount-auto-focus.prevent @unmount-auto-focus.prevent>
          <dialog ref="assetModal" class="editor-asset-backdrop ts-modal-overlay" aria-label="附件库" @cancel.prevent="closeAssetPicker" @click.self="closeAssetPicker">
            <section class="editor-asset-modal" data-material="popover" :aria-busy="editor.assetPicker.loading || editor.assetPicker.uploading">
              <header class="editor-asset-head">
                <div>
                  <span>Asset Library</span>
                  <h2>{{ editor.assetPicker.mode === 'cover' ? '选择封面图片' : '上传 / 选择附件' }}</h2>
                </div>
                <TsButton variant="secondary" class="ghost-btn" type="button" @click="closeAssetPicker">关闭</TsButton>
              </header>
              <div class="editor-asset-tools">
                <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="editor-page-editor-assetpicker-search-query" v-model="editor.assetPicker.search" type="search" placeholder="搜索附件" @keydown.enter="loadAssetPicker">
                <TsButton variant="secondary" class="ghost-btn" type="button" @click="loadAssetPicker">搜索</TsButton>
                <TsButton variant="primary" class="primary-btn" type="button" :disabled="editor.assetPicker.uploading" :aria-busy="editor.assetPicker.uploading" @click="selectAsset()">
                  {{ editor.assetPicker.uploading ? '上传中...' : '上传附件' }}
                </TsButton>
                <input ref="editorAssetUploadInput" type="file" hidden>
                <TsButton variant="primary" class="primary-btn" type="button" @click="go('/attachments')">管理附件</TsButton>
              </div>
              <p class="form-hint">{{ unlimitedAttachmentSize ? '管理员上传不限制文件大小。自动重试；24 小时内重新选择同一文件可续传。未完成的上传可在附件库取消。' : '单文件最大 100 MB。自动重试；24 小时内重新选择同一文件可续传。未完成的上传可在附件库取消。' }}</p>
              <UploadProgress :state="assetUpload.state" cancelable @cancel="assetUploadController?.abort()" @dismiss="assetUpload.clear" />
              <p v-if="editor.assetPicker.message" class="form-message error">{{ editor.assetPicker.message }}</p>
              <LoadingSkeleton v-if="editor.assetPicker.loading" variant="gallery" :count="6" label="正在加载附件" />
              <div v-else-if="editor.assetPicker.loadError" class="editor-asset-status error" role="alert">{{ editor.assetPicker.loadError }}</div>
              <div v-else-if="!editor.assetPicker.assets.length" class="editor-asset-status">还没有可用附件。可以在这里直接上传，或点击“管理附件”进入附件库。</div>
              <div v-else class="editor-asset-grid">
                <button data-ui-part="row"
                  v-for="asset in editor.assetPicker.assets"
                  :key="asset.id"
                  type="button"
                  class="editor-asset-card" data-ui-shape="card"
                  :aria-label="`选择附件：${assetDisplayName(asset)}`"
                  :title="assetDisplayName(asset)"
                  @click="useAsset(asset)"
                >
                  <div class="editor-asset-preview">
                    <img v-if="assetPreviewType(asset) === 'image'" :src="assetUrl(asset)" alt="" loading="lazy" decoding="async" data-image-bloom>
                    <video v-else-if="assetPreviewType(asset) === 'video'" :src="assetUrl(asset)" preload="none" muted playsinline aria-hidden="true"></video>
                    <audio v-else-if="assetPreviewType(asset) === 'audio'" :src="assetUrl(asset)" preload="none" aria-hidden="true"></audio>
                    <div v-else class="editor-asset-file">{{ asset.asset_type || 'file' }}</div>
                  </div>
                  <span class="editor-asset-name">{{ assetDisplayName(asset) }}</span>
                </button>
              </div>
            </section>
          </dialog>
        </FocusScope>
      </Teleport>
    </div>
  </main>
</template>
