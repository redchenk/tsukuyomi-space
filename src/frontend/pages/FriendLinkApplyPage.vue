<script>
// Bridge a trip through this tab's sign-in screen. Never persist applicant details.
let guestDraft = null;
</script>

<script setup>
import TsButton from '../components/TsButton.vue';
import { computed, reactive, ref, watch } from 'vue';
import { authFetch, parseResponse } from '../api/client';
import TsIcon from '../components/TsIcon.vue';
import { formatDateTime } from '../utils/time';
import { uiText } from '../i18n/runtime';
import { isEnglishSite } from '../utils/siteVariant';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import FriendSiteCard from '../components/FriendSiteCard.vue';

const props = defineProps({
  lang: { type: String, required: true },
  user: { type: Object, default: null }
});

const emit = defineEmits(['go']);
const form = reactive({
  name: '',
  url: '',
  description: '',
  avatar_url: '',
  backlink_url: '',
  note: ''
});
const submitting = ref(false);
const discoveringAvatar = ref(false);
const site = isEnglishSite() ? 'https://tsukuyomi-space.com/' : 'https://yachiyo.hk/';
const clipboard = ref('');
const historyError = ref('');
let historyRequest = 0;
let ownerRevision = 0;
const blank = { ...form };
if (guestDraft && guestDraft.until >= Date.now()) Object.assign(form, guestDraft.fields);
guestDraft = null;
const loadingApplications = ref(false);
const applications = ref([]);
const errorMessage = ref('');
const successMessage = ref('');

const isZh = computed(() => props.lang === 'zh');
const isAuthed = computed(() => Boolean(props.user?.id));
const recentApplications = computed(() => applications.value.slice(0, 3));
const copy = computed(() => props.lang === 'en' ? {
  eyebrow: 'Partner Sites',
  title: 'Apply for a Link Exchange',
  subtitle: 'Enter your site details. Approved sites will appear in Tsukuyomi Plaza.',
  back: 'Back to partner sites',
  formTitle: 'Site information',
  name: 'Site name',
  namePlaceholder: 'Your site name',
  url: 'Site URL',
  urlPlaceholder: 'https://example.com',
  description: 'Site description',
  descriptionPlaceholder: 'Introduce your site in one sentence',
  avatar: 'Avatar URL',
  avatarPlaceholder: 'https://example.com/avatar.png',
  autoAvatar: 'Auto-detect',
  detectingAvatar: 'Detecting',
  enterSiteFirst: 'Enter the site URL first',
  advanced: 'Notes',
  backlink: 'Partner-sites page URL (recommended)',
  backlinkPlaceholder: 'https://example.com/links',
  backlinkHint: 'We periodically look for a real link to this site on that page.',
  note: 'Notes (optional)',
  notePlaceholder: 'Anything else we should know',
  submit: 'Submit application',
  submitting: 'Submitting',
  loginTitle: 'Sign in to apply',
  loginDesc: 'Your applications are linked to your account so you can track their status.',
  login: 'Sign in',
  successTitle: 'Application submitted',
  successDesc: 'You can track the review status on this page.',
  requirements: 'Listing requirements',
  reachable: 'The site is publicly accessible',
  safe: 'The content is legal and contains no malicious redirects',
  reciprocal: 'Adding a backlink is recommended',
  history: 'My applications',
  empty: 'No applications yet',
  pending: 'Under review',
  active: 'Listed',
  rejected: 'Not approved',
  loadFailed: 'Unable to load applications',
  loading: 'Loading applications',
  submitFailed: 'Unable to submit application'
} : isZh.value ? {
  eyebrow: 'Partner Sites',
  title: '申请友链',
  subtitle: '填写站点信息，审核通过后将在月读广场展示。',
  back: '返回友链',
  formTitle: '站点信息',
  name: '站点名称',
  namePlaceholder: '我的小站',
  url: '站点地址',
  urlPlaceholder: 'https://example.com',
  description: '一句话介绍',
  descriptionPlaceholder: '用一句话介绍你的站点',
  avatar: '头像地址（选填）',
  avatarPlaceholder: 'https://example.com/avatar.png',
  autoAvatar: '自动获取',
  detectingAvatar: '获取中',
  enterSiteFirst: '请先填写站点链接',
  advanced: '备注',
  backlink: '友链页地址（建议填写）',
  backlinkPlaceholder: 'https://example.com/links',
  backlinkHint: '系统会定期检查页面中是否存在指向本站的真实链接。',
  note: '备注（选填）',
  notePlaceholder: '需要说明的内容',
  submit: '提交申请',
  submitting: '提交中',
  loginTitle: '登录后申请',
  loginDesc: '申请记录将绑定当前账号，方便查看审核状态。',
  login: '去登录',
  successTitle: '申请已提交',
  successDesc: '审核结果会保留在本页。',
  requirements: '收录条件',
  reachable: '站点可正常访问',
  safe: '内容合法且无恶意跳转',
  reciprocal: '建议添加本站友链',
  history: '我的申请',
  empty: '还没有申请记录',
  pending: '审核中',
  active: '已收录',
  rejected: '未通过',
  loadFailed: '申请记录读取失败',
  loading: '正在读取申请记录',
  submitFailed: '申请提交失败'
} : {
  eyebrow: 'Partner Sites',
  title: '相互リンク申請',
  subtitle: 'サイト情報を入力してください。承認後、月読広場に表示されます。',
  back: '相互リンクへ戻る',
  formTitle: 'サイト情報',
  name: 'サイト名',
  namePlaceholder: 'サイト名',
  url: 'サイト URL',
  urlPlaceholder: 'https://example.com',
  description: 'サイト紹介',
  descriptionPlaceholder: 'サイトを一文で紹介してください',
  avatar: 'アバター URL',
  avatarPlaceholder: 'https://example.com/avatar.png',
  autoAvatar: '自動取得',
  detectingAvatar: '取得中',
  enterSiteFirst: '先にサイト URL を入力してください',
  advanced: '備考',
  backlink: '相互リンクページ URL（推奨）',
  backlinkPlaceholder: 'https://example.com/links',
  backlinkHint: 'このページ内に当サイトへの実際のリンクがあるか定期的に確認します。',
  note: '備考（任意）',
  notePlaceholder: '補足事項',
  submit: '申請を送信',
  submitting: '送信中',
  loginTitle: 'ログインして申請',
  loginDesc: '申請履歴は現在のアカウントに保存されます。',
  login: 'ログイン',
  successTitle: '申請を受け付けました',
  successDesc: '審査状況はこのページで確認できます。',
  requirements: '掲載条件',
  reachable: 'サイトに正常にアクセスできる',
  safe: '安全で適法なコンテンツ',
  reciprocal: '相互リンクを推奨',
  history: '申請履歴',
  empty: '申請履歴はありません',
  pending: '審査中',
  active: '掲載中',
  rejected: '非承認',
  loadFailed: '申請履歴を読み込めませんでした',
  loading: '申請履歴を読み込み中',
  submitFailed: '申請を送信できませんでした'
});

