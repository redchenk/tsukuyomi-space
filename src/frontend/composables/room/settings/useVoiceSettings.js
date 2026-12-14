import { readJson, writeJson } from '../../../services/room/roomStorage';
import { normalizeGptSovitsLang, buildGptSovitsAudioUrl, ensureGptSovitsWeights } from '../../../services/room/gptSovitsControl.mjs';
import { ONECLICK_TTS_DEFAULTS, isOneclickApiUrl } from '../../../services/room/oneclickTts.mjs';
import fishAudio from '../../../../../shared/fish-audio.cjs';
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { apiFetch, apiUrl } from '../../../api/client';
import { describeAudioPlaybackError, prepareAsyncAudioSource, primeAsyncAudioPlayback, releaseAsyncAudioPlayback } from '../../../services/room/audioPlayback';
import { requestTtsAudioBlob, ttsUsesProxy } from '../../../services/room/ttsTransport';

function endpointLabel(value) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname;
  } catch { return ''; }
}

export function useVoiceSettings({ props, showToast, persistSettings, rememberSaved, openTestDialog, testDialog }) {
  const MINIMAX_DEFAULT_VOICE_ID = 'female-shaonv';
  const LEGACY_MINIMAX_DEFAULT_VOICE_IDS = ['yachiyo_jp_prompt_20260525c', 'English_expressive_narrator'];
  const TTS_PRESETS = {
    official: { label: '官方直供 · ¥0.05 / 条', provider: 'official', apiUrl: '', model: '', voice: '', textLang: 'ja', useProxy: true },
    officialFish: { label: '官方直供 · Fish Audio · ¥0.05 / 条', provider: 'official', officialEngine: 'fish-audio', apiUrl: '', model: '', voice: '', textLang: 'auto', useProxy: true },
    fishAudio: { label: 'Fish Audio', provider: 'fish-audio', apiUrl: fishAudio.endpoint, model: 's2.1-pro', voice: fishAudio.yachiyoVoice, textLang: 'ja', useProxy: true },
    mimo: { label: 'MiMo-V2.5-TTS', provider: 'mimo', apiUrl: 'https://api.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2.5-tts', voice: 'mimo_default' },
    openai: { label: 'OpenAI TTS', provider: 'openai', apiUrl: 'https://api.openai.com/v1/audio/speech', model: 'tts-1', voice: 'alloy' },
    openaiCompatible: { label: 'OpenAI Compatible', provider: 'openai-compatible', apiUrl: 'https://api.example.com/v1/audio/speech', model: 'tts-1', voice: 'alloy' },
    minimax: { label: 'MiniMax TTS', provider: 'minimax', apiUrl: 'https://api.minimaxi.com/v1/t2a_v2', model: 'speech-2.8-hd', voice: MINIMAX_DEFAULT_VOICE_ID, textLang: 'ja' },
    elevenlabs: { label: 'ElevenLabs', provider: 'elevenlabs', apiUrl: 'https://api.elevenlabs.io/v1/text-to-speech', model: 'eleven_multilingual_v2', voice: '21m00Tcm4TlvDq8ikWAM' },
    gptSovitsLocal: { ...ONECLICK_TTS_DEFAULTS, label: 'GPT-SoVITS（八千代一键包 / 本机）' },
    custom: { label: '自定义', provider: 'custom', apiUrl: '', model: '', voice: '' }
  };
  const GPT_SOVITS_LANGUAGE_OPTIONS = [
    { value: 'zh', label: '中文 / zh' },
    { value: 'ja', label: '日语 / ja' },
    { value: 'en', label: '英语 / en' },
    { value: 'yue', label: '粤语 / yue' },
    { value: 'ko', label: '韩语 / ko' },
    { value: 'auto', label: '自动 / auto' }
  ];

  let preview = null;
  const tts = reactive({ ...ONECLICK_TTS_DEFAULTS });
  const officialTtsStatus = ref({ online: false });
  function capacityFor(engine) {
    return engine === 'fish-audio' ? officialTtsStatus.value?.fishAudio || { online: false } : officialTtsStatus.value;
  }
  const selectedOfficialTts = computed(() => capacityFor(tts.officialEngine));
  const fishControls = computed(() => tts.provider === 'fish-audio' || (tts.provider === 'official' && (tts.officialEngine === 'fish-audio' || selectedOfficialTts.value.supportsEmotion)));
  const officialTtsTesting = ref(false);
  const ttsSourceGroup = ref('local');
  const ttsDrafts = new Map();
  const ttsPresetKey = computed(() => Object.keys(TTS_PRESETS).find(key => TTS_PRESETS[key].provider === tts.provider && (TTS_PRESETS[key].officialEngine || '') === (tts.officialEngine || '')) || 'custom');
  function presetGroup(preset) { return preset.provider === 'official' ? 'official' : preset.provider === 'gpt-sovits' ? 'local' : 'personal'; }
  const visibleTtsPresets = computed(() => Object.entries(TTS_PRESETS).filter(([, preset]) => presetGroup(preset) === ttsSourceGroup.value));
  watch(ttsPresetKey, key => { ttsSourceGroup.value = presetGroup(TTS_PRESETS[key]); }, { immediate: true });
  const initialTtsSettings = { ...tts };

  function defaultTtsUrl(provider) {
    if (provider === 'openai' || provider === 'openai-compatible') return 'https://api.openai.com/v1/audio/speech';
    if (provider === 'elevenlabs') return 'https://api.elevenlabs.io/v1/text-to-speech';
    if (provider === 'minimax') return 'https://api.minimaxi.com/v1/t2a_v2';
    if (provider === 'gpt-sovits') return 'http://localhost:9880/tts';
    return 'https://api.xiaomimimo.com/v1/chat/completions';
  }

  function gptSovitsPathWarning(path) {
    return /[^\x00-\x7F]/.test(String(path || ''))
      ? '参考音频路径保留原样；请确认它在运行 GPT-SoVITS 的设备上真实存在。'
      : '';
  }

  function gptSovitsTestText(settings) {
    const promptLang = normalizeGptSovitsLang(settings.promptLang, 'ja');
    const textLang = normalizeGptSovitsLang(settings.textLang || settings.model, 'auto');
    const lang = textLang === 'auto' ? promptLang : textLang;
    if (lang === 'ja') return 'こんにちは、月見八千代です。今夜の月明かりも、とても優しいですね。';
    if (lang === 'en') return 'Hello, I am Tsukimi Yachiyo. The moonlight feels gentle tonight.';
    if (lang === 'ko') return '안녕하세요, 저는 츠키미 야치요입니다. 오늘 밤 달빛도 참 부드럽네요.';
    return '你好，我是八千代辉夜姬。今晚的月光，也很温柔。';
  }

  function applySetupTtsProvider(provider) {
    if (TTS_PRESETS[provider]?.provider === 'official' && (!capacityFor(TTS_PRESETS[provider].officialEngine).online || !props.user?.id)) return;
    ttsDrafts.set(ttsPresetKey.value, JSON.parse(JSON.stringify(tts)));
    if (ttsDrafts.has(provider)) Object.assign(tts, ttsDrafts.get(provider));
    else applyTtsPreset(provider);
    tts.enabled = true;
  }

  function applyTtsPreset(name) {
    const preset = TTS_PRESETS[name];
    if (!preset) return;
    const connectedUrl = preset.provider === 'gpt-sovits' && isOneclickApiUrl(tts.apiUrl) ? tts.apiUrl : '';
    if (tts.provider !== preset.provider && [tts.provider, preset.provider].includes('fish-audio')) tts.apiKey = '';
    tts.officialEngine = preset.officialEngine || '';
    tts.officialFishModel = '';
    if (preset.provider === 'fish-audio' || preset.provider === 'official') tts.fishStyle ||= 'auto';
    tts.provider = preset.provider;
    tts.apiUrl = connectedUrl || preset.apiUrl;
    tts.model = preset.model;
    tts.voice = preset.voice;
    if ('useProxy' in preset) tts.useProxy = Boolean(preset.useProxy);
    if ('textLang' in preset) tts.textLang = preset.textLang;
    if ('promptLang' in preset) tts.promptLang = preset.promptLang;
    if ('refAudioPath' in preset) tts.refAudioPath = preset.refAudioPath;
    if ('promptText' in preset) tts.promptText = preset.promptText;
    if ('gptWeightPath' in preset) tts.gptWeightPath = preset.gptWeightPath;
    if ('sovitsWeightPath' in preset) tts.sovitsWeightPath = preset.sovitsWeightPath;
    if (tts.provider === 'gpt-sovits') tts.useProxy = ttsUsesProxy(tts);
  }

  function saveTTS(showDialog = true) {
    const shouldShowDialog = showDialog !== false;
    if (tts.provider === 'official') {
      if (tts.enabled && !props.user?.id) { showToast('请登录后使用官方语音', 'error'); return false; }
      const settings = { enabled: Boolean(tts.enabled), provider: 'official', useProxy: true,
        officialAccount: props.user?.id || '', officialEngine: tts.officialEngine || '', supportsEmotion: Boolean(selectedOfficialTts.value.supportsEmotion),
        officialFishModel: tts.officialFishModel || '',
        fishStyle: tts.fishStyle, textLang: selectedOfficialTts.value.language || 'auto' };
      if (!persistSettings('roomTTSSettings', settings, '官方语音设置')) return false;
      rememberSaved('tts');
      showToast(settings.enabled && !selectedOfficialTts.value.online ? '设置已保存，算力恢复在线后可继续使用' : '官方语音设置已保存');
      return true;
    }
    if (tts.enabled) {
      try {
        const endpoint = new URL(String(tts.apiUrl || defaultTtsUrl(tts.provider)).trim());
        if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error();
        tts.apiUrl = endpoint.href;
      } catch (_) {
        showToast('请填写有效的 HTTP(S) 语音端点，或关闭语音', 'error');
        return false;
      }
    }
    if (tts.provider === 'gpt-sovits') {
      tts.textLang = normalizeGptSovitsLang(tts.textLang || tts.model, 'auto');
      tts.promptLang = normalizeGptSovitsLang(tts.promptLang, 'ja');
      tts.model = tts.textLang;
      tts.refAudioPath = String(tts.refAudioPath || tts.voice || '').trim();
      tts.gptWeightPath = String(tts.gptWeightPath || ONECLICK_TTS_DEFAULTS.gptWeightPath).trim();
      tts.sovitsWeightPath = String(tts.sovitsWeightPath || ONECLICK_TTS_DEFAULTS.sovitsWeightPath).trim();
      tts.useProxy = ttsUsesProxy(tts);
    }
    if (tts.enabled && tts.provider === 'fish-audio') {
      try {
        if (tts.apiUrl !== fishAudio.endpoint) throw new Error('Fish Audio 仅支持官方语音端点');
        fishAudio.validate(tts.model, String(tts.voice || '').trim());
      } catch (error) { showToast(error.message, 'error'); return false; }
    }
    if (tts.provider === 'minimax') {
      tts.textLang = normalizeGptSovitsLang(tts.textLang || 'ja', 'ja');
      tts.model = String(tts.model || 'speech-2.8-hd').trim();
      tts.voice = String(tts.voice || MINIMAX_DEFAULT_VOICE_ID).trim();
    }
    const hasTtsLanguageSelect = tts.provider === 'gpt-sovits' || tts.provider === 'minimax';
    const settings = {
      enabled: Boolean(tts.enabled),
      provider: tts.provider || 'mimo',
      ...(tts.provider === 'fish-audio' ? { fishStyle: tts.fishStyle } : {}),
      apiUrl: String(tts.apiUrl || '').trim(),
      apiKey: String(tts.apiKey || '').trim(),
      model: String(tts.model || '').trim(),
      voice: String(tts.voice || '').trim(),
      refAudioPath: String(tts.refAudioPath || '').trim(),
      promptText: String(tts.promptText || '').trim(),
      textLang: hasTtsLanguageSelect ? normalizeGptSovitsLang(tts.textLang, tts.provider === 'minimax' ? 'ja' : 'auto') : String(tts.textLang || '').trim(),
      promptLang: tts.provider === 'gpt-sovits' ? normalizeGptSovitsLang(tts.promptLang, 'ja') : String(tts.promptLang || '').trim(),
      gptWeightPath: String(tts.gptWeightPath || '').trim(),
      sovitsWeightPath: String(tts.sovitsWeightPath || '').trim(),
      useProxy: Boolean(tts.useProxy)
    };
    try {
      writeJson('roomTTSSettings', settings);
    } catch (error) {
      const message = `TTS 设置保存失败：${error.message || '浏览器存储不可用'}`;
      if (shouldShowDialog) openTestDialog('tts', 'error', 'TTS 设置保存失败', message);
      showToast(message, 'error');
      return false;
    }
    const localGptSovits = tts.provider === 'gpt-sovits';
    if (shouldShowDialog) {
      openTestDialog(
        'tts',
        tts.enabled && (tts.apiKey || localGptSovits) ? 'success' : 'warning',
        'TTS 设置已保存',
        tts.enabled
          ? (tts.apiKey || localGptSovits ? 'TTS 语音设置已保存到当前浏览器。' : 'TTS 已启用并保存，但还没有填写 API Key。')
          : 'TTS 设置已保存，当前未启用语音合成。',
        `Provider：${tts.provider || 'mimo'}\n端点：${endpointLabel(tts.apiUrl || defaultTtsUrl(tts.provider))}\n模型/语言：${String(tts.model || tts.textLang || '').trim() || '未填写'}\n音色/参考音频：${String(tts.voice || tts.refAudioPath || '').trim() || '未填写'}\n请求方式：${tts.useProxy ? '服务器受限代理' : '浏览器直连'}${gptSovitsPathWarning(tts.refAudioPath) ? `\n提示：${gptSovitsPathWarning(tts.refAudioPath)}` : ''}`
      );
    }
    rememberSaved('tts');
    showToast('TTS 设置已保存');
    return true;
  }

  function stopPreview() {
    if (!preview) return;
    const { controller, playback, url } = preview;
    preview = null;
    controller.abort();
    releaseAsyncAudioPlayback(playback);
    if (url) URL.revokeObjectURL(url);
    officialTtsTesting.value = false;
  }

  watch(() => testDialog.visible && testDialog.target === 'tts', open => {
    if (!open) stopPreview();
  });

  async function testTTS() {
    if (officialTtsTesting.value) return;
    if (tts.provider === 'official' && (!selectedOfficialTts.value.online || !props.user?.id)) {
      showToast('请登录并等待官方算力上线后再试听', 'error'); return;
    }
    if (!saveTTS()) return;
    if (!['gpt-sovits', 'official'].includes(tts.provider) && !tts.apiKey) {
      openTestDialog('tts', 'error', 'TTS 语音测试', '请先填写 TTS API Key。', 'API Key 只保存在当前浏览器，用于直接请求你选择的语音供应商。');
      showToast('请先填写 TTS API Key', 'error');
      return;
    }
    stopPreview();
    const session = { controller: new AbortController(), playback: primeAsyncAudioPlayback() };
    const { signal } = session.controller;
    preview = session;
    const official = tts.provider === 'official';
    const japaneseSample = (tts.provider === 'official' && selectedOfficialTts.value.language === 'ja') || (tts.provider === 'fish-audio' && tts.textLang === 'ja');
    const testText = japaneseSample ? 'こんにちは。今夜も、月がきれいですね。' : tts.provider === 'gpt-sovits' || tts.provider === 'minimax'
      ? gptSovitsTestText(tts)
      : '你好，我是八千代辉夜姬。今晚的月光，也很温柔。';
    if (tts.provider === 'official') openTestDialog('tts', 'loading', '官方语音试听', '正在合成八千代语音…', '成功合成后按 ¥0.05 / 条结算，失败不扣费。重复试听有效缓存不会再次扣费。');
    else openTestDialog('tts', 'loading', 'TTS 语音测试', tts.useProxy ? '正在通过站内受限代理请求语音供应商...' : '正在请求语音供应商...', `${tts.useProxy ? apiUrl('/api/tts') : endpointLabel(tts.apiUrl || defaultTtsUrl(tts.provider))}\nProvider：${tts.provider || 'mimo'}\n模型/语言：${tts.model || tts.textLang || '未填写'}\n音色/参考音频：${tts.voice || tts.refAudioPath || '未填写'}\n测试文本：${testText}`);
    officialTtsTesting.value = official;
    try {
      const local = tts.provider === 'gpt-sovits' && !tts.useProxy;
      let detail, source;
      if (local) {
        await ensureGptSovitsWeights(tts, signal);
        if (signal.aborted) return;
        source = buildGptSovitsAudioUrl(testText, tts);
        detail = endpointLabel(source);
      } else {
        const blob = await requestTtsAudioBlob(testText, {
          ...tts,
          replyEmotion: 'happy', supportsEmotion: Boolean(selectedOfficialTts.value.supportsEmotion),
          officialAccount: props.user?.id || '',
          textLang: normalizeGptSovitsLang(tts.textLang, tts.provider === 'minimax' ? 'ja' : 'auto'),
          promptLang: normalizeGptSovitsLang(tts.promptLang, 'ja')
        }, {
          fetchDirect: (url, options) => fetch(url, { ...options, signal }),
          fetchProxy: official ? apiFetch : (url, options) => apiFetch(url, { ...options, signal })
        });
        if (signal.aborted) return;
        session.url = URL.createObjectURL(blob);
        source = session.url;
        detail = `音频类型：${blob.type || '未知'}\n大小：${blob.size} bytes`;
      }
      const audio = await prepareAsyncAudioSource(session.playback, source);
      if (signal.aborted) return;
      audio.addEventListener('ended', () => {
        if (session === preview) stopPreview();
      }, { once: true, signal });
      await audio.play();
      if (signal.aborted) return;
      openTestDialog('tts', 'success', 'TTS 语音测试', local
        ? '已直接请求本机 GPT-SoVITS 并开始播放。' : '连接成功，已开始播放测试语音。', detail);
      showToast('TTS 测试成功');
    } catch (error) {
      if (signal.aborted) return;
      stopPreview();
      const message = describeAudioPlaybackError(error);
      openTestDialog('tts', 'error', 'TTS 语音测试', '测试失败。', tts.provider === 'official' ? message : `${message}\n\n如果浏览器控制台显示 CORS，说明该供应商不允许浏览器直连，需要改用受限后端桥接。`);
      showToast(`TTS 测试失败：${message}`, 'error');
    } finally {
      if (session === preview) officialTtsTesting.value = false;
    }
  }

  function restore() {
    Object.assign(tts, { ...initialTtsSettings, ...readJson('roomTTSSettings', {}) });
    if (tts.provider === 'official' && tts.officialFishModel) tts.officialFishModel = fishAudio.officialModel(tts.officialFishModel);
    if (tts.provider === 'gpt-sovits') {
      if (!tts.apiUrl) tts.apiUrl = defaultTtsUrl('gpt-sovits');
      tts.useProxy = ttsUsesProxy(tts);
    }
    if (tts.provider === 'minimax') {
      if (!tts.apiUrl || /api\.minimax\.chat/.test(tts.apiUrl)) tts.apiUrl = defaultTtsUrl('minimax');
      if (!tts.model) tts.model = 'speech-2.8-hd';
      if (!tts.voice || LEGACY_MINIMAX_DEFAULT_VOICE_IDS.includes(tts.voice)) tts.voice = MINIMAX_DEFAULT_VOICE_ID;
      if (!tts.textLang) tts.textLang = 'ja';
    }
  }

  onBeforeUnmount(stopPreview);

  return {
    tts, ttsDrafts, saveTTS, applyTtsPreset, restore,
    panel: {
      tts, selectedOfficialTts, ttsSourceGroup, officialTtsStatus, presetGroup, TTS_PRESETS,
      ttsPresetKey, applySetupTtsProvider, visibleTtsPresets, capacityFor, fishControls,
      GPT_SOVITS_LANGUAGE_OPTIONS, gptSovitsPathWarning, testTTS, officialTtsTesting, saveTTS
    }
  };
}
