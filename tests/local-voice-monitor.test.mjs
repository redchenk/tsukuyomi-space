import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {acceptsLocalVoice, isWave, localVoice} from '../deploy/status-monitor/local-voice.mjs';
const origin = 'http://127.0.0.1:30501';
const cfg = {
  protocol: 'gpt-sovits', endpoint: origin+'/tts', healthUrl: origin+'/health', key:'sample-secret',
  language:'ja', reference:'local-file', gptWeight:'model one', sovitsWeight:'model two'
};
async function temporary(t) {
  const dir=await mkdtemp(path.join(os.tmpdir(),'voice-check-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
function wave() {
  const bytes=Buffer.alloc(44+3200);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length-8,4); bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
  bytes.write('data',36); bytes.writeUInt32LE(3200,40);
  return bytes;
}
test('local voice sampling is explicit and limited to an authenticated loopback relay',async t=>{
  const dir=await temporary(t);
  const request=()=>assert.fail('unexpected network request');
  for (const bound of [undefined,'',origin+'/',origin+'/extra','http://example.org','http://127.0.0.1:81']) {
    assert.equal((await localVoice(dir,cfg,bound,request)).state,'unknown');
  }
  for (const change of [{protocol:'fish-audio'},{protocol:'openai'},{key:''},{nativeProbe:true},
    {healthUrl:origin+'/health?t=other'},{endpoint:'https://bad.example/tts'}]) {
    assert.equal(acceptsLocalVoice({...cfg,...change},origin),false);
  }
  for (const busy of [true,undefined]) {
    const verdict=await localVoice(dir,cfg,origin,url=>{
      assert.equal(url,cfg.healthUrl);return Response.json({ready:true,busy});
    });
    assert.equal(verdict.state,'unknown');
  }
  assert.deepEqual(await readdir(dir),[]);
});
test('only complete playable wave data counts as synthesis evidence',()=>{
  const ok=wave();
  assert.ok(isWave(ok));
  for (const buf of [ok.subarray(0,34),ok.subarray(0,50),Buffer.alloc(100)]) assert.equal(isWave(buf),false);
  for(const [at,value] of [[4,4096],[16,17],[20,9],[22,0],[24,1],[32,8],[34,3],[36,0],[40,4096],[40,0],[40,11]]) {
    const broken=Buffer.from(ok);
    broken.writeUInt16LE(value,at);
    assert.equal(isWave(broken),false);
  }
});
test('no text, key, path or audio persists and only one probe runs per interval',async t=>{
  const dir=await temporary(t);
  let now=Date.now();t.mock.method(Date,'now',()=>now);
  const steps=[];
  let mode='valid';
  const request=async(url,options)=>{
    const u=new URL(url);steps.push(u.pathname);
    assert.equal(u.origin,origin); assert.equal(options.redirect,'error');
    assert.equal(options.headers.authorization,'Bearer '+cfg.key);
    assert.ok(options.signal);
    if (url===cfg.healthUrl) return Response.json({ready:true,busy:false});
    if (url!==cfg.endpoint) {
      assert.ok([cfg.gptWeight,cfg.sovitsWeight].includes(u.searchParams.get('weights_path')));
      return new Response('success');
    }
    assert.equal(options.method,'POST');
    const body=JSON.parse(options.body);
    assert.equal(body.text,'こんにちは。');assert.equal(body.media_type,'wav');assert.equal(body.streaming_mode,false);
    return mode==='invalid'?new Response('OK'):mode==='oversize'?new Response(Buffer.alloc(2100000)):new Response(wave());
  };
  const once=await localVoice(dir,cfg,origin,request);
  assert.equal(once.state,'up'); assert.equal(once.evidence,'generated_audio');
  assert.deepEqual(steps,['/health','/set_gpt_weights','/set_sovits_weights','/tts']);
  for (let i=1;i<=14;i++) {
    now+=60000; assert.deepEqual(await localVoice(dir,cfg,origin,request),once);
  }
  assert.equal((await localVoice(dir,{...cfg,reference:'another-file'},origin,request)).state,'unknown');
  assert.equal(steps.length,4);
  const record=await readFile(path.join(dir,'attempt.json'),'utf8');
  for (const text of [origin,cfg.reference,cfg.gptWeight,cfg.key,'こんにちは','RIFF']) assert.equal(record.includes(text),false);
  mode='invalid'; now+=60000;
  assert.equal((await localVoice(dir,cfg,origin,request)).state,'degraded');
  now+=15*60000;
  assert.equal((await localVoice(dir,cfg,origin,request)).state,'down');
  mode='oversize';now+=15*60000;
  assert.equal((await localVoice(dir,cfg,origin,request)).state,'unknown');
});
