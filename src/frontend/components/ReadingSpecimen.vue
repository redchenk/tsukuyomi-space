<script setup>
import { ToggleGroupRoot } from 'reka-ui';
import { computed, ref } from 'vue';
import TsToggle from './TsToggle.vue';
import TsButtonLink from './TsButtonLink.vue';
import TsFilterChip from './TsFilterChip.vue';
import TsIcon from './TsIcon.vue';
import plazaLight from '../assets/design-system/plaza-light.jpg';
import plazaDark from '../assets/design-system/plaza-dark.jpg';
import requirements from '../assets/design-system/requirements.jpg';
import account from '../assets/design-system/account.jpg';

const props = defineProps({ theme: String });
const examples = [
  { key: 'plaza', name: '广场周边', width: 270, path: '/plaza', link: '查看广场', note: '线上实页', source: '原栏分组标题 22 px、名称 14 px、说明 12 px，每条上下内边距均为 0。' },
  { key: 'requirements', name: '收录条件', width: 310, path: '/friend-links/apply', link: '查看友链申请', note: '线上实页 · 浅色', source: '原卡的规则各占至少 44 px 高。新版用 12 px 行间距，将图标对齐到规则的第一行。' },
  { key: 'account', name: '账号帮助', width: 250, path: '/user-center', link: '查看用户中心', note: '本地会员样例 · 浅色', source: '24 px 标题配 12 px 说明。帮助卡只需解释入口用途，标题不必占据页面标题的分量。' }
];
const itemLinks = [
  { icon: 'code', name: '月读空间官方', hint: '项目仓库与更新记录', href: 'https://github.com/redchenk/tsukuyomi-space' },
  { icon: 'book', name: '辉夜姬博客', hint: '文章、公告与创作手记', href: '/stage' },
  { icon: 'image', name: '月光像素工坊', hint: '画像素画并分享到公开画廊', href: '/pixel/' }
];
const rules = [['userCheck','站点可正常访问'], ['shield','内容合法且无恶意跳转'], ['external','建议添加本站友链']];
const selectedExample = ref(examples[0].key);
const sample = computed(() => examples.find(item => item.key === selectedExample.value));
const narrow = ref(false);
const snapshot = computed(() => {
  if (sample.value.key === 'plaza') return props.theme === 'dark' ? plazaDark : plazaLight;
  return sample.value.key === 'account' ? account : requirements;
});
const width = computed(() => narrow.value ? 220 : sample.value.width);
</script>

<template>
  <section class="read-spec" id="reading-spec" tabindex="-1" aria-labelledby="reading-title">
    <div class="read-spec-header">
      <div><h2 id="reading-title">辅助栏排版</h2><p>先读名称，再读说明。图标、计数和箭头让出同一条文字起始线。</p></div>
      <ToggleGroupRoot class="ui-actions" type="single" aria-label="辅助栏示例" :model-value="selectedExample"
        @update:model-value="key => { if (key !== undefined) selectedExample = key }">
        <TsFilterChip v-for="example in examples" :key="example.key" :value="example.key">{{ example.name }}</TsFilterChip>
      </ToggleGroupRoot>
    </div>
    <div class="read-comparison">
      <figure class="read-board">
        <figcaption><strong>现行样式</strong><small>{{ sample.note }} · {{ sample.width }} px</small></figcaption>
        <div class="read-mount"><img :src="snapshot" :alt="sample.name + '现行界面截图'" :width="sample.width" /></div>
      </figure>
      <figure class="read-board is-proposed">
        <figcaption><strong>二版规范</strong><TsToggle size="sm" variant="ghost" v-model:pressed="narrow">{{ narrow ? '恢复原宽' : '试读窄栏' }}<TsIcon name="sliders" :size="14" /></TsToggle></figcaption>
        <div class="read-mount">
          <div class="reading-demo" :style="{inlineSize: width + 'px'}">
            <details v-if="sample.key === 'plaza'" open class="read-example-disclosure">
              <summary class="read-group-title"><TsIcon name="compass" :size="18" />广场周边<TsIcon name="chevronDown" :size="16" /></summary>
              <div class="read-list">
                <a v-for="item in itemLinks" :key="item.name" class="read-row" :href="item.href">
                  <TsIcon :name="item.icon" :size="18" /><span><strong class="read-name">{{ item.name }}</strong><span class="read-description">{{ item.hint }}</span></span><TsIcon name="chevronRight" :size="14" />
                </a>
              </div>
              <div class="ui-actions read-row-actions"><TsButtonLink to="/friend-links">浏览友链</TsButtonLink><TsButtonLink to="/friend-links/apply"><TsIcon name="plus" :size="14" />申请友链</TsButtonLink></div>
            </details>
            <div v-else-if="sample.key === 'requirements'" class="read-support-card">
              <h3 class="read-group-title"><TsIcon name="shield" :size="18" />收录条件</h3>
              <ul class="read-requirements"><li v-for="[icon, text] in rules" :key="icon"><TsIcon :name="icon" :size="17" /><span class="read-description">{{ text }}</span></li></ul>
            </div>
            <div v-else class="read-support-card">
              <h3 class="read-group-title">支付中心</h3><p class="read-description">统一查看网站余额、充值订单和站内直供用量。</p>
              <TsButtonLink size="sm" to="/payments">进入支付中心</TsButtonLink>
            </div>
          </div>
        </div>
      </figure>
    </div>
    <div class="read-caption"><p>{{ sample.source }} <span>新版试读宽度 {{ width }} px。</span></p><RouterLink :to="sample.path">{{ sample.link }} <TsIcon name="arrowRight" :size="15" /></RouterLink></div>
  </section>
</template>
