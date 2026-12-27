import { computed, inject, onBeforeUnmount, onMounted, reactive } from 'vue';
import { apiFetch } from '../../api/client';
import { uiText } from '../../i18n/runtime';
import { useLive2D } from './useLive2D';
import { useRoomChat } from './useRoomChat';
import { roomStageCharacterName } from '../../services/room/roomPersona.mjs';
import { useRoomDiary } from './useRoomDiary';
import { useRoomMusic } from './useRoomMusic';
import { useRoomNote } from './useRoomNote';
import { useRoomPanels } from './useRoomPanels';
import { useRoomProfile } from './useRoomProfile';
import { useRoomWorld } from './useRoomWorld';

export function useRoomState({ animated = true } = {}) {
  const loading = reactive({
    active: true,
    error: false,
    title: 'SYNCHRONIZING...',
    detail: 'Loading room assets...'
  });
  const live2d = useLive2D();
  const panels = useRoomPanels();
  const world = useRoomWorld(apiFetch, uiText);
  const sharedMusic = inject('siteMusic', null);
  const music = sharedMusic || useRoomMusic();
  const profile = useRoomProfile();
  const note = useRoomNote();
  const diary = useRoomDiary();
  const chat = useRoomChat({ live2d, world, diary });

  async function init() {
    loading.active = true;
    loading.error = false;
    loading.title = 'SYNCHRONIZING...';
    loading.detail = 'Loading room assets...';
    try {
      if (animated) await live2d.init();
      loading.active = false;
    } catch (err) {
      loading.title = 'LIVE2D LOAD FAILED';
      loading.detail = err?.message || 'Live2D init failed';
      loading.active = false;
      loading.error = true;
    }
  }

  function destroy() {
    chat.destroy();
    if (!sharedMusic) music.destroy();
    if (animated) live2d.destroy();
  }

  onMounted(init);
  onBeforeUnmount(destroy);

  return {
    loading,
    live2d,
    panels,
    world,
    music,
    profile,
    note,
    diary,
    chat,
    stageCharacterName: computed(() => roomStageCharacterName())
  };
}
