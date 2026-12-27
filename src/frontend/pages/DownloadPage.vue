<script setup>
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsExhibit from '../components/TsExhibit.vue';
import { uiText } from '../i18n/runtime';
import desktopCover from '../assets/download/room-desktop.webp?native-desktop';
import phoneCover from '../assets/download/room-mobile.webp?native-mobile';
import TsButtonLink from '../components/TsButtonLink.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsToggle from '../components/TsToggle.vue';
import TsButton from '../components/TsButton.vue';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import TsIcon from '../components/TsIcon.vue';
import appIcon from '../../../assets/icons/icon-512.png?app-badge';
import desktop from '../assets/download/room-desktop.webp';
import mobile from '../assets/download/room-mobile.webp';
import releaseSnapshot from '../../../shared/native-app-release.json';
import { nativeAppCopy } from '../data/nativeAppCopy';
import { APP_REPOSITORY, APP_RELEASE_REFRESH_MS, chooseAppRelease, detectDownloadPlatform, loadDownloadCatalog, selectAppReleases } from '../services/nativeAppRelease.mjs';

const props = defineProps({ lang: { type: String, required: true }, t: { type: Object, required: true } });
const emit = defineEmits(['go']);
const copy = computed(() => nativeAppCopy(props.lang));
const catalog = ref(selectAppReleases([releaseSnapshot]));
const channel = ref('');
const source = ref('verified');
const loading = ref(false);
const ready = ref(false);
const failed = ref(false);
const device = ref('');
const selected = ref('');
const showAll = ref(false);
const chosen = computed(() => selected.value || (device.value === 'androidEmulator' ? 'android' : device.value) || 'macos');
const names = { macos: 'macOS', windows: 'Windows', android: 'Android', ios: 'iPhone / iPad', ohos: 'HarmonyOS', linux: 'Linux' };
const release = computed(() => chooseAppRelease(catalog.value, channel.value));
const sourceLabel = computed(() => copy.value[source.value === 'distribution' ? 'latest' : source.value === 'cache' ? 'cached' : 'verified']);
const platforms = computed(() => Object.keys(names).map(key => ({
  key, ...copy.value.platformsCopy[key], asset: release.value.assets[key],
  icon: ['android', 'ios', 'ohos'].includes(key) ? 'smartphone' : key === 'macos' ? 'laptop' : 'monitor',
  guideHref: key === 'ohos' ? release.value.assets.ohosInstall?.href || release.value.guideUrl : release.value.guideUrl,
  checksumHref: key === 'ohos' ? release.value.assets.ohosChecksums?.href : '',
  extraKey: ({ windows: 'windowsPortable', android: 'androidEmulator', linux: 'linuxPortable' })[key],
  recommended: key === device.value
})));
const recommended = computed(() => platforms.value.find(platform => platform.recommended));
const heroAsset = computed(() => release.value.assets[device.value]);
const heroAction = computed(() => device.value === 'androidEmulator' ? copy.value.platformsCopy.android.extra : recommended.value?.action || copy.value.choose);
const heroTarget = computed(() => heroAsset.value ? (device.value === 'androidEmulator' ? copy.value.platformsCopy.android.extra : recommended.value?.target) : '');
const publishedDate = computed(() => new Intl.DateTimeFormat(props.lang === 'zh' ? 'zh-CN' : props.lang, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(release.value.publishedAt)));
let request = null;
let disposed = false;
let updateTimer = null;
function size(bytes) { return `${new Intl.NumberFormat(props.lang, { maximumFractionDigits: 1 }).format(bytes / 1024 ** 2)} MB`; }
function enterRoom(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0) return;
  event.preventDefault(); emit('go', '/room');
}
async function refresh(force = false) {
  if (loading.value) return;
  request = new AbortController(); loading.value = true;
  try {
    const result = await loadDownloadCatalog({ signal: request.signal, force });
    if (disposed) return;
    if (!result.stale || !ready.value || source.value === 'verified') {
      catalog.value = result.catalog;
      source.value = result.source;
    }
    failed.value = result.stale;
  } catch (_) { if (!disposed) failed.value = true; }
  finally {
    if (!disposed) { ready.value = true; loading.value = false; }
    request = null;
  }
}
function refreshVisible() { if (document.visibilityState === 'visible') refresh(); }
onMounted(() => {
  device.value = detectDownloadPlatform(navigator); refresh();
  updateTimer = setInterval(refreshVisible, APP_RELEASE_REFRESH_MS);
  document.addEventListener('visibilitychange', refreshVisible);
});
onUnmounted(() => {
  disposed = true; request?.abort(); clearInterval(updateTimer);
  document.removeEventListener('visibilitychange', refreshVisible);
});
</script>