function go(path) {
  emit('go', path);
}

function statusLabel(status) {
  return copy.value[status] || status;
}

function formatDate(value) {
  return value ? formatDateTime(value, props.lang === 'en' ? 'en-US' : (isZh.value ? 'zh-CN' : 'ja-JP')) : '';
}

const preview = computed(() => ({
  name: form.name.trim() || copy.value.namePlaceholder,
  url: form.url.trim(),
  description: form.description.trim()
}));

function valid(input, secure = false) {
  try {
    const url = new URL(input);
    return !url.username && !url.password && (url.protocol === 'https:' || (!secure && url.protocol === 'http:'));
  } catch { return false; }
}
const canSubmit = computed(() => valid(form.url) && form.name.trim().length >= 2 && form.description.trim().length >= 6
  && (!form.avatar_url.trim() || valid(form.avatar_url, true)) && (!form.backlink_url.trim() || valid(form.backlink_url)));

function signIn() {
  guestDraft = { fields: { ...form, note: '' }, until: Date.now() + 600000 };
  go('/login?redirect=%2Ffriend-links%2Fapply');
}

async function copyAddress() {
  try {
    await navigator.clipboard.writeText(site);
    clipboard.value = uiText('已复制');
  } catch { clipboard.value = site; }
}

async function discoverAvatar() {
  if (!isAuthed.value || discoveringAvatar.value) return;
  const revision = ownerRevision;
  const { url, avatar_url } = form;
  if (!form.url.trim()) {
    errorMessage.value = copy.value.enterSiteFirst;
    return;
  }
  discoveringAvatar.value = true;
  errorMessage.value = '';
  try {
    const response = await authFetch('/api/friend-links/discover-avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: form.url.trim() })
    });
    const result = await parseResponse(response);
    if (ownerRevision !== revision || form.url !== url || form.avatar_url !== avatar_url) return;
    if (!response.ok || !result.success || !result.data?.avatar_url) {
      throw new Error(result.message || copy.value.submitFailed);
    }
    form.avatar_url = result.data.avatar_url;
  } catch (error) {
    if (revision === ownerRevision && form.url === url) errorMessage.value = error.message || copy.value.submitFailed;
  } finally {
    if (revision === ownerRevision) discoveringAvatar.value = false;
  }
}

