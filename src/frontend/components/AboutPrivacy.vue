<script setup>
import { computed } from 'vue';
import { useMediaQuery } from '@vueuse/core';

const props = defineProps({ lang: String, t: Object });
const compact = useMediaQuery('(max-width: 650px)');
const isJa = computed(() => props.lang === 'ja');
const isEnglish = computed(() => props.lang === 'en');

const privacyHeaders = computed(() => isEnglish.value ? ['Data type', 'Purpose', 'Storage and notes'] : isJa.value
  ? ['データ種別', '利用目的', '保存場所と説明']
  : ['数据类型', '使用目的', '保存位置与说明']);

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
    type: 'アカウント情報',
    purpose: '登録、ログイン、ユーザーセンター表示、権限判定に使用します。',
    storage: 'ユーザー名、メール、暗号化されたパスワード、ロール、作成日時を含みます。パスワードは平文で保存しません。'
  },
  {
    type: '記事とメッセージ',
    purpose: '投稿、コメント、メッセージ審査、サイト内交流の表示に使用します。',
    storage: '公開コンテンツは他の訪問者に見える場合があります。管理者は審査、管理、削除権限を保持します。'
  },
  {
    type: 'アクセス統計',
    purpose: 'ページのアクセス傾向を把握し、サイトの安定性を維持するために使用します。',
    storage: 'サイト統計データが中心で、広告プロファイリングやクロスサイトトラッキングには使用しません。'
  },
  {
    type: 'ルームのローカル設定',
    purpose: 'Live2D ルームのモデル位置、チャット履歴、LLM/TTS 設定などの個人体験設定の保存に使用します。',
    storage: '設定は localStorage、ゲストの会話記憶は IndexedDB に保存します。ログイン利用者の会話と長期記憶はアカウント別に当サイトのサーバーへ保存し、設定画面で管理できます。'
  },
  {
    type: 'サードパーティ API 設定',
    purpose: 'ユーザーがルームのチャットや音声サービスを自分で設定するために使用します。',
    storage: '公共端末に API Key を保存しないでください。サイトがあなたのキーを公開ページに書き込むことはありません。'
  }
] : [
  {
    type: '账号信息',
    purpose: '用于注册、登录、用户中心展示与权限判断。',
    storage: '包括用户名、邮箱、加密后的密码、角色与创建时间。密码不会以明文保存。'
  },
  {
    type: '文章与留言',
    purpose: '用于展示投稿、评论、留言审核和站内互动。',
    storage: '公开发布的内容可能被其他访客看到；后台保留审核、管理和删除能力。'
  },
  {
    type: '访问统计',
    purpose: '用于了解页面访问趋势、维护站点稳定性。',
    storage: '以站点统计数据为主，不用于广告画像或跨站追踪。'
  },
  {
    type: '房间本地设置',
    purpose: '用于保存 Live2D 房间的模型位置、聊天历史、LLM/TTS 配置等个人体验设置。',
    storage: '设置保存在 localStorage，访客长期记忆保存在 IndexedDB；登录用户的会话与长期记忆按账号私有保存在本站服务器，可在房间设置中管理。'
  },
  {
    type: '第三方接口配置',
    purpose: '用于用户自行配置房间聊天或语音服务。',
    storage: '请不要在公共设备保存 API Key。站点不会主动将你的密钥写入公开页面。'
  }
]);

const rightsCards = computed(() => isEnglish.value ? [{ title: props.t.aboutRightsAccess, items: ["After signing in, you can view basic account information in the User Center.", "To request a correction to public content, include a link to the affected page."] }, { title: props.t.aboutRightsDelete, items: ["You can request deletion of your messages, articles or account-related data.", "You can remove local room settings by clearing this site’s data in your browser."] }, { title: props.t.aboutRightsSecurity, items: ["Report XSS, unauthorized access or sensitive-data exposure through GitHub Issues or the repository’s contact details.", "Do not publish real keys, passwords, tokens or anyone else’s private information in a report."] }] : isJa.value ? [
  {
    title: props.t.aboutRightsAccess,
    items: [
      'ログイン後、ユーザーセンターで基本アカウント情報を確認できます。',
      '公開コンテンツに誤りを見つけた場合、リンクを提供して修正を申請できます。'
    ]
  },
  {
    title: props.t.aboutRightsDelete,
    items: [
      '自分が投稿したメッセージ、記事、アカウント関連データの削除を申請できます。',
      'ブラウザのローカルルーム設定は、サイトデータを消去することで自分で削除できます。'
    ]
  },
  {
    title: props.t.aboutRightsSecurity,
    items: [
      'XSS、権限バイパス、機密情報漏洩などのリスクを発見した場合は、GitHub Issues またはリポジトリの連絡先から報告してください。',
      '報告時に実際のキー、パスワード、トークン、他人のプライバシーを公開しないでください。'
    ]
  }
] : [
  {
    title: props.t.aboutRightsAccess,
    items: [
      '登录后可在用户中心查看基础账号信息。',
      '发现公开内容有误时，可以提供链接申请更正。'
    ]
  },
  {
    title: props.t.aboutRightsDelete,
    items: [
      '你可以申请删除自己发布的留言、投稿或账号相关数据。',
      '浏览器本地房间设置可通过清理站点数据自行删除。'
    ]
  },
  {
    title: props.t.aboutRightsSecurity,
    items: [
      '如发现 XSS、越权、敏感信息泄露等风险，请通过 GitHub Issues 或仓库联系方式报告。',
      '报告时请避免公开真实密钥、密码、令牌和他人隐私。'
    ]
  }
]);
</script>

<template>
  <p>{{ t.aboutPrivacyLead }}</p>
  <dl v-if="compact" class="about-data-list">
    <div v-for="row in privacyRows" :key="row.type">
      <dt>{{ row.type }}</dt>
      <dd>{{ row.purpose }}</dd>
      <dd>{{ row.storage }}</dd>
    </div>
  </dl>
  <table v-else class="about-data-table">
    <thead>
      <tr>
        <th scope="col" v-for="header in privacyHeaders" :key="header">{{ header }}</th>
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
  <h2>{{ t.aboutRightsTitle }}</h2>
  <p>{{ t.aboutRightsLead }}</p>
  <div class="about-card-grid">
    <article v-for="card in rightsCards" :key="card.title">
      <h3>{{ card.title }}</h3>
      <ul class="about-policy-list">
        <li v-for="item in card.items" :key="item">{{ item }}</li>
      </ul>
    </article>
  </div>
</template>
