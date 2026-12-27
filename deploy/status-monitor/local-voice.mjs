import { createHash } from 'node:crypto';
import path from 'node:path';
import { read, sample } from './sample.mjs';

// Readiness is fast, but it does not prove a model can synthesize speech.
// Only a separately opted-in local relay may receive the fixed probe. Never
// send user text, contact a paid provider, or follow upstream redirects.
export function acceptsLocalVoice(cfg, origin) {
  return cfg.protocol === 'gpt-sovits' && !cfg.nativeProbe && Boolean(cfg.key)
    && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin || '')
    && cfg.endpoint === origin + '/tts' && cfg.healthUrl === origin + '/health';
}

export function isWave(bytes) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let frame = 0;
  for (let i = 12; i + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', i, i + 4);
    const size = bytes.readUInt32LE(i + 4);
    const offset = i + 8;
    if (offset + size > bytes.length) return false;
    if (kind === 'fmt ' && size >= 16) {
      const codec = bytes.readUInt16LE(offset);
      const channels = bytes.readUInt16LE(offset + 2);
      const rate = bytes.readUInt32LE(offset + 4);
      const bits = bytes.readUInt16LE(offset + 14);
      if (![1,3].includes(codec) || ![1,2].includes(channels) || rate < 8000 || rate > 192000 ||
          ![8,16,24,32].includes(bits)) return false;
      frame = channels * bits / 8;
      if (bytes.readUInt16LE(offset + 12) !== frame) return false;
    }
    if (kind === 'data') return Boolean(frame && size >= 1024 && size % frame === 0);
    i = offset + size + (size % 2);
  }
  return false;
}

async function limited(response, maximum) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let length = 0;
  for await (const part of response.body) {
    length += part.length;
    if (length > maximum) throw new Error('Relay response too large');
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

export async function localVoice(directory, cfg, origin, request = fetch) {
  const pending = { state: 'unknown', evidence: 'readiness_only', at: Date.now() };
  if (!acceptsLocalVoice(cfg, origin)) return pending;
  const key = createHash('sha256').update(JSON.stringify(['voice-v1',cfg])).digest('hex');
  const previous = read(path.join(directory,'attempt.json'));
  const same = previous.configuration === key;
  // Match the real Room synthesis deadline, including model selection.
  const signal = AbortSignal.timeout(90000);
  function call(url, options = {}) {
    return request(url, { ...options, signal, redirect: 'error',
      headers: { ...options.headers, authorization: 'Bearer ' + cfg.key } });
  }
  // Do not reserve a slot or select model weights while a user is speaking.
  if (Date.now() - (previous.attempt || 0) >= 15 * 60000) {
    const raw = await limited(await call(cfg.healthUrl),4096);
    const health = raw && JSON.parse(raw);
    if (health?.ready !== true) return {state:'unknown', evidence:'probe_failed'};
    if (health.busy !== false) return (same && previous.result) || pending;
  }
  return sample(directory,key,null,async () => {
    for (const [route, weights] of [['set_gpt_weights',cfg.gptWeight], ['set_sovits_weights',cfg.sovitsWeight]]) {
      if (!weights) continue;
      const url = new URL('/' + route, origin);
      url.searchParams.set('weights_path',weights);
      const body = await limited(await call(url.href),4096);
      if (!body || !/\bsuccess\b/i.test(body.toString())) return {state:'degraded',evidence:'provider_rejected'};
    }
    const audio = await limited(await call(cfg.endpoint,{
      method: 'POST', headers: {'content-type':'application/json'},
      body: JSON.stringify({text:'こんにちは。',text_lang:cfg.language,ref_audio_path:cfg.reference,
        prompt_text:cfg.promptText,prompt_lang:cfg.promptLang,media_type:'wav',streaming_mode:false})
    }), 2 * 1024 * 1024);
    if (!audio) return {state:'degraded',evidence:'provider_rejected'};
    return isWave(audio) ? {state:'up',evidence:'generated_audio'} : {state:'degraded',evidence:'invalid_audio'};
  },undefined,{confirmUnavailable:true,preserveResultWhileSampling:true});
}
