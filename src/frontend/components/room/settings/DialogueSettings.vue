<script setup>
import TsButton from '../../TsButton.vue';
import RoomDialogueSettings from '../RoomDialogueSettings.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  roomUser, knowledge, knowledgeDraftOpen, saveKnowledgeEntry, resetKnowledgeDraft,
  knowledgeExpanded, editKnowledgeEntry, deleteKnowledgeEntry, resetKnowledgeDefaults,
  dialoguePanel, knowledgeEditor, knowledgeTitleInput
} = useSettingsPanel('knowledge');
</script>

<template>
  <article
    id="room-knowledge-settings"
    class="room-settings-card room-knowledge-manager"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="book" :size="23"
      /></span>
      <div>
        <h2>角色与对话</h2>
        <p>角色设定与长期记忆分开管理，避免相互覆盖。</p>
      </div>
    </div>
    <RoomDialogueSettings expanded ref="dialoguePanel" :key="roomUser?.id || 'guest'" />
    <label class="settings-toggle-row"
      ><span
        ><strong>启用角色知识库注入</strong
        ><small>聊天时选取相关条目，补充八千代的设定。</small></span
      ><input
        v-model="knowledge.enabled"
        type="checkbox"
        role="switch"
        data-settings-target="knowledge-enabled" aria-label="启用角色知识库注入"
    /></label>
    <label class="settings-toggle-row"><span><strong>参考站内资料</strong><small>提问涉及教程、百科或文章时检索公开资料，并显示来源链接；普通闲聊跳过。</small></span><input v-model="knowledge.siteEnabled" type="checkbox" role="switch" aria-label="参考站内资料" /></label>
    <div class="settings-note">
      <TsIcon name="lock" :size="18" />
      <p>
        保存在当前浏览器，不自动同步到其他设备，也不会覆盖你的长期记忆。
      </p>
    </div>
    <div class="settings-field-title">
      <h3>
        知识条目 <small>{{ knowledge.entries.length }} 条</small>
      </h3>
      <TsButton variant="secondary"
        class="ghost-btn"
        type="button"
        @click="knowledgeDraftOpen = true"
      >
        <TsIcon name="plus" :size="16" />添加条目
      </TsButton>
    </div>
    <form
      ref="knowledgeEditor"
      v-if="knowledgeDraftOpen || knowledge.editingId"
      class="knowledge-editor"
      :class="{ 'is-editing': knowledge.editingId }"
      @submit.prevent="saveKnowledgeEntry"
    >
      <div
        v-if="knowledge.editingId"
        class="knowledge-editor-status"
        role="status"
        aria-live="polite"
      >
        <span>正在编辑</span>
        <strong>{{ knowledge.draft.title }}</strong>
      </div>
      <label
        >标题<input autocomplete="off" name="room-setting-knowledge-draft-title"
          ref="knowledgeTitleInput"
          v-model="knowledge.draft.title"
          type="text"
          placeholder="例如：月见八千代的说话方式"
      /></label>
      <label
        >内容<textarea autocomplete="off"
          v-model="knowledge.draft.content"
          placeholder="写入角色事实、人设规则、口吻或行为边界"
        ></textarea>
      </label>
      <label
        >标签<input autocomplete="off" name="room-setting-knowledge-draft-tags"
          v-model="knowledge.draft.tags"
          type="text"
          placeholder="逗号分隔，如 温柔, 月读, 创作者"
      /></label>
      <label class="check-row"
        ><input v-model="knowledge.draft.enabled" type="checkbox" />
        启用这条知识</label
      >
      <div class="button-row">
        <TsButton variant="primary" class="primary-btn" type="submit">
          {{ knowledge.editingId ? '保存条目' : '添加条目' }}
        </TsButton>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="
            resetKnowledgeDraft();
            knowledgeDraftOpen = false;
          "
        >
          {{ knowledge.editingId ? '取消编辑' : '清空表单' }}
        </TsButton>
      </div>
    </form>
    <div class="knowledge-list">
      <article
        v-for="item in knowledge.entries"
        :key="item.id"
        class="memory-item knowledge-item"
        :class="{ disabled: !item.enabled }"
      >
        <div class="memory-item-head">
          <span class="chip">{{ item.enabled ? '启用' : '停用' }}</span>
          <span v-if="item.edition" class="chip" :title="item.references.join('；')">{{ item.edition }}</span>
          <span class="field-hint">{{ item.tags || '未设置标签' }}</span>
        </div>
        <strong>{{ item.title }}</strong>
        <p>
          {{
            knowledgeExpanded[item.id]
              ? item.content
              : item.content.slice(0, 160)
          }}{{
            !knowledgeExpanded[item.id] && item.content.length > 160
              ? '…'
              : ''
          }}
        </p>
        <TsButton variant="quiet"
          v-if="item.content.length > 160"
          class="memory-expand-btn"
          type="button"
          @click="
            knowledgeExpanded[item.id] = !knowledgeExpanded[item.id]
          "
        >
          {{ knowledgeExpanded[item.id] ? '收起内容' : '查看完整内容' }}
        </TsButton>
        <div class="button-row">
          <TsButton variant="secondary"
            class="ghost-btn"
            type="button"
            @click="editKnowledgeEntry(item)"
          >
            编辑
          </TsButton>
          <TsButton variant="danger"
            class="danger-btn"
            type="button"
            @click="deleteKnowledgeEntry(item)"
          >
            删除
          </TsButton>
        </div>
      </article>
    </div>
    <div class="settings-danger">
      <div>
        <strong>恢复默认知识库</strong>
        <p>将替换自定义条目，操作前需确认。</p>
      </div>
      <TsButton variant="danger"
        class="danger-btn"
        type="button"
        @click="resetKnowledgeDefaults"
      >
        恢复默认
      </TsButton>
    </div>
  </article>
</template>
