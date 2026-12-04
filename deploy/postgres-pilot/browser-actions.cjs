const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const credential=fs.readFileSync(0,'utf8').trim();
const origin='https://192.3.99.214';
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.PILOT_CHROMIUM_EXECUTABLE || undefined});
try{
const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'});
await ctx.route('**/*',r=>{const u=new URL(r.request().url());return /^https?:$/.test(u.protocol)&&u.origin!==origin?r.abort():r.continue()});
const page=await ctx.newPage();
const exceptions=[];page.on('pageerror',e=>exceptions.push(e.message));
await page.goto(origin+'/login');await page.locator('#loginAccount').fill('admin');await page.locator('#loginPassword').fill(credential);
const auth=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');
await page.locator('form:has(#loginAccount) button[type=submit]').click();assert.equal((await auth).status(),200);
await page.waitForURL(u=>u.pathname!='/login',{timeout:15000});
async function get(path){return page.evaluate(async path=>{const r=await fetch(path,{credentials:'same-origin',headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'}});if(!r.headers.get('content-type')?.includes('json'))throw new Error('Unexpected response '+r.status+' '+r.url+' from '+location.pathname);return [r.status,await r.json()]},path)}
let [status,me]=await get('/api/auth/me');assert.equal(status,200);assert.equal(me.data.username,'admin');
console.log('PASS browser login and current session');
await page.goto(origin+'/articles/1');const mark=page.locator('button.article-bookmark-btn[data-ui="secondary"]').first();
await mark.waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('button.article-bookmark-btn[data-ui="secondary"]').disabled);
const had=(await get('/api/user/bookmarks/1/status'))[1].data.bookmarked;
async function change(expect){
 const update=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/user/bookmarks/1'&&['POST','DELETE'].includes(r.request().method()));
 await mark.click();assert.equal((await update).status(),200);assert.equal((await get('/api/user/bookmarks/1/status'))[1].data.bookmarked,expect);
}
try{await change(!had);await page.reload();await mark.waitFor({state:'visible'});assert.equal((await get('/api/user/bookmarks/1/status'))[1].data.bookmarked,!had);}finally{if((await get('/api/user/bookmarks/1/status'))[1].data.bookmarked!==had)await change(had)}
console.log('PASS bookmark mutation, durability after reload and cleanup');
await page.goto(origin+'/user-center');assert.equal((await get('/api/auth/me'))[0],200);
const [gCode,gMe]=await get('/official-api/api/me');assert.equal(gCode,200,JSON.stringify({status:gCode,code:gMe?.error?.code}));const g=gMe.data||gMe;assert.equal(g.site_user_id,me.data.id);const [wc,w]=await get('/official-api/api/wallet');assert.equal(wc,200,'central site wallet read '+wc);assert.ok(w && typeof w==='object');console.log('PASS first-party gateway recognizes same logged-in site identity');

const uploaded=await page.evaluate(async()=>{
 const bytes=new TextEncoder().encode('%PDF-1.4\n% PostgreSQL isolation '+crypto.randomUUID()+'\n%%EOF');
 const sum=async buf=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('');
 const digest=await sum(bytes), headers={'X-Requested-With':'XMLHttpRequest',Accept:'application/json'};
 const send=async(method,url,body,extra={})=>{const r=await fetch(url,{method,credentials:'same-origin',headers:{...headers,...extra},body});const j=await r.json();if(!r.ok||!j.success)throw new Error(method+' '+url+' '+r.status+' '+j.message);return j.data};
 const base='/api/assets/uploads';
 const up=await send('POST',base,JSON.stringify({size:bytes.length,fileName:'pilot-test.pdf',mimeType:'application/pdf',storage:'local',requestId:crypto.randomUUID()}),{'Content-Type':'application/json'});
 const path=base+'/'+up.id;
 let asset;
 try{
   await send('PUT',path+'/0',bytes,{'X-Upload-SHA256':digest,'Content-Type':'application/octet-stream'});
   await send('POST',path+'/complete');
   for(let i=0;i<60;i++){const latest=await send('GET',path);if(latest.error)throw new Error(latest.error);if(latest.completed){asset=latest.asset;break}await new Promise(r=>setTimeout(r,500))}
   if(!asset)throw new Error('upload completion timeout');
   const response=await fetch(asset.access_url,{credentials:'same-origin'});if(!response.ok)throw new Error('download '+response.status);
   return digest===await sum(await response.arrayBuffer());
 }finally{
   if(asset)await send('DELETE','/api/assets/'+asset.id);
   await send('DELETE',path);
 }
});
assert.equal(uploaded,true);console.log('PASS public HTTPS upload, finalization, download checksum and cleanup');
const term=await browser.newContext({locale:'zh-CN',reducedMotion:'reduce'});
await term.route('**/*',r=>{const u=new URL(r.request().url());return /^https?:$/.test(u.protocol)&&u.origin!==origin?r.abort():r.continue()});
const terminal=await term.newPage();await terminal.goto(origin+'/terminal');
await terminal.locator('[name="terminal-login-username"]').fill('admin');
await terminal.locator('[name="terminal-login-password"]').fill(credential);
const logged=terminal.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/login'&&r.request().method()==='POST');
await terminal.locator('form.terminal-login-card button[type="submit"]').click();assert.equal((await logged).status(),200);
await terminal.waitForFunction(()=>!document.querySelector('form.terminal-login-card'));
const adminState=await terminal.evaluate(async()=>{const r=await fetch('/api/admin/me',{credentials:'same-origin',headers:{Accept:'application/json'}});return [r.status,(await r.json()).success]});
assert.deepEqual(adminState,[200,true]);await term.close();console.log('PASS separate admin terminal login, dashboard and server session');
assert.deepEqual(exceptions,[]);console.log('PASS no browser exceptions');
}finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
