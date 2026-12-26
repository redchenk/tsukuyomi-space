<script setup>
import TsIcon from './TsIcon.vue';
import TsButton from './TsButton.vue';
import { computed } from 'vue';
import { FocusScope } from 'reka-ui';

const props = defineProps({
  phase: String, lang: String, intro: Object, cinematic: Boolean, waiting: Boolean, canEnter: Boolean
});
defineEmits(['skip', 'retry', 'leave', 'continue']);

const labels = {
  en: ['Private Room', 'Preparing your room…', 'This is taking a little longer…', 'The room could not finish loading.', 'Reload', 'Back to Hub', 'Enter room', 'The Moonlight Door', 'Skip intro'],
  ja: ['プライベートルーム', 'お部屋を準備しています…', '読み込みに時間がかかっています…', '読み込みを完了できませんでした。', '再読み込み', 'ハブへ戻る', '部屋に入る', '月明かりの扉', 'スキップ'],
  zh: ['私人居所', '正在为你准备房间…', '加载需要一点时间，请稍候…', '房间暂未完成加载，可重新尝试。', '重新加载', '返回大厅', '先进入房间', '月光之门', '跳过开场']
};
const copy = computed(() => labels[props.lang] || labels.zh);
</script>

<template>
  <div id="loadingOverlay" class="boot-splash room-entry-splash" role="region" :data-phase="phase"
    :inert="phase === 'revealing'" :aria-busy="phase === 'loading'" :aria-label="copy[0]">
    <FocusScope v-if="cinematic" as-child loop @unmount-auto-focus.prevent>
      <div class="moonlight-entry" role="dialog" aria-modal="true" :aria-label="copy[7]" data-ui-tone="inverse"
        @keydown.esc.stop.prevent="$emit('skip')">
        <component v-if="intro" :is="intro" :lang="lang" :title="copy[0]" :subtitle="copy[1]" />
        <p v-if="!intro || waiting" :class="intro ? 'moon-entry-loading' : 'room-entry-detail'" role="status">{{ copy[1] }}</p>
        <TsButton variant="secondary" class="moon-entry-skip" @click="$emit('skip')">{{ copy[8] }} <TsIcon name="skipForward" :size="16" /></TsButton>
      </div>
    </FocusScope>
    <div v-else class="boot-splash-content">
      <div class="boot-splash-seal" aria-hidden="true"><img src="/assets/sakura/sakura-moon-logo.webp" width="96" height="96" alt="" data-image-bloom="off"></div>
      <p class="boot-splash-name">{{ copy[0] }}</p>
      <p class="boot-splash-caption">TSUKUYOMI SPACE</p>
      <div class="boot-splash-line" aria-hidden="true"></div>
      <p class="room-entry-detail" role="status">{{ copy[phase === 'error' ? 3 : phase === 'stalled' ? 2 : 1] }}</p>
      <div v-if="phase === 'error' || phase === 'stalled'" class="room-entry-actions" data-ui-tone="inverse">
        <TsButton variant="primary" type="button" @click="$emit('retry')">{{ copy[4] }}</TsButton>
        <TsButton variant="secondary" v-if="canEnter" type="button" @click="$emit('continue')">{{ copy[6] }}</TsButton>
        <TsButton variant="secondary" type="button" @click="$emit('leave')">{{ copy[5] }}</TsButton>
      </div>
    </div>
  </div>
</template>
