import { withRequestTimeout } from '../../utils/requestTimeout.mjs';
import fishAudio from '../../../../shared/fish-audio.cjs';
const active = new Map();
const keys = new Map();
const PREFIX = 'official-voice-v1:';
async function audioFingerprint(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
function savedRequest(fingerprint) {
  let saved = keys.get(fingerprint);
  try { saved ||= JSON.parse(sessionStorage.getItem(PREFIX + fingerprint)); } catch (_) { /* Storage is optional. */ }
  return saved && Date.now() - saved.time <= 24 * 3600000 ? saved : null;
}
export async function requestOfficialTts(text, settings, request, prepareText) {
  if (!settings.officialAccount || typeof request !== 'function') throw new Error('请登录后重新保存官方语音设置。');
  const account = settings.officialAccount;
  const engine = settings.officialEngine === 'fish-audio' ? 'fish-audio' : '';
  const fish = Boolean(engine || settings.supportsEmotion);
  const emotion = fish ? fishAudio.resolveStyle(settings.fishStyle, settings.replyEmotion) : '';
  const model = fish ? fishAudio.officialModel(settings.officialFishModel || '') : '';
  const cacheText = id => fish ? JSON.stringify([account, text, engine, emotion, id, settings.textLang || 'auto']) : `${account}\n${text}`;
  const fingerprint = await audioFingerprint(cacheText(model));
  if (active.has(fingerprint)) return active.get(fingerprint);
  const run = async () => {
    let saved = savedRequest(fingerprint);
    let legacyKey;
    if (!saved && model === fishAudio.productionModel) {
      // An interrupted old request must replay with its original wire fingerprint.
      legacyKey = await audioFingerprint(cacheText(fishAudio.retiredOfficialModel));
      const legacy = savedRequest(legacyKey);
      if (legacy) {
        saved = { ...legacy, wireModel: fishAudio.retiredOfficialModel };
      }
    }
    if (!saved) saved = { key: crypto.randomUUID(), time: Date.now() };
    keys.set(fingerprint, saved);
    if (keys.size > 100) keys.delete(keys.keys().next().value);
    try { sessionStorage.setItem(PREFIX + fingerprint, JSON.stringify(saved));
      if (legacyKey) sessionStorage.removeItem(PREFIX + legacyKey);
    } catch (_) { /* Keep in-memory idempotency. */ }
    if (legacyKey) keys.delete(legacyKey);
    const forget = () => { keys.delete(fingerprint); try { sessionStorage.removeItem(PREFIX + fingerprint); } catch (_) {} };
    const headers = { 'X-TTS-Account': account, 'Content-Type': 'application/json' };
    const json = (path, options = {}) => withRequestTimeout(async signal => {
      const response = await request(path, { ...options, headers, cache: 'no-store', signal });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || '官方语音暂不可用');
      return result.data;
    });
    let job;
    if (saved.jobId) job = await json(`/api/tts/official/jobs/${saved.jobId}`);
    else {
      const status = await json('/api/tts/official/status' + (engine ? '?engine=fish-audio' : ''));
      if (!status.online) throw new Error('官方语音算力离线，未发起翻译或合成，请稍后重试。');
      if (model && !status.models?.includes(model)) throw new Error('此官方 Fish Audio 模型暂不可用，请重新选择');
      const prepared = prepareText ? await prepareText(text, status.language) : text;
      if (!prepared?.trim()) throw new Error('语音文本为空，未发起合成。');
      job = await json('/api/tts/official/jobs', { method: 'POST', body: JSON.stringify({ text: prepared, requestKey: saved.key, ...(engine ? {engine} : {}), ...(model ? {fishModel:saved.wireModel || model} : {}), ...(emotion && status.supportsEmotion ? {emotion} : {}) }) });
      saved.jobId = job.id;
      try { sessionStorage.setItem(PREFIX + fingerprint, JSON.stringify(saved)); } catch (_) {}
    }
    const deadline = Date.now() + 110000;
    while (job.state === 'processing' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      job = await json(`/api/tts/official/jobs/${job.id}`);
    }
    if (['failed', 'expired'].includes(job.state)) { forget(); throw new Error(job.message); }
    if (job.state !== 'ready') throw new Error('语音仍在处理中，请稍后再次点击，同一请求不会重复扣费。');
    return withRequestTimeout(async signal => {
      const response = await request(`/api/tts/official/jobs/${job.id}/audio`, { headers, cache: 'no-store', signal });
      if (!response.ok) {
        if (response.status === 410) forget();
        throw new Error('暂时无法读取语音，请重试；缓存有效期内不会重复扣费。');
      }
      return response.blob();
    }, { timeoutMs: 30000 });
  };
  const promise = run(); active.set(fingerprint, promise);
  try { return await promise; } finally { active.delete(fingerprint); }
}