<template>
  <main data-ui-layout="content" class="page download-page edition-page">
    <div class="download-container">
      <section class="download-hero" aria-labelledby="download-title">
        <div class="release-intro">
          <div class="download-hero-copy">
            <div class="download-version">
              <img :src="appIcon" alt="" width="42" height="42"><b>{{ copy.app }}</b>
              <span v-if="!ready" role="status">{{ copy.checking }}</span>
              <template v-else>
                <strong>{{ release.tag }}</strong>
                <span class="download-badge">{{ release.preview ? copy.preview : copy.stable }}</span>
                <TsButton v-if="failed" variant="quiet" size="sm" :loading="loading" @click="refresh(true)">
                  <TsIcon name="refresh" :size="14" />{{ loading ? copy.checking : copy.retryLatest }}
                </TsButton>
              </template>
            </div>
            <TsSectionHeading id="download-title" :title="copy.title" section="Download" />
            <p class="download-lead">{{ uiText('打开应用，回到八千代的房间。') }}<br>{{ uiText('聊天、看文章，接着写下你的故事。') }}</p>
            <div class="download-actions">
              <TsButton v-if="!ready" variant="primary" class="download-button" loading><TsIcon name="download" :size="18" />{{ heroAction }}</TsButton>
              <TsButtonLink variant="primary" v-else-if="heroAsset" class="download-button" :href="heroAsset.href" rel="noopener noreferrer" referrerpolicy="no-referrer"><TsIcon name="download" :size="18" />{{ heroAction }}</TsButtonLink>
              <TsButtonLink variant="primary" v-else class="download-button" href="#downloads"><TsIcon name="download" :size="18" />{{ copy.choose }}</TsButtonLink>
              <a href="/room" class="download-web-link" @click="enterRoom">{{ uiText('使用网页版') }}<TsIcon name="arrowRight" :size="16" /></a>
            </div>
            <div class="download-recommendation">
              <span v-if="heroTarget && ready">{{ size(heroAsset.size) }}　·　{{ heroTarget }}</span>
              <a href="#downloads">{{ copy.other }} <TsIcon name="chevronDown" :size="14" /></a>
            </div>
          </div>
          <figure class="download-screens" :aria-label="copy.screens">
            <div class="download-desktop">
              <TsExhibit :src="desktop" :label="uiText('查看桌面端对比图')" :caption="uiText('网页版与原生应用 · 桌面端界面')">
                <img :src="desktopCover" alt="" width="1240" height="850" fetchpriority="high" decoding="async" data-image-bloom="off">
              </TsExhibit>
            </div>
            <div class="download-phone">
              <TsExhibit :src="mobile" :label="uiText('查看移动端对比图')" :caption="uiText('网页版与原生应用 · 移动端界面')">
                <img :src="phoneCover" alt="" width="390" height="844" decoding="async" data-image-bloom="off">
              </TsExhibit>
            </div>
          </figure>
        </div>
      </section>

      <div class="download-details">
        <section id="downloads" class="download-platforms" :aria-busy="!ready" aria-labelledby="download-platform-title">
          <div class="download-section-heading">
            <h2 id="download-platform-title">{{ uiText('选择安装包') }}</h2>
            <TsToggle v-model:pressed="showAll">
              <TsIcon :name="showAll ? 'monitor' : 'list'" :size="16" />
              {{ showAll ? uiText('按设备选择') : uiText('全部文件') }}
            </TsToggle>
          </div>
          <ToggleGroupRoot v-if="!showAll" class="release-tabs" type="single" :aria-label="uiText('选择系统')"
            :model-value="chosen" @update:model-value="value => { if (value) selected = value }">
            <ToggleGroupItem v-for="platform in platforms" :key="platform.key" :value="platform.key" data-ui="choice">
              <TsIcon :name="platform.icon" :size="18" />{{ names[platform.key] }}
            </ToggleGroupItem>
          </ToggleGroupRoot>
          <div class="download-platform-grid" :class="{ 'all-releases': showAll }">
            <article v-for="platform in platforms" v-show="showAll || platform.key === chosen" :key="platform.key"
              class="download-platform" :data-platform="platform.key">
              <div class="download-platform-heading">
                <h3>{{ names[platform.key] }}</h3>
                <span class="download-badge">{{ platform.format }}</span>
                <p>{{ platform.target }}<template v-if="ready && platform.asset">　·　{{ size(platform.asset.size) }}</template></p>
                <small>{{ platform.note }}</small>
              </div>
              <TsButton v-if="!ready" variant="primary" class="download-button" loading><TsIcon name="download" :size="17" />{{ platform.action }}</TsButton>
              <TsButtonLink variant="primary" v-else-if="platform.asset" class="download-button" :href="platform.asset.href" rel="noopener noreferrer" referrerpolicy="no-referrer"><TsIcon name="download" :size="17" />{{ platform.action }}</TsButtonLink>
              <p v-else class="download-status">{{ copy.unavailable }}</p>
              <a v-if="ready" class="release-origin" :href="release.url" target="_blank" rel="noopener noreferrer">{{ uiText('GitHub 发行页') }}<TsIcon name="external" :size="13" /></a>
              <div v-if="ready" class="download-platform-resources">
                <div class="download-file" v-if="platform.asset">
                  <code>{{ platform.asset.name }}</code>
                  <details v-if="platform.asset.sha256" :key="platform.asset.name">
                    <summary><TsIcon name="shield" :size="16" />{{ uiText('文件校验') }}</summary>
                    <code>SHA-256　{{ platform.asset.sha256 }}</code>
                  </details>
                </div>
                <a v-if="platform.key === 'ohos' && platform.asset" class="download-signing-guide" :href="platform.guideHref" target="_blank" rel="noopener noreferrer">{{ platform.guideAction }}<TsIcon name="external" :size="14" /></a>
                <details class="download-platform-details"><summary>{{ copy.alternative }}</summary><p>{{ platform.extraNote }}</p><a v-if="platform.extraKey && release.assets[platform.extraKey]" :href="release.assets[platform.extraKey].href" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ platform.extra }} · {{ size(release.assets[platform.extraKey].size) }}<TsIcon name="download" :size="15" /></a><a :href="platform.guideHref" target="_blank" rel="noopener noreferrer">{{ copy.guide }}<TsIcon name="external" :size="14" /></a><a v-if="platform.checksumHref" :href="platform.checksumHref" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ copy.checksum }}<TsIcon name="download" :size="15" /></a></details>
              </div>
            </article>
          </div>
          <section class="download-release-bar" :aria-label="copy.release">
            <div>
              <span class="download-source">{{ ready ? sourceLabel : copy.release }}</span>
              <span v-if="ready">{{ copy.published }} {{ publishedDate }}</span>
            </div>
            <ToggleGroupRoot v-if="catalog.stable && catalog.preview" class="download-channels edition-segment" :aria-label="copy.release" type="single" :model-value="release.preview ? 'preview' : 'stable'"
              @update:model-value="value => { if (value !== undefined) channel = value }">
              <ToggleGroupItem data-ui="choice" value="stable">{{ copy.stable }}</ToggleGroupItem>
              <ToggleGroupItem data-ui="choice" value="preview">{{ copy.preview }}</ToggleGroupItem>
            </ToggleGroupRoot>
            <div class="download-release-actions ui-actions"><a v-if="ready" :href="release.url" target="_blank" rel="noopener noreferrer">{{ copy.versionNotes }}<TsIcon name="external" :size="14" /></a><TsButton type="button" :disabled="loading" @click="refresh(true)">{{ loading ? copy.checking : copy.check }}</TsButton></div>
          </section>
          <p v-if="failed" class="download-status" role="status">{{ source === 'verified' ? copy.checkFailed : copy.checkFailedCached }} <a :href="release.url" target="_blank" rel="noopener noreferrer">GitHub · {{ copy.versionNotes }}</a></p>
          <p v-if="ready && release.preview" class="download-beta-note">{{ copy.previewNote }}</p>

          <p class="download-direct"><TsIcon name="download" :size="17" />{{ copy.direct }}</p>
          <nav v-if="ready" class="download-resource-links" :aria-label="copy.guide"><a :href="release.guideUrl" target="_blank" rel="noopener noreferrer">{{ copy.guide }}</a><a :href="release.assets.checksums.href" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ copy.checksum }}</a><a :href="`${APP_REPOSITORY}/releases`" target="_blank" rel="noopener noreferrer">{{ copy.history }}</a><a :href="APP_REPOSITORY" target="_blank" rel="noopener noreferrer">{{ copy.source }}</a></nav>
        </section>

        <RouterLink class="release-play" to="/apply">
          <img :src="appIcon" width="42" height="42" alt="" loading="lazy">
          <div><h3>{{ copy.playTest }}</h3><p>{{ uiText('查看 Android 设备要求、报名流程与加入教程。') }}</p></div>
          <TsIcon name="arrowRight" :size="20" />
        </RouterLink>
        <section class="download-start" aria-labelledby="download-start-title"><h2 id="download-start-title">{{ copy.stepsTitle }}</h2><ol><li v-for="(step, index) in copy.steps" :key="index"><span class="download-step-number">0{{ index + 1 }}</span><div><h3>{{ step[0] }}</h3><p>{{ step[1] }}</p></div></li></ol></section>
        <section class="download-help" aria-labelledby="download-help-title"><h2 id="download-help-title">{{ copy.helpTitle }}</h2><details v-for="item in copy.help" :key="item[0]"><summary>{{ item[0] }}</summary><p>{{ item[1] }}</p></details></section>
      </div>
    </div>
  </main>
</template>
