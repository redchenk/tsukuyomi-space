<script setup>
import { ref, computed } from 'vue';
import TsIcon from './TsIcon.vue';
import TsArtwork from './TsArtwork.vue';
import train from '../assets/commons/train.webp';
import light from '../assets/commons/light.webp';
import town from '../assets/walk/town.webp';
import canal from '../assets/walk/canal.webp';

const props = defineProps({ link: Object, draft: Boolean, priority: Boolean, label: String });
const pictures = new Map([['tblog.mmzhiku.xyz', train], ['2x.nz', light], ['redchenk.com', town]]);
const hostname = computed(() => {
  try { return new URL(props.link.url).hostname.replace(/^www\./, '') || 'example.com'; }
  catch { return 'example.com'; }
});
const art = computed(() => props.draft ? canal : pictures.get(hostname.value) || props.link.screenshot_url || train);
const initial = computed(() => Array.from(props.link.name.trim())[0]?.toUpperCase() || '?');
const failed = ref(false);
const opened = ref(false);
</script>
<template>
  <article class="friend-links-card">
    <div class="friend-links-card-preview artwork-frame">
      <TsArtwork :source="art" :priority="priority" :fallback="train" :width="650" :height="250"
        sizes="(max-width: 700px) 92vw, (max-width: 1000px) 46vw, 420px" referrerpolicy="no-referrer" />
    </div>
    <div class="friend-links-card-body">
      <span class="friend-links-avatar" aria-hidden="true">
        <img v-if="!draft && link.avatar_url && !failed" :src="link.avatar_url" width="52" height="52" alt=""
          loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed = true">
        <span v-else>{{ initial }}</span>
      </span>
      <h3 v-if="draft">{{ link.name }}<TsIcon name="link" :size="18" /></h3>
      <h3 v-else><a :href="link.url" target="_blank" rel="noopener noreferrer" :aria-label="label">
        {{ link.name }}<TsIcon name="arrowUpRight" :size="18" />
      </a></h3>
      <details v-if="!draft" @toggle="opened = $event.target.open">
        <summary :class="link.monitor_status">{{ hostname }}<TsIcon name="chevronDown" :size="14" /></summary>
        <div class="neighbor-details">
          <slot />
          <img v-if="opened && link.screenshot_url && art !== link.screenshot_url" :src="link.screenshot_url"
            referrerpolicy="no-referrer" alt="" decoding="async" loading="lazy" @error="$event.target.hidden = true">
        </div>
      </details>
      <p v-else class="neighbor-domain">{{ hostname }}</p>
      <p v-if="link.description" class="neighbor-intro">{{ link.description }}</p>
    </div>
  </article>
</template>
