<script setup>
import TsButton from '../TsButton.vue';
import TsIcon from '../TsIcon.vue';
defineProps({
  panelId: { type: String, required: true },
  title: { type: String, default: '' },
  titleIcon: { type: String, default: '' },
  panelClass: { type: String, default: '' }
});

const emit = defineEmits(['close']);
</script>

<template>
  <section
    :id="panelId"
    class="room-panel"
    :class="panelClass"
  >
    <div class="panel-header">
      <slot name="header">
        <span class="panel-title"><TsIcon v-if="titleIcon" :name="titleIcon" :size="19" aria-hidden="true" />{{ title }}</span>
        <TsButton variant="icon" class="panel-close" type="button" aria-label="Close panel" @pointerdown.stop @click.stop="emit('close')"><TsIcon name="x" :size="18" /></TsButton>
      </slot>
    </div>
    <slot />
  </section>
</template>
