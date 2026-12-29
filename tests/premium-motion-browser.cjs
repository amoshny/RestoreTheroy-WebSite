// Isolated candidate/main comparison; no production requests, pixels, or form submission.
const { chromium, webkit } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const out = 'premium-motion-artifacts';
fs.mkdirSync(out, { recursive: true });
const baseline = 'http://127.0.0.1:8001';
const candidate = 'http://127.0.0.1:8000';
const dimensions = [[320,720],[375,812],[390,844],[430,932]];
const routes = [
  { path:'/', title:'home', select:'#rt-vehicle-size', prices:['[data-starting-price="essential"]','[data-starting-price="interior-only"]'], expected:['$289','$229'] },
  { path:'/essential-detail/',title:'full', select:'#rt-service-size', prices:['#rt-service-price'], expected:['From $289'] },
  { path:'/interior-detailing/',title:'interior',select:'#rt-service-size',prices:['#rt-service-price'],expected:['From $229'] }
];
const logs = [];
async function makePage(browser, width, height, reducedMotion='no-preference', javaScriptEnabled=true) {
  const ctx = await browser.newContext({ viewport:{width,height}, deviceScaleFactor:1, isMobile:width<701, hasTouch:width<701, reducedMotion, javaScriptEnabled });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin===baseline || url.origin===candidate ? route.continue() : route.abort();
  });
  const page = await ctx.newPage();
  const errors=[];
  page.on('pageerror', err=>errors.push(err.message));
  if(javaScriptEnabled) await page.addInitScript(() => {
    window.rtMotionProbe = { events:[], cls:0, lcp:0 };
    const original=Element.prototype.animate;
    if(original) Element.prototype.animate=function(frames, opts) {
      if (opts && typeof opts.id==='string' && opts.id.startsWith('rt-premium-')) {
        window.rtMotionProbe.events.push({ id:opts.id, duration:opts.duration,
          opacity:frames[0]?.opacity, target:this.tagName, source:this.getAttribute('src')||'',
          text:this.id==='rt-service-price' || this.hasAttribute('data-starting-price') ? this.textContent : '' });
      }
      return original.call(this,frames,opts);
    };
    try { new PerformanceObserver(list=>{for(const entry of list.getEntries()) if(!entry.hadRecentInput) window.rtMotionProbe.cls+=entry.value;})
      .observe({type:'layout-shift',buffered:true}); } catch {}
    try { new PerformanceObserver(list=>{for(const entry of list.getEntries()) window.rtMotionProbe.lcp=entry.startTime;})
      .observe({type:'largest-contentful-paint',buffered:true}); } catch {}
  });
  return { ctx, page, errors };
}
const foldGeometry = page => page.evaluate(() => {
  const size = e=> {const r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10);};
  const hero = document.querySelector('main header');
  return { header:size(hero), h1:size(hero.querySelector('h1')), cta:size(hero.querySelector('a.rt-primary')),
    scrollWidth:document.documentElement.scrollWidth, height:document.documentElement.scrollHeight,
    title:document.title, canonical:document.querySelector('link[rel="canonical"]').href,
    heroSrc:hero.querySelector('img').getAttribute('src'), heroText:hero.innerText };
});
// Initial scrollHeight can vary until native lazy images settle in WebKit. Preserve
// the exact first-fold requirement and separately compare decoded full-page layout.
const stableLayout = page => page.evaluate(async () => {
  const images=[...document.querySelectorAll('main img[src]')];
  for(const image of images) image.loading='eager';
  await Promise.all(images.map(image=>image.decode().catch(()=>{})));
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  return {height:document.documentElement.scrollHeight,
    sections:[...document.querySelectorAll('main > section, main > header')].map(section=>{
      const rect=section.getBoundingClientRect();
      return [section.id, Math.round((rect.top+window.scrollY)*10)/10,Math.round(rect.height*10)/10];
    }),
    loaded:images.map(image=>[image.getAttribute('src'),image.naturalWidth,image.naturalHeight])};
});
const foldOnly = ({height,...fold}) => fold;
const scrollTo = async locator => locator.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
const events = page=>page.evaluate(()=>window.rtMotionProbe.events);
async function sample(browser, browserName, origin, config, width, height, kind) {
  const { ctx, page, errors } = await makePage(browser,width,height);
  const result = {browser:browserName,page:config.title,width,height,kind};
  try {
    await page.goto(origin+config.path,{waitUntil:'load'});
    await page.evaluate(async()=>{
      await document.fonts.ready;
      const hero=document.querySelector('main header img');
      if(hero?.decode) await hero.decode().catch(()=>{});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    // Capture initial paint before any screenshot, synthetic inputs, or scrolls.
    const initialPaint=await page.evaluate(()=>({
      cls:window.rtMotionProbe.cls, lcp:window.rtMotionProbe.lcp,
      fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0,
      dom:performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||0
    }));
    const before = await events(page);
    assert.equal(before.length,0,'initial viewport must never be animated');
    const geometry=await foldGeometry(page);
    assert.equal(geometry.scrollWidth,width,'no horizontal overflow');
    if(width===390) await page.screenshot({path:out+'/'+browserName+'-'+config.title+'-'+kind+'-fold.png',animations:'disabled'});
    const select=page.locator(config.select);
    await select.selectOption('large-suv');
    const prices=await Promise.all(config.prices.map(s=>page.locator(s).innerText()));
    assert.deepEqual(prices,config.expected);
    const links=await page.locator(config.path==='/' ? '#auto-detailing .rt-card-book[href^="/request-a-quote/"]':'a[href^="/request-a-quote/"]').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
    assert.ok(links.some(l=>new URL(l,origin).searchParams.get('size')==='large-suv'));
    const priceEvents=(await events(page)).filter(e=>e.id==='rt-premium-price');
    if(kind==='candidate') {
      assert.equal(priceEvents.length,config.prices.length,'only changed prices animate');
      assert.deepEqual(priceEvents.map(e=>e.text).sort(),[...config.expected].sort(),'new real price visible immediately');
      assert.ok(priceEvents.every(e=>e.opacity>=.8&&e.duration<=200));
    } else assert.equal(priceEvents.length,0);
    await select.selectOption('large-suv');
    assert.equal((await events(page)).filter(e=>e.id==='rt-premium-price').length,priceEvents.length,'same value should not animate');
    const slider=page.locator('.rt-pgh-split[role="slider"]').first();
    await scrollTo(slider);
    if(kind==='candidate') await page.waitForFunction(()=>window.rtMotionProbe.events.some(e=>e.id==='rt-premium-compare'));
    if(width===390) await page.screenshot({path:out+'/'+browserName+'-'+config.title+'-'+kind+'-gallery.png'});
    await slider.focus();
    assert.equal(await slider.getAttribute('aria-valuenow'),'50');
    await slider.press('ArrowRight');
    assert.equal(await slider.getAttribute('aria-valuenow'),'55');
    await slider.press('Home');
    assert.equal(await slider.getAttribute('aria-valuenow'),'0');
    await slider.press('End');
    assert.equal(await slider.getAttribute('aria-valuenow'),'100');
    await slider.press('Home');
    if(width<701) {
      const rect=await slider.boundingBox();
      assert.ok(rect.width>0&&rect.height>0);
      await page.touchscreen.tap(rect.x+rect.width*.25,Math.max(5,Math.min(height-5,rect.y+rect.height/2)));
      const value=Number(await slider.getAttribute('aria-valuenow'));
      assert.ok(value>=23&&value<=27,'tap must choose physical quarter; got '+value);
      assert.equal(await slider.evaluate(e=>getComputedStyle(e).touchAction),'pan-y');
      // Real Chromium touch events: vertical movement must scroll instead of dragging.
      if(browserName==='chromium' && width===390) {
        const session=await ctx.newCDPSession(page);
        const box=await slider.boundingBox(), x=Math.round(box.x+box.width*.5);
        const y=Math.round(Math.min(height-80,box.y+box.height*.75));
        const start=await page.evaluate(()=>window.scrollY);
        const point=(x,y)=>({x,y,id:1});
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(x,y)]});
        for(let i=1;i<=5;i++) { await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(x,y-i*24)]}); }
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.waitForFunction(start=>window.scrollY>start+10,start);
        assert.equal(Number(await slider.getAttribute('aria-valuenow')),value,'vertical swipe must not change before/after');
        await session.detach();
      }
    }
    // A genuine below-fold portfolio image animates once, never on repeat scroll.
    const img=page.locator(config.path==='/' ? '.rt-area-image-card img':'.rt-service-gallery-item img').first();
    const src=await img.getAttribute('src');
    await scrollTo(img);
    if(kind==='candidate') {
      await page.waitForFunction(src=>window.rtMotionProbe.events.some(e=>e.id==='rt-premium-photo'&&e.source===src),src);
      assert.equal((await events(page)).filter(e=>e.id==='rt-premium-photo'&&e.source===src).length,1);
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await scrollTo(img);
      assert.equal((await events(page)).filter(e=>e.id==='rt-premium-photo'&&e.source===src).length,1,'photographic entrance runs once');
    }
    if(width===390) await page.screenshot({path:out+'/'+browserName+'-'+config.title+'-'+kind+'-photo.png'});
    const settled = await page.evaluate(()=>({ events:window.rtMotionProbe.events, cls:window.rtMotionProbe.cls,lcp:window.rtMotionProbe.lcp,
      fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0,
      dom:performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||0,
      extra:performance.getEntriesByType('resource').filter(e=>e.name.includes('/premium-motion.js')).map(e=>({size:e.transferSize,duration:e.duration})) }));
    const layout=await stableLayout(page);
    Object.assign(result,{ geometry, layout, links, prices, errors, ...settled,
      fcp:initialPaint.fcp,lcp:initialPaint.lcp,dom:initialPaint.dom,initialCls:initialPaint.cls });
    assert.ok(settled.events.every(e=>e.opacity>=.8&&e.duration<=420),'no motion hide or prolonged animation');
    assert.deepEqual(errors,[],'runtime error');
    return result;
  } finally { await ctx.close(); }
}
async function checkFallback(browser,name,config, js, reduced) {
  const {ctx,page}=await makePage(browser,390,844,reduced?'reduce':'no-preference',js);
  try{
    await page.goto(candidate+config.path);
    const hero=page.locator('main header h1');
    assert.equal(await hero.isVisible(),true);
    assert.equal(await page.locator('main header a.rt-primary').isVisible(),true);
    const slider=page.locator('.rt-pgh-split').first();
    await scrollTo(slider);
    assert.equal(await slider.isVisible(),true);
    assert.equal(await slider.evaluate(e=>getComputedStyle(e).opacity),'1');
    if(js) {
      await page.locator(config.select).selectOption('large-suv');
      assert.deepEqual(await Promise.all(config.prices.map(s=>page.locator(s).innerText())),config.expected);
      await slider.focus();
      await slider.press('ArrowRight');
      assert.equal(await slider.getAttribute('aria-valuenow'),'55');
      assert.equal((await events(page)).length,0,'reduced motion must never animate');
    } else {
      assert.ok((await page.locator(config.prices[0]).innerText()).includes(config.path==='/'?'239':config.expected[0].includes('289')?'239':'179'));
    }
    if(config.title==='home') await page.screenshot({path:out+'/'+name+'-'+(js?'reduced':'no-js')+'.png',animations:'disabled'});
  } finally { await ctx.close(); }
}
// Hold the actual first area image request: test old pop-in failure and late-load guards.
async function slowPhoto(browser, mode) {
  const {ctx,page,errors}=await makePage(browser,390,844);
  const src='/images/areas/portfolio-rancho-penasquitos.webp';
  let release, startedResolve;
  const started=new Promise(resolve=>{startedResolve=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route(candidate+src,async route=>{
    startedResolve();
    await gate;
    try { if(mode==='broken') await route.abort(); else await route.continue(); } catch {}
  });
  const photoEvents=async()=> (await events(page)).filter(e=>e.id==='rt-premium-photo'&&e.source===src);
  try {
    await page.goto(candidate+'/',{waitUntil:'load'});
    const img=page.locator('.rt-area-image-card img[src="'+src+'"]');
    await scrollTo(img);
    await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('delayed lazy image did not request')),5000))]);
    // Longer than the old 420ms effect, while bytes are still held.
    await page.waitForTimeout(550);
    assert.equal(await img.evaluate(i=>i.complete),false);
    assert.equal((await photoEvents()).length,0,'must not animate an unloaded image');
    if(mode==='offscreen') await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    if(mode==='reduced') await page.emulateMedia({reducedMotion:'reduce'});
    release();
    await page.waitForFunction(src=>document.querySelector('img[src="'+src+'"]').complete,src);
    if(mode==='visible') {
      assert.ok(await img.evaluate(i=>i.naturalWidth>0));
      await page.waitForFunction(src=>window.rtMotionProbe.events.some(e=>e.id==='rt-premium-photo'&&e.source===src),src);
      assert.equal((await photoEvents()).length,1);
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await scrollTo(img);
      assert.equal((await photoEvents()).length,1,'no replay');
    } else {
      await page.waitForTimeout(100);
      assert.equal((await photoEvents()).length,0,mode+' late image must not animate');
    }
    assert.equal(await img.evaluate(e=>getComputedStyle(e).visibility),'visible','never hidden');
    assert.deepEqual(errors,[]);
    console.log('Slow image '+mode+' PASS');
  } finally { release(); await ctx.close(); }
}

