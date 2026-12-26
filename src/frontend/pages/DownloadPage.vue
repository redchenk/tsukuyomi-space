<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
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
const release = computed(() => chooseAppRelease(catalog.value, channel.value));
const sourceLabel = computed(() => copy.value[source.value === 'distribution' ? 'latest' : source.value === 'cache' ? 'cached' : 'verified']);
const platforms = computed(() => ['windows', 'macos', 'android', 'ohos', 'linux', 'ios'].map(key => ({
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
  <main data-ui-layout="content" class="page download-page">
    <div class="download-container">
      <section class="download-hero" aria-labelledby="download-title">
        <div class="download-hero-copy ui-heading">
          <p class="download-eyebrow"><img :src="appIcon" alt="" width="38" height="38" />{{ copy.eyebrow }}</p>
          <h1 class="ui-page-title" id="download-title">{{ copy.title }}</h1>
          <div class="download-version">
            <span v-if="!ready" role="status">{{ copy.checking }}</span>
            <template v-else>
              <strong>{{ release.tag }}</strong>
              <span class="download-badge">{{ release.preview ? copy.preview : copy.stable }}</span>
              <TsButton v-if="failed" variant="quiet" size="sm" :loading="loading" @click="refresh(true)">
                <TsIcon name="refresh" :size="14" />{{ loading ? copy.checking : copy.retryLatest }}
              </TsButton>
            </template>
          </div>
          <p class="download-lead">{{ copy.intro }}</p>
          <ul class="download-feature-list"><li v-for="feature in copy.features" :key="feature"><TsIcon name="check" :size="16" />{{ feature }}</li></ul>
          <div class="download-actions">
            <TsButton v-if="!ready" variant="primary" class="download-button" loading><TsIcon name="download" :size="18" />{{ heroAction }}</TsButton>
            <TsButtonLink variant="primary" v-else-if="heroAsset" class="download-button" :href="heroAsset.href" rel="noopener noreferrer" referrerpolicy="no-referrer"><TsIcon name="download" :size="18" />{{ heroAction }}</TsButtonLink>
            <TsButtonLink variant="primary" v-else class="download-button" href="#downloads"><TsIcon name="download" :size="18" />{{ copy.choose }}</TsButtonLink>
            <TsButtonLink v-if="heroAsset" variant="secondary" href="#downloads">{{ copy.other }}</TsButtonLink>
            <a href="/room" class="download-web-link" @click="enterRoom">{{ copy.web }}<TsIcon name="chevronRight" :size="16" /></a>
          </div>
          <p v-if="heroTarget" class="download-recommendation">{{ copy.recommended }} · {{ heroTarget }}<template v-if="ready"> · {{ size(heroAsset.size) }}</template></p>
        </div>
        <figure class="download-screens" role="img" :aria-label="copy.screens">
          <span class="download-desktop"><img :src="desktop" alt="" decoding="async" data-image-bloom="off"></span>
          <span class="download-phone"><img :src="mobile" alt="" decoding="async" data-image-bloom="off"></span>
        </figure>
      </section>

      <p class="download-beta-note"><RouterLink to="/apply">{{ copy.playTest }}</RouterLink></p>
      <section class="download-release-bar" :aria-label="copy.release">
        <div>
          <span class="download-source">{{ ready ? sourceLabel : copy.release }}</span>
          <span v-if="ready">{{ copy.published }} {{ publishedDate }}</span>
        </div>
        <ToggleGroupRoot v-if="catalog.stable && catalog.preview" class="download-channels" :aria-label="copy.release" type="single" :model-value="release.preview ? 'preview' : 'stable'"
          @update:model-value="value => { if (value !== undefined) channel = value }">
          <ToggleGroupItem data-ui="choice" value="stable">{{ copy.stable }}</ToggleGroupItem>
          <ToggleGroupItem data-ui="choice" value="preview">{{ copy.preview }}</ToggleGroupItem>
        </ToggleGroupRoot>
        <div class="download-release-actions ui-actions"><a v-if="ready" :href="release.url" target="_blank" rel="noopener noreferrer">{{ copy.versionNotes }}<TsIcon name="external" :size="14" /></a><TsButton type="button" :disabled="loading" @click="refresh(true)">{{ loading ? copy.checking : copy.check }}</TsButton></div>
      </section>
      <p v-if="failed" class="download-status" role="status">{{ source === 'verified' ? copy.checkFailed : copy.checkFailedCached }} <a :href="release.url" target="_blank" rel="noopener noreferrer">GitHub · {{ copy.versionNotes }}</a></p>
      <p v-if="ready && release.preview" class="download-beta-note">{{ copy.previewNote }}</p>

      <section id="downloads" class="download-platforms" :aria-busy="!ready" aria-labelledby="download-platform-title">
        <div class="download-section-heading"><h2 id="download-platform-title">{{ copy.platforms }}</h2><p>{{ copy.platformIntro }}</p></div>
        <div class="download-platform-grid">
          <article v-for="platform in platforms" :key="platform.key" class="download-platform" :class="{ 'is-recommended': platform.recommended }" :data-platform="platform.key">
            <div class="download-platform-heading"><div class="download-device-icon"><TsIcon :name="platform.icon" :size="25" /></div><div><h3>{{ platform.name }}</h3><p>{{ platform.target }}</p></div><span v-if="platform.recommended" class="download-badge">{{ copy.recommended }}</span></div>
            <p class="download-platform-note">{{ platform.note }}</p>
            <div class="download-package-label"><span>{{ platform.format }}</span><span v-if="ready && platform.asset">{{ size(platform.asset.size) }}</span></div>
            <TsButton v-if="!ready" variant="primary" class="download-button" loading><TsIcon name="download" :size="17" />{{ platform.action }}</TsButton>
            <TsButtonLink variant="primary" v-else-if="platform.asset" class="download-button" :href="platform.asset.href" rel="noopener noreferrer" referrerpolicy="no-referrer"><TsIcon name="download" :size="17" />{{ platform.action }}</TsButtonLink>
            <p v-else class="download-status">{{ copy.unavailable }}</p>
            <div v-if="ready" class="download-platform-resources">
              <a v-if="platform.key === 'ohos' && platform.asset" class="download-signing-guide" :href="platform.guideHref" target="_blank" rel="noopener noreferrer">{{ platform.guideAction }}<TsIcon name="external" :size="14" /></a>
              <details class="download-platform-details"><summary>{{ copy.alternative }}</summary><p>{{ platform.extraNote }}</p><a v-if="platform.extraKey && release.assets[platform.extraKey]" :href="release.assets[platform.extraKey].href" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ platform.extra }} · {{ size(release.assets[platform.extraKey].size) }}<TsIcon name="download" :size="15" /></a><a :href="platform.guideHref" target="_blank" rel="noopener noreferrer">{{ copy.guide }}<TsIcon name="external" :size="14" /></a><a v-if="platform.checksumHref" :href="platform.checksumHref" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ copy.checksum }}<TsIcon name="download" :size="15" /></a><p v-if="platform.asset" class="download-filename">{{ copy.file }}: {{ platform.asset.name }}</p></details>
            </div>
          </article>
        </div>
        <p class="download-direct"><TsIcon name="download" :size="17" />{{ copy.direct }}</p>
        <nav v-if="ready" class="download-resource-links" :aria-label="copy.guide"><a :href="release.guideUrl" target="_blank" rel="noopener noreferrer">{{ copy.guide }}</a><a :href="release.assets.checksums.href" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ copy.checksum }}</a><a :href="`${APP_REPOSITORY}/releases`" target="_blank" rel="noopener noreferrer">{{ copy.history }}</a><a :href="APP_REPOSITORY" target="_blank" rel="noopener noreferrer">{{ copy.source }}</a></nav>
      </section>

      <section class="download-start" aria-labelledby="download-start-title"><h2 id="download-start-title">{{ copy.stepsTitle }}</h2><ol><li v-for="(step, index) in copy.steps" :key="index"><span class="download-step-number">0{{ index + 1 }}</span><div><h3>{{ step[0] }}</h3><p>{{ step[1] }}</p></div></li></ol></section>
      <section class="download-help" aria-labelledby="download-help-title"><h2 id="download-help-title">{{ copy.helpTitle }}</h2><details v-for="item in copy.help" :key="item[0]"><summary>{{ item[0] }}</summary><p>{{ item[1] }}</p></details></section>
    </div>
  </main>
</template>
