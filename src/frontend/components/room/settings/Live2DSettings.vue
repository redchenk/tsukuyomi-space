<script setup>
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  live2dDebug, live2DStatusLabel, formatDebugTime, live2dTest, live2dExpressionOptions,
  live2dMotionOptions, queueCustomLive2DTest, queuePresetLive2DSequence, live2dDebugJson,
  clearLive2DDebugQueue
} = useSettingsPanel('debug');
</script>

<template>
  <article
    id="room-live2d-debug"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="code" :size="23"
      /></span>
      <div>
        <h2>Live2D 调试<span class="settings-badge">开发调试</span></h2>
        <p>排查表情、动作与队列；正常使用时无需配置。</p>
      </div>
    </div>
    <div class="live2d-debug-summary">
      <span
        class="room-test-status"
        :class="
          live2dDebug.status === 'playing'
            ? 'loading'
            : live2dDebug.status === 'pending'
              ? 'warning'
              : 'success'
        "
      >
        {{ live2DStatusLabel() }}
      </span>
      <span class="field-hint"
        >最近更新：{{ formatDebugTime(live2dDebug.updatedAt) }}</span
      >
      <span class="field-hint"
        >队列进度：{{ live2dDebug.activeIndex }} /
        {{ live2dDebug.total }}</span
      >
    </div>
    <div class="form-grid">
      <label
        >表情
        <select v-model="live2dTest.expression">
          <option
            v-for="item in live2dExpressionOptions"
            :key="item.id"
            :value="item.id"
          >
            {{ item.label }} / {{ item.id }}
          </option>
        </select>
      </label>
      <label
        >动作
        <select v-model="live2dTest.motion">
          <option
            v-for="item in live2dMotionOptions"
            :key="item.id || 'none'"
            :value="item.id"
          >
            {{ item.label }}{{ item.id ? ` / ${item.id}` : '' }}
          </option>
        </select>
      </label>
      <label class="settings-range"
        >恢复时间 <strong>{{ live2dTest.durationMs }}ms</strong
        ><input
          v-model="live2dTest.durationMs"
          type="range"
          min="800"
          max="12000"
          step="100"
      /></label>
      <div class="button-row">
        <TsButton variant="primary"
          class="primary-btn"
          type="button"
          @click="queueCustomLive2DTest"
        >
          测试当前组合
        </TsButton>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="queuePresetLive2DSequence('greeting')"
        >
          问候队列
        </TsButton>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="queuePresetLive2DSequence('shy')"
        >
          害羞队列
        </TsButton>
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="queuePresetLive2DSequence('tears')"
        >
          落泪队列
        </TsButton>
      </div>
      <p class="field-hint">
        调试指令会写入待执行队列。返回房间后自动播放；如果房间在另一个标签页打开，也会通过
        storage 事件执行。
      </p>
      <details class="live2d-debug-details">
        <summary>最近一次控制 JSON</summary>
        <pre>{{ live2dDebugJson }}</pre>
      </details>
      <div v-if="live2dDebug.history.length" class="live2d-debug-history">
        <article
          v-for="item in live2dDebug.history"
          :key="item.id"
          class="memory-item"
        >
          <div class="memory-item-head">
            <span class="chip">{{ item.source || 'debug' }}</span>
            <span class="field-hint">{{
              formatDebugTime(item.createdAt)
            }}</span>
          </div>
          <pre>{{ JSON.stringify(item.normalized, null, 2) }}</pre>
        </article>
      </div>
    </div>
    <div class="settings-danger">
      <div>
        <strong>清空待执行队列</strong>
        <p>停止尚未执行的调试指令。</p>
      </div>
      <TsButton variant="danger"
        class="danger-btn"
        type="button"
        @click="clearLive2DDebugQueue"
      >
        清空队列
      </TsButton>
    </div>
  </article>
</template>
