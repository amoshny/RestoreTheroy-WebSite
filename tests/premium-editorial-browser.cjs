// Production-safe comparative localhost QA. Never contact external analytics, CRM, or booking.
const { chromium, webkit }=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const out='premium-editorial-artifacts';fs.mkdirSync(out,{recursive:true});
const base='http://127.0.0.1:8001',candidate='http://127.0.0.1:8000';
const pages=[['home','/','#rt-vehicle-size',['[data-starting-price="essential"]','[data-starting-price="interior-only"]'],['$289','$229']],['full','/essential-detail/','#rt-service-size',['#rt-service-price'],['From $289']],['interior','/interior-detailing/','#rt-service-size',['#rt-service-price'],['From $229']]];
const results=[];
async function setup(browser,w,h,opts={}){
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<700,hasTouch:w<700,deviceScaleFactor:1,...opts});
 await ctx.route('**/*',route=>{const url=new URL(route.request().url());return [base,candidate].includes(url.origin)?route.continue():route.abort();});
 const page=await ctx.newPage(); const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
   window.rtQA={motion:[],cls:0,lcp:0};
   try{new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)window.rtQA.cls+=e.value;})).observe({type:'layout-shift',buffered:true});}catch{}
   try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.rtQA.lcp=e.startTime)).observe({type:'largest-contentful-paint',buffered:true});}catch{}
   document.addEventListener('load',e=>{if(e.target.tagName==='SCRIPT'&&e.target.src.includes('/vendor/gsap-')&&window.gsap){
     const old=gsap.fromTo;gsap.fromTo=function(target,from,to,...rest){
       if(to?.id?.startsWith('rt-premium-'))window.rtQA.motion.push({id:to.id,from,to:to.duration,loaded:target.tagName==='IMG'?target.complete&&target.naturalWidth>0:true});
       return old.call(this,target,from,to,...rest);
     };
   }},true);
 });
 return {ctx,page,errors};
}
const scroll=loc=>loc.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
const stats=page=>page.evaluate(()=>({cls:window.rtQA.cls,lcp:window.rtQA.lcp,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime||null,dom:performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||null,resources:performance.getEntriesByType('resource').filter(e=>e.name.includes('/vendor/')).map(e=>({file:e.name.split('/').pop(),size:e.transferSize})),motion:window.rtQA.motion}));
async function visit(browser,engine,origin,config,w,h,label){
 const[name,path,select,priceSelectors,expected]=config;
 const{ctx,page,errors}=await setup(browser,w,h);
 try{
  const response=await page.goto(origin+path,{waitUntil:'load'});assert.equal(response.status(),200);
  if(label==='candidate')await page.waitForFunction(()=>window.gsap?.version==='3.15.1');
  await page.evaluate(async()=>{await document.fonts.ready;await document.querySelector('main header img').decode().catch(()=>{});});
  const first=await page.evaluate(()=>{const rect=document.querySelector('main header .rt-primary').getBoundingClientRect();return {ctaBottom:rect.bottom,h1:document.querySelector('h1').textContent.trim(),canonical:document.querySelector('[rel=canonical]').href,scrollWidth:document.documentElement.scrollWidth};});
  assert.equal(first.scrollWidth,w);assert.ok(first.ctaBottom<=h,'primary CTA must fit first viewport');
  const initial=await stats(page);
  if(w===390){await page.waitForTimeout(1050);await page.screenshot({path:out+'/'+engine+'-'+name+'-'+label+'-fold.png'});}
  await page.locator(select).selectOption('large-suv');
  assert.deepEqual(await Promise.all(priceSelectors.map(s=>page.locator(s).innerText())),expected);
  const links=await page.locator('a[href^="/request-a-quote/"]').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
  assert.ok(links.some(href=>new URL(href,origin).searchParams.get('size')==='large-suv'));
  const slider=page.locator('.rt-pgh-split[role=slider]').first();await scroll(slider);
  if(w===390)await page.screenshot({path:out+'/'+engine+'-'+name+'-'+label+'-gallery.png'});
  await slider.focus();await slider.press('Home');assert.equal(await slider.getAttribute('aria-valuenow'),'0');await slider.press('ArrowRight');assert.equal(await slider.getAttribute('aria-valuenow'),'5');
  const r=await slider.boundingBox();await page.touchscreen.tap(r.x+r.width*.25,Math.max(5,Math.min(h-5,r.y+r.height/2)));
  assert.ok(Math.abs(Number(await slider.getAttribute('aria-valuenow'))-25)<=3);assert.equal(await slider.evaluate(e=>getComputedStyle(e).touchAction),'pan-y');
  if(engine==='chromium'&&w===390){const cdp=await ctx.newCDPSession(page);const b=await slider.boundingBox(),x=Math.round(b.x+b.width*.5),y=Math.round(Math.min(h-80,b.y+b.height*.75)),pos=Number(await slider.getAttribute('aria-valuenow')),sy=await page.evaluate(()=>scrollY);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*24,id:1}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(s=>scrollY>s+10,sy);assert.equal(Number(await slider.getAttribute('aria-valuenow')),pos);}
  const photo=page.locator(name==='home'?'.rt-area-image-card img':'.rt-service-gallery-item img').first();await scroll(photo);
  await photo.evaluate(i=>i.decode().catch(()=>{}));await page.waitForTimeout(750);
  if(w===390)await page.screenshot({path:out+'/'+engine+'-'+name+'-'+label+'-photo.png'});
  if(label==='candidate'){
    if(name==='home'){
      const accent=page.locator('.rt-editorial-accent');await scroll(accent);
      // May have already initialized on earlier scroll; either path must execute real AnimatedContent.
      await page.waitForFunction(()=>document.querySelector('.rt-editorial-accent')?.dataset.rtReactBits==='animated-content',{},{timeout:12000});
    }
    const s=await stats(page);assert.ok(s.motion.some(e=>e.id.startsWith('rt-premium-price')));assert.ok(s.motion.some(e=>e.id.startsWith('rt-premium-photo')));assert.ok(s.motion.every(e=>e.loaded));assert.equal(s.resources.some(r=>r.file.startsWith('lenis-')),false,'mobile must not load Lenis');
  }
  const final=await stats(page);assert.deepEqual(errors,[]);assert.ok(final.cls<=.02,'no new material layout shift');
  return {engine,name,w,h,label,first,initial,final,links,prices:expected};
 }finally{await ctx.close();}
}
async function fallback(browser,mode){
 const{ctx,page,errors}=await setup(browser,390,844,mode==='no-js'?{javaScriptEnabled:false}:{reducedMotion:'reduce'});
 try{await page.goto(candidate);assert.ok(await page.locator('main header h1').isVisible());assert.ok(await page.locator('main header .rt-primary').isVisible());assert.ok(await page.locator('.rt-editorial-accent').isVisible());if(mode!=='no-js'){await page.locator('#rt-vehicle-size').selectOption('large-suv');assert.equal(await page.locator('[data-starting-price="essential"]').innerText(),'$289');assert.equal((await stats(page)).resources.length,0);assert.deepEqual(errors,[]);}}finally{await ctx.close();}
}
async function desktop(browser){
 const{ctx,page,errors}=await setup(browser,1366,900);
 try{await page.goto(candidate);await page.waitForFunction(()=>document.documentElement.classList.contains('lenis')&&typeof window.Lenis==='function');await page.mouse.move(100,500);await page.mouse.wheel(0,400);await page.waitForFunction(()=>scrollY>100);await page.waitForTimeout(1000);assert.ok(await page.evaluate(()=>scrollY>200));await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>!document.documentElement.classList.contains('lenis'));assert.deepEqual(errors,[]);console.log('Desktop actual Lenis wheel and reduced-motion teardown PASS');}finally{await ctx.close();}
}
async function capture(browser){
 const{ctx,page}=await setup(browser,390,844,{recordVideo:{dir:out,size:{width:390,height:844}}});
 await page.goto(candidate);await page.waitForFunction(()=>window.gsap?.version==='3.15.1');await page.waitForTimeout(1100);
 const accent=page.locator('.rt-editorial-accent');await page.locator('#auto-detailing').evaluate(el=>el.scrollIntoView({block:'start',behavior:'smooth'}));await page.waitForTimeout(1300);await page.locator('#rt-vehicle-size').selectOption('large-suv');await page.waitForTimeout(800);await accent.evaluate(el=>el.scrollIntoView({block:'center',behavior:'smooth'}));await page.waitForTimeout(1800);
 const photo=page.locator('.rt-area-image-card img').first();await photo.evaluate(el=>el.scrollIntoView({block:'center',behavior:'smooth'}));await page.waitForTimeout(1400);const video=page.video();await ctx.close();await video.saveAs(out+'/mobile-motion-demo.webm');
}
(async()=>{
 for(const[engine,launcher,sizes]of[['chromium',chromium,[[320,720],[375,812],[390,844],[430,932]]],['webkit',webkit,[[390,844]]]]){
 const browser=await launcher.launch();try{for(const[w,h]of sizes)for(const config of pages){const a=await visit(browser,engine,base,config,w,h,'baseline'),b=await visit(browser,engine,candidate,config,w,h,'candidate');assert.equal(a.first.h1,b.first.h1);assert.equal(a.first.canonical,b.first.canonical);assert.ok(b.first.ctaBottom<=a.first.ctaBottom+20,'no buried CTA');assert.deepEqual(a.links,b.links);results.push(a,b);fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));console.log(engine,config[0],w,'PASS',JSON.stringify({before:a.first,after:b.first,beforeFCP:a.initial.fcp,afterFCP:b.initial.fcp,beforeCLS:a.final.cls,afterCLS:b.final.cls}));}await fallback(browser,'no-js');await fallback(browser,'reduced');if(engine==='chromium'){await desktop(browser);await capture(browser);}}finally{await browser.close();}
 }
 console.log('Actual GSAP, Lenis and React Bits editorial comparison PASS');
})().catch(err=>{fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));console.error(err);process.exitCode=1;});
