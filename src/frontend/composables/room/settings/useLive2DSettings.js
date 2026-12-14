import { computed, onBeforeUnmount, reactive } from 'vue';
import { roomLive2DManifest } from '../../../constants/room/live2dManifest';
import { clearRoomLive2DQueue, queueRoomLive2DForNextRoom, readRoomLive2DDebugState } from '../../../services/room/live2dControl';
import { formatDateTime } from '../../../utils/time';

export function useLive2DSettings({ openTestDialog, showToast }) {
  const live2dDebug = reactive({
    status: 'idle',
    current: null,
    normalized: null,
    raw: null,
    history: [],
    activeIndex: 0,
    total: 0,
    updatedAt: 0
  });
  const live2dTest = reactive({
    expression: 'smile',
    motion: '',
    durationMs: 5000
  });
  const live2dExpressionOptions = roomLive2DManifest.expressions;
  const live2dMotionOptions = [{ id: '', label: '不触发动作' }, ...roomLive2DManifest.motions];
  const live2dDebugJson = computed(() => JSON.stringify({
    status: live2dDebug.status,
    activeIndex: live2dDebug.activeIndex,
    total: live2dDebug.total,
    current: live2dDebug.current,
    normalized: live2dDebug.normalized
  }, null, 2));

  function syncLive2DDebugState(state = readRoomLive2DDebugState()) {
    live2dDebug.status = state.status || 'idle';
    live2dDebug.current = state.current || null;
    live2dDebug.normalized = state.normalized || null;
    live2dDebug.raw = state.raw || null;
    live2dDebug.history = Array.isArray(state.history) ? state.history : [];
    live2dDebug.activeIndex = Number(state.activeIndex || 0);
    live2dDebug.total = Number(state.total || 0);
    live2dDebug.updatedAt = Number(state.updatedAt || 0);
  }

  function live2DStatusLabel(status = live2dDebug.status) {
    if (status === 'queued') return '队列中';
    if (status === 'playing') return '执行中';
    if (status === 'pending') return '待回房间执行';
    return '空闲';
  }

  function formatDebugTime(value) {
    if (!value) return '暂无';
    return formatDateTime(value, 'zh-CN');
  }

  function onLive2DDebugEvent(event) {
    syncLive2DDebugState(event.detail || readRoomLive2DDebugState());
  }

  function queueLive2DTest(intent, message = 'Live2D 测试指令已加入待执行队列，返回房间后会自动播放。') {
    const normalized = queueRoomLive2DForNextRoom(intent);
    syncLive2DDebugState();
    if (!normalized) {
      openTestDialog('live2d', 'error', 'Live2D 调试', '指令无效。', JSON.stringify(intent, null, 2));
      return;
    }
    openTestDialog('live2d', 'success', 'Live2D 调试', message, JSON.stringify(normalized, null, 2));
    showToast('Live2D 调试指令已准备');
  }

  function queueCustomLive2DTest() {
    queueLive2DTest({
      expression: live2dTest.expression,
      motion: live2dTest.motion || 'none',
      durationMs: live2dTest.durationMs,
      expressionMix: [{ expression: live2dTest.expression, weight: 1 }],
      intensity: 0.72
    });
  }

  function queuePresetLive2DSequence(name) {
    const presets = {
      greeting: {
        sequence: [
          { expression: 'smile', motion: 'tap_body', durationMs: 2600 },
          { expression: 'neutral', delayMs: 120, durationMs: 1800 }
        ]
      },
      shy: {
        sequence: [
          { expression: 'bsmile', durationMs: 3200 },
          { expression: 'smile', delayMs: 100, durationMs: 2200 },
          { expression: 'neutral', delayMs: 120, durationMs: 1600 }
        ]
      },
      tears: {
        sequence: [
          { expression: 'namida', durationMs: 2800 },
          { expression: 'tears', delayMs: 120, durationMs: 3200 },
          { expression: 'neutral', delayMs: 180, durationMs: 1800 }
        ]
      }
    };
    queueLive2DTest(presets[name], '动作队列已加入待执行队列，返回房间后会按顺序播放。');
  }

  function clearLive2DDebugQueue() {
    clearRoomLive2DQueue();
    syncLive2DDebugState();
    showToast('Live2D 队列已清空');
  }

  function start() {
    syncLive2DDebugState();
    window.addEventListener('tsukuyomi:room-live2d-debug', onLive2DDebugEvent);
  }

  onBeforeUnmount(() => {
    window.removeEventListener('tsukuyomi:room-live2d-debug', onLive2DDebugEvent);
  });

  return {
    syncLive2DDebugState, start,
    panel: {
      live2dDebug, live2DStatusLabel, formatDebugTime, live2dTest, live2dExpressionOptions,
      live2dMotionOptions, queueCustomLive2DTest, queuePresetLive2DSequence, live2dDebugJson,
      clearLive2DDebugQueue
    }
  };
}
