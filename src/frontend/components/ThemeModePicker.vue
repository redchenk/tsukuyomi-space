<script setup>
import { computed, inject } from 'vue';
import { ToggleGroupRoot } from 'reka-ui';
import { i18n } from '../i18n';
import { interfaceLanguage, uiText } from '../i18n/runtime';
import TsFilterChip from './TsFilterChip.vue';
import TsIcon from './TsIcon.vue';

defineProps({ compact: Boolean });
const { mode, setMode, saved } = inject('siteTheme');
const t = computed(() => i18n[interfaceLanguage.value]);
</script>

<template>
  <div class="theme-mode-picker" :class="{ 'is-compact': compact }">
    <ToggleGroupRoot type="single" class="edition-segment" :aria-label="t.appearanceMode"
      :model-value="mode" @update:model-value="setMode">
      <TsFilterChip value="system" :aria-label="t.systemTheme" :title="t.systemTheme">
        <TsIcon v-if="compact" name="monitor" :size="17" /><span v-else>{{ t.systemTheme }}</span>
      </TsFilterChip>
      <TsFilterChip value="light" :aria-label="t.switchLightTheme" :title="t.lightTheme">
        <TsIcon v-if="compact" name="sun" :size="17" /><span v-else>{{ t.lightTheme }}</span>
      </TsFilterChip>
      <TsFilterChip value="dark" :aria-label="t.switchDarkTheme" :title="t.darkTheme">
        <TsIcon v-if="compact" name="moon" :size="17" /><span v-else>{{ t.darkTheme }}</span>
      </TsFilterChip>
    </ToggleGroupRoot>
    <small v-if="!saved && !compact" role="status">{{ uiText('仅本次有效') }}</small>
  </div>
</template>

<style scoped>
.theme-mode-picker:not(.is-compact) {
  grid-column: 1 / -1; min-width: 0; width: 100%; container-type: inline-size;
}
.theme-mode-picker :deep(.edition-segment) { width: 100%; }
.theme-mode-picker :deep([data-ui="choice"]) { flex: 1 1 auto; }
.theme-mode-picker :deep([data-state="on"] > :is(span, svg)) { color: var(--lagoon); }
/* WebKit's intrinsic size misses the touch targets. Include the segment inset and gaps. */
.theme-mode-picker.is-compact { flex: none; --ui-touch: 44px; width: calc(3 * var(--ui-touch) + 12px); }
.theme-mode-picker.is-compact :deep(.edition-segment) { flex-wrap: nowrap; }
@container (width < 15rem) {
  .theme-mode-picker:not(.is-compact) :deep(.edition-segment) {
    display: grid; border-radius: var(--r-control);
  }
}
</style>
