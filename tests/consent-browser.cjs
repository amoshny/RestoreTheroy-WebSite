const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
 try {for(const width of [320,390,1440]) {
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  const base='http://127.0.0.1:8000';
  await page.goto(base+'/?gclid=TEST_LATE_ONLY&utm_source=google');
  await page.locator('#rt-privacy-choices').waitFor({state:'attached'}); assert.equal(await page.locator('#rt-privacy-choices').isHidden(),true);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rt.attribution.v1')).gclid),'TEST_LATE_ONLY');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,JSON.stringify(await page.evaluate(()=>({body:{scroll:document.body.scrollWidth,client:document.body.clientWidth},overscroll:[...document.querySelectorAll('body *')].filter(e=>e.scrollWidth>e.clientWidth+1&&e.scrollWidth<600).map(e=>({tag:e.tagName,cls:e.className?.toString().slice(0,60),scroll:e.scrollWidth,client:e.clientWidth})).slice(-60),near:[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className.slice(0,70):'',text:e.textContent?.trim().slice(0,30),left:Math.round(e.getBoundingClientRect().left),right:Math.round(e.getBoundingClientRect().right),scroll:e.scrollWidth,client:e.clientWidth,overflow:getComputedStyle(e).overflowX})).filter(x=>x.right>innerWidth+1&&x.left<innerWidth+50).slice(-80)}))));
  // Follow an ordinary link; attribution remains available by default.
  await page.locator('.rt-package a[href="/essential-detail/"]').first().click();
  await page.waitForFunction(()=>!!window.rtLeadTracking);
  assert.equal(await page.evaluate(()=>rtLeadTracking.canMeasure()),true);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rt.attribution.v1')).gclid),'TEST_LATE_ONLY');
  // Commercial landing pages keep a direct call and package-specific quote within mobile reach.
  for (const [route,service] of [['/essential-detail/','essential'],['/interior-detailing/','interior-only']]) {
    await page.goto(base+route);
    const dock=page.locator('.rt-mobile-call-dock.rt-booking-dock');
    const request=dock.locator('a[href^="/request-a-quote/"]'),call=dock.locator('a[href="tel:+18588882707"]');
    assert.equal(await request.textContent(),'Request a Detail');
    assert.equal(await call.textContent(),'Call Ace');
    const url=new URL(await request.getAttribute('href'),base);
    assert.equal(url.pathname,'/request-a-quote/');
    assert.equal(url.searchParams.get('service'),service);
    assert.equal(url.searchParams.get('size'),'sedan');
    assert.equal(await call.getAttribute('href'),'tel:+18588882707');
    // The existing dock intentionally stays hidden while the hero buttons are in view.
    assert.equal(await dock.isVisible(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    if(width<=700){
      await page.locator('#pricing-title').scrollIntoViewIfNeeded();
      await dock.waitFor({state:'visible'});
      const buttons=await Promise.all([request.boundingBox(),call.boundingBox()]);
      assert.ok(buttons.every(box=>box && box.height>=44 && box.x>=0 && box.x+box.width<=width));
      await request.click();
      await page.waitForURL(target=>target.pathname==='/request-a-quote/'&&target.searchParams.get('service')===service);
      await page.locator('#quote-service').waitFor();
      assert.equal(await page.locator('#quote-service').inputValue(),service);
      assert.equal(await page.locator('#quote-size').inputValue(),'sedan');
    }
  }
  // Revoke through footer controls without losing form inputs or reloading.
  await page.goto(base+'/request-a-quote/');
  await page.locator('#quote-name').fill('UNSENT LOCAL DRAFT');
  await page.locator('.rt-privacy-open').click();
  assert.equal(await page.locator('#rt-privacy-title').evaluate(e=>e===document.activeElement),true);
  await page.locator('[data-choice="deny"]').click();
  assert.equal(await page.locator('#quote-name').inputValue(),'UNSENT LOCAL DRAFT');
  assert.equal(await page.locator('.rt-privacy-open').evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.evaluate(()=>rtLeadTracking.canMeasure()),false);
  await page.reload();assert.equal(await page.locator('#rt-privacy-choices').isHidden(),true);
  await page.locator('.rt-privacy-open').click();await page.keyboard.press('Escape');assert.equal(await page.locator('#rt-privacy-choices').isHidden(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  assert.deepEqual(errors,[]);await context.close();
  // Accept on landing; then service -> form retains attribution.
  const c=await browser.newContext({viewport:{width,height:900}}),p=await c.newPage();await p.route('https://**/*',r=>r.abort());
  await p.goto(base+'/?gclid=TEST_ACCEPT_ONLY');
  await p.goto(base+'/essential-detail/');await p.goto(base+'/request-a-quote/');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('rt.attribution.v1')).gclid),'TEST_ACCEPT_ONLY');
  await c.close();
  console.log(width+'px consent UI passed: late grant, early grant, no pre-consent storage, revoke/draft retention, persisted decline, Escape/focus, no overflow');
 }
 // Separately opted-in Clarity: no external traffic; intercept the exact vendor URL.
 const ux=await browser.newContext({viewport:{width:390,height:844}}),up=await ux.newPage();
 let clarityLoads=0;
 await up.route('https://**/*',r=>r.abort());
 await up.route('https://www.clarity.ms/tag/100ssr5lueg',async r=>{
   clarityLoads++;
   await r.fulfill({contentType:'application/javascript',body:'window.clarityTestCalls=Array.from(window.clarity.q||[],a=>Array.from(a));window.clarity=(...a)=>window.clarityTestCalls.push(a);'});
 });
 await up.goto('http://127.0.0.1:8000/');
 await up.locator('.rt-privacy-open').click();
 assert.equal(clarityLoads,0);
 await up.locator('[data-choice="clarity-allow"]').click();
 await up.waitForFunction(()=>Array.isArray(window.clarityTestCalls));
 assert.equal(clarityLoads,1);
 assert.deepEqual(await up.evaluate(()=>window.clarityTestCalls[0]),['consentv2',{analytics_Storage:'granted',ad_Storage:'denied'}]);
 await up.locator('.rt-privacy-open').click();
 await up.locator('[data-choice="clarity-deny"]').click();
 assert.deepEqual(await up.evaluate(()=>window.clarityTestCalls.slice(-3)),[['stop'],['consentv2',{analytics_Storage:'denied',ad_Storage:'denied'}],['stop']]);
 await up.locator('.rt-privacy-open').click();
 await up.locator('[data-choice="clarity-allow"]').click();
 assert.equal(clarityLoads,1);
 // Real service pages must each accept the stored permission without
 // sensitive-input false positives; wait for the intercepted vendor to execute.
 for(const [route,expected] of [['/essential-detail/',2],['/interior-detailing/',3]]){
   await up.goto('http://127.0.0.1:8000'+route);
   await up.waitForFunction(()=>Array.isArray(window.clarityTestCalls));
   assert.equal(clarityLoads,expected,route+' eligible Clarity load');
   assert.deepEqual(await up.evaluate(()=>window.clarityTestCalls[0]),['consentv2',{analytics_Storage:'granted',ad_Storage:'denied'}]);
 }
 await up.goto('http://127.0.0.1:8000/?gclid=SYNTHETIC');
 await up.locator('.rt-privacy-open').waitFor();
 assert.equal(await up.evaluate(()=>typeof window.clarity),'undefined');
 assert.equal(clarityLoads,3);
 await up.goto('http://127.0.0.1:8000/request-a-quote/');
 await up.locator('.rt-privacy-open').waitFor();
 assert.equal(await up.evaluate(()=>typeof window.clarity),'undefined');
 assert.equal(clarityLoads,3);
 await up.locator('#quote-name').fill('UNSENT LOCAL DRAFT');
 await up.locator('.rt-privacy-open').click();
 await up.locator('[data-choice="clarity-deny"]').click();
 assert.equal(await up.locator('#quote-name').inputValue(),'UNSENT LOCAL DRAFT');
 await up.goto('http://127.0.0.1:8000/essential-detail/');
 await up.locator('.rt-privacy-open').waitFor();
 assert.equal(await up.evaluate(()=>typeof window.clarity),'undefined');
 assert.equal(clarityLoads,3);
 await ux.close();console.log('Clarity explicit opt-in, mock vendor, revoke, booking exclusion and draft retention passed');
 const c=await browser.newContext();await c.addInitScript(()=>Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>true}));
 const p=await c.newPage();await p.route('https://**/*',r=>r.abort());await p.goto('http://127.0.0.1:8000/?gclid=TEST_GPC');
 await p.locator('.rt-privacy-open').click();assert.equal(await p.locator('[data-choice="allow"]').isDisabled(),true);assert.equal(await p.evaluate(()=>rtLeadTracking.canMeasure()),false);assert.equal(await p.evaluate(()=>localStorage.getItem('rt.attribution.v1')),null);await c.close();console.log('GPC UI passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
