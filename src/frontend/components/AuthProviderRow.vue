<script setup>
import TsButton from './TsButton.vue';
import TsIcon from './TsIcon.vue';

defineProps({
  providers: { type: Array, required: true },
  busy: String
});
defineEmits(['select']);
</script>

<template>
  <div class="oauth-provider-row">
    <TsButton v-for="provider in providers" :key="provider.id" variant="secondary"
      class="oauth-icon-btn" :class="provider.id" :disabled="Boolean(busy)"
      :busy="busy === provider.id" :aria-label="$ui('{0} 登录', [provider.name])" @click="$emit('select', provider)">
      <img v-if="provider.image" :src="provider.image" alt="" width="18" height="18">
      <TsIcon v-else name="github" :size="18" />
      {{ provider.name }}
    </TsButton>
  </div>
</template>
