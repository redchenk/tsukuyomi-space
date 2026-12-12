<script setup>
import { useUploadPicker } from '../../composables/useUploadPicker';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../TsButton.vue';
import { computed } from 'vue';
import TsIcon from '../TsIcon.vue';
import RoomPanel from './RoomPanel.vue';

const props = defineProps({
  diary: { type: Object, required: true }
});

const emit = defineEmits(['close']);
const pickDiaryFile = useUploadPicker('fileInputRef', 'application/json,.json', file => props.diary.importFile?.(file));

const entries = computed(() => props.diary.entries?.value || []);
const selectedId = computed(() => props.diary.selectedId?.value || '');
const selected = computed(() => props.diary.selectedEntry?.value || null);
const personaName = computed(() => props.diary.personaName?.value || '角色');
const notice = computed(() => props.diary.notice?.value || '');
const syncStatus = computed(() => props.diary.syncStatus?.value || '');
const personas = computed(() => props.diary.personas?.value || []);
const activePersona = computed(() => props.diary.activePersona?.value || '');
const reversed = computed(() => entries.value.slice().reverse());

function selectEntry(id) {
  const entry = entries.value.find(item => item.diaryId === id);
  if (entry) props.diary.selectEntry?.(entry);
}

function onPersonaChange(event) {
  const id = event.target.value;
  if (id && id !== activePersona.value) props.diary.selectPersona?.(id);
}

/** Deletes one entry after a confirmation; the action cannot be undone. */
function requestDelete(entry) {
  if (!entry?.diaryId) return;
  const label = `${entry.date || ''} ${entry.time || ''}`.trim();
  if (!window.confirm(`删除这篇日记？\n\n${label}\n此操作不可撤销。`)) return;
  props.diary.deleteEntry?.(entry);
}
</script>

<template>
  <RoomPanel
    panel-id="diaryPanel"
    panel-class="room-utility-panel room-diary-panel"
    title-icon="book"
    title="&#26085;&#35760;"
    @close="emit('close')"
  >
    <div class="panel-content diary-body">
      <div class="diary-toolbar">
        <span class="diary-count">{{ entries.length }} &#31687; · {{ personaName }}</span>
        <TsButton variant="secondary" class="panel-btn diary-tool-btn" type="button" @click="diary.exportArchive?.()">
          <TsIcon name="download" :size="15" aria-hidden="true" />
          <span>&#23548;&#20986;</span>
        </TsButton>
        <TsButton variant="secondary" class="panel-btn diary-tool-btn" type="button" @click="pickDiaryFile()">
          <TsIcon name="upload" :size="15" aria-hidden="true" />
          <span>&#23548;&#20837;</span>
        </TsButton>
        <TsButton variant="secondary" class="panel-btn diary-tool-btn" type="button" @click="diary.sync?.()">同步</TsButton>
        <input ref="fileInputRef" type="file" hidden>
      </div>

      <details class="diary-notice diary-affection-help">
        <summary>存档好感度 {{ diary.affection?.value ?? 0 }} · 存档 {{ diary.slotId?.value ?? 1 }} · 如何变化？</summary>
        <p>这里保留写日记时的历史数值。当前好感度可在房间的好感度抽屉查看：完成并保存一轮新对话 +1，每天最多 +10。无需写日记或开启长期记忆；重复内容与重新生成不重复加分。导入旧存档不会覆盖当前互动进度。</p>
        <p>{{ entries.length ? `最近记录：${entries[entries.length - 1].date || ''} ${entries[entries.length - 1].time || ''}` : '还没有生成日记。先聊几句，再使用“结束并写日记”。' }}</p>
      </details>
      <!-- A backup can hold several diary authors; chat identity is separate. -->
      <label v-if="personas.length > 1" class="diary-persona-picker">
        <span>日记人设</span>
        <select :value="activePersona" @change="onPersonaChange">
          <option v-for="item in personas" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
      </label>

      <div v-if="notice" class="diary-notice" role="status">{{ notice }}</div>
      <div v-if="syncStatus" class="diary-notice" role="status">{{ syncStatus }}</div>

      <div v-if="!entries.length" class="diary-empty">
        &#36824;&#27809;&#26377;&#26085;&#35760;&#12290;&#32842;&#22825;&#21518;&#28857;&#19968;&#19979;&#12300;&#32467;&#26463;&#32842;&#22825;&#24182;&#20889;&#26085;&#35760;&#12301;&#23601;&#20250;&#20889;&#20837;&#36825;&#37324;&#12290;
      </div>

      <template v-else>
        <ToggleGroupRoot class="diary-list" type="single" orientation="vertical" aria-label="日记"
          :model-value="selectedId" @update:model-value="selectEntry">
          <div
            v-for="entry in reversed"
            :key="entry.diaryId"
            class="diary-list-item"
            :class="{ 'is-active': entry.diaryId === selectedId }"
          >
            <ToggleGroupItem class="diary-entry-select" :value="entry.diaryId">
              <span class="diary-list-date">{{ entry.date }}</span>
              <span class="diary-list-time">{{ entry.time }}</span>
              <span class="diary-list-preview">{{ String(entry.content || '').replace(/^【日记】\s*/, '').slice(0, 40) }}</span>
            </ToggleGroupItem>
            <TsButton variant="danger"
              class="diary-list-delete"
              type="button"
              :aria-label="`删除 ${entry.date} 的日记`"
              :title="`删除 ${entry.date} 的日记`"
              @click.stop="requestDelete(entry)"
            ><TsIcon name="x" :size="16" /></TsButton>
          </div>
        </ToggleGroupRoot>
        <div v-if="selected" class="diary-detail">
          <div class="diary-detail-head">
            <strong>{{ selected.date }} {{ selected.time }}</strong>
            <span class="field-hint">好感度 {{ selected.affection }} · {{ selected.mode || 'LLM' }}</span>
            <TsButton variant="danger"
              class="diary-detail-delete"
              type="button"
              aria-label="删除这篇日记"
              @click="requestDelete(selected)"
            >&#21024;&#38500;&#36825;&#31687;</TsButton>
          </div>
          <pre class="diary-detail-content">{{ selected.content }}</pre>
        </div>
      </template>
    </div>
  </RoomPanel>
</template>
