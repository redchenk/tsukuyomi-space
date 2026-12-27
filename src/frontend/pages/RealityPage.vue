<script setup>
import { computed, ref, watch } from 'vue';
import afdianSupportImage from '../../../assets/images/support/afdian-redchenk.jpg';

const props = defineProps({
  lang: { type: String, required: true },
  t: { type: Object, required: true }
});

import { useRoute } from 'vue-router';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsIcon from '../components/TsIcon.vue';
import train from '../assets/commons/train.webp';

const route = useRoute();
const expanded = ref('');
const repo = 'https://github.com/redchenk/tsukuyomi-space';
watch(() => route.hash, hash => { expanded.value = hash.slice(1); }, { immediate: true });

const isJa = computed(() => props.lang === 'ja');
const isEnglish = computed(() => props.lang === 'en');

const privacyHeaders = computed(() => isEnglish.value ? ['Data type', 'Purpose', 'Storage and notes'] : isJa.value
  ? ['\u30c7\u30fc\u30bf\u7a2e\u5225', '\u5229\u7528\u76ee\u7684', '\u4fdd\u5b58\u5834\u6240\u3068\u8aac\u660e']
  : ['\u6570\u636e\u7c7b\u578b', '\u4f7f\u7528\u76ee\u7684', '\u4fdd\u5b58\u4f4d\u7f6e\u4e0e\u8bf4\u660e']);

