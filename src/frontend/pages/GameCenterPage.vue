<script setup>
import { computed } from 'vue';
import { gameCopy } from '../data/gameCopy';
import TsIcon from '../components/TsIcon.vue';
import ArcadeLake from '../components/ArcadeLake.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';
const props = defineProps({ lang: { type: String, default: 'zh' } });
const copy = computed(() => gameCopy(props.lang));
const stones = [35, 43, 45, 52, 53, 54, 64, 46, 73];
</script>

<template>
  <main data-ui-layout="content" class="page edition-page game-center-page">
    <header class="section-heading">
      <TsSectionHeading :title="copy.center" prefix="Moon" section="Arcade" />
      <div class="heading-tools"><RouterLink class="inner-return" to="/game/kaguya-run?play=1">
        线上游戏<TsIcon name="arrowUpRight" :size="15" />
      </RouterLink></div>
    </header>
    <section class="game-library" :aria-label="copy.center">
      <RouterLink to="/game/gomoku" class="game-card" :aria-label="copy.play">
        <div class="arc-board" aria-hidden="true">
          <div>
            <i v-for="(point, i) in stones" :key="point" class="five-stone" :class="i % 2 ? 'white' : 'black'"
              :style="{ left: (point % 10) * 10 + '%', top: Math.floor(point / 10) * 10 + '%' }" />
          </div>
        </div>
        <div class="game-blurb">
          <small>01　/　{{ copy.boardTag }}</small>
          <h2>{{ copy.gomoku }}</h2>
          <p>15 路棋盘，支持人机对弈和双人同屏。</p>
          <span>开始对弈<TsIcon name="arrowRight" :size="17" /></span>
        </div>
      </RouterLink>
      <RouterLink to="/game/kaguya-run" class="game-card" :aria-label="copy.run">
        <div class="arc-scene"><ArcadeLake miniature /></div>
        <div class="game-blurb">
          <small>02　/　{{ $ui('反应练习') }}</small>
          <h2>{{ copy.runner }}</h2>
          <p>本机静音练习，在月光经过圆环时接住它。</p>
          <span>开始练习<TsIcon name="arrowRight" :size="17" /></span>
        </div>
      </RouterLink>
    </section>
  </main>
</template>
