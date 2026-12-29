const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8000', services=[['essential','/essential-detail/',239],['interior-only','/interior-detailing/',179]];
const variants=[['',0],['sedan',0],['mid-suv',25],['large-suv',50],['compact-suv',null],['truck',null],['rv','2x']];
const params='gclid=TEST_ONLY&gbraid=TEST_GB&wbraid=TEST_WB&utm_source=google&utm_medium=cpc&utm_campaign=test&utm_content=test-ad&utm_term=detailing&utm_id=test-id&area=poway&extra=deep-clean';
const expectedParams=new URLSearchParams(params);
const urlLink=async (link,service,size,checkParams=true)=>{
 const u=new URL(await link.getAttribute('href'),base);
 assert.equal(u.pathname,'/request-a-quote/');assert.equal(u.searchParams.get('service'),service);
 assert.equal(u.searchParams.get('size'),size||null);
 if(checkParams)for(const [k,v] of expectedParams)assert.equal(u.searchParams.get(k),v,k);
};
async function testBrowser(browser,label,width,height){
 const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**/*',r=>r.abort());
 const noClip=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 const absTop=()=>page.locator('#rt-booking-submit').evaluate(el=>el.getBoundingClientRect().top+window.scrollY);
 try{
 await page.goto(base+'/?'+params);
 const homeSelect=page.locator('#rt-vehicle-size');
 await homeSelect.waitFor();assert.equal(await homeSelect.inputValue(),'');
 assert.equal(await homeSelect.isEnabled(),true);
 for(const [size,adjust] of variants){
  await homeSelect.selectOption(size);
  for(const [service,,basePrice] of services){
   const link=page.locator('#auto-detailing .rt-card-book').filter({hasText:service==='essential'?'Full':'Interior'});
   await urlLink(link,service,size);
   const shown=await page.locator('[data-starting-price="'+service+'"]').textContent();
   assert.equal(shown,adjust===null?'Quote required':'$'+(adjust==='2x'?basePrice*2:basePrice+adjust));
  }
 }
 await homeSelect.selectOption('large-suv');await noClip();
 await page.locator('#auto-detailing .rt-card-book').filter({hasText:'Full'}).tap();
 await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('size')==='large-suv');
 assert.equal(await page.locator('#quote-size').inputValue(),'large-suv');
 assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$289');
 assert.match(await page.locator('#rt-estimate-detail').textContent(),/Large SUV/);
 assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),false);
 assert.equal(await page.locator('#rt-quote-form [required]').count(),4);
 assert.match(await page.locator('#quote-notes').inputValue(),/deep cleaning/);
 await page.getByText(/Requested area: Poway/).waitFor();await noClip();
 // Compare fixed collapsed state with the same document expanded, representing
 // the old forced-open behavior. Do not click or submit the booking action.
 const closed=await absTop();
 const summary=page.locator('#rt-optional-details summary');
 assert.ok((await summary.boundingBox()).height>=44);await summary.tap();
 assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),true);
 const expanded=await absTop();assert.ok(expanded>closed+100);
 console.log(label,width+'px Full size CTA top collapsed '+closed+'px vs expanded '+expanded+'px (same page; delta '+(expanded-closed)+'px)');
 await page.locator('#quote-size').selectOption('mid-suv');assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$264');
 await summary.tap();assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),false);
 for(const [service,route,basePrice] of services){
  await page.goto(base+route+'?'+params);
  const sel=page.locator('#rt-service-size'),links=page.locator('a[href^="/request-a-quote/"]');await sel.waitFor();
  assert.equal(await sel.inputValue(),'');
  assert.equal(await page.locator('#rt-service-price').textContent(),'From $'+basePrice);
  for(const [size,adjust] of variants){
   await sel.selectOption(size);
   for(const link of await links.all())await urlLink(link,service,size);
   assert.equal(await page.locator('#rt-service-price').textContent(),adjust===null?'Quote required':(!size?'From $':'$')+(adjust==='2x'?basePrice*2:basePrice+adjust));
  }
  await sel.selectOption('large-suv');await noClip();
  await page.locator('.rt-service-price-panel a[href^="/request-a-quote/"]').tap();
  await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('service')===service);
  assert.equal(await page.locator('#quote-size').inputValue(),'large-suv');
  assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$'+(basePrice+50));
  assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),false);await noClip();
  // Untouched service CTA passes no inferred vehicle.
  await page.goto(base+route);
  assert.equal(await page.locator('#rt-service-size').inputValue(),'');
  await page.locator('.rt-service-hero-copy a[data-service-book]').tap();
  await page.waitForURL(u=>u.pathname==='/request-a-quote/');
  assert.equal(new URL(page.url()).searchParams.get('size'),null);
  assert.equal(await page.locator('#quote-size').inputValue(),'');
  assert.match(await page.locator('#rt-estimate-amount').textContent(),new RegExp('From .'+basePrice+' \\(standard sedan\\)'));
  assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),false);await noClip();
  // Explicit deep-linked compact SUV and pickup remain individual quotes.
  for(const s of ['compact-suv','truck']){
   await page.goto(base+route+'?size='+s);
   assert.equal(await page.locator('#rt-service-size').inputValue(),s);
   await page.locator('.rt-service-price-panel a[href^="/request-a-quote/"]').tap();
   await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('size')===s);
   assert.equal(await page.locator('#rt-estimate-amount').textContent(),'Individual quote required');
   assert.equal(await page.locator('#rt-optional-details').evaluate(d=>d.open),false);await noClip();
  }
 }
 assert.deepEqual(errors,[]);
 console.log(label,width+'px all sizes, parameters, quote routes, no clipping and optional closed PASS');
 }finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
 try{for(const [width,height] of [[320,720],[375,812],[390,844],[430,932]])await testBrowser(b,'Chromium touch emulation',width,height);}finally{await b.close()}
 let w;try{w=await webkit.launch({headless:true});}catch(e){console.log('WebKit not installed/available: '+e.message.split('\n')[0]);return;}
 try{await testBrowser(w,'WebKit touch emulation',390,844);}finally{await w.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