const privacyRows = computed(() => isEnglish.value ? [
  {
    "type": "Account information",
    "purpose": "Registration, sign-in, account display and access permissions.",
    "storage": "Includes your username, email, password hash, role and creation date. Passwords are not stored in plain text."
  },
  {
    "type": "Articles and messages",
    "purpose": "Displaying submissions, comments and messages, moderation and community interactions.",
    "storage": "Published content may be visible to other visitors. Administrators can review, manage and delete it."
  },
  {
    "type": "Visit statistics",
    "purpose": "Understanding page-visit trends and maintaining site reliability.",
    "storage": "Used for site statistics, not advertising profiles or cross-site tracking."
  },
  {
    "type": "Room settings",
    "purpose": "Saving Live2D model positions, chat history, and chat/voice service preferences.",
    "storage": "Settings are saved in localStorage and guest memories in IndexedDB. Signed-in conversations and long-term memories are stored privately by account on this site’s server and can be managed in Room Settings."
  },
  {
    "type": "Third-party API configuration",
    "purpose": "Connecting the chat or voice services you choose for the room.",
    "storage": "Avoid saving API keys on shared devices. The site does not publish your keys on public pages."
  }
] : isJa.value ? [
  {
    type: '\u30a2\u30ab\u30a6\u30f3\u30c8\u60c5\u5831',
    purpose: '\u767b\u9332\u3001\u30ed\u30b0\u30a4\u30f3\u3001\u30e6\u30fc\u30b6\u30fc\u30bb\u30f3\u30bf\u30fc\u8868\u793a\u3001\u6a29\u9650\u5224\u5b9a\u306b\u4f7f\u7528\u3057\u307e\u3059\u3002',
    storage: '\u30e6\u30fc\u30b6\u30fc\u540d\u3001\u30e1\u30fc\u30eb\u3001\u6697\u53f7\u5316\u3055\u308c\u305f\u30d1\u30b9\u30ef\u30fc\u30c9\u3001\u30ed\u30fc\u30eb\u3001\u4f5c\u6210\u65e5\u6642\u3092\u542b\u307f\u307e\u3059\u3002\u30d1\u30b9\u30ef\u30fc\u30c9\u306f\u5e73\u6587\u3067\u4fdd\u5b58\u3057\u307e\u305b\u3093\u3002'
  },
  {
    type: '\u8a18\u4e8b\u3068\u30e1\u30c3\u30bb\u30fc\u30b8',
    purpose: '\u6295\u7a3f\u3001\u30b3\u30e1\u30f3\u30c8\u3001\u30e1\u30c3\u30bb\u30fc\u30b8\u5be9\u67fb\u3001\u30b5\u30a4\u30c8\u5185\u4ea4\u6d41\u306e\u8868\u793a\u306b\u4f7f\u7528\u3057\u307e\u3059\u3002',
    storage: '\u516c\u958b\u30b3\u30f3\u30c6\u30f3\u30c4\u306f\u4ed6\u306e\u8a2a\u554f\u8005\u306b\u898b\u3048\u308b\u5834\u5408\u304c\u3042\u308a\u307e\u3059\u3002\u7ba1\u7406\u8005\u306f\u5be9\u67fb\u3001\u7ba1\u7406\u3001\u524a\u9664\u6a29\u9650\u3092\u4fdd\u6301\u3057\u307e\u3059\u3002'
  },
  {
    type: '\u30a2\u30af\u30bb\u30b9\u7d71\u8a08',
    purpose: '\u30da\u30fc\u30b8\u306e\u30a2\u30af\u30bb\u30b9\u50be\u5411\u3092\u628a\u63e1\u3057\u3001\u30b5\u30a4\u30c8\u306e\u5b89\u5b9a\u6027\u3092\u7dad\u6301\u3059\u308b\u305f\u3081\u306b\u4f7f\u7528\u3057\u307e\u3059\u3002',
    storage: '\u30b5\u30a4\u30c8\u7d71\u8a08\u30c7\u30fc\u30bf\u304c\u4e2d\u5fc3\u3067\u3001\u5e83\u544a\u30d7\u30ed\u30d5\u30a1\u30a4\u30ea\u30f3\u30b0\u3084\u30af\u30ed\u30b9\u30b5\u30a4\u30c8\u30c8\u30e9\u30c3\u30ad\u30f3\u30b0\u306b\u306f\u4f7f\u7528\u3057\u307e\u305b\u3093\u3002'
  },
  {
    type: '\u30eb\u30fc\u30e0\u306e\u30ed\u30fc\u30ab\u30eb\u8a2d\u5b9a',
    purpose: 'Live2D \u30eb\u30fc\u30e0\u306e\u30e2\u30c7\u30eb\u4f4d\u7f6e\u3001\u30c1\u30e3\u30c3\u30c8\u5c65\u6b74\u3001LLM/TTS \u8a2d\u5b9a\u306a\u3069\u306e\u500b\u4eba\u4f53\u9a13\u8a2d\u5b9a\u306e\u4fdd\u5b58\u306b\u4f7f\u7528\u3057\u307e\u3059\u3002',
    storage: '設定は localStorage、ゲストの会話記憶は IndexedDB に保存します。ログイン利用者の会話と長期記憶はアカウント別に当サイトのサーバーへ保存し、設定画面で管理できます。'
  },
  {
    type: '\u30b5\u30fc\u30c9\u30d1\u30fc\u30c6\u30a3 API \u8a2d\u5b9a',
    purpose: '\u30e6\u30fc\u30b6\u30fc\u304c\u30eb\u30fc\u30e0\u306e\u30c1\u30e3\u30c3\u30c8\u3084\u97f3\u58f0\u30b5\u30fc\u30d3\u30b9\u3092\u81ea\u5206\u3067\u8a2d\u5b9a\u3059\u308b\u305f\u3081\u306b\u4f7f\u7528\u3057\u307e\u3059\u3002',
    storage: '\u516c\u5171\u7aef\u672b\u306b API Key \u3092\u4fdd\u5b58\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002\u30b5\u30a4\u30c8\u304c\u3042\u306a\u305f\u306e\u30ad\u30fc\u3092\u516c\u958b\u30da\u30fc\u30b8\u306b\u66f8\u304d\u8fbc\u3080\u3053\u3068\u306f\u3042\u308a\u307e\u305b\u3093\u3002'
  }
] : [
  {
    type: '\u8d26\u53f7\u4fe1\u606f',
    purpose: '\u7528\u4e8e\u6ce8\u518c\u3001\u767b\u5f55\u3001\u7528\u6237\u4e2d\u5fc3\u5c55\u793a\u4e0e\u6743\u9650\u5224\u65ad\u3002',
    storage: '\u5305\u62ec\u7528\u6237\u540d\u3001\u90ae\u7bb1\u3001\u52a0\u5bc6\u540e\u7684\u5bc6\u7801\u3001\u89d2\u8272\u4e0e\u521b\u5efa\u65f6\u95f4\u3002\u5bc6\u7801\u4e0d\u4f1a\u4ee5\u660e\u6587\u4fdd\u5b58\u3002'
  },
  {
    type: '\u6587\u7ae0\u4e0e\u7559\u8a00',
    purpose: '\u7528\u4e8e\u5c55\u793a\u6295\u7a3f\u3001\u8bc4\u8bba\u3001\u7559\u8a00\u5ba1\u6838\u548c\u7ad9\u5185\u4e92\u52a8\u3002',
    storage: '\u516c\u5f00\u53d1\u5e03\u7684\u5185\u5bb9\u53ef\u80fd\u88ab\u5176\u4ed6\u8bbf\u5ba2\u770b\u5230\uff1b\u540e\u53f0\u4fdd\u7559\u5ba1\u6838\u3001\u7ba1\u7406\u548c\u5220\u9664\u80fd\u529b\u3002'
  },
  {
    type: '\u8bbf\u95ee\u7edf\u8ba1',
    purpose: '\u7528\u4e8e\u4e86\u89e3\u9875\u9762\u8bbf\u95ee\u8d8b\u52bf\u3001\u7ef4\u62a4\u7ad9\u70b9\u7a33\u5b9a\u6027\u3002',
    storage: '\u4ee5\u7ad9\u70b9\u7edf\u8ba1\u6570\u636e\u4e3a\u4e3b\uff0c\u4e0d\u7528\u4e8e\u5e7f\u544a\u753b\u50cf\u6216\u8de8\u7ad9\u8ffd\u8e2a\u3002'
  },
  {
    type: '\u623f\u95f4\u672c\u5730\u8bbe\u7f6e',
    purpose: '\u7528\u4e8e\u4fdd\u5b58 Live2D \u623f\u95f4\u7684\u6a21\u578b\u4f4d\u7f6e\u3001\u804a\u5929\u5386\u53f2\u3001LLM/TTS \u914d\u7f6e\u7b49\u4e2a\u4eba\u4f53\u9a8c\u8bbe\u7f6e\u3002',
    storage: '设置保存在 localStorage，访客长期记忆保存在 IndexedDB；登录用户的会话与长期记忆按账号私有保存在本站服务器，可在房间设置中管理。'
  },
  {
    type: '\u7b2c\u4e09\u65b9\u63a5\u53e3\u914d\u7f6e',
    purpose: '\u7528\u4e8e\u7528\u6237\u81ea\u884c\u914d\u7f6e\u623f\u95f4\u804a\u5929\u6216\u8bed\u97f3\u670d\u52a1\u3002',
    storage: '\u8bf7\u4e0d\u8981\u5728\u516c\u5171\u8bbe\u5907\u4fdd\u5b58 API Key\u3002\u7ad9\u70b9\u4e0d\u4f1a\u4e3b\u52a8\u5c06\u4f60\u7684\u5bc6\u94a5\u5199\u5165\u516c\u5f00\u9875\u9762\u3002'
  }
]);

