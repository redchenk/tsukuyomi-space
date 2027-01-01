<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AboutPrivacy from '../components/AboutPrivacy.vue';
import AboutCover from '../components/AboutCover.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsIcon from '../components/TsIcon.vue';
import afdianSupportImage from '../../../assets/images/support/afdian-redchenk.jpg';
import train from '../assets/commons/train.webp';
import paper from '../assets/commons/paper.webp';
import gate from '../assets/walk/gate.webp';
import light from '../assets/commons/light.webp';

const props = defineProps({ lang: String, t: Object });
const route = useRoute();
const router = useRouter();
const repo = 'https://github.com/redchenk/tsukuyomi-space';
const supportUrl = 'https://www.ifdian.net/a/redchenk?utm_source=copylink&utm_medium=link';
const expanded = computed(() => route.hash.slice(1));
function clearClosedHash(event) {
  const panel = event.currentTarget;
  if (!panel.open && expanded.value === panel.id) router.replace({ query: route.query, hash: '' });
}
function toggleSection(id) {
  return { query: route.query, hash: expanded.value === id ? '' : '#' + id };
}

const isJa = computed(() => props.lang === 'ja');
const isEnglish = computed(() => props.lang === 'en');

const noticePrefixes = computed(() => isEnglish.value ? { virtual: 'Virtual characters: ', links: 'External links: ' } : isJa.value
  ? {
      virtual: 'バーチャルキャラクターコンテンツ：',
      links: '外部リンク：'
    }
  : {
      virtual: '虚拟角色内容：',
      links: '外部链接：'
    });
</script>

