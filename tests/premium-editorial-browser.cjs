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
       if(to?.id?.startsWith('rt-premium-'))window.rtQA.motion.push({id:to.id,from,to:to.duration,loaded:target.tagName==='IMG'?target.complete&&target.naturalWidth>0:true,source:target.getAttribute?.('src')||'',tag:target.tagName,text:target.textContent?.trim().slice(0,160)||''});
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
  if(label==='candidate'){
    const belowHeading=page.locator(name==='home'?'#services-title':'#results-title');
    await belowHeading.evaluate(async el=>{
      const absolute=el.getBoundingClientRect().top+scrollY,target=Math.max(0,absolute-innerHeight*.65);
      while(scrollY<target-1){scrollTo({top:Math.min(target,scrollY+innerHeight*.14),behavior:'instant'});await new Promise(requestAnimationFrame);}
    });
    const headingText=await belowHeading.evaluate(e=>e.textContent.trim().slice(0,160));
    await page.waitForFunction(text=>window.rtQA.motion.some(e=>e.id.startsWith('rt-premium-section-heading')&&e.tag==='H2'&&e.text===text),headingText);
    const count=await page.evaluate(()=>window.rtQA.motion.filter(e=>e.id.startsWith('rt-premium-section-heading')).length);
    assert.ok(count>=1,'actual GSAP section entrance must occur');
    assert.ok(await page.evaluate(()=>window.rtQA.motion.every(e=>e.id.startsWith('rt-premium-section-heading')?e.tag==='H2'&&e.from.opacity===.18&&e.from.transform==='translateY(24px)':true)),'actual visible reveal is heading only');
    await page.waitForTimeout(760);
    assert.equal(await belowHeading.evaluate(e=>getComputedStyle(e).opacity),'1','heading settles fully visible');
    const occurrences=()=>page.evaluate(text=>window.rtQA.motion.filter(e=>e.id.startsWith('rt-premium-section-heading')&&e.text===text).length,headingText);
    const seen=await occurrences();assert.equal(seen,1,'selected heading revealed once');
    await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await scroll(belowHeading);assert.equal(await occurrences(),seen,'heading reveal only once');
  }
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
async function desktopWheel(browser,origin,delay){
 const{ctx,page,errors}=await setup(browser,1366,900);
 try{
  await page.goto(origin);
  if(origin===candidate)await page.waitForFunction(()=>document.documentElement.classList.contains('lenis')&&typeof window.Lenis==='function');
  const slider=page.locator('.rt-pgh-split[role=slider]').first();await scroll(slider);await page.waitForTimeout(250);
  const b=await slider.boundingBox();await page.mouse.move(b.x+b.width/2,Math.max(80,Math.min(810,b.y+b.height/2)));
  const initial=await slider.getAttribute('aria-valuenow'),start=await page.evaluate(()=>scrollY);
  for(let i=0;i<10;i++){await page.mouse.wheel(0,100);if(delay)await page.waitForTimeout(delay);}
  await page.waitForTimeout(1500);
  const distance=await page.evaluate(s=>scrollY-s,start);assert.equal(await slider.getAttribute('aria-valuenow'),initial,'wheel never changes slider position');assert.deepEqual(errors,[]);
  if(origin===candidate){
   await scroll(slider);await page.waitForTimeout(300);const r=await slider.boundingBox(),y=Math.max(80,Math.min(810,r.y+r.height/2));
   await page.mouse.move(r.x+r.width*.2,y);await page.mouse.down();await page.mouse.move(r.x+r.width*.7,y,{steps:8});await page.mouse.up();
   assert.ok(Number(await slider.getAttribute('aria-valuenow'))>=65,'desktop mouse drag still changes before/after');
   await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>!document.documentElement.classList.contains('lenis'));
  }
  console.log('Desktop wheel',origin===base?'baseline':'candidate',delay,distance);
  return distance;
 }finally{await ctx.close();}
}
async function desktop(browser){
 for(const delay of [0,100]){const a=await desktopWheel(browser,base,delay),b=await desktopWheel(browser,candidate,delay);assert.ok(a>=950&&a<=1050,'baseline scroll test must traverse all ten ticks: '+a);assert.ok(Math.abs(b-a)<=30,'Lenis must preserve all ten wheel increments over gallery: '+b+' vs '+a);}
 console.log('Desktop actual Lenis ten wheel increments, mouse drag and reduced-motion teardown PASS');
}
async function delayedHero(browser){
 const{ctx,page,errors}=await setup(browser,390,844);
 let release;const gate=new Promise(r=>release=r);
 await page.route('**/vendor/gsap-3.15.1.min.js',async route=>{await gate;await route.continue();});
 try{
  await page.goto(candidate,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>{const h=document.querySelector('.rt-hero-photo');return h.complete&&h.naturalWidth>0;});
  await page.waitForTimeout(900);
  const pre=await page.locator('.rt-hero-photo').evaluate(e=>getComputedStyle(e).transform);
  assert.ok(pre==='none'||pre==='matrix(1, 0, 0, 1, 0, 0)','late vendor must leave initial photo uncropped: '+pre);
  await page.evaluate(()=>{window.heroFrameScales=[];const start=performance.now();function sample(){const transform=getComputedStyle(document.querySelector('.rt-hero-photo')).transform;window.heroFrameScales.push(transform==='none'?1:new DOMMatrixReadOnly(transform).a);if(performance.now()-start<1500)requestAnimationFrame(sample);}sample();});
  release();await page.waitForFunction(()=>window.gsap?.version==='3.15.1');await page.waitForTimeout(1550);
  const frames=await page.evaluate(()=>window.heroFrameScales);
  assert.ok(Math.max(...frames)>1.025,'actual cinematic photo movement must occur');
  assert.ok(Math.abs(frames[0]-1)<.001&&Math.abs(frames.at(-1)-1)<.002,'hero begins and ends at painted crop');
  assert.ok(frames.slice(1).every((v,i)=>Math.abs(v-frames[i])<.025),'no abrupt late zoom jump');
  assert.deepEqual(errors,[]);console.log('Delayed GSAP 900ms hero: no snap; samples',frames.length,'max',Math.max(...frames),'last',frames.at(-1));
 }finally{release();await ctx.close();}
}
async function delayedPhoto(browser){
 const{ctx,page,errors}=await setup(browser,390,844);
 const src='/images/areas/portfolio-rancho-penasquitos.webp';let release;
 const gate=new Promise(r=>release=r);
 await page.route(candidate+src,async route=>{await gate;await route.continue();});
 try{await page.goto(candidate);await page.waitForFunction(()=>window.gsap?.version==='3.15.1');const img=page.locator('img[src="'+src+'"]');await scroll(img);await page.waitForTimeout(850);
 const count=()=>page.evaluate(src=>window.rtQA.motion.filter(e=>e.id.startsWith('rt-premium-photo')&&e.source===src).length,src);
 assert.equal(await count(),0,'no effect on delayed bytes');release();await page.waitForFunction(src=>document.querySelector('img[src="'+src+'"]').complete,src);await page.waitForFunction(src=>window.rtQA.motion.some(e=>e.id.startsWith('rt-premium-photo')&&e.source===src&&e.loaded),src);assert.equal(await count(),1);await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await scroll(img);assert.equal(await count(),1);assert.deepEqual(errors,[]);console.log('Delayed real photo GSAP once-only PASS');
 }finally{release();await ctx.close();}
}
async function speedReveal(browser,speed){
 const{ctx,page,errors}=await setup(browser,390,844);
 try{
  await page.goto(candidate);await page.waitForFunction(()=>window.gsap?.version==='3.15.1');
  const heading=page.locator('#services-title');await page.waitForFunction(()=>Math.abs(Number(getComputedStyle(document.querySelector('#services-title')).opacity)-.18)<.02);
  // Start just below the fold with the heading genuinely armed but offscreen.
  await heading.evaluate(el=>{const top=el.getBoundingClientRect().top+scrollY-24;scrollTo({top:Math.max(0,top-innerHeight-60),behavior:'instant'});});
  await page.waitForTimeout(80);
  const samples=await heading.evaluate(async(el,speed)=>{
    const data=[];const start=performance.now();let prev=start;
    // Wheel speed represented in actual pixels/sec using a real browser frame loop.
    while(performance.now()-start<2800){
      const now=performance.now(),delta=Math.max(1,speed*(now-prev)/1000);prev=now;
      const r=el.getBoundingClientRect();
      if(r.top>innerHeight*.34)scrollTo({top:scrollY+delta,behavior:'instant'});
      data.push({top:r.top,bottom:r.bottom,opacity:Number(getComputedStyle(el).opacity),dockTop:document.querySelector('.rt-mobile-call-dock')?.getBoundingClientRect().top||innerHeight});
      await new Promise(requestAnimationFrame);
      if(r.top<=innerHeight*.34&&Number(getComputedStyle(el).opacity)>.995)break;
    }
    return data;
  },speed);
  const visible=samples.filter(s=>s.top<Math.min(s.dockTop,844)&&s.bottom>0);
  assert.ok(visible.length>4,'must observe visible heading frames');
  assert.ok(visible[0].opacity<.60,'section still visibly dim at first unobscured frame: '+visible[0].opacity);
  assert.ok(visible.slice(1).every((s,i)=>s.opacity>=visible[i].opacity-.045),'no full-to-dim flicker');
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#services-title')).opacity)===1);
  const text=await heading.evaluate(e=>e.textContent.trim().slice(0,160));
  assert.equal(await page.evaluate(text=>window.rtQA.motion.filter(e=>e.id.startsWith('rt-premium-section-heading')&&e.text===text).length,text),1);
  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await scroll(heading);await page.waitForTimeout(100);assert.equal(await heading.evaluate(e=>Number(getComputedStyle(e).opacity)),1);assert.equal(await page.evaluate(text=>window.rtQA.motion.filter(e=>e.id.startsWith('rt-premium-section-heading')&&e.text===text).length,text),1);
  assert.deepEqual(errors,[]);console.log('Visible scroll reveal '+speed+'px/s PASS first visible opacity '+visible[0].opacity+' frames '+visible.length);
 }finally{await ctx.close();}
}
async function instantAndReduced(browser){
 const{ctx,page}=await setup(browser,390,844);
 try{await page.goto(candidate);await page.waitForFunction(()=>window.gsap?.version==='3.15.1');
 const far=page.locator('#areas-title');await scroll(far);await page.waitForTimeout(100);assert.equal(await far.evaluate(e=>Number(getComputedStyle(e).opacity)),1,'instant hash-style jump restores immediately');
 await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>[...document.querySelectorAll('main section h2')].every(e=>Number(getComputedStyle(e).opacity)===1),{},{timeout:500});const dim=await page.locator('main section h2').evaluateAll(els=>els.filter(e=>Number(getComputedStyle(e).opacity)<.995).length);assert.equal(dim,0);
 console.log('Instant anchor-style jump and reduced-motion restore PASS');}finally{await ctx.close();}
}
async function desktopCarousel(browser,origin){
 const{ctx,page,errors}=await setup(browser,1366,900);
 try{await page.goto(origin);if(origin===candidate)await page.waitForFunction(()=>document.documentElement.classList.contains('lenis'));
 const track=page.locator('#rt-saved-reviews-track');await scroll(track);await page.waitForTimeout(250);
 const box=await track.boundingBox();await page.mouse.move(box.x+box.width*.5,Math.max(70,Math.min(800,box.y+box.height*.5)));
 await page.mouse.wheel(650,0);await page.waitForTimeout(120);await page.mouse.wheel(350,0);await page.waitForTimeout(1500);
 const left=await track.evaluate(e=>e.scrollLeft);assert.ok(left>0,'native horizontal carousel should remain scrolled, not spring to first');assert.deepEqual(errors,[]);
 console.log('Horizontal review carousel',origin===base?'baseline':'candidate',left);return left;
 }finally{await ctx.close();}
}
async function capture(browser){
 const{ctx,page}=await setup(browser,390,844,{recordVideo:{dir:out,size:{width:390,height:844}}});
 await page.goto(candidate);await page.waitForFunction(()=>window.gsap?.version==='3.15.1');await page.waitForTimeout(1100);
 const accent=page.locator('.rt-editorial-accent');await page.locator('#auto-detailing').evaluate(el=>el.scrollIntoView({block:'start',behavior:'smooth'}));await page.waitForTimeout(1600);await page.locator('#rt-vehicle-size').selectOption('large-suv');await page.waitForTimeout(800);await accent.evaluate(el=>el.scrollIntoView({block:'center',behavior:'smooth'}));await page.waitForTimeout(1800);
 const photo=page.locator('.rt-area-image-card img').first();await photo.evaluate(el=>el.scrollIntoView({block:'center',behavior:'smooth'}));await page.waitForTimeout(1400);const video=page.video();await ctx.close();await video.saveAs(out+'/mobile-motion-demo.webm');
}
(async()=>{
 for(const[engine,launcher,sizes]of[['chromium',chromium,[[320,720],[375,812],[390,844],[430,932]]],['webkit',webkit,[[390,844]]]]){
 const browser=await launcher.launch();try{for(const[w,h]of sizes)for(const config of pages){const a=await visit(browser,engine,base,config,w,h,'baseline'),b=await visit(browser,engine,candidate,config,w,h,'candidate');assert.equal(a.first.h1,b.first.h1);assert.equal(a.first.canonical,b.first.canonical);assert.ok(b.first.ctaBottom<=a.first.ctaBottom+20,'no buried CTA');assert.deepEqual(a.links,b.links);results.push(a,b);fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));console.log(engine,config[0],w,'PASS',JSON.stringify({before:a.first,after:b.first,beforeFCP:a.initial.fcp,afterFCP:b.initial.fcp,beforeCLS:a.final.cls,afterCLS:b.final.cls}));}await fallback(browser,'no-js');await fallback(browser,'reduced');if(engine==='chromium'){await desktop(browser);const ca=await desktopCarousel(browser,base),cb=await desktopCarousel(browser,candidate);assert.ok(Math.abs(ca-cb)<=30,'native horizontal carousel parity '+ca+' vs '+cb);await delayedHero(browser);await delayedPhoto(browser);for(const speed of [300,800,1800])await speedReveal(browser,speed);await instantAndReduced(browser);await capture(browser);}}finally{await browser.close();}
 }
 console.log('Actual GSAP, Lenis and React Bits editorial comparison PASS');
})().catch(err=>{fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2));console.error(err);process.exitCode=1;});