const rightsCards = computed(() => isEnglish.value ? [{ title: props.t.realityRightsAccess, items: ["After signing in, you can view basic account information in the User Center.", "To request a correction to public content, include a link to the affected page."] }, { title: props.t.realityRightsDelete, items: ["You can request deletion of your messages, articles or account-related data.", "You can remove local room settings by clearing this site\u2019s data in your browser."] }, { title: props.t.realityRightsSecurity, items: ["Report XSS, unauthorized access or sensitive-data exposure through GitHub Issues or the repository\u2019s contact details.", "Do not publish real keys, passwords, tokens or anyone else\u2019s private information in a report."] }] : isJa.value ? [
  {
    title: props.t.realityRightsAccess,
    items: [
      '\u30ed\u30b0\u30a4\u30f3\u5f8c\u3001\u30e6\u30fc\u30b6\u30fc\u30bb\u30f3\u30bf\u30fc\u3067\u57fa\u672c\u30a2\u30ab\u30a6\u30f3\u30c8\u60c5\u5831\u3092\u78ba\u8a8d\u3067\u304d\u307e\u3059\u3002',
      '\u516c\u958b\u30b3\u30f3\u30c6\u30f3\u30c4\u306b\u8aa4\u308a\u3092\u898b\u3064\u3051\u305f\u5834\u5408\u3001\u30ea\u30f3\u30af\u3092\u63d0\u4f9b\u3057\u3066\u4fee\u6b63\u3092\u7533\u8acb\u3067\u304d\u307e\u3059\u3002'
    ]
  },
  {
    title: props.t.realityRightsDelete,
    items: [
      '\u81ea\u5206\u304c\u6295\u7a3f\u3057\u305f\u30e1\u30c3\u30bb\u30fc\u30b8\u3001\u8a18\u4e8b\u3001\u30a2\u30ab\u30a6\u30f3\u30c8\u95a2\u9023\u30c7\u30fc\u30bf\u306e\u524a\u9664\u3092\u7533\u8acb\u3067\u304d\u307e\u3059\u3002',
      '\u30d6\u30e9\u30a6\u30b6\u306e\u30ed\u30fc\u30ab\u30eb\u30eb\u30fc\u30e0\u8a2d\u5b9a\u306f\u3001\u30b5\u30a4\u30c8\u30c7\u30fc\u30bf\u3092\u6d88\u53bb\u3059\u308b\u3053\u3068\u3067\u81ea\u5206\u3067\u524a\u9664\u3067\u304d\u307e\u3059\u3002'
    ]
  },
  {
    title: props.t.realityRightsSecurity,
    items: [
      'XSS\u3001\u6a29\u9650\u30d0\u30a4\u30d1\u30b9\u3001\u6a5f\u5bc6\u60c5\u5831\u6f0f\u6d29\u306a\u3069\u306e\u30ea\u30b9\u30af\u3092\u767a\u898b\u3057\u305f\u5834\u5408\u306f\u3001GitHub Issues \u307e\u305f\u306f\u30ea\u30dd\u30b8\u30c8\u30ea\u306e\u9023\u7d61\u5148\u304b\u3089\u5831\u544a\u3057\u3066\u304f\u3060\u3055\u3044\u3002',
      '\u5831\u544a\u6642\u306b\u5b9f\u969b\u306e\u30ad\u30fc\u3001\u30d1\u30b9\u30ef\u30fc\u30c9\u3001\u30c8\u30fc\u30af\u30f3\u3001\u4ed6\u4eba\u306e\u30d7\u30e9\u30a4\u30d0\u30b7\u30fc\u3092\u516c\u958b\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002'
    ]
  }
] : [
  {
    title: props.t.realityRightsAccess,
    items: [
      '\u767b\u5f55\u540e\u53ef\u5728\u7528\u6237\u4e2d\u5fc3\u67e5\u770b\u57fa\u7840\u8d26\u53f7\u4fe1\u606f\u3002',
      '\u53d1\u73b0\u516c\u5f00\u5185\u5bb9\u6709\u8bef\u65f6\uff0c\u53ef\u4ee5\u63d0\u4f9b\u94fe\u63a5\u7533\u8bf7\u66f4\u6b63\u3002'
    ]
  },
  {
    title: props.t.realityRightsDelete,
    items: [
      '\u4f60\u53ef\u4ee5\u7533\u8bf7\u5220\u9664\u81ea\u5df1\u53d1\u5e03\u7684\u7559\u8a00\u3001\u6295\u7a3f\u6216\u8d26\u53f7\u76f8\u5173\u6570\u636e\u3002',
      '\u6d4f\u89c8\u5668\u672c\u5730\u623f\u95f4\u8bbe\u7f6e\u53ef\u901a\u8fc7\u6e05\u7406\u7ad9\u70b9\u6570\u636e\u81ea\u884c\u5220\u9664\u3002'
    ]
  },
  {
    title: props.t.realityRightsSecurity,
    items: [
      '\u5982\u53d1\u73b0 XSS\u3001\u8d8a\u6743\u3001\u654f\u611f\u4fe1\u606f\u6cc4\u9732\u7b49\u98ce\u9669\uff0c\u8bf7\u901a\u8fc7 GitHub Issues \u6216\u4ed3\u5e93\u8054\u7cfb\u65b9\u5f0f\u62a5\u544a\u3002',
      '\u62a5\u544a\u65f6\u8bf7\u907f\u514d\u516c\u5f00\u771f\u5b9e\u5bc6\u94a5\u3001\u5bc6\u7801\u3001\u4ee4\u724c\u548c\u4ed6\u4eba\u9690\u79c1\u3002'
    ]
  }
]);

