<script setup>
const typeScale = [
  ['页标题', '月读广场', '30–48 / 1.25', 'heading'],
  ['章节标题', '本周创作手记', '22–28 / 1.35', 'section'],
  ['分组标题', '广场周边', '18 / 1.45', 'group'],
  ['阅读正文', '翻过这一页，继续读大家的创作。', '17 / 1.8', 'prose'],
  ['条目名称', '月光像素工坊', '16 / 1.5', 'item'],
  ['辅助说明', '画像素画并分享到公开画廊', '14 / 1.65', 'description'],
  ['元信息', '12 月 5 日 · 16 篇', '13 / 1.5', 'meta']
];
const spaces = [
  [4, '名称与说明'], [8, '条目上下'], [12, '图标与文字'], [16, '紧凑卡内边距'],
  [20, '普通卡内边距'], [24, '侧栏分组'], [32, '内容小节'], [48, '桌面大章节']
];
</script>

<template>
  <section id="foundations" tabindex="-1" class="spec-foundations" aria-labelledby="type-title">
    <h2 id="type-title">字体与阅读层级</h2>
    <p>页名与章节用宋体。条目、操作和说明用黑体，中文按自然字距排。长文每行约 38–44 个汉字。</p>
    <div class="spec-type-list">
      <div v-for="[role, sample, metric, key] in typeScale" :key="key" class="spec-type-row">
        <span class="spec-label">{{ role }}</span><span class="spec-glyph" :data-grade="key">{{ sample }}</span><code>{{ metric }}</code>
      </div>
    </div>
    <h2 id="space-title" tabindex="-1">间距</h2>
    <p>以 4 px 为一格。名称和说明离得最近，条目之间其次，分组之间最远。</p>
    <ul class="spec-space-list">
      <li v-for="[size, role] in spaces" :key="size"><i aria-hidden="true" :style="{ inlineSize: 'calc(var(--ui-unit) * ' + size / 4 + ')' }"></i><strong>{{ size }} px</strong><span>{{ role }}</span></li>
    </ul>
  </section>
</template>
