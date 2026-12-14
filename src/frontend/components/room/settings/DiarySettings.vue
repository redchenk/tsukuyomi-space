<script setup>
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  diary, diarySyncStatus, syncDiarySettings, saveDiaryPersona, exportDiaryArchiveFile,
  pickDiaryFile, copyDiaryArchivePreview, resetDiaryArchiveData
} = useSettingsPanel('diary');
</script>

<template>
  <article
    id="room-diary-settings"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="fileText" :size="23"
      /></span>
      <div>
        <h2>日记与存档</h2>
        <p>管理日记人设与备份；与聊天补充指令分开。</p>
      </div>
    </div>
    <div class="diary-archive-summary">
      <span class="room-test-status success"
        >槽位 {{ diary.slotId }}</span
      >
      <span class="field-hint"
        >角色：{{ diary.personaName || '未设置' }}</span
      >
      <span class="field-hint">日记：{{ diary.entryCount }} 篇</span>
      <span class="field-hint">好感度：{{ diary.affection }}</span>
      <span v-if="diary.lastDiaryAt" class="field-hint"
        >最近一篇：{{ diary.lastDiaryAt }}</span
      >
    </div>
    <div class="button-row">
      <span v-if="diarySyncStatus" class="field-hint" role="status">{{
        diarySyncStatus
      }}</span>
      <TsButton variant="secondary" class="ghost-btn" type="button" @click="syncDiarySettings">
        同步账号日记
      </TsButton>
    </div>
    <details
      class="diary-persona-editor settings-disclosure"
      :open="diary.open"
      @toggle="diary.open = $event.currentTarget.open"
    >
      <summary>
        <TsIcon name="book" :size="18" /><span
          ><strong>编辑日记人设</strong
          ><small>角色名、性格、背景与写作偏好</small></span
        ><TsIcon name="chevronDown" :size="17" />
      </summary>
      <div class="form-grid">
        <label
          >角色名<input autocomplete="off" name="room-setting-diary-persona-name"
            v-model="diary.persona.name"
            type="text"
            placeholder="例如：八千代"
        /></label>
        <label
          >角色简介<textarea autocomplete="off"
            v-model="diary.persona.description"
            placeholder="身份、外貌、与对方的关系"
          ></textarea>
        </label>
        <label
          >性格与口吻<textarea autocomplete="off"
            v-model="diary.persona.personality"
            placeholder="说话习惯、情绪基调、称呼方式"
          ></textarea>
        </label>
        <label
          >相处背景<textarea autocomplete="off"
            v-model="diary.persona.scenario"
            placeholder="日常场景与关系设定"
          ></textarea>
        </label>
        <label
          >补充设定<textarea autocomplete="off"
            v-model="diary.persona.creatorNotes"
            placeholder="可选：写作偏好、禁忌、口头禅"
          ></textarea>
        </label>
        <label
          >标签<input autocomplete="off" name="room-setting-diary-persona-tags"
            v-model="diary.persona.tags"
            type="text"
            placeholder="用顿号或逗号分隔"
        /></label>
        <div class="button-row">
          <TsButton variant="primary"
            class="primary-btn"
            type="button"
            @click="saveDiaryPersona"
          >
            保存人设
          </TsButton>
        </div>
      </div>
    </details>
    <div class="form-grid">
      <div class="button-row">
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="exportDiaryArchiveFile"
        >
          导出存档 JSON
        </TsButton>
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="pickDiaryFile()">
          导入存档 JSON
        </TsButton>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="copyDiaryArchivePreview"
        >
          复制存档 JSON
        </TsButton>
      </div>
      <p class="field-hint">
        登录后日记与日记人设同步到当前账号，访客存档保留在本机。导出的
        JSON 格式与桌面版备份一致（version / timestamp / exportDate /
        slotId / data.gameData / data.diary / data.settings / data.prompts
        / data.other），可直接导入继续累积。
      </p>
    </div>
    <div class="settings-danger">
      <div>
        <strong>清空日记存档</strong>
        <p>清空前，请先导出备份。</p>
      </div>
      <TsButton variant="danger"
        class="danger-btn"
        type="button"
        @click="resetDiaryArchiveData"
      >
        清空存档
      </TsButton>
    </div>
  </article>
</template>
