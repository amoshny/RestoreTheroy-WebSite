// Candidate edge entry point only. ALL external requests intercepted; no real CRM/Ads/Turnstile.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8000',endpoint='https://restore-theory-quote-prod.arsenij-moshko.workers.dev/v1/quote';
const options=[
 {width:320,service:'essential',size:'sedan',price:239,consent:null},
 {width:375,service:'essential',size:'mid-suv',price:264,consent:true},
 {width:390,service:'essential',size:'large-suv',price:289,consent:false},
 {width:430,service:'interior-only',size:'sedan',price:179,consent:true},
 {width:390,service:'interior-only',size:'large-suv',price:229,consent:true,wrongId:true,verifyEditedSMS:true},
 ...[[320,568],[375,667],[390,844],[430,932]].flatMap(([width,height])=>['captcha','rejected','uncertain'].map(mode=>({width,height,mode,wrongId:mode==='uncertain',service:'essential',size:'sedan',price:239,consent:false})))
];
(async()=>{
 const b=await chromium.launch({headless:true});
 try{for(const cfg of options){
  const ctx=await b.newContext({viewport:{width:cfg.width,height:cfg.height||844},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:cfg.mode?'reduce':'no-preference'});
  const page=await ctx.newPage(),posts=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  // This test may prepare an SMS draft; never launch or send a real text.
  await page.addInitScript(()=>document.addEventListener('click',e=>{if(e.target.closest?.('a[href^="sms:"]'))e.preventDefault();},true));
  if(cfg.consent!==null)await page.addInitScript(v=>localStorage.setItem('rt.ads-consent.v1',JSON.stringify({granted:v,at:Date.now()})),cfg.consent);
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/integrations.js?*',r=>r.fulfill({contentType:'application/javascript',body:'window.restoreIntegrations={booking:{edge:{enabled:true,endpoint:'+JSON.stringify(endpoint)+',siteKey:"mock-public-sitekey"}}};'}));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?*',r=>r.fulfill({contentType:'application/javascript',body:'window.turnstile={render:(el,o)=>{if(o.action!=="quote_request"||o["response-field"]!==false)throw Error("widget contract");'+(cfg.mode==='captcha'?'':'o.callback("mock-widget-token");')+'window.mockWidgetReady=true;return "mock-widget";},reset:()=>{}};'}));
  await page.route(endpoint,r=>{
   const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   const p=r.request().postDataJSON();posts.push(p);
   return r.fulfill({status:cfg.mode==='rejected'?400:200,headers,contentType:'application/json',body:JSON.stringify(cfg.mode==='rejected'?{ok:false}:{ok:true,requestId:cfg.wrongId?'wrong':p.requestId})});
  });
  try{
   await page.goto(base+'/request-a-quote/?gclid=MOCK_ONLY_1&gbraid=MOCK_ONLY_2&wbraid=MOCK_ONLY_3&utm_source=google&utm_content=mock&utm_term=test&utm_id=mockid');
   await page.locator('#quote-zip').fill('92131');await page.locator('#rt-step-next').tap();
   await page.locator('[data-size='+cfg.size+']').tap();await page.locator('[data-service='+cfg.service+']').tap();
   await page.locator('[data-skip-date]').tap();await page.locator('#quote-phone').fill('2025550199');
   await page.waitForFunction(()=>window.mockWidgetReady===true);
   assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$'+cfg.price);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),cfg.width);
   await page.locator('#rt-booking-submit').tap();
   await page.waitForFunction(()=>/Request received|may already have arrived|complete the quick security check|service did not accept/.test(document.getElementById('rt-quote-status').textContent));
   // Evaluate without scrolling locators; a customer must see actionable feedback automatically.
   const feedback=await page.evaluate(()=>{const e=document.getElementById('rt-quote-status'),r=e.getBoundingClientRect();const v=window.visualViewport;return {top:r.top,bottom:r.bottom,viewportTop:v?.offsetTop||0,viewportHeight:v?.height||innerHeight,focused:document.activeElement===e,text:e.textContent};});
   assert.ok(feedback.top>=feedback.viewportTop && feedback.bottom<=feedback.viewportTop+feedback.viewportHeight,`Feedback offscreen at ${cfg.width}: ${JSON.stringify(feedback)}`);
   assert.equal(feedback.focused,true);
   if(cfg.mode==='captcha'||cfg.mode==='rejected'){
    assert.equal(posts.length,cfg.mode==='captcha'?0:1);
    assert.match(feedback.text,cfg.mode==='captcha'?/complete the quick security check/:/service did not accept/);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('rt.delivery-uncertain.v1')),null);
    assert.equal(await page.evaluate(()=>window.dataLayer?.filter(x=>x.event==='booking_request_submitted').length||0),0);
    assert.deepEqual(errors,[]);console.log('Visible actionable',cfg.mode,cfg.width,'PASS');continue;
   }
   assert.equal(posts.length,1);const p=posts[0];
   assert.equal(p.service,cfg.service);assert.equal(p.size,cfg.size);assert.equal(p.testLead,false);assert.equal(p.version,1);
   assert.equal(p.turnstileToken,'mock-widget-token');assert.equal(p.measurementAllowed,cfg.consent===true);
   if(cfg.consent===true){assert.equal(p.attribution_gclid,'MOCK_ONLY_1');assert.equal(p.attribution_gbraid,'MOCK_ONLY_2');assert.equal(p.attribution_wbraid,'MOCK_ONLY_3');assert.equal(p.attribution_utm_content,'mock');}
   else assert.ok(Object.keys(p).every(k=>!k.startsWith('attribution_')));
   const events=await page.evaluate(()=>window.dataLayer?.filter(x=>x.event==='booking_request_submitted')||[]);
   if(cfg.wrongId){
    assert.equal(events.length,0);const originalId=p.requestId;
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('rt.delivery-uncertain.v1')),originalId);
    if(!cfg.verifyEditedSMS){assert.deepEqual(errors,[]);console.log('Visible actionable uncertain',cfg.width,'PASS');continue;}
    await page.locator('#rt-step-back').tap();
    const date=await page.locator('#quote-date').getAttribute('min');
    await page.locator('#quote-date').fill(date);await page.locator('#quote-time').selectOption('Afternoon');
    await page.locator('#rt-step-next').tap();
    await page.locator('#rt-booking-submit').tap();assert.equal(posts.length,1);
    await page.locator('button[value="sms"]').tap();
    await page.waitForFunction(()=>!document.getElementById('rt-text-desktop-fallback').hidden);
    const draft=await page.locator('#rt-text-summary').textContent();
    const href=decodeURIComponent(await page.locator('#rt-quote-draft').getAttribute('href'));
    assert.match(draft,/delivery wasn’t confirmed/);
    assert.ok(draft.includes('Reference: '+originalId));
    assert.ok(draft.includes('Preferred appointment: '+date+' · Afternoon'));
    assert.ok(href.includes('Reference: '+originalId)&&href.includes(date+' · Afternoon'));
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('rt.lead.v1')).requestId),originalId);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('rt.delivery-uncertain.v1')),originalId);
    assert.equal(posts.length,1);
    assert.deepEqual(await page.evaluate(()=>({attempts:window.dataLayer.filter(x=>x.event==='booking_submission_attempt').length,accepted:window.dataLayer.filter(x=>x.event==='booking_request_submitted').length})),{attempts:1,accepted:0});
    console.log('Ambiguous A → edit date → SMS draft retains A and updated details; no second POST or accepted event PASS');
   }
   else assert.equal(events.length,cfg.consent===true?1:0);
   assert.deepEqual(errors,[]);console.log('Mock edge UI',cfg.width,cfg.service,cfg.size,cfg.wrongId?'uncertain ACK guarded':'exact ACK accepted','PASS');
  }finally{await ctx.close();}
 }}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
