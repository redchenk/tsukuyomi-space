<script setup>
import TsSectionHeading from '../components/TsSectionHeading.vue';
import TsIcon from '../components/TsIcon.vue';
import TsButtonLink from '../components/TsButtonLink.vue';
import gate from '../assets/walk/gate.webp';
</script>

<template>
  <main class="page edition-page about-this" data-ui-layout="content">
    <header class="section-heading">
      <TsSectionHeading :title="$ui('关于月读')" prefix="About" section="Tsukuyomi" />
    </header>
    <div class="about-layout">
      <div class="about-art">
        <img :src="gate" :alt="$ui('暮色中的鸟居和浅湖上的灯笼')" decoding="async" fetchpriority="high">
      </div>
      <article class="about-copy">
        <h2>灯亮起来的时候，就能找到彼此。</h2>
        <p>月读空间是《超时空辉夜姬！》的非官方同人社区。你可以在主舞台读一篇故事，在画廊分享一幅画，或是打开八千代的房间，聊聊今天。</p>
        <h3>在月读留下什么</h3>
        <p>写下观影手记，画一间像素小屋，或向星海投递一封信。喜欢的作品可以先收藏，下次从「我的月读」接着看。公开发布前，请检查署名、图片授权和正文里的个人信息。</p>
        <h3>资料和图像</h3>
        <p>感谢原作团队和每一位分享作品、校对资料的读者。作品与角色版权归各自的权利人所有。百科中的出处可在资料索引查阅，房间内的 AI 对话属于生成内容。</p>
        <div class="about-actions">
          <TsButtonLink variant="primary" to="/reality"><TsIcon name="compass" :size="16" />项目与致谢</TsButtonLink>
          <TsButtonLink to="/hub">进入中枢大厅<TsIcon name="arrowRight" :size="16" /></TsButtonLink>
        </div>
        <nav class="about-links">
          <RouterLink to="/pages">全部页面</RouterLink>
          <RouterLink to="/privacy">隐私政策</RouterLink>
          <RouterLink to="/wiki?chapter=references">资料索引</RouterLink>
          <a href="https://www.cho-kaguyahime.com/" target="_blank" rel="noopener noreferrer">作品官网</a>
          <a href="https://github.com/redchenk/tsukuyomi-space" target="_blank" rel="noopener noreferrer">GitHub</a>
          <RouterLink to="/online">正式站服务<TsIcon name="arrowUpRight" :size="14" /></RouterLink>
        </nav>
      </article>
    </div>
  </main>
</template>
