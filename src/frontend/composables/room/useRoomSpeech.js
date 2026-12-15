import { ref } from 'vue';
import { useRafFn } from '@vueuse/core';
import { readJson } from '../../services/room/roomStorage.js';
import {
  describeAudioPlaybackError, prepareAsyncAudioSource, primeAsyncAudioPlayback, releaseAsyncAudioPlayback
} from '../../services/room/audioPlayback.js';

async function loadSpeech(...args) {
  const { prepareRoomSpeech } = await import('../../services/room/roomSpeechSource.mjs');
  return prepareRoomSpeech(...args);
}

export function useRoomSpeech({ live2d, messages, addMessage }, prepareSpeech = loadSpeech) {
  const ttsState = ref({ messageId: '', status: 'idle' });
  let current = null;
  const frames = useRafFn(syncSpeech, { immediate: false });

  function stopTTS() {
    const session = current;
    current = null;
    frames.pause();
    live2d?.stopSpeaking?.();
    if (!session) return;
    session.controller.abort();
    const { audio } = session.playback;
    audio.onplay = audio.onplaying = audio.onpause = audio.ontimeupdate = null;
    audio.onended = audio.onerror = null;
    releaseAsyncAudioPlayback(session.playback);
    if (session.url) URL.revokeObjectURL(session.url);
    ttsState.value = { messageId: '', status: 'idle' };
  }

  // play() and playing can fire while the browser is still buffering.
  // Start the expression and lip sync only after the playhead advances.
  function syncSpeech() {
    const session = current;
    if (!session?.source || session.started) return frames.pause();
    const { audio } = session.playback;
    if (audio.ended || audio.paused) return frames.pause();
    const playedEnd = audio.played?.length ? audio.played.end(audio.played.length - 1) : 0;
    if (audio.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !(audio.currentTime > 0 || playedEnd > 0)) return;
    session.started = true;
    frames.pause();
    ttsState.value = { messageId: session.messageId, status: 'playing' };
    const seconds = Number(audio.duration);
    live2d?.speak?.({
      text: session.source.text, audio, live2d: session.intent, source: 'tts-playback',
      audioDuration: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
    });
  }

  function fail(session, error) {
    if (current !== session) return;
    const local = session.source?.localEndpoint;
    stopTTS();
    const reason = local && error?.name !== 'NotAllowedError'
      ? `无法直接访问本机 GPT-SoVITS ${new URL(local).origin}，请确认 API 已启动且浏览器允许访问本机服务。`
      : describeAudioPlaybackError(error);
    addMessage('system', `TTS 播放失败：${reason}`);
  }

  async function playTTS(text, messageId = '', live2dIntent = null) {
    const settings = readJson('roomTTSSettings', {});
    if (!settings.enabled) {
      addMessage('system', '请先在 TTS 设置中启用语音合成');
      return;
    }
    stopTTS();
    // Keep this synchronous with the user's click for mobile autoplay policy.
    const session = {
      messageId, controller: new AbortController(), playback: primeAsyncAudioPlayback(),
      intent: live2dIntent || messages.value.find(item => item.id === messageId)?.live2d || null
    };
    current = session;
    ttsState.value = { messageId, status: 'loading' };
    try {
      const source = await prepareSpeech(text, settings, session.intent, session.controller.signal);
      if (current !== session) return;
      session.source = { text: source.text, localEndpoint: source.localEndpoint };
      if (source.blob) session.url = URL.createObjectURL(source.blob);
      const audio = await prepareAsyncAudioSource(session.playback, session.url || source.url);
      if (current !== session) return;
      const watch = () => {
        if (current === session && !session.started && !audio.ended && !audio.paused) frames.resume();
      };
      audio.onplay = audio.onplaying = watch;
      audio.onpause = () => { if (current === session) frames.pause(); };
      audio.ontimeupdate = () => { if (current === session) syncSpeech(); };
      audio.onended = () => { if (current === session) stopTTS(); };
      audio.onerror = () => fail(session, audio.error);
      await audio.play();
      watch();
    } catch (error) {
      fail(session, error);
    }
  }

  return { ttsState, stopTTS, playTTS };
}
