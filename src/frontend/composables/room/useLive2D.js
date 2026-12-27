import { onBeforeUnmount, ref } from 'vue';
import {
  consumePendingRoomLive2DIntent,
  ROOM_LIVE2D_PENDING_INTENT_KEY
} from '../../services/room/live2dControl';
import {
  destroyLive2DRoom,
  initLive2DRoom,
  preloadLive2DResources,
  RoomContextLost,
  shouldDisableLive2DPointer,
  speakLive2D,
  stopLive2DSpeech
} from '../../services/room/live2dBridge';
import { mountLive2DStageBodyActuator } from '../../services/room/live2dBodyActuator';
import { mountLocalCubismBridge } from '../../services/room/live2dLocalCubismBridge';

export function useLive2D() {
  const loading = ref(false);
  const ready = ref(false);
  const error = ref('');
  let destroyed = false;
  const rebuilt = ref(false);
  let cancelRecovery = null;
  let canvas = null;
  let pendingIntentTimer;
  let destroyCubismBridge = null;
  let destroyStageBodyActuator = null;

  function consumePendingSoon() {
    window.clearTimeout(pendingIntentTimer);
    pendingIntentTimer = window.setTimeout(() => { if (!destroyed) consumePendingRoomLive2DIntent(); }, 250);
  }

  function onStorage(event) {
    if (event.key === ROOM_LIVE2D_PENDING_INTENT_KEY && ready.value) consumePendingSoon();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  function releaseStage() {
    canvas?.removeEventListener('webglcontextlost', onStageLoss);
    canvas = null;
    destroyCubismBridge?.();
    destroyStageBodyActuator?.();
    destroyCubismBridge = null;
    destroyStageBodyActuator = null;
  }

  function onStageLoss() {
    if (ready.value && !destroyed) void recoverStage(new RoomContextLost());
  }

  // One recovery per visit. If the replacement loses its context before the
  // first frame, let the GPU process settle and retry that startup once.
  async function recoverStage(reason, retryStartup = false) {
    ready.value = false;
    releaseStage();
    destroyLive2DRoom();
    if (rebuilt.value && !retryStartup) {
      error.value = reason.message;
      loading.value = false;
      return false;
    }
    rebuilt.value = true;
    loading.value = true;
    await new Promise(resolve => {
      const timer = window.setTimeout(resolve, retryStartup ? 2500 : 1250);
      cancelRecovery = () => {
        window.clearTimeout(timer);
        resolve();
      };
    });
    cancelRecovery = null;
    if (destroyed) return false;
    return mountStage({ firstRebuild: !retryStartup });
  }

  async function init() {
    if (destroyed || loading.value) return false;
    return mountStage();
  }

  async function mountStage({ firstRebuild = false } = {}) {
    loading.value = true;
    try {
      window.TSUKUYOMI_LIVE2D_DISABLE_POINTER = shouldDisableLive2DPointer();
      preloadLive2DResources();
      await initLive2DRoom({ recovering: rebuilt.value });
      if (destroyed) return false;
      releaseStage();
      canvas = document.querySelector('#live2d-container canvas');
      canvas?.addEventListener('webglcontextlost', onStageLoss, { once: true });
      destroyStageBodyActuator = mountLive2DStageBodyActuator('#live2d-container', {
        externallyDriven: true
      });
      destroyCubismBridge = mountLocalCubismBridge({
        onPerformanceFrame: destroyStageBodyActuator.renderFrame
      });
      error.value = '';
      ready.value = true;
      loading.value = false;
      consumePendingSoon();
      return true;
    } catch (err) {
      if (destroyed) return false;
      if (err instanceof RoomContextLost) return recoverStage(err, firstRebuild);
      error.value = err?.message || 'Live2D init failed';
      ready.value = false;
      loading.value = false;
      return false;
    }
  }

  function speak(options = {}) {
    speakLive2D(options);
  }

  function stopSpeaking() {
    stopLive2DSpeech();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelRecovery?.();
    window.clearTimeout(pendingIntentTimer);
    ready.value = false;
    loading.value = false;
    releaseStage();
    stopSpeaking();
    destroyLive2DRoom();
  }

  onBeforeUnmount(destroy);
  onBeforeUnmount(() => {
    window.removeEventListener('storage', onStorage);
  });

  return { loading, ready, error, rebuilt, init, destroy, speak, stopSpeaking };
}
