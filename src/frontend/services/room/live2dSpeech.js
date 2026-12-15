import { buildGptSovitsAudioUrl, ensureGptSovitsWeights } from './gptSovitsControl.mjs';
import { apiFetch } from '../../api/client';
import { readJson } from './roomStorage';
import { requestTtsAudioBlob, ttsUsesProxy } from './ttsTransport';

function compactSpeechText(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, '')
    .replace(/[,.!?;:'"()[\]{}<>\u3001\u3002\uff0c\uff01\uff1f\uff1b\uff1a\u201c\u201d\u2018\u2019\uff08\uff09\u3010\u3011\u300a\u300b~\-]/g, '')
    .trim();
}

function clamp(value, min, max, fallback = min) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(Math.max(numeric, min), max);
}

function estimateSpeechDurationMs(text) {
  const length = compactSpeechText(text).length;
  return clamp(1500 + length * 145, 1800, 16000, 3200);
}

function pickSplitMethod(text) {
  return compactSpeechText(text).length <= 4 ? 'cut0' : 'cut5';
}

function dispatchMouth(value) {
  window.dispatchEvent(new CustomEvent('tsukuyomi:live2d-mouth', {
    detail: { value: Math.min(Math.max(Number(value) || 0, 0), 1) }
  }));
}

function stopAnimationFrame(id) {
  if (id) window.cancelAnimationFrame(id);
}