async function contactSheet() {
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:856,height:900},deviceScaleFactor:1});
    const rows=['fold','gallery','photo'].map(stage=>{
      const img=kind=>'<img alt="'+kind+' '+stage+'" src="data:image/png;base64,'+
        fs.readFileSync(out+'/chromium-home-'+kind+'-'+stage+'.png').toString('base64')+'">';
      return '<h2>'+stage+'</h2><div class="pair">'+img('baseline')+img('candidate')+'</div>';
    }).join('');
    await page.setContent('<!doctype html><style>body{margin:20px;background:#111;color:#f6f6f6;font:16px Arial}h1{font-size:24px}h2{text-transform:capitalize;font-size:18px;margin:18px 0 8px}.pair,.labels{display:grid;grid-template-columns:390px 390px;gap:18px}.pair img{width:390px;height:844px;object-fit:contain;border:1px solid #555}.labels{font-weight:bold}.note{font-size:13px;color:#ccc}</style><h1>Restore Theory — mobile visual comparison (390 × 844)</h1><p class="note">Exact base versus non-deployed candidate. Motion runs only in interaction; still images are not proof of animation.</p><div class="labels"><div>Current base</div><div>Motion preview</div></div>'+rows);
    await page.screenshot({path:out+'/home-mobile-before-after-contact-sheet.png',fullPage:true});
  } finally {await browser.close();}
}