async function loadApplications() {
  const revision = ++historyRequest;
  historyError.value = '';
  loadingApplications.value = isAuthed.value;
  if (!isAuthed.value) return;
  try {
    const response = await authFetch('/api/friend-links/mine', { cache: 'no-store' });
    const result = await parseResponse(response);
    if (revision !== historyRequest) return;
    if (!response.ok || !result.success) throw new Error(result.message || copy.value.loadFailed);
    applications.value = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    if (revision === historyRequest) historyError.value = error.message || copy.value.loadFailed;
  } finally {
    if (revision === historyRequest) loadingApplications.value = false;
  }
}

async function submitApplication() {
  if (!isAuthed.value || !canSubmit.value || submitting.value || discoveringAvatar.value) return;
  const revision = ownerRevision;
  submitting.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const response = await authFetch('/api/friend-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: form.name.trim(),
        url: form.url.trim(),
        description: form.description.trim(),
        avatar_url: form.avatar_url.trim(),
        backlink_url: form.backlink_url.trim(),
        note: form.note.trim()
      })
    });
    const result = await parseResponse(response);
    if (revision !== ownerRevision) return;
    if (!response.ok || !result.success) throw new Error(result.message || copy.value.submitFailed);
    successMessage.value = result.message || copy.value.successDesc;
    await loadApplications();
  } catch (error) {
    if (revision === ownerRevision) errorMessage.value = error.message || copy.value.submitFailed;
  } finally {
    if (revision === ownerRevision) submitting.value = false;
  }
}

watch(() => props.user?.id, (id, last) => {
  ownerRevision++;
  if (last && id !== last) Object.assign(form, blank);
  applications.value = [];
  submitting.value = discoveringAvatar.value = false;
  errorMessage.value = successMessage.value = '';
  loadApplications();
}, { immediate: true });
</script>

