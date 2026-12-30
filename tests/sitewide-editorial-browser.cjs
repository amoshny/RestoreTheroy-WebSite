// Static byte-equivalence and browser comparisons; all requests isolated to localhost.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base='http://127.0.0.1:8001',candidate='http://127.0.0.1:8000',out='sitewide-editorial-artifacts';fs.mkdirSync(out,{recursive:true});
const sitemap=fs.readFileSync('sitemap.xml','utf8');assert.equal(sitemap,fs.readFileSync('baseline/sitemap.xml','utf8'));assert.deepEqual(fs.readFileSync('robots.txt'),fs.readFileSync('baseline/robots.txt'));
const routes=[...sitemap.matchAll(/<loc>https:\/\/restoretheory.net([^<]+)<\/loc>/g)].map(m=>m[1]);assert.equal(routes.length,55);assert.equal(new Set(routes).size,55);
const existing=new Set(['/','/essential-detail/','/interior-detailing/']),staticOnly=new Set(['/privacy/','/terms/','/request-a-quote/']);
const marketing=route=>!existing.has(route)&&!staticOnly.has(route);
for(const route of routes){
 const file=route.slice(1)+'index.html',before=fs.readFileSync(path.join('baseline',file),'utf8'),after=fs.readFileSync(file,'utf8');
 let stripped=after.replace('/pgh-redesign.css?v=editorial-sitewide-20261229','/pgh-redesign.css?v=site-20261224-qa2').replace(/<script>\/\* Noncritical editorial motion:[\s\S]*?<\/script>/,'');
 assert.equal(stripped,before,'HTML except stylesheet version/optional loader must be exact: '+route);
 if(existing.has(route))assert.equal(after,before);else assert.ok(after.includes('editorial-sitewide-20261229'));
 assert.equal(after.includes('/sitewide-motion.js?v=20261229'),marketing(route),'only safe marketing routes get motion loader');
}
for(const f of ['pricing.js','script.js','mobile.js','analytics.js','quote-flow.css','lead-tracking.js','premium-motion.js','premium-editorial.css','vendor/gsap-3.15.1.min.js','vendor/lenis-1.3.32.min.js','vendor/reactbits-island.js'])if(fs.existsSync(f))assert.deepEqual(fs.readFileSync(f),fs.readFileSync(path.join('baseline',f)),f+' unchanged');
console.log('55 sitemap URLs: exact HTML content/meta/schema/links/prices + unchanged robots/sitemap; 49 motion, 3 static, 3 existing unchanged.');
const results=[];
const representatives=['/mobile-detailing-poway/','/mobile-detailing-pacific-beach/','/results/tesla-model-3-sale-prep-torrey-highlands/','/results/','/blog/how-long-does-mobile-detailing-take/','/blog/','/services/','/service-areas/','/guides/choose-a-detailing-package/','/request-a-quote/','/privacy/','/terms/'];
const screenshotRoutes=new Set(representatives);
const routeName=route=>route==='/'?'home':route.replace(/^\/|\/$/g,'').replaceAll('/','-');
async function setup(browser,w,h,opts={}){
 const c=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,isMobile:w<700,hasTouch:w<700,...opts});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return [base,candidate].includes(u.origin)?r.continue():r.abort();});
 const page=await c.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.swQA={lcp:0,cls:0,motion:[],layoutShifts:[]};
  try{new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput){window.swQA.cls+=e.value;window.swQA.layoutShifts.push({value:e.value,time:e.startTime,sources:(e.sources||[]).map(s=>({node:s.node?.tagName||'',cls:typeof s.node?.className==='string'?s.node.className:'',id:s.node?.id||'',previous:{x:s.previousRect.x,y:s.previousRect.y,w:s.previousRect.width,h:s.previousRect.height},current:{x:s.currentRect.x,y:s.currentRect.y,w:s.currentRect.width,h:s.currentRect.height}}))});}})).observe({type:'layout-shift',buffered:true});}catch{}
  try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.swQA.lcp=e.startTime)).observe({type:'largest-contentful-paint',buffered:true});}catch{}
  document.addEventListener('load',e=>{if(e.target.tagName==='SCRIPT'&&e.target.src.includes('/vendor/gsap-')&&window.gsap){
    const original=gsap.fromTo;gsap.fromTo=function(el,from,to,...a){if(to?.id?.startsWith('rt-sitewide-'))window.swQA.motion.push({id:to.id,tag:el.tagName,src:el.getAttribute?.('src'),text:el.textContent?.trim().slice(0,80),selected:el===window.swTarget,loaded:el.tagName==='IMG'?el.complete&&el.naturalWidth>0:true,from});return original.call(this,el,from,to,...a);};
  }},true);
 });
 return {c,page,errors};
}
const timings=page=>page.evaluate(()=>({cls:window.swQA.cls,layoutShifts:window.swQA.layoutShifts,lcp:window.swQA.lcp||null,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime||null,
 dom:performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||null,load:performance.getEntriesByType('navigation')[0]?.loadEventEnd||null,
 resources:performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin)).map(r=>({path:new URL(r.name).pathname,bytes:r.transferSize,encoded:r.encodedBodySize}))}));
