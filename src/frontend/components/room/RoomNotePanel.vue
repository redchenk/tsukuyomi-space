<script setup>
import TsButton from '../TsButton.vue';
import RoomPanel from './RoomPanel.vue';

defineProps({
  note: { type: Object, required: true }
});

const emit = defineEmits(['close', 'save']);
</script>

<template>
  <RoomPanel
    panel-id="notePanel"
    panel-class="room-utility-panel room-note-panel"
    title-icon="fileText"
    title="&#20415;&#31614;"
    @close="emit('close')"
  >
    <div class="panel-content">
      <textarea id="noteContent" v-model="note.value" aria-label="便签" placeholder="&#25226;&#28789;&#24863;&#20808;&#25918;&#22312;&#36825;&#37324;"></textarea>
      <TsButton variant="secondary" id="saveNoteBtn" class="panel-btn" type="button" @click="emit('save')">&#20445;&#23384;&#20415;&#31614;</TsButton>
    </div>
  </RoomPanel>
</template>
