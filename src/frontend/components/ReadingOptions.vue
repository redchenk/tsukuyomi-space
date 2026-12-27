<script setup>
import TsIconButton from './TsIconButton.vue';
import TsToggle from './TsToggle.vue';
import { uiText } from '../i18n/runtime';

const serif = defineModel('serif', { type: Boolean, required: true });
const size = defineModel('size', { type: Number, required: true });
</script>

<template>
  <div class="reader-options" role="group" :aria-label="uiText('字体与字号')">
    <span>{{ uiText('字体与字号') }}</span>
    <div>
      <TsToggle :aria-label="uiText('使用宋体')" v-model:pressed="serif">{{ serif ? uiText('宋体') : uiText('黑体') }}</TsToggle>
      <TsIconButton icon="minus" :label="uiText('缩小字号')" :disabled="size <= 15" @click="size -= 2" />
      <output aria-live="polite">{{ size }}</output>
      <TsIconButton icon="plus" :label="uiText('增大字号')" :disabled="size >= 23" @click="size += 2" />
    </div>
  </div>
</template>