async function initial(page,origin,route){
 const response=await page.goto(origin+route,{waitUntil:'load',timeout:60000});assert.equal(response.status(),200);
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(150);
 return page.evaluate(()=>({title:document.title,h1:document.querySelector('main h1')?.textContent.trim(),canonical:document.querySelector('link[rel=canonical]')?.href,scrollWidth:document.documentElement.scrollWidth,
  cta:[...document.querySelectorAll('main header a[href^="/request-a-quote/"],nav.rt-nav a.rt-nav-cta,.rt-mobile-call-dock a[href^="/request-a-quote/"]')].map(el=>{const b=el.getBoundingClientRect();return {href:el.getAttribute('href'),y:b.y,bottom:b.bottom,width:b.width,height:b.height,visible:b.width>0&&b.height>0};})}));
}
const motionMark=page=>page.evaluate(()=>window.swQA.motion);
async function exercise(page,route){
 // An actual scroll gesture is the only gateway to optional motion.
 if(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight))return {state:'short-static',count:0};
 await page.evaluate(()=>scrollTo({top:Math.min(24,Math.max(0,document.documentElement.scrollHeight-innerHeight)),behavior:'instant'}));
 await page.waitForFunction(()=>!!document.querySelector('script[src*="/sitewide-motion.js"]'),{},{timeout:5000});
 // Library is omitted if no further eligible non-interactive target remains.
 await page.waitForTimeout(400);
 const hasVendor=await page.evaluate(()=>!!document.querySelector('script[src*="/vendor/gsap-"]'));
 if(!hasVendor)return {state:'short-static',count:0};
 await page.waitForFunction(()=>window.gsap?.version==='3.15.1',{},{timeout:10000});
 const armed=()=>page.evaluate(()=>[...document.querySelectorAll('main h2,main h3,main img')].map(el=>({el,op:Number(getComputedStyle(el).opacity)})).filter(x=>x.op===.18||x.op===.38).map(x=>({tag:x.el.tagName,src:x.el.getAttribute('src'),txt:x.el.textContent.trim().slice(0,80),y:x.el.getBoundingClientRect().top+scrollY})).filter(x=>x.y>scrollY+innerHeight-60).sort((a,b)=>a.y-b.y));
 let targets=await armed();
 if(!targets.length){
   // Some gallery-only pages lazy-load their first target near the viewport.
   await page.evaluate(()=>scrollTo({top:Math.min(500,document.documentElement.scrollHeight-innerHeight),behavior:'instant'}));await page.waitForTimeout(300);targets=await armed();
 }
 if(!targets.length)return {state:'no-remaining-offscreen-target',count:0};
 const target=targets[0],key=target.tag==='IMG'?target.src:target.txt;
 await page.evaluate(async target=>{
  const el=[...document.querySelectorAll(target.tag.toLowerCase())].find(e=>target.tag==='IMG'?e.getAttribute('src')===target.src:e.textContent.trim().slice(0,80)===target.txt);
  if(!el)return;window.swTarget=el;
  const goal=el.getBoundingClientRect().top+scrollY-innerHeight*.65;
  while(scrollY<goal-1){scrollTo({top:Math.min(goal,scrollY+innerHeight*.13),behavior:'instant'});await new Promise(requestAnimationFrame);}
 },target);
 await page.waitForFunction(()=>window.swQA.motion.some(e=>e.selected),{},{timeout:7000});
 const matches=()=>page.evaluate(()=>window.swQA.motion.filter(e=>e.selected));
 let events=await matches();assert.equal(events.length,1);assert.ok(events[0].loaded);
 await page.waitForTimeout(850);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.evaluate(y=>scrollTo({top:Math.max(0,y-innerHeight*.65),behavior:'instant'}),target.y);
 await page.waitForTimeout(100);assert.equal((await matches()).length,1,'once-only reveal');
 const final=await timings(page);assert.ok(!final.resources.some(r=>r.path.includes('reactbits-island')||r.path.includes('ScrollTrigger-')||r.path.includes('lenis-')),'mobile sitewide never imports React/ScrollTrigger/Lenis');
 return {state:'actual-gsap-reveal',target:events[0].tag,count:(await motionMark(page)).length};
}
async function sample(browser,engine,route,w,h,kind,{slow=false,animate=false,screenshot=false}={}){
 const origin=kind==='candidate'?candidate:base,{c,page,errors}=await setup(browser,w,h);
 try{
  if(slow){const cdp=await c.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:100000});await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});}
  const first=await initial(page,origin,route);assert.ok(first.scrollWidth<=w+1,'horizontal overflow '+route+' '+w);
  assert.ok(first.h1&&first.canonical===('https://restoretheory.net'+route),'canonical/h1 '+route);
  const before=await timings(page);
  if(!existing.has(route))assert.ok(!before.resources.some(r=>/sitewide-motion|gsap-3|lenis-1|reactbits-island|ScrollTrigger-/.test(r.path)),'no optional code before user scroll: '+route);
  if(screenshot)await page.screenshot({path:out+'/'+engine+'-'+routeName(route)+'-'+kind+'-'+w+'-fold.png'});
  const result=animate&&kind==='candidate'&&marketing(route)?await exercise(page,route):null;
  if(screenshot&&result?.state==='actual-gsap-reveal')await page.screenshot({path:out+'/'+engine+'-'+routeName(route)+'-'+kind+'-'+w+'-revealed.png'});
  const after=await timings(page);assert.deepEqual(errors,[],'runtime exception '+route);
  return {engine,route,w,h,kind,slow,first,before,after,result};
 }finally{await c.close();}
}
function compare(a,b,repeatControlled=false){
 assert.equal(a.first.h1,b.first.h1);assert.equal(a.first.title,b.first.title);assert.equal(a.first.canonical,b.first.canonical);
 assert.deepEqual(a.first.cta.map(x=>x.href),b.first.cta.map(x=>x.href),'booking href parity');
 a.first.cta.forEach((x,i)=>{const y=b.first.cta[i];if(x.visible&&x.bottom<=a.h)assert.ok(y.visible&&y.bottom<=b.h+1&&y.bottom<=x.bottom+18,'CTA first fold must not be buried');});
 if(!repeatControlled)assert.ok(b.before.cls<=a.before.cls+.02,'initial CLS regression '+a.route+' baseline '+a.before.cls+' candidate '+b.before.cls);
 const bytes=x=>x.before.resources.reduce((n,r)=>n+r.bytes,0);
 const delta=bytes(b)-bytes(a);
 // Same original CSS request, only small append. Asset counts may vary slightly due native lazy-loading.
 assert.ok(!b.before.resources.some(r=>r.path==='/sitewide-motion.js'),'initial loader traffic');
 return {delta,clsDelta:b.before.cls-a.before.cls};
}
async function quote(browser){
 const{c,page}=await setup(browser,390,844);
 try{
 await page.goto(candidate+'/mobile-detailing-poway/');const link=page.locator('main header a[href^="/request-a-quote/"]').first();await link.tap();await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('area')==='poway');
 await page.goto(candidate+'/request-a-quote/?service=essential&size=large-suv&area=poway');
 assert.equal(await page.locator('#quote-size').inputValue(),'large-suv');assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$289');
 assert.equal(await page.locator('#rt-optional-details').evaluate(e=>e.open),false);await page.locator('#rt-optional-details summary').tap();assert.equal(await page.locator('#rt-optional-details').evaluate(e=>e.open),true);
 await page.locator('#quote-size').selectOption('mid-suv');assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$264');
 assert.equal(await page.locator('script[src*="sitewide-motion"]').count(),0);
 console.log('Actual area CTA→quote area param, $289/$264 and disclosure PASS, no submission');
 }finally{await c.close();}
}
async function fallback(browser,mode){
 const opts=mode==='no-js'?{javaScriptEnabled:false}:mode==='reduced'?{reducedMotion:'reduce'}:{};
 const{c,page,errors}=await setup(browser,390,844,opts);
 try{
 if(mode==='blocked')await page.route('**/vendor/gsap-3.15.1.min.js',r=>r.abort());
 await page.goto(candidate+'/mobile-detailing-poway/');assert.equal(await page.locator('main h1').isVisible(),true);
 await page.locator('main section h2').first().evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.waitForTimeout(500);
 assert.ok(await page.locator('main section h2').evaluateAll(els=>els.every(e=>Number(getComputedStyle(e).opacity)===1)),'fallback text visibility '+mode);
 assert.ok(await page.locator('main header a[href^="/request-a-quote/"]').first().isVisible());
 assert.deepEqual(errors,[]);
 console.log('No-JS/reduced/blocked fallback '+mode+' PASS');
 }finally{await c.close();}
}
async function desktopCheck(browser){
 const{c,page,errors}=await setup(browser,1366,900);
 try{
 await page.goto(candidate+'/mobile-detailing-poway/');assert.equal(await page.locator('script[src*="lenis-"]').count(),0);
 await page.mouse.move(80,600);await page.mouse.wheel(0,100);await page.waitForFunction(()=>document.documentElement.classList.contains('lenis'),{},{timeout:10000});await page.waitForTimeout(500);
 const before=await page.evaluate(()=>scrollY);
 for(let i=0;i<10;i++)await page.mouse.wheel(0,100);await page.waitForTimeout(1500);
 assert.ok(Math.abs(await page.evaluate(s=>scrollY-s,before)-1000)<35,'Lenis 10 wheel clicks parity');
 await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>!document.documentElement.classList.contains('lenis'));
 assert.deepEqual(errors,[]);console.log('Desktop actual Lenis after scroll, 1000px and teardown PASS');
 }finally{await c.close();}
}
function median(xs){xs=xs.filter(x=>x!==null);if(!xs.length)return null;xs.sort((a,b)=>a-b);return xs[Math.floor(xs.length/2)];}
function record(a,b,repeatControlled=false){results.push(a,b);fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));const diff=compare(a,b,repeatControlled);console.log(a.engine,a.route,a.w,a.slow?'slow':'fast',repeatControlled?'REPEAT SAMPLE':'PASS',JSON.stringify({fcp:[a.before.fcp,b.before.fcp],lcp:[a.before.lcp,b.before.lcp],cls:[a.before.cls,b.before.cls],deltaBytes:diff.delta,motion:b.result}));}
(async()=>{
 const chrome=await chromium.launch();try{
 for(const route of routes){const a=await sample(chrome,'chromium',route,390,844,'baseline',{screenshot:screenshotRoutes.has(route)}),b=await sample(chrome,'chromium',route,390,844,'candidate',{animate:true,screenshot:screenshotRoutes.has(route)});record(a,b);}
 const allMarketing=results.filter(x=>x.engine==='chromium'&&x.w===390&&x.kind==='candidate'&&marketing(x.route));
 assert.equal(allMarketing.length,49);assert.deepEqual(allMarketing.filter(x=>x.result?.state!=='actual-gsap-reveal').map(x=>x.route),[],'every one of the 49 marketing templates must visibly use GSAP on reachable offscreen content');
 console.log('All 49 additional marketing routes actually ran GSAP reveal on mobile.');
 for(const[w,h]of [[320,720],[430,932]])for(const route of representatives.filter(r=>!staticOnly.has(r))){const a=await sample(chrome,'chromium',route,w,h,'baseline'),b=await sample(chrome,'chromium',route,w,h,'candidate');record(a,b);}
 for(const route of ['/mobile-detailing-poway/','/results/tesla-model-3-sale-prep-torrey-highlands/','/blog/how-long-does-mobile-detailing-take/','/service-areas/']){
 const a=[],b=[];
 // Repeat Tesla case regardless because earlier independent run showed variable font/lazy CLS.
 // On any other flagged route add two more alternating pairs rather than dismiss a failure.
 for(let i=0;i<3;i++){
   a.push(await sample(chrome,'chromium',route,390,844,'baseline',{slow:true}));
   b.push(await sample(chrome,'chromium',route,390,844,'candidate',{slow:true}));
   const aa=a.at(-1),bb=b.at(-1);const needsRepeat=route.includes('tesla-model-3-sale-prep')||bb.before.cls>aa.before.cls+.02||i>0;
   record(aa,bb,needsRepeat);
   if(!needsRepeat)break;
 }
 if(a.length>1){
   const ac=a.map(x=>x.before.cls),bc=b.map(x=>x.before.cls);
   console.log('Slow CLS repeated '+route,JSON.stringify({baseline:ac,candidate:bc,sourceBaseline:a.map(x=>x.before.layoutShifts),sourceCandidate:b.map(x=>x.before.layoutShifts)}));
   assert.ok(median(bc)<=median(ac)+.02&&Math.max(...bc)<=Math.max(.10,Math.max(...ac)+.02),'repeated slow CLS regression '+route+' baseline '+ac+' candidate '+bc);
 }
 }
 await quote(chrome);for(const mode of ['no-js','reduced','blocked'])await fallback(chrome,mode);await desktopCheck(chrome);
 }finally{await chrome.close();}
 const safari=await webkit.launch();try{for(const route of representatives){const a=await sample(safari,'webkit',route,390,844,'baseline'),b=await sample(safari,'webkit',route,390,844,'candidate',{animate:marketing(route)});record(a,b);}}finally{await safari.close();}
 const report={pairs:results.length/2,actualMotion:results.filter(r=>r.result?.state==='actual-gsap-reveal').length,staticFallback:results.filter(r=>r.result&&r.result.state!=='actual-gsap-reveal').map(r=>r.route),timing:{}};
 for(const engine of ['chromium','webkit'])for(const slow of [false,true]){const rows=results.filter(x=>x.engine===engine&&x.slow===slow);if(!rows.length)continue;const entry={};for(const kind of ['baseline','candidate']){const s=rows.filter(x=>x.kind===kind);entry[kind]={fcp:median(s.map(x=>x.before.fcp)),lcp:median(s.map(x=>x.before.lcp)),clsMax:Math.max(...s.map(x=>x.before.cls)),dcl:median(s.map(x=>x.before.dom))};}report.timing[engine+'-'+slow]=entry;}
 fs.writeFileSync(out+'/summary.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(err=>{fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));console.error(err);process.exitCode=1;});