const noticePrefixes = computed(() => isEnglish.value ? { virtual: 'Virtual characters: ', links: 'External links: ', update: 'Updates: ' } : isJa.value
  ? {
      virtual: '\u30d0\u30fc\u30c1\u30e3\u30eb\u30ad\u30e3\u30e9\u30af\u30bf\u30fc\u30b3\u30f3\u30c6\u30f3\u30c4\uff1a',
      links: '\u5916\u90e8\u30ea\u30f3\u30af\uff1a',
      update: '\u58f0\u660e\u306e\u66f4\u65b0\uff1a'
    }
  : {
      virtual: '\u865a\u62df\u89d2\u8272\u5185\u5bb9\uff1a',
      links: '\u5916\u90e8\u94fe\u63a5\uff1a',
      update: '\u58f0\u660e\u66f4\u65b0\uff1a'
    });
</script>

<template>
  <main data-ui-layout="content" class="page edition-page reality-page">
    <header class="section-heading">
      <TsSectionHeading :title="t.realityTitle" prefix="Project" section="Reality" />
      <div class="heading-tools"><RouterLink class="inner-return" to="/hub"><TsIcon name="home" :size="16" />回到大厅</RouterLink></div>
    </header>
    <div class="reality-grid">
      <img :src="train" width="920" height="980" fetchpriority="high" decoding="async" :alt="$ui('樱花树下的湖畔车站')">
      <div>
        <section id="contact" class="reality-group">
          <h2>联系项目</h2>
          <p>项目反馈请附上页面、设备和复现步骤，记得隐藏个人信息。</p>
          <div class="project-links">
            <a :href="repo" target="_blank" rel="noopener noreferrer"><TsIcon name="code" :size="16" />源代码<TsIcon name="arrowUpRight" :size="14" /></a>
            <a :href="repo + '/issues'" target="_blank" rel="noopener noreferrer"><TsIcon name="message" :size="16" />提交反馈<TsIcon name="arrowUpRight" :size="14" /></a>
            <RouterLink to="/plaza"><TsIcon name="messages" :size="16" />社区讨论</RouterLink>
          </div>
        </section>
        <section id="support" class="reality-group">
          <h2>支持月读</h2>
          <p>分享作品、整理资料，或者从项目里认领一个小问题。</p>
          <div class="project-links">
            <RouterLink to="/editor"><TsIcon name="penLine" :size="16" />写一篇文章</RouterLink>
            <RouterLink :to="{ hash: expanded === 'support' ? '' : '#support' }" :aria-expanded="expanded === 'support'" aria-controls="support-info">
              <TsIcon name="heart" :size="16" />查看支持方式<TsIcon name="chevronDown" :size="14" />
            </RouterLink>
          </div>
          <div id="support-info" v-if="expanded === 'support'" class="reality-extra">
            <div class="reality-support-card">
              <a
                class="reality-support-image-link"
                href="https://www.ifdian.net/a/redchenk?utm_source=copylink&utm_medium=link"
                target="_blank"
                rel="noopener noreferrer"
                :aria-label="t.realitySupportAction"
              >
                <img
                  class="reality-support-image"
                  :src="afdianSupportImage"
                  :alt="t.realitySupportImageAlt"
                  width="750"
                  height="1032"
                  loading="lazy"
                  decoding="async"
                  data-image-bloom
                >
              </a>
              <div class="reality-support-copy">
                <h3>{{ t.realitySupportTitle }}</h3>
                <p>{{ t.realitySupportLead }}</p>
                <a
                  class="reality-btn"
                  href="https://www.ifdian.net/a/redchenk?utm_source=copylink&utm_medium=link"
                  target="_blank"
                  rel="noopener noreferrer"
                >{{ t.realitySupportAction }}</a>
                <small>{{ t.realitySupportNote }}</small>
              </div>
            </div>
          </div>
        </section>
        <section id="privacy" class="reality-group">
          <h2>隐私与权利</h2>
          <p>查阅数据使用范围，管理自己的信息和作品。</p>
          <div class="project-links">
            <RouterLink to="/privacy"><TsIcon name="shield" :size="16" />隐私政策</RouterLink>
            <RouterLink to="/user-center"><TsIcon name="user" :size="16" />账号中心</RouterLink>
            <RouterLink to="/delete-account"><TsIcon name="lock" :size="16" />申请注销</RouterLink>
          </div>
        </section>
        <section id="notice" class="reality-group">
          <h2>站点说明</h2>
          <p>《超时空辉夜姬！》非官方同人社区。素材权利归原权利人所有。</p>
          <div class="project-links">
            <RouterLink :to="{ hash: expanded === 'project-info' ? '' : '#project-info' }" :aria-expanded="expanded === 'project-info'" aria-controls="project-info">
              <TsIcon name="info" :size="16" />关于月读
            </RouterLink>
            <a href="https://www.cho-kaguyahime.com/" target="_blank" rel="noopener noreferrer"><TsIcon name="compass" :size="16" />作品官网<TsIcon name="arrowUpRight" :size="14" /></a>
          </div>
        </section>
      </div>
    </div>
    <div class="reality-more">
      <details class="reality-extra" :open="expanded === 'contact'">
        <summary>{{ t.realityContactTitle }}<TsIcon name="chevronDown" :size="16" /></summary>
        <p>{{ t.realityContactLead }}</p>
        <div class="reality-card-grid reality-3col">
          <article class="reality-card">
            <h3>{{ t.realityContactRepo }}</h3>
            <p>{{ t.realityContactRepoDesc }}</p>
          </article>
          <article class="reality-card">
            <h3>{{ t.realityContactIssues }}</h3>
            <p>{{ t.realityContactIssuesDesc }}</p>
          </article>
          <article class="reality-card">
            <h3>{{ t.realityContactPlaza }}</h3>
            <p>{{ t.realityContactPlazaDesc }}</p>
          </article>
        </div>
      </details>
      <details class="reality-extra" :open="expanded === 'privacy'">
        <summary>{{ t.realityPrivacyTitle }}<TsIcon name="chevronDown" :size="16" /></summary>
        <p>{{ t.realityPrivacyLead }}</p>
        <table class="reality-data-table">
          <thead>
            <tr>
              <th v-for="header in privacyHeaders" :key="header">{{ header }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in privacyRows" :key="row.type">
              <td>{{ row.type }}</td>
              <td>{{ row.purpose }}</td>
              <td>{{ row.storage }}</td>
            </tr>
          </tbody>
        </table>
            <h2>{{ t.realityRightsTitle }}</h2>
            <p class="reality-section-lead">{{ t.realityRightsLead }}</p>
        <div class="reality-card-grid reality-3col">
          <article v-for="card in rightsCards" :key="card.title" class="reality-card">
            <h3>{{ card.title }}</h3>
            <ul class="reality-policy-list">
              <li v-for="item in card.items" :key="item">{{ item }}</li>
            </ul>
          </article>
        </div>
      </details>
      <details id="project-info" class="reality-extra" :open="expanded === 'project-info'">
        <summary>{{ t.realityNoticeTitle }}<TsIcon name="chevronDown" :size="16" /></summary>
        <p>{{ t.realitySubtitle }}</p>
            <p class="reality-section-lead">{{ t.realityNoticeLead }}</p>
        <div class="reality-statement">
          <p><strong>{{ noticePrefixes.virtual }}</strong>{{ t.realityNoticeVirtual }}</p>
          <p><strong>{{ noticePrefixes.links }}</strong>{{ t.realityNoticeLinks }}</p>
          <p><strong>{{ noticePrefixes.update }}</strong>{{ t.realityNoticeUpdate }}</p>
        </div>
        <div class="reality-source-note">
          <p v-if="isEnglish">Local semantic memory uses <a href="https://huggingface.co/BAAI/bge-small-zh-v1.5" target="_blank" rel="noopener noreferrer">BGE</a>, <a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener noreferrer">ONNX Runtime</a> and <a href="https://github.com/asg017/sqlite-vec" target="_blank" rel="noopener noreferrer">sqlite-vec</a>. Vectors and evidence scoring stay on the server. Relationship progress is a fictional interaction record; your selected chat provider still generates replies.</p>
          <p v-else-if="!isJa">本地语义记忆感谢 <a href="https://huggingface.co/BAAI/bge-small-zh-v1.5" target="_blank" rel="noopener noreferrer">BGE</a>、<a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener noreferrer">ONNX Runtime</a> 与 <a href="https://github.com/asg017/sqlite-vec" target="_blank" rel="noopener noreferrer">sqlite-vec</a>。向量和证据评分仅在服务器本地计算。好感度是角色互动记录，聊天回复仍由你配置的模型生成。</p>
          <p v-if="isEnglish">
            <strong>Long-term memory credits:</strong> The chat room uses the open-source <a href="https://github.com/mem0ai/mem0" target="_blank" rel="noopener noreferrer">Mem0</a> SDK (Apache-2.0). Signed-in chat memories and the retrieval index are stored privately on this site's server; relevant excerpts are sent to your selected chat model. We do not use Mem0's cloud service. Guest memories stay in this browser. You can disable, edit or delete memories in Room Settings.
          </p>
          <p v-else-if="!isJa">
            <strong>长期记忆致谢：</strong>感谢 <a href="https://github.com/mem0ai/mem0" target="_blank" rel="noopener noreferrer">Mem0</a>（Apache-2.0）提供开源记忆能力。Room 将其 SDK 直接封装进后端：登录用户的对话记忆及检索索引私有保存在本站服务器，相关片段会发送给你选择的聊天模型；不使用 Mem0 云服务。访客记忆保存在当前浏览器，可在房间设置中关闭、编辑或删除记忆。
          </p>
          <p v-else>
            <strong>長期記憶への謝辞：</strong><a href="https://github.com/mem0ai/mem0" target="_blank" rel="noopener noreferrer">Mem0</a>（Apache-2.0）の開発者に感謝します。Room は SDK をバックエンドに組み込み、ログイン利用者の会話記憶と検索索引を当サイトのサーバーに非公開で保存します。関連する抜粋は選択した会話モデルに送信されます。Mem0 のクラウドサービスは使用しません。ゲストの記憶はブラウザに保存され、Room 設定で無効化・編集・削除できます。
          </p>
          <p v-if="isEnglish">
            <strong>Materials and copyright:</strong> Visuals, characters and music related to Cosmic Princess Kaguya belong to their respective rights holders. This non-commercial site exists for personal interest and community exchange.
          </p>
          <p v-else-if="!isJa">
            <strong>素材与版权：</strong>本站使用《超时空辉夜姬》相关视觉、角色与音乐素材，版权归原著及相关权利方所有；本站为非盈利性质，仅用于个人兴趣展示与交流。
          </p>
          <p v-else>
            <strong>素材と著作権：</strong>本サイトで使用している「超時空輝夜姫」関連のビジュアル、キャラクター、音楽素材の権利は原著作権者および関連権利者に帰属します。本サイトは非営利の個人展示・交流目的です。
          </p>
          <p v-if="isEnglish">
            <strong>Live2D model source:</strong> The site model comes from the <a href="https://space.bilibili.com/3546783265327964?spm_id_from=333.337.0.0" target="_blank" rel="noopener noreferrer">Xuexiong Project</a> on Bilibili and remains the property of its creators and rights holders.
          </p>
          <p v-else-if="!isJa">
            <strong>Live2D 模型来源：</strong>站内 Live2D 模型来自 B 站 <a href="https://space.bilibili.com/3546783265327964?spm_id_from=333.337.0.0" target="_blank" rel="noopener noreferrer">雪熊企划</a>，模型版权归原作者及相关权利方所有。
          </p>
          <p v-else>
            <strong>Live2D モデル出典：</strong>サイト内の Live2D モデルは Bilibili の <a href="https://space.bilibili.com/3546783265327964?spm_id_from=333.337.0.0" target="_blank" rel="noopener noreferrer">雪熊企划</a> に由来し、モデルの権利は原作者および関連権利者に帰属します。
          </p>
          <p v-if="isEnglish">
            <strong>Site companion credits:</strong> The Yachiyo pet in the lower-right corner comes from <a href="https://petdex.dev/zh/pets/yachiyo" target="_blank" rel="noopener noreferrer">Petdex / Yachiyo</a>. Refer to its Petdex page for attribution and usage terms.
          </p>
          <p v-else-if="!isJa">
            <strong>网页宠物来源：</strong>右下角 Yachiyo 宠物来自 <a href="https://petdex.dev/zh/pets/yachiyo" target="_blank" rel="noopener noreferrer">Petdex / Yachiyo</a>，请以 Petdex 页面标注的来源与使用说明为准。
          </p>
          <p v-else>
            <strong>Webペット出典：</strong>右下の Yachiyo ペットは <a href="https://petdex.dev/zh/pets/yachiyo" target="_blank" rel="noopener noreferrer">Petdex / Yachiyo</a> に由来します。出典と利用条件は Petdex のページ表記に従います。
          </p>
          <p v-if="isEnglish">
            <strong>Music player credits:</strong> The Agent OS music app and the site's NetEase player reference <a href="https://github.com/firefly20041001/yachiyo" target="_blank" rel="noopener noreferrer">firefly20041001/Yachiyo</a> (Apache-2.0). The web player's limited QR and playback protocols reference <a href="https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced" target="_blank" rel="noopener noreferrer">api-enhanced</a> (MIT); QR encoding uses <a href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener noreferrer">qrcode-generator</a> (MIT).
          </p>
          <p v-else-if="!isJa">
            <strong>Agent OS 音乐 App 技术来源：</strong>Agent OS 音乐 App 与全站网易云播放器参考 <a href="https://github.com/firefly20041001/yachiyo" target="_blank" rel="noopener noreferrer">firefly20041001/Yachiyo</a>（Apache-2.0）。网页扫码与播放协议参考 <a href="https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced" target="_blank" rel="noopener noreferrer">api-enhanced</a>（MIT），二维码生成使用 <a href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener noreferrer">qrcode-generator</a>（MIT）。感谢这些开源项目。
          </p>
          <p v-else>
            <strong>Agent OS 音楽 App の技術出典：</strong>Agent OS の音楽 App とサイトの NetEase プレイヤーは <a href="https://github.com/firefly20041001/yachiyo" target="_blank" rel="noopener noreferrer">firefly20041001/Yachiyo</a>（Apache-2.0）を参考にしています。Web の QR と再生プロトコルは <a href="https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced" target="_blank" rel="noopener noreferrer">api-enhanced</a>（MIT）、QR 生成は <a href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener noreferrer">qrcode-generator</a>（MIT）に基づきます。
          </p>
          <p v-if="isEnglish">
            <strong>Frontend credits:</strong> Some front-end techniques used by this site, including smooth client-side page transitions, Markdown editing enhancements and progressive image loading, were informed by <a href="https://github.com/LyraVoid/Shirone" target="_blank" rel="noopener noreferrer">LyraVoid/Shirone</a>. Refer to the original repository for its source and license information.
          </p>
          <p v-else-if="!isJa">
            <strong>开源技术参考：</strong>本站的无刷新平滑切页、Markdown 编辑增强和图片渐显加载等部分前端技术，参考了 <a href="https://github.com/LyraVoid/Shirone" target="_blank" rel="noopener noreferrer">LyraVoid/Shirone</a>；原项目的代码与许可证信息请以其仓库说明为准。
          </p>
          <p v-else>
            <strong>オープンソース技術の参考元：</strong>本サイトのシームレスなページ遷移、Markdown 編集機能の拡張、画像のプログレッシブ読み込みなど、一部のフロントエンド技術は <a href="https://github.com/LyraVoid/Shirone" target="_blank" rel="noopener noreferrer">LyraVoid/Shirone</a> を参考にしています。ソースコードとライセンスの詳細は元のリポジトリをご確認ください。
          </p>
          <p v-if="isEnglish">
            <strong>Icon credits:</strong> Some interface icons use the open-source <a href="https://lucide.dev/" target="_blank" rel="noopener noreferrer">Lucide</a> icon set under its license.
          </p>
          <p v-else-if="!isJa">
            <strong>图标来源：</strong>站内部分界面图标使用 <a href="https://lucide.dev/" target="_blank" rel="noopener noreferrer">Lucide</a> 开源图标集，遵循其开源许可证。
          </p>
          <p v-else>
            <strong>アイコン：</strong>一部のUIアイコンには <a href="https://lucide.dev/" target="_blank" rel="noopener noreferrer">Lucide</a> のオープンソースアイコンを使用しています。
          </p>
        </div>
      </details>
    </div>
  </main>
</template>
