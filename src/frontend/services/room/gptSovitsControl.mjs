import { ONECLICK_TTS_DEFAULTS, buildGptSovitsControlRequest } from './oneclickTts.mjs';

export function normalizeLocalGptSovitsUrl(url) {
  const parsed = new URL(url || ONECLICK_TTS_DEFAULTS.apiUrl);
  if (globalThis.window?.location?.protocol === 'https:' && parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1') {
    parsed.hostname = 'localhost';
  }
  return parsed;
}

export function buildGptSovitsControlUrl(settings, pathname, params) {
  return buildGptSovitsControlRequest(normalizeLocalGptSovitsUrl(settings.apiUrl), pathname, params);
}

// Older one-click servers use image requests for weight changes. A non-image
// response is expected. Keep both controls ordered and stop when the caller
// cancels playback, even while waiting on the first request.
export function requestLocalGptSovitsControl(url, timeout = 70000, signal) {
  const clock = globalThis.window || globalThis;
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const image = new Image();
    const finish = () => {
      clock.clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      image.onload = image.onerror = null;
    };
    const done = () => { finish(); resolve(true); };
    const cancel = () => {
      finish();
      image.removeAttribute('src');
      reject(signal.reason);
    };
    const timer = clock.setTimeout(() => { finish(); resolve(false); }, timeout);
    signal?.addEventListener('abort', cancel, { once: true });
    image.onload = image.onerror = done;
    image.src = url;
  });
}

export async function ensureGptSovitsWeights(settings, signal) {
  for (const [path, key] of [['/set_gpt_weights', 'gptWeightPath'], ['/set_sovits_weights', 'sovitsWeightPath']]) {
    signal?.throwIfAborted();
    const weights_path = settings[key] || ONECLICK_TTS_DEFAULTS[key];
    await requestLocalGptSovitsControl(buildGptSovitsControlUrl(settings, path, { weights_path }), undefined, signal);
  }
}

export function normalizeGptSovitsLang(value, fallback = 'zh') {
  const raw = String(value || '').trim().toLowerCase().replace(/_/g, '-');
  const aliases = {
    cn: 'zh',
    'zh-cn': 'zh',
    'zh-hans': 'zh',
    chinese: 'zh',
    mandarin: 'zh',
    '\u4e2d\u6587': 'zh',
    '\u6c49\u8bed': 'zh',
    '\u6f22\u8a9e': 'zh',
    jp: 'ja',
    jpn: 'ja',
    japanese: 'ja',
    '\u65e5\u8bed': 'ja',
    '\u65e5\u6587': 'ja',
    '\u65e5\u672c\u8a9e': 'ja',
    english: 'en',
    '\u82f1\u8bed': 'en',
    '\u82f1\u6587': 'en',
    cantonese: 'yue',
    '\u7ca4\u8bed': 'yue',
    '\u7cb5\u8a9e': 'yue',
    korean: 'ko',
    '\u97e9\u8bed': 'ko',
    '\u97d3\u8a9e': 'ko',
    '\u81ea\u52a8': 'auto'
  };
  const normalized = aliases[raw] || raw || fallback;
  return ['zh', 'ja', 'en', 'yue', 'ko', 'auto', 'all-zh', 'all-ja', 'all-yue', 'auto-yue'].includes(normalized)
    ? normalized.replace(/-/g, '_')
    : fallback;
}

function detectGptSovitsTextLang(text) {
  const value = String(text || '');
  if (/[\u3040-\u30ff]/u.test(value)) return 'ja';
  if (/[\uac00-\ud7af]/u.test(value)) return 'ko';
  if (/[\u4e00-\u9fff]/u.test(value)) return 'zh';
  return 'en';
}

function resolveGptSovitsTextLang(text, settings) {
  const configured = normalizeGptSovitsLang(settings.textLang || settings.model, 'auto');
  return configured === 'auto' ? detectGptSovitsTextLang(text) : configured;
}

// Settings use cut5. Very short conversational cues use cut0. The Live2D
// player also asks for a fresh URL on a repeated line.
export function buildGptSovitsAudioUrl(text, settings, { splitMethod = 'cut5', refresh = false } = {}) {
  const url = normalizeLocalGptSovitsUrl(settings.apiUrl);
  url.searchParams.set('text', String(text));
  url.searchParams.set('text_lang', resolveGptSovitsTextLang(text, settings));
  url.searchParams.set('ref_audio_path', String(settings.refAudioPath || settings.voice || '').trim());
  url.searchParams.set('prompt_text', settings.promptText || '');
  url.searchParams.set('prompt_lang', normalizeGptSovitsLang(settings.promptLang, 'ja'));
  url.searchParams.set('text_split_method', splitMethod);
  url.searchParams.set('batch_size', '1');
  url.searchParams.set('media_type', 'wav');
  url.searchParams.set('streaming_mode', 'false');
  url.searchParams.set('parallel_infer', 'true');
  if (refresh) url.searchParams.set('_', String(Date.now()));
  return url.toString();
}
