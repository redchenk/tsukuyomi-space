<script setup>
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import NoticeMarkdown from './NoticeMarkdown.vue';
import TsButton from './TsButton.vue';

defineProps({ notice: { type: Object, required: true } });
const emit = defineEmits(['close']);
</script>

<template>
  <DialogRoot :open="true" @update:open="open => { if (!open) emit('close') }">
    <DialogPortal>
      <DialogOverlay class="visit-popup-backdrop">
        <DialogContent class="visit-popup-card" data-material="popover" @pointer-down-outside.prevent>
          <span class="visit-popup-kicker">Tsukuyomi Notice</span>
          <DialogTitle>{{ notice.title }}</DialogTitle>
          <DialogDescription as-child>
            <NoticeMarkdown class="visit-popup-content" :content="notice.content" @navigate="emit('close')" />
          </DialogDescription>
          <DialogClose as-child><TsButton variant="primary" class="primary-btn">{{ notice.button }}</TsButton></DialogClose>
        </DialogContent>
      </DialogOverlay>
    </DialogPortal>
  </DialogRoot>
</template>