<template>
  <main data-ui-layout="content" class="page edition-page friends-view">
    <RouterLink class="inner-return" to="/friend-links"><TsIcon name="arrowLeft" :size="16" />{{ copy.back }}</RouterLink>
    <header class="section-heading"><TsSectionHeading :title="copy.title" prefix="Moon" section="Apply" /></header>
    <section class="friend-link-layout">
      <section class="friend-link-form-panel edition-panel">
        <h2>{{ copy.formTitle }}</h2>
        <div v-if="successMessage" class="friend-link-success" role="status">
          <span class="friend-link-success-icon"><TsIcon name="userCheck" :size="28" /></span>
          <h2>{{ copy.successTitle }}</h2>
          <p>{{ successMessage || copy.successDesc }}</p>
          <TsButton variant="primary" class="primary-btn" type="button" @click="go('/friend-links')">{{ copy.back }}</TsButton>
        </div>
        <form v-else class="friend-link-form" :aria-busy="submitting || discoveringAvatar" @submit.prevent="submitApplication">
          <div class="friend-link-field-grid">
            <label class="friend-link-field ui-field-group">
              <span>{{ copy.name }}</span>
              <input class="ui-field" name="form-name" v-model="form.name" type="text" maxlength="40" minlength="2" autocomplete="organization" :placeholder="copy.namePlaceholder" required>
            </label>
            <label class="friend-link-field ui-field-group">
              <span>{{ copy.url }}</span>
              <input class="ui-field" name="form-url" v-model="form.url" type="url" maxlength="2048" inputmode="url" autocomplete="url" :placeholder="copy.urlPlaceholder" required>
            </label>
            <p v-if="form.url && !valid(form.url)" class="friend-link-error">请填写完整的 http 或 https 网址。</p>
          </div>
          <div class="friend-link-avatar-entry">
            <label class="friend-link-field ui-field-group">
              <span>{{ copy.avatar }}</span>
              <input class="ui-field" v-model="form.avatar_url" type="url" maxlength="2048" inputmode="url" :placeholder="copy.avatarPlaceholder">
            </label>
            <TsButton v-if="isAuthed" variant="secondary"
              class="friend-link-avatar-action"
              :class="{ 'is-loading': discoveringAvatar }"
              type="button"
              :disabled="discoveringAvatar || submitting || !valid(form.url)"
              @click="discoverAvatar"
            >
              <TsIcon :name="discoveringAvatar ? 'loader' : 'refresh'" :size="17" />
              <span>{{ discoveringAvatar ? copy.detectingAvatar : copy.autoAvatar }}</span>
            </TsButton>
          </div>
          <p v-if="form.avatar_url && !valid(form.avatar_url, true)" class="friend-link-error">头像链接必须是有效的 HTTPS 地址</p>
          <label class="friend-link-field ui-field-group">
            <span>{{ copy.backlink }}</span>
            <input class="ui-field" v-model="form.backlink_url" type="url" maxlength="2048" inputmode="url" :placeholder="copy.backlinkPlaceholder">
            <span v-if="form.backlink_url" class="friend-link-field-hint">{{ copy.backlinkHint }}</span>
          </label>
          <p v-if="form.backlink_url && !valid(form.backlink_url)" class="friend-link-error">请填写完整的 http 或 https 网址。</p>
          <label class="friend-link-field ui-field-group">
            <span>{{ copy.description }}</span>
            <textarea class="ui-field" v-model="form.description" maxlength="160" minlength="6" rows="1" :placeholder="copy.descriptionPlaceholder" required></textarea>
            <small v-if="form.description">{{ form.description.length }}/160</small>
          </label>
          <p v-if="form.description && form.description.trim().length < 6" class="friend-link-error">站点简介需为 6-160 个字符</p>
          <details v-if="isAuthed" class="friend-link-advanced">
            <summary>
              <span>{{ copy.advanced }}</span>
              <TsIcon name="chevronDown" :size="17" />
            </summary>
            <div class="friend-link-advanced-body">
              <label class="friend-link-field ui-field-group">
                <span>{{ copy.note }}</span>
                <textarea class="ui-field" v-model="form.note" maxlength="300" rows="3" :placeholder="copy.notePlaceholder"></textarea>
                <small>{{ form.note.length }}/300</small>
              </label>
            </div>
          </details>

          <p v-if="errorMessage" class="friend-link-error" role="alert">{{ errorMessage }}</p>
          <p class="neighbor-review"><TsIcon name="shield" :size="16" />{{ isAuthed ? copy.subtitle : copy.loginDesc }}</p>
          <div class="friend-link-form-actions">
            <TsButton v-if="!isAuthed" type="button" variant="primary" @click="signIn">{{ copy.loginTitle }}<TsIcon name="arrowRight" :size="16" /></TsButton>
            <TsButton v-else variant="primary" type="submit" :disabled="!canSubmit || submitting || discoveringAvatar">
              <TsIcon name="send" :size="18" />
              <span>{{ submitting ? copy.submitting : copy.submit }}</span>
            </TsButton>
          </div>
        </form>
      </section>
      <aside class="friend-link-side">
        <h2>展示效果</h2>
        <FriendSiteCard :link="preview" draft />
        <p>在你的友链页加上月读空间，方便读者来访。</p>
        <div class="neighbor-address">
          <TsButton @click="copyAddress"><TsIcon name="copy" :size="16" />复制月读空间网址</TsButton>
          <span role="status">{{ clipboard }}</span>
        </div>
        <section class="friend-link-side-panel">
          <div class="friend-link-panel-head">
            <TsIcon name="shield" :size="20" />
            <h2>{{ copy.requirements }}</h2>
          </div>
          <ul class="friend-link-requirements">
            <li><TsIcon name="userCheck" :size="17" /><span>{{ copy.reachable }}</span></li>
            <li><TsIcon name="shield" :size="17" /><span>{{ copy.safe }}</span></li>
            <li><TsIcon name="external" :size="17" /><span>{{ copy.reciprocal }}</span></li>
          </ul>
        </section>

        <section v-if="isAuthed" class="friend-link-side-panel" :aria-busy="loadingApplications">
          <div class="friend-link-panel-head">
            <TsIcon name="list" :size="20" />
            <h2>{{ copy.history }}</h2>
          </div>
          <div v-if="loadingApplications" class="friend-link-history-loading" role="status">
            <StatusLoader :label="copy.loading" compact />
          </div>
          <div v-else-if="historyError" role="alert" class="friend-link-error">{{ historyError }} <TsButton size="sm" @click="loadApplications">重试</TsButton></div>
          <p v-else-if="!recentApplications.length" class="friend-link-empty">{{ copy.empty }}</p>
          <div v-else class="friend-link-history">
            <article v-for="item in recentApplications" :key="item.id" class="friend-link-history-item">
              <div>
                <strong>{{ item.name }}</strong>
                <small>{{ formatDate(item.updated_at || item.created_at) }}</small>
              </div>
              <span class="friend-link-status" :class="`is-${item.status}`">{{ statusLabel(item.status) }}</span>
            </article>
          </div>
        </section>
      </aside>
    </section>
  </main>
</template>
