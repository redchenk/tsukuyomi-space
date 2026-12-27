import { createRequire } from 'node:module';
import { hasMp3Frames } from './audio.mjs';
import { publish, sample } from './sample.mjs';

const requireSite = createRequire(process.cwd() + '/package.json');
const directory = process.env.STATE_DIRECTORY;
await publish(directory, async () => {
  const {settings,fishProbeKey,recentFishSuccess} = requireSite('./backend/services/official-tts-settings');
  const cfg = settings('default');
  if (!cfg) return {state:'down',evidence:'disabled'};
  const response = await fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/tts/official/status',
    {signal:AbortSignal.timeout(18000),redirect:'error'});
  const {success,data} = await response.json();
  if (!response.ok || !success || typeof data?.online !== 'boolean' || !Number.isFinite(data.checkedAt)
      || Math.abs(Date.now()-data.checkedAt)>120000) return {state:'unknown',evidence:'stale'};
  const billingUnavailable = cfg.protocol==='fish-audio' && data.reason==='credit_unavailable';
  if (data.reason==='insufficient_credit') return {state:'down',evidence:'insufficient_credit',at:data.checkedAt};
  if (!data.online && !billingUnavailable) return {state:'down',evidence:'voice_offline',at:data.checkedAt};
  if (cfg.nativeProbe) return {state:'up',evidence:'generated_audio',at:data.checkedAt};
  const origin=process.env.YACHIYO_LOCAL_VOICE_SAMPLE_ORIGIN;
  if (cfg.protocol==='gpt-sovits' && origin) {
    const {localVoice}=await import('./local-voice.mjs');
    return localVoice(directory,cfg,origin);
  }
  if (cfg.protocol!=='fish-audio') {
    return {state:'unknown',evidence:'readiness_only',at:data.checkedAt};
  }
  const fish=requireSite('./shared/fish-audio.cjs');
  const {fetchFishAudio}=requireSite('./backend/services/fish-audio-transport');
  // Match the model a Room request without an explicit override would use.
  if (data.online && cfg.publicModels.includes(data.defaultModel)) cfg.model=data.defaultModel;
  const at=recentFishSuccess(cfg);
  const business=at ? {state:'up', evidence:'completed_voice',at} : null;
  const sampled=await sample(directory,fishProbeKey(cfg),business,async()=>{
    const options=fish.request('こんにちは',{apiKey:cfg.key,model:cfg.model,voice:cfg.voice});
    const audio=await fetchFishAudio(cfg.endpoint,{...options,redirect:'error',signal:AbortSignal.timeout(25000)});
    if(!audio.ok || !audio.body){await audio.body?.cancel();return {state:'down',evidence:'provider_rejected'};}
    const reader=audio.body.getReader();
    const chunks=[];let length=0;
    try { for (;;) {
      const {done,value}=await reader.read();if(done)break;
      length+=value.length;if(length>2*1024*1024)throw Error('oversized audio');
      chunks.push(value);
    } } finally {await reader.cancel().catch(()=>{});}
    const bytes=Buffer.concat(chunks);
    const ok=length>=256 && fish.isMp3(bytes) && hasMp3Frames(bytes) && /audio\/|octet-stream/i.test(audio.headers.get('content-type')||'');
    return {state:ok?'up':'down',evidence:ok?'generated_audio':'invalid_audio'};
  },undefined,{preserveResultWhileSampling:true});
  if (sampled.state==='up' && billingUnavailable && cfg.model!==fish.defaultOfficialModel) {
    return {...sampled,state:'degraded',evidence:'audio_ok_credit_unavailable'};
  }
  return sampled;
});
