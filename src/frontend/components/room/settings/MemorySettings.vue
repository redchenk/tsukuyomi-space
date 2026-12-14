<script setup>
import { uiText } from '../../../i18n/runtime';
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  memory, MAX_MEMORY_RETRIEVAL_LIMIT, roomUser, memoryModeLabel, memoryLocationText,
  memoryCount, memoryVector, memoryVectorLabel, relationshipError, relationshipLoading,
  loadOlderRelationship, loadMemoryCount, retryLocalMemory, memoryLoading, memoryTypeOptions,
  loadVisibleMemories, memorySavePending, saveMemoryEdit, canUseServerMemory, memoryContentLimit,
  memorySaveError, cancelMemoryEdit, memoryList, memoryError, memoryTypeLabel, toggleMemoryContent,
  editMemory, deleteMemoryItem, memoryFilteredTotal, memoryHasMore, loadMoreMemories,
  syncMemoryVectors, clearMemory, memoryEditor, memorySummaryInput
} = useSettingsPanel('memory');
</script>

<template>
  <article
    id="room-memory-settings"
    class="room-settings-card room-memory-manager"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="bookmark" :size="23"
      /></span>
      <div>
        <h2>长期记忆</h2>
        <p>记住聊过的事情，让对话更有连续性。</p>
      </div>
    </div>
    <label class="settings-toggle-row"
      ><span
        ><strong>开启长期记忆</strong
        ><small>允许保存与注入当前身份的长期记忆。</small></span
      ><input
        v-model="memory.enabled"
        type="checkbox"
        role="switch"
        aria-label="开启长期记忆"
    /></label>
    <div class="settings-field ui-field-group">
      <label for="room-memory-retrieval-limit">每轮记忆参考上限
        <input class="ui-field" id="room-memory-retrieval-limit" v-model.number="memory.retrievalLimit"
          type="number" min="1" :max="MAX_MEMORY_RETRIEVAL_LIMIT" step="1"
          :disabled="!memory.enabled" />
        <small>{{ uiText('可设置 1 至 {0} 条。实际参考数量取决于相关性和上下文长度；上限越大，每条片段可能越短。', [MAX_MEMORY_RETRIEVAL_LIMIT]) }}</small>
      </label>
    </div>
    <div class="settings-note">
      <TsIcon name="shield" :size="18" />
      <div>
        <strong>{{ roomUser?.nickname || roomUser?.username || $ui('访客身份') }} · {{ memoryModeLabel }}</strong>
        <p>{{ memoryLocationText }}</p>
      </div>
    </div>
    <div class="settings-field-title">
      <h3>记忆管理</h3>
      <span class="settings-badge">{{ memoryCount }} 条记忆</span>
    </div>
    <div v-if="memoryVector.local" class="settings-note local-memory-status">
      <TsIcon name="sparkles" :size="18" />
      <div>
        <strong>{{ memoryVectorLabel }}</strong>
        <p>向量与对话分析只在服务器本地执行。后台繁忙时使用已有记忆检索，聊天保存不等待模型。</p>
        <p>{{ memoryVector.local.relationship.stage }} · 好感度 {{ memoryVector.local.relationship.score }}/1000
          <span v-if="memoryVector.local.relationship.pending"> · {{ memoryVector.local.relationship.pending }} 轮待分析</span></p>
        <small>完成并保存一轮新对话 +1，无需开启长期记忆或写日记。共同约定、表达信任经确认后，本轮最多 +2，不重复累加；所有互动每天最多增长 10 点。重复内容、重新生成、要求加分不重复计分，缺席、悲伤和拒绝不扣分。当前分数与本次变化也会显示在聊天界面。</small>
        <p v-if="memoryVector.local.relationship.totalRecords != null">历史共 {{ memoryVector.local.relationship.totalRecords }} 条互动，累计 +{{ memoryVector.local.relationship.totalDelta }}；最近 12 条 +{{ memoryVector.local.relationship.recentDelta }}，更早记录 +{{ memoryVector.local.relationship.earlierDelta }}。今日 +{{ memoryVector.local.relationship.todayDelta }}/10。</p>
        <p v-if="memoryVector.local.analysisFailed">{{ memoryVector.local.analysisFailed }} 轮分析暂未完成，评分与互动进度可能尚未更新。可重新处理失败任务。</p>
        <details v-if="memoryVector.local.relationship.records.length">
          <summary>最近互动记录</summary>
          <p v-for="(record,index) in memoryVector.local.relationship.records" :key="record.turnId || index">{{ record.reason }} · +{{ record.delta }}<span v-if="record.scoreBefore != null"> · {{ record.scoreBefore }} → {{ record.scoreAfter }}</span> · {{ new Date(record.createdAt.endsWith('Z') ? record.createdAt : `${record.createdAt}Z`).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai'}) }}</p>
          <small>分数变化按当前完整账本累加；修改对话后，相关记录会随之更新。历史记录保留原有计分结果。</small>
          <p v-if="relationshipError" role="status">{{ relationshipError }}</p>
          <TsButton variant="secondary" v-if="memoryVector.local.relationship.nextCursor" type="button" class="ghost-btn" :disabled="relationshipLoading" @click="loadOlderRelationship">{{ relationshipLoading ? '正在读取...' : '查看更早记录' }}</TsButton>
        </details>
        <TsButton variant="secondary" type="button" class="ghost-btn" @click="loadMemoryCount">刷新处理状态</TsButton>
        <TsButton variant="secondary" v-if="memoryVector.failed || memoryVector.local.analysisFailed" type="button" class="ghost-btn" @click="retryLocalMemory">重新处理失败任务</TsButton>
      </div>
    </div>
    <div class="memory-manager-body" :aria-busy="memoryLoading">
      <div class="memory-toolbar">
        <input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true" name="room-settings-page-memory-query-query" form="room-settings-search-form"
          aria-label="搜索记忆"
          v-model="memory.query"
          type="search"
          placeholder="搜索记忆内容、偏好或项目"
        />
        <select aria-label="记忆类型" v-model="memory.type">
          <option
            v-for="item in memoryTypeOptions"
            :key="item.value"
            :value="item.value"
          >
            {{ item.label }}
          </option>
        </select>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          :disabled="memoryLoading"
          :aria-busy="memoryLoading"
          @click="loadVisibleMemories"
        >
          {{ memoryLoading ? '读取中...' : '搜索' }}
        </TsButton>
      </div>
      <form
        v-if="memory.editing"
        ref="memoryEditor"
        class="memory-editor"
        :aria-busy="memorySavePending"
        @submit.prevent="saveMemoryEdit"
      >
        <div class="memory-editor-status" role="status">
          <span>正在编辑</span
          ><strong>{{ memory.editing.summary || '未命名记忆' }}</strong>
        </div>
        <label
          >类型
          <select
            v-model="memory.editing.type"
            :disabled="memorySavePending"
          >
            <option
              v-for="item in memoryTypeOptions.filter(
                (option) => option.value,
              )"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </option>
          </select>
        </label>
        <label
          >摘要<input autocomplete="off" name="room-setting-memory-editing-summary"
            ref="memorySummaryInput"
            v-model="memory.editing.summary"
            type="text"
            :disabled="memorySavePending"
        /></label>
        <label
          >内容<textarea autocomplete="off"
            v-model="memory.editing.content"
            rows="8"
            :disabled="memorySavePending"
          ></textarea>
        </label>
        <small v-if="canUseServerMemory" class="field-hint"
          >{{ memory.editing.content.length }} /
          {{
            memoryContentLimit
          }}
          字；超出上限时保存会被拒绝，原记录不会被截断。</small
        >
        <label
          >标签<input autocomplete="off" name="room-setting-memory-editing-tags"
            v-model="memory.editing.tags"
            type="text"
            placeholder="逗号分隔"
            :disabled="memorySavePending"
        /></label>
        <div class="memory-score-row">
          <div class="memory-score-control">
            <label for="memory-importance-number">重要度 <small>影响检索优先级</small></label>
            <input id="memory-importance-number" aria-label="重要度数值" v-model.number="memory.editing.importance" type="number" min="0" max="1" step="0.01" required :disabled="memorySavePending" />
            <input
              aria-label="重要度滑块"
              v-model.number="memory.editing.importance"
              type="range"
              min="0"
              max="1"
              step="0.01"
              :disabled="memorySavePending"
            />
          </div>
          <div class="memory-score-control">
            <label for="memory-confidence-number">置信度 <small>记忆内容的可靠程度</small></label>
            <input id="memory-confidence-number" aria-label="置信度数值" v-model.number="memory.editing.confidence" type="number" min="0" max="1" step="0.01" required :disabled="memorySavePending" />
            <input
              aria-label="置信度滑块"
              v-model.number="memory.editing.confidence"
              type="range"
              min="0"
              max="1"
              step="0.01"
              :disabled="memorySavePending"
            />
          </div>
          <small class="memory-score-summary">重要度 {{ Number(memory.editing.importance).toFixed(2) }} · 置信度 {{ Number(memory.editing.confidence).toFixed(2) }}</small>
        </div>
        <div v-if="memorySaveError" class="field-hint error" role="alert">
          保存失败：{{ memorySaveError }}
        </div>
        <div class="button-row">
          <TsButton variant="primary"
            class="primary-btn"
            type="submit"
            :disabled="memorySavePending"
          >
            {{ memorySavePending ? '保存中...' : '保存记忆' }}
          </TsButton>
          <TsButton variant="secondary"
            class="ghost-btn"
            type="button"
            :disabled="memorySavePending"
            @click="cancelMemoryEdit"
          >
            取消
          </TsButton>
        </div>
      </form>
      <LoadingSkeleton
        v-if="memoryLoading && !memoryList.length"
        variant="list"
        :count="4"
        label="正在读取记忆"
      />
      <div
        v-else-if="memoryError && !memoryList.length"
        class="field-hint error"
        role="alert"
      >
        {{ memoryError }}
      </div>
      <div v-else-if="!memoryList.length" class="field-hint">
        {{ `还没有可显示的${memoryModeLabel}。` }}
      </div>
      <div v-else class="memory-list">
        <article
          v-for="item in memoryList"
          :key="item.id"
          class="memory-item"
        >
          <div class="memory-item-head">
            <span class="chip">{{ memoryTypeLabel(item.type) }}</span>
            <span class="field-hint"
              >重要度 {{ Number(item.importance || 0).toFixed(2) }} ·
              置信度 {{ Number(item.confidence || 0).toFixed(2) }}</span
            >
          </div>
          <strong>{{ item.summary }}</strong>
          <small v-if="item.metadata?.analysis" class="field-hint">{{ ({pending:'等待本地分析', complete:'已根据对话证据分析', manual:'使用手动评分'}[item.metadata.analysis.state] || '本地分析') }}</small>
          <details v-if="item.metadata?.analysis?.evidence?.length" class="field-hint">
            <summary>评分依据</summary>
            <p v-for="(fact,index) in item.metadata.analysis.evidence" :key="index">{{ ({identity:'身份信息', safety:'健康与安全', preference:'长期偏好', commitment:'计划与约定', temporary:'临时情况', casual:'日常交流'}[fact.reason] || '对话证据') }}：{{ fact.quote }}（{{ ({explicit:'直接陈述', correction:'明确更正', tentative:'尚不确定', hypothetical:'假设或引述', quoted:'第三方引述'}[fact.modality] || '证据') }}）</p>
          </details>
          <TsButton variant="quiet"
            class="memory-expand-btn"
            type="button"
            @click="toggleMemoryContent(item)"
          >
            {{ memory.expanded[item.id] ? '收起原文' : '展开原文' }}
          </TsButton>
          <p v-if="memory.expanded[item.id]">
            {{ item.content || '正在读取原文...' }}
          </p>
          <div v-if="item.tags?.length" class="memory-tags">
            <span v-for="tag in item.tags" :key="`${item.id}-${tag}`">{{
              tag
            }}</span>
          </div>
          <div class="button-row">
            <TsButton variant="secondary"
              class="ghost-btn"
              type="button"
              @click="editMemory(item)"
            >
              编辑
            </TsButton>
            <TsButton variant="danger"
              class="danger-btn"
              type="button"
              @click="deleteMemoryItem(item)"
            >
              删除
            </TsButton>
          </div>
        </article>
      </div>
      <div
        v-if="memoryError && memoryList.length"
        class="field-hint error"
        role="alert"
      >
        {{ memoryError }}
      </div>
      <div v-if="memoryList.length" class="button-row memory-list-more">
        <span class="field-hint"
          >已显示 {{ memoryList.length }} / {{ memoryFilteredTotal }} 条{{
            memory.query || memory.type ? '匹配记忆' : '记忆'
          }}</span
        >
        <TsButton variant="secondary"
          v-if="memoryHasMore"
          class="ghost-btn"
          type="button"
          :disabled="memoryLoading"
          @click="loadMoreMemories"
        >
          {{ memoryLoading ? '加载中...' : '加载更多' }}
        </TsButton>
      </div>
    </div>
    <details class="settings-disclosure">
      <summary>
        <TsIcon name="sliders" :size="18" /><span
          ><strong>同步与存储</strong
          ><small>查看记忆检索与同步状态</small></span
        ><TsIcon name="chevronDown" :size="17" />
      </summary>
      <div class="settings-disclosure-body form-grid">
        <p class="field-hint">
          {{ memoryVectorLabel
          }}<template v-if="memoryVector.embedding">
            · {{ memoryVector.embedding }}</template
          >
        </p>
        <div class="button-row">
          <TsButton variant="secondary"
            class="ghost-btn"
            type="button"
            @click="loadVisibleMemories"
          >
            刷新记忆
          </TsButton>
          <TsButton variant="secondary"
            v-if="canUseServerMemory"
            class="ghost-btn"
            type="button"
            @click="syncMemoryVectors"
          >
            同步向量库
          </TsButton>
        </div>
      </div>
    </details>
    <div class="settings-danger">
      <div>
        <strong>清空当前身份的记忆</strong>
        <p>不会清除其他用户的记忆，操作前需确认。</p>
      </div>
      <TsButton variant="danger" class="danger-btn" type="button" @click="clearMemory">
        清空记忆
      </TsButton>
    </div>
  </article>
</template>
