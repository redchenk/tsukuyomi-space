const fs=require('node:fs');
const {chromium}=require('playwright');
const origin='https://192.3.99.214';
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.PILOT_CHROMIUM_EXECUTABLE || undefined});
const pages=['/','/hub','/stage','/articles/1','/payments','/chatroom','/room','/game','/live2d-studio/','/terminal'];
const results=[];
try{
for(const mobile of [false,true]){
const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',reducedMotion:'reduce'});
await ctx.route('**/*',route=>{
 const u=new URL(route.request().url());
 if(['http:','https:'].includes(u.protocol)&&u.origin!==origin)return route.abort();
 return route.continue();
});
for(const path of pages){
 const page=await ctx.newPage(),exceptions=[],bad=[];
 page.on('pageerror',e=>exceptions.push(e.message.slice(0,200)));
 page.on('response',r=>{const u=new URL(r.url());if(u.origin===origin&&r.status()>=400)bad.push([r.status(),u.pathname]);});
 try{
  const response=await page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:35000});
  await page.waitForFunction(()=>document.querySelector('#app')?.innerText.trim().length>8,{},{timeout:10000}).catch(()=>{});
  await page.waitForTimeout(1300);
  const dom=await page.evaluate(()=>({title:document.title,chars:document.querySelector('#app')?.innerText.trim().length||0,headings:[...document.querySelectorAll('h1,h2')].filter(e=>e.checkVisibility()).slice(0,4).map(x=>x.innerText.slice(0,40)),horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2,secure:isSecureContext}));
  results.push({path,mobile,status:response.status(),...dom,exceptions,bad});
 }catch(e){results.push({path,mobile,error:e.message.slice(0,150),exceptions,bad});}
 console.log(JSON.stringify(results.at(-1)));await page.close();
}
await ctx.close();
}
}finally{await browser.close();fs.writeFileSync(process.argv[2],JSON.stringify(results,null,2));}
if(results.length!==20 || results.some(p=>p.error || p.status!==200 || p.exceptions.length || p.horizontalOverflow || !p.secure || p.chars<8 ||
    p.bad.some(([status,path])=>status!==401 || path!=='/api/auth/me'))) throw new Error('Browser route acceptance failed');
})().catch(e=>{console.error(e);process.exitCode=1;});
