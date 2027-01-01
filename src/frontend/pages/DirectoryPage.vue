<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsIcon from '../components/TsIcon.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsButton from '../components/TsButton.vue';
import TsIconButton from '../components/TsIconButton.vue';
import { filterNavigationItems } from '../services/siteNavigation';
import { uiText } from '../i18n/runtime';
import town from '../assets/walk/town.webp?banner';

const props = defineProps({ user: Object });
const route = useRoute();
const index = ref('all'), query = ref('');
const compact = computed(() => route.name === 'online');
const overseas = import.meta.env.VITE_SITE_LANGUAGE === 'en';
const sections = computed(() => [
  ['site', uiText('月读空间'), [
    ['/', 'moonStar', uiText('水上鸟居')],
    ['/hub', 'home', uiText('中枢大厅')],
    ['/stage', 'book', uiText('主舞台')],
    ['/picks', 'sparkles', uiText('月下精选')],
    ['/gallery', 'image', uiText('月读画廊')],
    ['/wiki', 'compass', uiText('月读百科')],
    ['/wiki/characters/yachiyo', 'badge', uiText('角色档案')],
    ['/wiki/terms/tsukuyomi', 'layers', uiText('术语词条')],
    ['/wiki?chapter=walk', 'compass', uiText('场景巡礼')]
  ]],
  ['create', uiText('创作与交流'), [
    ['/editor', 'penLine', uiText('文章编辑器')],
    ['/attachments', 'paperclip', uiText('附件库')],
    ['/gallery/manage', 'image', uiText('画廊管理')],
    ['/pixel', 'grid', uiText('月光像素工坊')],
    ['/plaza', 'messages', uiText('月读广场')],
    ['/chatroom', 'message', uiText('月读聊天室')],
    ['/drift', 'mail', uiText('星海来信')],
    ['/friend-links', 'link', uiText('友情链接')],
    ['/friend-links/apply', 'userPlus', uiText('申请友链')]
  ]],
  ['room', uiText('八千代房间'), [
    ['/room', 'message', uiText('八千代房间')],
    ['/room/settings', 'sliders', uiText('房间设置')],
    ['/room/settings?section=diary', 'book', uiText('日记与存档')],
    ['/live2d', 'maximize', uiText('Live2D 工作室')],
    ['/fushi/connect', 'link', uiText('连接社区助手')]
  ]],
  ['account', uiText('我的月读'), [
    ...(props.user?.username ? [['/users/' + encodeURIComponent(props.user.username), 'user', uiText('个人主页')]]
      : [['/login', 'keyRound', uiText('登录')], ['/register', 'userPlus', uiText('注册')]]),
    ['/user-center', 'badge', uiText('账号中心')],
    ['/mine', 'bookmark', uiText('我的月读')],
    ['/growth', 'sprout', uiText('月契成长')],
    ['/notifications', 'bell', uiText('消息通知')],
    ['/payments', 'creditCard', uiText('支付中心')]
  ]],
  ['play', uiText('客户端与游戏'), [
    ['/download', 'download', uiText('下载应用')],
    ['/apply', 'smartphone', uiText('Google Play 测试申请')],
    ['/game', 'gamepad', uiText('游戏中心')],
    ['/game/gomoku', 'grid', uiText('五子棋')],
    ['/game/kaguya-run', 'play', uiText('辉夜快跑')],
    ...(overseas ? [] : [['/roam/', 'compass', uiText('潮镜漫游'), true]])
  ]],
  ['services', uiText('站点服务'), [
    ['/about', 'info', uiText('关于月读')],
    ['/privacy', 'shield', uiText('隐私政策')],
    ['/delete-account', 'user', uiText('账号注销与数据删除')],
    ['/rss.xml', 'rss', uiText('订阅文章'), true],
    ['/agent-os', 'bot', 'Agent OS', true],
    ...(!compact.value ? [['/online', 'cloud', uiText('正式站服务')]] : []),
    ['/terminal', 'dashboard', uiText('数据终端')]
  ]],
  ...(['admin', 'super_admin'].includes(props.user?.role) ? [
    ['administration', uiText('管理区域'), [
      ['/admin', 'layers', uiText('内容管理')],
      ['/admin?tab=galleryComments', 'messages', uiText('图片评论')],
      ['/admin/drift', 'mail', uiText('来信管理')],
      ...(props.user.role === 'super_admin' ? [
        ['/admin/account-deletions', 'user', uiText('注销申请')],
        ['/admin/play-testing', 'smartphone', uiText('测试申请管理')]
      ] : [])
    ]]
  ] : [])
].map(([id, title, links]) => ({ id, title, links })));
const filtered = computed(() => {
  return sections.value.map(group => ({
    ...group,
    links: filterNavigationItems(group.links.map(link => ({
      link, path: link[0], label: group.title + ' ' + link[2], key: link[0] === '/about' ? 'about' : ''
    })), query.value).map(item => item.link)
  }));
});
const groups = computed(() => [{ id: 'all', title: uiText('全部'), links: filtered.value.flatMap(group => group.links) }, ...filtered.value]);
const visible = computed(() => compact.value ? sections.value : filtered.value.filter(g => g.links.length && (index.value === 'all' || g.id === index.value)));
function select(id) {
  if (!id) return;
  index.value = id;
  const selected = document.querySelector('.atlas-nav [data-group="' + id + '"]');
  if (selected?.parentElement.scrollWidth > selected?.parentElement.clientWidth) selected.scrollIntoView({ block: 'nearest', inline: 'center' });
}
</script>

