<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ToggleGroupRoot, ToggleGroupItem } from 'reka-ui';
import { authFetch, getSession, loadCurrentSession, noStoreUrl, parseResponse } from '../api/client';
import { uiText } from '../i18n/runtime';
import { siteArt } from '../data/siteArt';
import TsArtwork from '../components/TsArtwork.vue';
import TsButton from '../components/TsButton.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsIcon from '../components/TsIcon.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import fushi from '../assets/portraits/fushi.webp';

const props = defineProps({ user: Object });
const route = useRoute();
const router = useRouter();
const visitor = ref(props.user || getSession()?.user);
const checking = ref(!visitor.value);
const pending = ref(false);
const failed = ref(false);
const attempt = ref(0);
const archive = ref(null);
const tabs = computed(() => [
  { key: 'saved', name: uiText('我的收藏'), count: uiText('收藏'), empty: uiText('还没有收藏任何作品'),
    hint: uiText('点击作品卡片右上角的书签图标，即可把心仪的文章或画作留在这里。') },
  { key: 'liked', name: uiText('喜欢过的'), count: uiText('喜欢'), empty: uiText('还没有点过喜欢'),
    hint: uiText('为喜欢的同人创作点亮爱心，它们会自动归档到这里。') },
  { key: 'works', name: uiText('我的作品'), count: uiText('我的作品'), empty: uiText('还没有发布作品'),
    hint: uiText('在主舞台发布文章，或把画作上传到画廊。') }
]);
const active = computed(() => tabs.value.find(item => item.key === route.query.tab) || tabs.value[0]);
const page = computed(() => Math.max(1, Number.parseInt(route.query.page, 10) || 1));
const login = computed(() => ({ path: '/login', query: { redirect: route.fullPath } }));
const busy = computed(() => checking.value || pending.value);
const destination = item => item.kind === 'image'
  ? { path: '/gallery', query: { image: item.id } }
  : '/articles/' + encodeURIComponent(item.id) + (item.slug ? '/' + encodeURIComponent(item.slug) : '');

function go(tab, number = 1) {
  if (!tab || (tab === active.value.key && number === page.value)) return;
  router.push({ path: '/mine', query: { tab: tab === 'saved' ? undefined : tab, page: number > 1 ? number : undefined } });
}

onMounted(async () => {
  if (!checking.value) return;
  const session = await loadCurrentSession().catch(() => null);
  if (checking.value) {
    visitor.value = session?.user;
    checking.value = false;
  }
});
watch(() => props.user, next => {
  visitor.value = next;
  checking.value = false;
});
watch([() => visitor.value?.id, () => active.value.key, page, attempt], async ([id, tab, current], [previous], onCleanup) => {
  if (!id || id !== previous) archive.value = null;
  failed.value = false;
  pending.value = Boolean(id);
  if (!id) return;
  const controller = new AbortController();
  const { signal } = controller;
  onCleanup(() => controller.abort());
  try {
    const response = await authFetch(noStoreUrl('/api/user/library?' + new URLSearchParams({ tab, page: current })), { cache: 'no-store', signal });
    const result = await parseResponse(response);
    if (signal.aborted) return;
    if (response.status === 401) { visitor.value = null; return; }
    if (!result.success || !result.data?.items) throw new Error('Library unavailable');
    archive.value = result.data;
  } catch {
    if (!signal.aborted) failed.value = true;
  } finally {
    if (!signal.aborted) pending.value = false;
  }
}, { immediate: true });
</script>