<template>
  <main class="about-page" data-ui-layout="content">
    <AboutCover :repo="repo" />
    <div id="guide" class="page edition-page about-guide">
      <header class="section-heading">
        <TsSectionHeading :title="$ui('关于月读')" prefix="About" section="Tsukuyomi" />
        <nav class="about-links" aria-label="站点服务">
          <RouterLink to="/hub"><TsIcon name="home" :size="16" />中枢大厅</RouterLink>
          <RouterLink to="/pages"><TsIcon name="grid" :size="16" />全部页面</RouterLink>
          <RouterLink to="/online">正式站服务<TsIcon name="arrowUpRight" :size="14" /></RouterLink>
        </nav>
      </header>
      <div class="about-intro">
        <p>月读空间是《超时空辉夜姬！》的非官方同人社区。你可以在主舞台读一篇故事，在画廊分享一幅画，或是打开八千代的房间，聊聊今天。</p>
        <p>写下观影手记，画一间像素小屋，或向星海投递一封信。喜欢的作品可以先收藏，下次从「我的月读」接着看。公开发布前，请检查署名、图片授权和正文里的个人信息。</p>
      </div>
      <div class="about-grid">
        <section id="contact" class="about-card">
          <img :src="train" alt="" loading="lazy" decoding="async">
          <h2>联系项目</h2>
          <p>项目反馈请附上页面、设备和复现步骤，记得隐藏个人信息。</p>
          <div class="about-links">
            <a :href="repo" target="_blank" rel="noopener noreferrer"><TsIcon name="github" :size="16" />源代码</a>
            <a :href="repo + '/issues'" target="_blank" rel="noopener noreferrer"><TsIcon name="message" :size="16" />提交反馈</a>
            <RouterLink to="/plaza"><TsIcon name="messages" :size="16" />社区讨论</RouterLink>
            <a href="https://blog.redchenk.top/" target="_blank" rel="noopener noreferrer">Redchenk 的博客<TsIcon name="arrowUpRight" :size="14" /></a>
          </div>
        </section>
        <section id="support" class="about-card">
          <img :src="paper" alt="" loading="lazy" decoding="async">
          <h2>支持月读</h2>
          <p>分享作品、整理资料，或者从项目里认领一个小问题。</p>
          <div class="about-links">
            <RouterLink to="/editor"><TsIcon name="penLine" :size="16" />写一篇文章</RouterLink>
            <RouterLink :to="toggleSection('support')" :aria-expanded="expanded === 'support'" aria-controls="support-info">
              <TsIcon name="heart" :size="16" />查看支持方式<TsIcon name="chevronDown" :size="14" />
            </RouterLink>
          </div>
        </section>
        <div v-if="expanded === 'support'" id="support-info" class="about-support">
          <a :href="supportUrl" target="_blank" rel="noopener noreferrer" :aria-label="t.aboutSupportAction">
            <img :src="afdianSupportImage" :alt="t.aboutSupportImageAlt" width="750" height="1032" decoding="async">
          </a>
          <div>
            <p>{{ t.aboutSupportLead }}</p>
            <TsButtonLink :href="supportUrl" target="_blank" rel="noopener noreferrer">{{ t.aboutSupportAction }}<TsIcon name="arrowUpRight" :size="15" /></TsButtonLink>
            <small>{{ t.aboutSupportNote }}</small>
          </div>
        </div>
        <section class="about-card">
          <img :src="light" alt="" loading="lazy" decoding="async">
          <h2>隐私与权利</h2>
          <p>查阅数据使用范围，管理自己的信息和作品。</p>
          <div class="about-links">
            <RouterLink to="/privacy"><TsIcon name="shield" :size="16" />隐私政策</RouterLink>
            <RouterLink to="/user-center"><TsIcon name="user" :size="16" />账号中心</RouterLink>
            <RouterLink to="/delete-account"><TsIcon name="lock" :size="16" />申请注销</RouterLink>
            <RouterLink to="#privacy">{{ t.aboutPrivacyTitle }}<TsIcon name="arrowDown" :size="15" /></RouterLink>
          </div>
        </section>
        <section id="notice" class="about-card">
          <img :src="gate" alt="" loading="lazy" decoding="async">
          <h2>资料和图像</h2>
          <p>感谢原作团队和每一位分享作品、校对资料的读者。作品与角色版权归各自的权利人所有。百科中的出处可在资料索引查阅，房间内的 AI 对话属于生成内容。</p>
          <div class="about-links">
            <RouterLink to="/wiki?chapter=references"><TsIcon name="book" :size="16" />资料索引</RouterLink>
            <a href="https://www.cho-kaguyahime.com/" target="_blank" rel="noopener noreferrer">作品官网<TsIcon name="arrowUpRight" :size="14" /></a>
            <RouterLink to="#project-info">项目与致谢<TsIcon name="arrowDown" :size="15" /></RouterLink>
          </div>
        </section>
      </div>
      <details id="contact-info" class="about-extra" :open="expanded === 'contact'">
        <summary>{{ t.aboutContactTitle }}<TsIcon name="chevronDown" :size="16" /></summary>
        <p>{{ t.aboutContactLead }}</p>
        <div class="about-card-grid">
          <article>
            <h3>{{ t.aboutContactRepo }}</h3>
            <p>{{ t.aboutContactRepoDesc }}</p>
          </article>
          <article>
            <h3>{{ t.aboutContactIssues }}</h3>
            <p>{{ t.aboutContactIssuesDesc }}</p>
          </article>
          <article>
            <h3>{{ t.aboutContactPlaza }}</h3>
            <p>{{ t.aboutContactPlazaDesc }}</p>
          </article>
        </div>
      </details>
      <details id="privacy" class="about-extra" @toggle="clearClosedHash" :open="expanded === 'privacy'">
        <summary>{{ t.aboutPrivacyTitle }}<TsIcon name="chevronDown" :size="16" /></summary>
        <AboutPrivacy :lang="lang" :t="t" />
      </details>
      <details id="project-info" class="about-extra" @toggle="clearClosedHash" :open="expanded === 'project-info'">
        <summary>项目与致谢<TsIcon name="chevronDown" :size="16" /></summary>
        <h2>{{ t.aboutNoticeTitle }}</h2>
        <p>{{ t.aboutNoticeLead }}</p>
        <div class="about-statement">
          <p><strong>{{ noticePrefixes.virtual }}</strong>{{ t.aboutNoticeVirtual }}</p>
          <p><strong>{{ noticePrefixes.links }}</strong>{{ t.aboutNoticeLinks }}</p>
        </div>
        <div class="about-source-note">
          <p v-if="isEnglish">The floating record player, seasonal puzzle, interactive map, folding fans, photo journal and mobile album adapt <a href="https://blog.redchenk.top/" target="_blank" rel="noopener noreferrer">Redchenk’s blog</a>, based on <a href="https://github.com/MmzMing/my-blog" target="_blank" rel="noopener noreferrer">MmzMing / Firefly-Mod</a> (MIT).</p>
          <p v-else-if="isJa">レコードプレーヤー、四季のパズル、案内図、扇、旅日記とモバイル版のアルバムは、<a href="https://github.com/MmzMing/my-blog" target="_blank" rel="noopener noreferrer">MmzMing / Firefly-Mod</a>（MIT）をもとにした <a href="https://blog.redchenk.top/" target="_blank" rel="noopener noreferrer">Redchenk のブログ</a> から取り入れました。</p>
          <p v-else>唱片播放器、四季拼图、地图卡片、折扇、横向行记与手机画册沿用 <a href="https://blog.redchenk.top/" target="_blank" rel="noopener noreferrer">Redchenk 的博客</a>，基于 <a href="https://github.com/MmzMing/my-blog" target="_blank" rel="noopener noreferrer">MmzMing / Firefly-Mod</a>（MIT）改编。</p>
          <p v-if="isEnglish">Local semantic memory uses <a href="https://huggingface.co/BAAI/bge-small-zh-v1.5" target="_blank" rel="noopener noreferrer">BGE</a>, <a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener noreferrer">ONNX Runtime</a> and <a href="https://github.com/asg017/sqlite-vec" target="_blank" rel="noopener noreferrer">sqlite-vec</a>. Vectors and evidence scoring stay on the server. Relationship progress is a fictional interaction record; your selected chat provider still generates replies.</p>
          <p v-else-if="!isJa">本地语义记忆感谢 <a href="https://huggingface.co/BAAI/bge-small-zh-v1.5" target="_blank" rel="noopener noreferrer">BGE</a>、<a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener noreferrer">ONNX Runtime</a> 与 <a href="https://github.com/asg017/sqlite-vec" target="_blank" rel="noopener noreferrer">sqlite-vec</a>。向量和证据评分仅在服务器本地计算。好感度是角色互动记录，聊天回复仍由你配置的模型生成。</p>
          <p v-else>ローカルの意味検索には <a href="https://huggingface.co/BAAI/bge-small-zh-v1.5" target="_blank" rel="noopener noreferrer">BGE</a>、<a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener noreferrer">ONNX Runtime</a> と <a href="https://github.com/asg017/sqlite-vec" target="_blank" rel="noopener noreferrer">sqlite-vec</a> を使用しています。ベクトルと根拠の評価はサーバー内で処理されます。好感度は架空の交流記録で、返答は選択したモデルが生成します。</p>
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
