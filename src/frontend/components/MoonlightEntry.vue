<script setup>
import '../styles/access-transition.css';
import { computed, ref } from 'vue';
import corridor from '../assets/entry/moonlight-corridor.webp';
import welcome from '../assets/entry/yachiyo-room-guide.webp?room-guide';

const props = defineProps({
  lang: { type: String, default: 'zh' },
  title: String,
  subtitle: String
});
const labels = {
  zh: { guide: '月见八千代', greeting: '来啦？', invitation: '给你留了个位子。' },
  ja: { guide: '月見ヤチヨ', greeting: '来てくれたんだ。', invitation: 'こっち、空いてるよ。' },
  en: { guide: 'Yachiyo Runami', greeting: 'Come on in.', invitation: 'I saved you a seat.' }
};
const copy = computed(() => labels[props.lang] || labels.zh);
const guideReady = ref(false);
</script>

<template>
  <div class="moon-entry-set" aria-hidden="true">
    <img class="moon-entry-corridor" :src="corridor" alt="" data-image-bloom="off" fetchpriority="high">
    <div class="moon-entry-vignette"></div>
    <div class="moon-entry-lightwell"></div>
    <div class="moon-entry-welcome">
      <div class="moon-entry-portrait">
        <img :src="welcome" alt="" width="1055" height="1490" data-image-bloom="off" fetchpriority="high"
          @load="guideReady = true" @error="$event.target.hidden = true">
        <span v-show="guideReady" class="moon-entry-hand-light">
          <i class="moon-entry-hand-ring"></i>
          <i class="moon-entry-lantern"></i>
        </span>
      </div>
      <div class="moon-entry-slogan">
        <p class="moon-entry-speaker">{{ copy.guide }}</p>
        <p class="moon-entry-words"><span>{{ copy.greeting }}</span> <span>{{ copy.invitation }}</span></p>
      </div>
    </div>
    <div class="moon-entry-petals">
      <i v-for="i in 18" :key="i" :style="{ '--leaf-x': ((i * 41) % 102) + '%', '--leaf-y': ((i * 23) % 98) + '%' }"></i>
    </div>
    <div class="moon-entry-doors">
      <div v-for="side in ['left', 'right']" :key="side" class="moon-entry-door" :data-side="side">
        <div v-for="n in 3" :key="n" class="moon-entry-frame">
          <span class="moon-entry-lattice"></span>
        </div>
        <div class="moon-entry-moon"><i></i></div>
      </div>
    </div>
    <div class="moon-entry-seam"></div>
    <div class="moon-entry-direct-copy">
      <p class="moon-entry-title">{{ title }}</p>
      <p class="moon-entry-kicker">TSUKUYOMI SPACE</p>
    </div>
    <div class="moon-entry-glare"></div>
  </div>
</template>