export function createLive2DSpeechPlayer({ onState } = {}) {
  let currentAudio = null;
  let frameId = 0;
  let audioContext = null;
  let sourceNode = null;
  let analyser = null;
  let currentReject = null;
  let queueToken = 0;
  let queueRunning = false;
  const speechQueue = [];

  function setState(patch) {
    onState?.(patch);
  }

  function stopMouth() {
    stopAnimationFrame(frameId);
    frameId = 0;
    dispatchMouth(0);
  }

  function makeStopError() {
    const error = new Error('Speech stopped');
    error.name = 'AbortError';
    return error;
  }

  function isStopError(error) {
    return error?.name === 'AbortError';
  }

  function releaseAudio(audio) {
    const url = audio?.dataset?.objectUrl || '';
    if (url) {
      URL.revokeObjectURL(url);
      audio.dataset.objectUrl = '';
    }
  }

  function clearCurrentAudio() {
    stopMouth();
    if (currentAudio) {
      const audio = currentAudio;
      currentAudio.pause();
      audio.onplay = null;
      audio.onplaying = null;
      audio.ontimeupdate = null;
      audio.onended = null;
      audio.onerror = null;
      currentAudio = null;
      releaseAudio(audio);
    }
    sourceNode?.disconnect?.();
    sourceNode = null;
    analyser = null;
    currentReject = null;
  }

  function rejectQueued(error = makeStopError()) {
    while (speechQueue.length) {
      const item = speechQueue.shift();
      item.reject(error);
    }
  }

  function stop() {
    queueToken += 1;
    rejectQueued();
    if (currentReject) currentReject(makeStopError());
    clearCurrentAudio();
    setState({ status: 'idle', error: '' });
  }

  function startSyntheticMouth(text, audio) {
    const seed = Math.max(4, compactSpeechText(text).length);
    const tick = () => {
      if (!currentAudio || currentAudio !== audio || audio.paused || audio.ended) {
        stopMouth();
        return;
      }
      const t = audio.currentTime || 0;
      const pulse = Math.max(0, Math.sin(t * 18 + seed * 0.07));
      const accent = Math.max(0, Math.sin(t * 7.3 + seed * 0.13));
      dispatchMouth(Math.min(0.95, 0.08 + pulse * 0.58 + accent * 0.22));
      frameId = window.requestAnimationFrame(tick);
    };
    tick();
  }

  function startAnalysedMouth(text, audio) {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        startSyntheticMouth(text, audio);
        return;
      }
      audioContext ||= new AudioContextClass();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      sourceNode = audioContext.createMediaElementSource(audio);
      sourceNode.connect(analyser);
      analyser.connect(audioContext.destination);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!currentAudio || currentAudio !== audio || audio.paused || audio.ended || !analyser) {
          stopMouth();
          return;
        }
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const sample of data) {
          const centered = sample - 128;
          sum += centered * centered;
        }
        const rms = Math.sqrt(sum / data.length) / 128;
        dispatchMouth(Math.min(1, rms * 3.2));
        frameId = window.requestAnimationFrame(tick);
      };
      tick();
    } catch (_) {
      startSyntheticMouth(text, audio);
    }
  }

  async function makeAudio(text, settings) {
    const directLocalGptSovits = settings.provider === 'gpt-sovits' && !ttsUsesProxy(settings);
    if (directLocalGptSovits) {
      await ensureGptSovitsWeights(settings);
      const line = String(text || '').trim() || 'OK.';
      const audio = new Audio(buildGptSovitsAudioUrl(line, settings, {
        splitMethod: pickSplitMethod(line), refresh: true
      }));
      audio.dataset.mouthMode = 'synthetic';
      return audio;
    }

    const audioBlob = await requestTtsAudioBlob(text, {
      ...settings,
      textLang: settings.textLang || 'auto'
    }, {
      fetchDirect: fetch,
      fetchProxy: apiFetch
    });
    const objectUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(objectUrl);
    audio.dataset.objectUrl = objectUrl;
    return audio;
  }

  async function playInternal(text, options = {}, token = queueToken) {
    const speechText = String(text || '').trim();
    if (!speechText) return false;
    const settings = readJson('roomTTSSettings', {});
    if (!settings.enabled) {
      setState({ status: 'disabled', error: '' });
      return false;
    }
    setState({ status: 'loading', error: '' });
    try {
      const audio = await makeAudio(speechText, { ...settings, replyEmotion: options.live2d?.emotion || options.emotion || options.expression });
      if (token !== queueToken) {
        releaseAudio(audio);
        throw makeStopError();
      }
      currentAudio = audio;
      audio.preload = 'auto';
      let started = false;
      let playbackStartFrame = 0;
      const clearPlaybackStartCheck = () => {
        if (!playbackStartFrame) return;
        window.cancelAnimationFrame(playbackStartFrame);
        playbackStartFrame = 0;
      };
      const hasPlaybackProgress = () => {
        const playedEnd = audio.played?.length ? audio.played.end(audio.played.length - 1) : 0;
        return !audio.paused
          && !audio.ended
          && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
          && ((Number(audio.currentTime) || 0) > 0 || playedEnd > 0);
      };
      const watchPlaybackStart = () => {
        if (started || currentAudio !== audio || audio.ended) return;
        clearPlaybackStartCheck();
        playbackStartFrame = window.requestAnimationFrame(confirmPlaybackStarted);
      };
      const confirmPlaybackStarted = () => {
        playbackStartFrame = 0;
        if (started || currentAudio !== audio || audio.ended) return;
        if (!hasPlaybackProgress()) {
          watchPlaybackStart();
          return;
        }
        started = true;
        setState({ status: 'playing', error: '' });
        const durationMs = Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 1000)
          : estimateSpeechDurationMs(speechText);
        try {
          options.onStart?.({
            audio,
            speechText,
            mouthText: speechText,
            durationMs,
            startedAt: performance.now()
          });
        } catch (_) {
          // Animation hooks should not interrupt audio playback.
        }
        if (audio.dataset.mouthMode === 'synthetic') {
          startSyntheticMouth(speechText, audio);
        } else {
          startAnalysedMouth(speechText, audio);
        }
      };
      await new Promise((resolve, reject) => {
        currentReject = reject;
        audio.onplay = watchPlaybackStart;
        audio.onplaying = watchPlaybackStart;
        audio.ontimeupdate = confirmPlaybackStarted;
        audio.onended = () => {
          clearPlaybackStartCheck();
          resolve();
        };
        audio.onerror = () => {
          clearPlaybackStartCheck();
          reject(new Error('Audio playback failed'));
        };
        audio.play().then(watchPlaybackStart).catch((error) => {
          clearPlaybackStartCheck();
          reject(error);
        });
      });
      if (currentAudio === audio) clearCurrentAudio();
      return true;
    } catch (error) {
      clearCurrentAudio();
      if (isStopError(error)) return false;
      setState({ status: 'error', error: error.message || 'TTS failed' });
      throw error;
    }
  }

  async function play(text, options = {}) {
    const speechText = String(text || '').trim();
    if (!speechText) return;
    stop();
    queueToken += 1;
    await playInternal(speechText, options, queueToken);
    setState({ status: 'idle', error: '' });
  }

  async function runQueue(token) {
    if (queueRunning) return;
    queueRunning = true;
    try {
      while (speechQueue.length && token === queueToken) {
        const item = speechQueue.shift();
        try {
          const played = await playInternal(item.text, item.options, token);
          if (played === false) item.reject(makeStopError());
          else item.resolve();
        } catch (error) {
          item.reject(error);
        }
      }
    } finally {
      queueRunning = false;
      if (token === queueToken && !currentAudio && speechQueue.length < 1) {
        setState({ status: 'idle', error: '' });
      }
      if (speechQueue.length) runQueue(queueToken);
    }
  }

  function enqueue(text, options = {}) {
    const speechText = String(text || '').trim();
    if (!speechText) return Promise.resolve();
    const settings = readJson('roomTTSSettings', {});
    if (!settings.enabled) {
      setState({ status: 'disabled', error: '' });
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      speechQueue.push({ text: speechText, options, resolve, reject });
      runQueue(queueToken);
    });
  }

  function clearQueue() {
    rejectQueued();
  }

  function destroy() {
    stop();
    if (audioContext) {
      audioContext.close?.().catch(() => {});
      audioContext = null;
    }
  }

  return { play, enqueue, playQueued: enqueue, clearQueue, stop, destroy };
}
