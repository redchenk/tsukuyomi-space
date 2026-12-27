<script setup>
import '../styles/jingyue/exhibit.css';
import { ref, watch } from 'vue';
import { FocusScope } from 'reka-ui';
import TsIcon from './TsIcon.vue';
import TsIconButton from './TsIconButton.vue';
import TsButton from './TsButton.vue';
import { useModalDialog } from '../composables/useModalDialog';
import { uiText } from '../i18n/runtime';

const props = defineProps({ src: { type: String, required: true }, label: { type: String, required: true }, caption: String });
const open = ref(false), failed = ref(false), trigger = ref(null);
const popup = useModalDialog(() => open.value, { returnFocus: () => trigger.value });
watch(() => props.src, () => { open.value = failed.value = false; });
</script>

<template>
  <button ref="trigger" data-ui-part="media" class="exhibit-open" type="button" aria-haspopup="dialog" :aria-label="label" @click="open = true">
    <slot /><span class="exhibit-zoom"><TsIcon name="maximize" :size="17" /></span>
  </button>
  <Teleport to="body">
    <FocusScope v-if="open" as-child loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog ref="popup" class="exhibit-full" :aria-label="label" @cancel.prevent="open = false" @click.self="open = false">
        <TsIconButton data-modal-close :label="uiText('关闭')" icon="x" @click="open = false" />
        <TsButton v-if="failed" variant="secondary" @click="failed = false">{{ uiText('重试') }}</TsButton>
        <figure v-else>
          <img :src="src" :alt="label" decoding="async" @error="failed = true">
          <figcaption v-if="caption">{{ caption }}</figcaption>
        </figure>
      </dialog>
    </FocusScope>
  </Teleport>
</template>
