const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parse } = require('@vue/compiler-sfc');
const script = parse(fs.readFileSync('src/frontend/pages/AccessPage.vue', 'utf8')).descriptor.scriptSetup.content.replace(/^import .*;\n/gm, '');

// Exercise the real setup script with controlled media/lifecycle/clock boundaries.
function setup({ mobile=false, reduced=false, saveData=false, bootCovered=false }={}) {
 const mounted=[],unmounted=[],frames=new Map(),timers=new Map(),docEvents=new Map(),windowEvents=new Map(),changes=new Map();
 let now=0,id=0,plays=0,pauses=0,loads=0;
 const query={matches:reduced,addEventListener:(k,f)=>changes.set('motion',f),removeEventListener:()=>changes.delete('motion')};
 const connection={saveData,addEventListener:(k,f)=>changes.set('data',f),removeEventListener:()=>changes.delete('data')};
 const document={hidden:false,getElementById:()=>bootCovered ? {} : null,addEventListener:(k,f)=>docEvents.set(k,f),removeEventListener:k=>docEvents.delete(k)};
 const emitted=[];const props={entering:false};
 const video={muted:false,playsInline:false,play(){plays++;return Promise.resolve();},pause(){pauses++;},removeAttribute(){},load(){loads++;}};
 const context=vm.createContext({
  watch:require("vue").watch,isNewYear:require("vue").ref(false),
  computed:fn=>({get value(){return fn();}}),nextTick:()=>Promise.resolve(),onMounted:fn=>mounted.push(fn),onBeforeUnmount:fn=>unmounted.push(fn),
  useEventListener:(key,fn)=>{windowEvents.set(key,fn);unmounted.push(()=>windowEvents.delete(key));},
  reactive:x=>x,ref:value=>({value}),defineProps:()=>props,defineEmits:()=> (...args)=>emitted.push(args),
  desktopVideo:'desktop.mp4',mobileVideo:'mobile.mp4',nightfallVideo:'enter.mp4',mobileNightfall:'enter-mobile.mp4',
  desktopPoster:'poster.webp',mobilePoster:'poster-mobile.webp',navigator:{connection},document,Event:class { constructor(type){this.type=type;} },
  window:{dispatchEvent:()=>{},addEventListener:(k,f)=>windowEvents.set(k,f),removeEventListener:k=>windowEvents.delete(k),matchMedia:s=>s.includes('reduced')?query:{matches:mobile},setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:n=>timers.delete(n)},
  performance:{now:()=>now},requestAnimationFrame:fn=>{frames.set(++id,fn);return id;},cancelAnimationFrame:n=>frames.delete(n)
 });
 vm.runInContext(script+'\nthis.access={videoEl,replay,stopOpening,markVideoReady,standbyEnded,accessVideoSrc,motionAvailable,isMotionPaused,motionAllowed,userPaused,videoState,tryPlayAccessVideo,setMotionPaused,syncMotionPreference,startAccess,markVideoFailed,restoreEntry,preventVideoFullscreen};',context);
 const a=context.access;a.videoEl.value=video;
 const mount=async({play=false}={})=>{
    mounted.forEach(fn=>fn());await Promise.resolve();await Promise.resolve();
    assert.equal(plays,0,'the opening is opt-in even with a fast connection');
    if(play)await a.replay();
 };
 const advance=ms=>{now+=ms;for(const [key,fn] of [...frames]){frames.delete(key);fn();}};
 const finish=()=>{for(const [key,fn] of [...timers]){timers.delete(key);fn();}};
 return {a,props,video,query,connection,document,docEvents,windowEvents,changes,emitted,frames,timers,mount,advance,finish,unmount:()=>unmounted.forEach(fn=>fn()),counts:()=>({plays,pauses,loads})};
}
const activation={detail:1,clientX:120,clientY:240,currentTarget:{getBoundingClientRect:()=>({left:100,top:200,width:80,height:40})}};
function assertEntered(s) { assert.equal(s.emitted.length,1); assert.equal(s.emitted[0][0],'enter'); assert.equal(typeof s.emitted[0][1],'function'); }
for (const mobile of [false,true]) test(`selects exactly one ${mobile?'mobile':'desktop'} clip`,async()=>{
 const s=setup({mobile});await s.mount({play:true});assert.equal(s.a.accessVideoSrc.value,mobile?'mobile.mp4':'desktop.mp4');assert.equal(s.counts().plays,1);assert.equal(s.video.muted,true);assert.equal(s.video.playsInline,true);
});
for (const preference of ['reduced','saveData']) test(`${preference} starts with only a static poster`,async()=>{
 const s=setup({[preference]:true});await s.mount();assert.equal(s.a.motionAllowed.value,false);assert.equal(s.counts().plays,0);
});
test('an explicitly requested prologue waits for the boot cover',async()=>{
 const s=setup({bootCovered:true});await s.mount({play:true});assert.equal(s.counts().plays,0);
 s.windowEvents.get('tsukuyomi:boot-dismissed')();assert.equal(s.counts().plays,1);
});
test('pausing before playback still shows the decoded frame and ignores events from discarded videos', async () => {
 const s=setup({mobile:true});await s.mount({play:true});s.a.setMotionPaused(true);
 s.a.markVideoReady({currentTarget:{}});assert.equal(s.a.videoState.ready,false);
 s.a.markVideoReady({currentTarget:s.video});assert.equal(s.a.videoState.ready,true);
 s.a.stopOpening();s.a.markVideoReady({currentTarget:s.video});assert.equal(s.a.videoState.ready,false);
});
test('manual pause survives hiding and restoring the tab',async()=>{
 const s=setup();await s.mount({play:true});s.a.setMotionPaused(true);s.document.hidden=true;s.docEvents.get('visibilitychange')();s.document.hidden=false;s.docEvents.get('visibilitychange')();assert.equal(s.counts().plays,1);s.a.setMotionPaused(false);assert.equal(s.counts().plays,2);
});
test('automatically pauses hidden video and resumes visible video',async()=>{
 const s=setup();await s.mount({play:true});s.document.hidden=true;s.docEvents.get('visibilitychange')();assert.equal(s.counts().pauses,1);s.document.hidden=false;s.docEvents.get('visibilitychange')();assert.equal(s.counts().plays,2);
});
test('failed autoplay returns to the poster without blocking entry',async()=>{
 const s=setup();s.video.play=()=>Promise.reject(new Error('autoplay denied'));await s.mount({play:true});await Promise.resolve();assert.equal(s.a.videoState.failed,true);s.a.startAccess(activation);assertEntered(s);
});
test('a stale play rejection after pause and resume does not hide a playing clip',async()=>{
 const s=setup();let reject;s.video.play=()=>new Promise((resolve,r)=>{reject=r;});await s.mount({play:true});const rejectOld=reject;s.a.setMotionPaused(true);s.video.play=()=>Promise.resolve();s.a.setMotionPaused(false);rejectOld(new Error('interrupted'));await Promise.resolve();assert.equal(s.a.videoState.failed,false);
});
test('turning reduced motion on stops playback and turning it off can resume',async()=>{
 const s=setup();await s.mount({play:true});s.query.matches=true;await s.changes.get('motion')();assert.equal(s.a.motionAllowed.value,false);s.query.matches=false;await s.changes.get('motion')();assert.equal(s.a.motionAllowed.value,true);assert.equal(s.counts().plays,2);
});
test('busy entry ignores another activation',async()=>{
 const s=setup();await s.mount();s.props.entering=true;s.a.startAccess(activation);assert.equal(s.emitted.length,0);
});
test('keyboard activation starts the same entrance',async()=>{
 const s=setup();await s.mount();s.a.startAccess({...activation,detail:0});assertEntered(s);
});
test('leaving cancels listeners, splash timer and video decoding',async()=>{
 const s=setup();await s.mount({play:true});s.unmount();s.a.startAccess(activation);s.finish();assert.equal(s.timers.size,0);assert.equal(s.docEvents.size,0);assert.equal(s.changes.size,0);assert.equal(s.counts().loads,1);assert.equal(s.emitted.length,0);
});
test('BFCache resumes media without initiating navigation',async()=>{
 const s=setup({mobile:true});await s.mount({play:true});s.windowEvents.get('pageshow')({persisted:true});assert.equal(s.emitted.length,0);assert.equal(s.counts().plays,2);
});
test('unexpected native video fullscreen falls back to the poster and preserves navigation',async()=>{
 const s=setup({mobile:true});let exited=0;s.video.webkitExitFullscreen=()=>exited++;await s.mount({play:true});s.a.preventVideoFullscreen();assert.equal(exited,1);assert.equal(s.a.videoState.failed,true);s.a.startAccess(activation);assertEntered(s);s.unmount();assert.equal(s.windowEvents.size,0);
});

test('a slow estimate keeps the poster until a deliberate play, and respects later data saving', async () => {
 const s=setup();
 s.connection.effectiveType='3g';
 await s.mount();
 assert.equal(s.a.isMotionPaused.value,true);
 assert.equal(s.a.motionAvailable.value,true);
 assert.equal(s.counts().plays,0);
 await s.a.setMotionPaused(false);
 assert.equal(s.counts().plays,1);
 assert.equal(s.a.motionAllowed.value,true);
 s.connection.saveData=true;
 await s.changes.get('data')();
 assert.equal(s.a.motionAvailable.value,false);
 assert.equal(s.a.motionAllowed.value,false);
 s.connection.saveData=false;
 await s.changes.get('data')();
 assert.equal(s.a.motionAllowed.value,false);
 assert.equal(s.counts().plays,1);
});