<template>
  <main data-ui-layout="content" class="page edition-page my-library">
    <header class="section-heading">
      <TsSectionHeading :title="$ui('我的月读')" prefix="Personal" section="Archive" />
      <div class="heading-tools"><TsButtonLink to="/editor" variant="primary"><TsIcon name="penLine" :size="16" />发起创作</TsButtonLink></div>
    </header>
    <section class="library-profile">
      <img :src="visitor?.avatar || fushi" width="56" height="56" alt="" @error.once="$event.target.src = fushi">
      <div class="library-identity">
        <h2>{{ visitor?.nickname || visitor?.username || $ui('月读旅人') }}</h2>
        <p>{{ visitor ? $ui('收藏、喜欢和公开发布的文章与图片') : $ui('登录后即可同步收藏、喜欢与作品') }}</p>
      </div>
      <div class="library-totals">
        <TsButtonLink class="library-account" data-ui-part="navigation" :to="visitor ? '/user-center' : login" variant="ghost" size="sm">
          <TsIcon :name="visitor ? 'user' : 'arrowRight'" :size="16" />{{ visitor ? $ui('账号中心') : $ui('登录') }}
        </TsButtonLink>
        <TsButton v-for="item in tabs" :key="item.key" class="library-count" data-ui-part="navigation" :aria-current="active.key === item.key ? 'page' : undefined"
          @click="go(item.key)"><b>{{ archive?.totals[item.key] ?? (busy || failed ? '—' : 0) }}</b><span>{{ item.count }}</span></TsButton>
      </div>
    </section>
    <div class="library-filters">
      <ToggleGroupRoot type="single" class="edition-segment" :aria-label="$ui('我的月读')" :model-value="active.key" @update:model-value="go">
        <ToggleGroupItem v-for="item in tabs" :key="item.key" :value="item.key" data-ui="choice">{{ item.name }}</ToggleGroupItem>
      </ToggleGroupRoot>
      <template v-if="active.key === 'works' && visitor">
        <TsButtonLink to="/user-center?tab=articles" variant="ghost" size="sm">我的文章</TsButtonLink>
        <TsButtonLink to="/gallery/manage" variant="ghost" size="sm">画廊管理</TsButtonLink>
      </template>
    </div>
    <section :aria-busy="busy" :aria-label="active.name">
      <LoadingSkeleton v-if="busy" variant="gallery" class="artwork-grid" :count="4" :label="$ui('正在加载作品…')" />
      <div v-else-if="failed" class="library-blank" role="alert">
        <TsIcon name="cloud" :size="32" /><h2>作品暂时无法读取</h2>
        <TsButton @click="attempt++"><TsIcon name="refresh" :size="16" />重试</TsButton>
      </div>
      <div v-else-if="!archive?.items.length" class="library-blank">
        <img :src="fushi" width="76" height="76" alt="">
        <h2>{{ active.empty }}</h2>
        <p>{{ active.hint }}</p>
        <TsButtonLink v-if="active.key === 'works'" to="/editor" variant="primary"><TsIcon name="penLine" :size="16" />开始创作</TsButtonLink>
        <TsButtonLink v-else to="/hub#picks">去看看精选<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
      </div>
      <template v-else>
        <div class="artwork-grid">
          <article v-for="(item, i) in archive.items" :key="item.kind + item.id" class="artwork-card">
            <div class="artwork-frame">
              <TsArtwork :priority="i === 0" :source="item.kind === 'image' ? item : item.cover_image || siteArt.articleCover"
                :fallback="item.kind === 'image' ? '' : siteArt.articleCover" sizes="(max-width: 920px) 46vw, (max-width: 1440px) 23vw, 315px" />
              <RouterLink class="artwork-hit" :to="destination(item)" :aria-label="item.title || $ui('图片')" tabindex="-1" />
            </div>
            <div class="artwork-details">
              <h2 class="artwork-title"><RouterLink :to="destination(item)">{{ item.title || $ui('图片') }}</RouterLink></h2>
              <div class="artwork-credits">
                <span class="edition-topic">{{ item.kind === 'image' ? $ui('画廊') : $ui('文章') }}</span>
                <span class="gallery-uploader"><span class="gallery-uploader-name">{{ item.author }}</span></span>
                <template v-if="item.kind === 'image'"><TsIcon name="message" :size="15" />{{ item.comment_count }}</template>
              </div>
            </div>
          </article>
        </div>
        <nav v-if="archive.pages > 1" class="library-pager" :aria-label="$ui('作品分页')">
          <TsButton :disabled="archive.page <= 1" @click="go(active.key, archive.page - 1)">上一页</TsButton>
          <span>{{ archive.page }} / {{ archive.pages }}</span>
          <TsButton :disabled="archive.page >= archive.pages" @click="go(active.key, archive.page + 1)">下一页</TsButton>
        </nav>
      </template>
    </section>
  </main>
</template>