(async () => {
  for(const [name,engine,sizes] of [['chromium',chromium,dimensions],['webkit',webkit,[[390,844]]]]) {
    const browser=await engine.launch();
    try{
      for(const [w,h] of sizes) for(const route of routes) {
        const a=await sample(browser,name,baseline,route,w,h,'baseline');
        logs.push(a);
        const b=await sample(browser,name,candidate,route,w,h,'candidate');
        logs.push(b);
        assert.deepEqual(foldOnly(b.geometry),foldOnly(a.geometry),'first fold, viewport width and content must not change');
        assert.ok(Math.abs(b.layout.height-a.layout.height)<=1,'decoded document height must not change');
        assert.deepEqual(b.layout.loaded,a.layout.loaded,'each real image must decode identically');
        assert.equal(b.layout.sections.length,a.layout.sections.length);
        a.layout.sections.forEach(([id,top,height],i)=>{
          const [otherId,otherTop,otherHeight]=b.layout.sections[i];
          assert.ok(otherId===id&&Math.abs(otherTop-top)<=1&&Math.abs(otherHeight-height)<=1,'decoded section geometry must not change: '+id);
        });
        if(b.geometry.height!==a.geometry.height) console.log('Initial lazy layout height (not first fold)',a.geometry.height,b.geometry.height,'decoded height',a.layout.height,b.layout.height);
        assert.deepEqual(b.links,a.links,'real quote URLs preserved');
        assert.equal(b.extra.length,1,'only one motion script');
        console.log(name,route.title,w+'px',JSON.stringify({baseline:{fcp:a.fcp,lcp:a.lcp,cls:a.cls,dom:a.dom},candidate:{fcp:b.fcp,lcp:b.lcp,cls:b.cls,dom:b.dom},motion:b.events.length,script:b.extra}));
        fs.writeFileSync(out+'/report.json',JSON.stringify(logs,null,2));
      }
      for(const route of routes){await checkFallback(browser,name,route,true,true);await checkFallback(browser,name,route,false,false);}
      if(name==='chromium') for(const mode of ['visible','offscreen','reduced','broken']) await slowPhoto(browser,mode);
    } finally {await browser.close();}
  }
  await contactSheet();
  console.log('Premium motion comparison PASS: unchanged first fold, pricing, links, touch, keyboard, accessibility; network isolated.');
})().catch(err=>{fs.writeFileSync(out+'/report.json',JSON.stringify(logs,null,2));console.error(err);process.exitCode=1;});
