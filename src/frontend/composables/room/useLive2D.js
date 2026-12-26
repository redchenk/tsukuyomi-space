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
  let rebuilt = false;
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

  // The runtime stops drawing on a lost context and cannot restore its textures.
  // Rebuild only the canvas, at most once per visit. Keep the chat mounted.
  async function recoverStage(reason) {
    ready.value = false;
    releaseStage();
    destroyLive2DRoom();
    if (rebuilt) {
      error.value = reason.message;
      loading.value = false;
      return false;
    }
    rebuilt = true;
    loading.value = true;
    // After a Metal allocation failure the GPU process can still be restarting
    // when a new context is requested. Give it time to release the old buffers.
    await new Promise(resolve => window.setTimeout(resolve, 1250));
    if (destroyed) return false;
    return mountStage();
  }

  async function init() {
    if (destroyed || loading.value) return false;
    return mountStage();
  }

  async function mountStage() {
    loading.value = true;
    try {
      window.TSUKUYOMI_LIVE2D_DISABLE_POINTER = shouldDisableLive2DPointer();
      preloadLive2DResources();
      await initLive2DRoom({ recovering: rebuilt });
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
      if (err instanceof RoomContextLost) return recoverStage(err);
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

  return { loading, ready, error, init, destroy, speak, stopSpeaking };
}