<template>
  <main class="page edition-page atlas-page" data-ui-layout="content">
    <header class="section-heading">
      <TsSectionHeading :title="compact ? $ui('正式站服务') : $ui('全部页面')" :prefix="compact ? 'Tsukuyomi' : 'Space'" :section="compact ? 'Links' : 'Map'" />
      <div v-if="!compact" class="atlas-find" role="search">
        <TsIcon name="search" :size="17" />
        <input v-model="query" type="search" maxlength="120" :aria-label="$ui('查找页面')" :placeholder="$ui('页面名称或路径')" @input="index = 'all'" @keydown.esc="query = ''">
        <TsIconButton v-if="query" icon="x" :label="$ui('清空搜索')" @click="query = ''; index = 'all'" />
      </div>
    </header>
    <div :class="compact ? 'atlas-compact' : 'atlas-layout'">
      <ToggleGroupRoot v-if="!compact" class="atlas-nav" type="single" :aria-label="$ui('页面分组')" :model-value="index" @update:model-value="select">
        <ToggleGroupItem v-for="group in groups" :key="group.id" :value="group.id" :data-group="group.id" data-ui="choice">
          <span>{{ group.title }}</span><small>{{ group.links.length }}</small>
        </ToggleGroupItem>
      </ToggleGroupRoot>
      <div class="atlas-body">
        <section v-if="index === 'all' && !query && !compact" class="atlas-cover">
          <img :src="town" alt="" fetchpriority="high" decoding="async">
          <div>
            <h2>从这里出发</h2>
            <div>
              <RouterLink to="/room/settings"><TsIcon name="settings" :size="16" />房间设置</RouterLink>
              <RouterLink to="/editor"><TsIcon name="penLine" :size="16" />创作</RouterLink>
              <RouterLink to="/download"><TsIcon name="download" :size="16" />下载</RouterLink>
              <RouterLink to="/user-center"><TsIcon name="user" :size="16" />我的</RouterLink>
            </div>
          </div>
        </section>
        <section v-for="group in visible" :key="group.id" class="atlas-group">
          <h2>{{ group.title }}</h2>
          <div class="atlas-links">
            <component :is="link[3] ? 'a' : 'RouterLink'" v-for="link in group.links" :key="link[0]" v-bind="link[3] ? { href: link[0], 'data-native-navigation': '' } : { to: link[0] }">
              <TsIcon v-if="!compact" :name="link[1]" :size="18" />
              <span>{{ link[2] }}<small v-if="!compact">{{ link[0] }}</small></span>
              <TsIcon :name="link[3] ? 'arrowUpRight' : 'chevronRight'" :size="16" />
            </component>
          </div>
        </section>
        <div v-if="!visible.length" class="atlas-empty" role="status">
          <TsIcon name="search" :size="26" />
          <p>没有匹配的页面</p>
          <TsButton @click="query = ''; index = 'all'">显示全部</TsButton>
        </div>
      </div>
    </div>
  </main>
</template>
