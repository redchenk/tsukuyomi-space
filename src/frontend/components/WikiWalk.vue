<script setup>
import { computed, ref, watch, nextTick } from 'vue';
import TsExhibit from './TsExhibit.vue';
import TsArtwork from './TsArtwork.vue';
import TsIcon from './TsIcon.vue';
import { uiText } from '../i18n/runtime';
import { useWarmImage } from '../composables/useWarmImage';
import { useVisibleOnce } from '../composables/useVisibleOnce';

const props = defineProps({ stops: { type: Array, required: true }, stop: String });
const strip = ref(null);
const visible = useVisibleOnce(strip);
const index = computed(() => Math.max(0, props.stops.findIndex(place => place.slug === props.stop)));
const active = computed(() => props.stops[index.value]);
const at = delta => props.stops[(index.value + delta + props.stops.length) % props.stops.length];
const link = slug => ({ path: '/wiki', query: { chapter: 'walk', stop: slug } });
const warm = useWarmImage();
watch(() => props.stop, async () => {
  await nextTick();
  const current = strip.value?.querySelector('[aria-current=page]');
  if (current && strip.value.scrollWidth > strip.value.clientWidth) {
    strip.value.scrollLeft = current.offsetLeft + (current.offsetWidth - strip.value.clientWidth) / 2;
  }
}, { immediate: true });
</script>

<template>
  <div v-if="stop" class="archive-landscape">
    <TsExhibit :src="active.full" :label="uiText('欣赏场景大图')" :caption="active.name">
      <img :key="active.slug" :src="active.full" fetchpriority="high" :alt="active.name" decoding="async"
        @load="warm.warm(at(1).full, { delay: 850 })">
    </TsExhibit>
    <div class="archive-landscape-text">
      <span>0{{ index + 1 }} / 0{{ stops.length }}</span>
      <h2>{{ active.name }}</h2><p>{{ active.description }}</p>
    </div>
    <nav>
      <RouterLink v-for="step in [-1,1]" :key="step" :to="link(at(step).slug)" :aria-label="step < 0 ? uiText('上一站') : uiText('下一站')">
        <TsIcon :name="step < 0 ? 'chevronLeft' : 'chevronRight'" :size="19" />
      </RouterLink>
    </nav>
  </div>
  <nav ref="strip" class="archive-stops" :aria-label="uiText('世界漫游')">
    <RouterLink v-for="(place,i) in stops" :key="place.slug" :to="link(place.slug)"
      :aria-current="stop && i === index ? 'page' : undefined" @pointerenter="warm.warm(place.full)">
      <TsArtwork :source="place.thumb" :paused="!visible" sizes="260px" />
      <span><small>0{{ i+1 }}</small>{{ place.name }}</span>
    </RouterLink>
  </nav>
</template>
