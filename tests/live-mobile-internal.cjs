// Owner-authorized Dec31 diagnostic. Isolated branch, single run on PR open.
// Never merge this harness: no live customer data, no paid traffic, testLead=true.
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const event=process.env.GITHUB_EVENT_PATH?JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')):{};
const allowed=process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='amoshny/RestoreTheroy-WebSite'&&
 process.env.GITHUB_HEAD_REF==='dot/mobile-funnel-isolated-live-qa-dec31'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&
 process.env.GITHUB_EVENT_NAME==='pull_request'&&event.action==='opened';
if(!allowed){console.log('LIVE_QA_SKIPPED outside one approved diagnostic run');process.exit(0);}
const base='https://restoretheory.net';
const cases=[
 {width:320,height:720,service:'essential',size:'sedan',expected:239},
 {width:375,height:812,service:'interior-only',size:'mid-suv',expected:204},
 {width:390,height:844,service:'essential',size:'large-suv',expected:289},
 {width:430,height:932,service:'interior-only',size:'sedan',expected:179},
 {width:390,height:844,service:'essential',size:'mid-suv',expected:264}
];
async function run(b,c,i){
 const context=await b.newContext({viewport:{width:c.width,height:c.height},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await context.addInitScript(()=>Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>true,configurable:true}));
 let requestId=null,posts=0,routeError=null,responseStatus=null,accepted=false,started=0;
 const p=await context.newPage();
 try{
  await p.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===base){if(req.method()==='GET'||req.method()==='HEAD')return route.continue();return route.abort();}
   if(u.hostname!=='formsubmit.co'||!u.pathname.startsWith('/ajax/'))return route.abort();
   if(req.method()==='OPTIONS')return route.continue();
   if(req.method()!=='POST')return route.abort();
   posts++;
   try{
    assert.equal(posts,1,'duplicate POST blocked');
    const body=req.postDataJSON();assert.ok(body&&body.rt_envelope?.startsWith('RTP1:'));
    const original=JSON.parse(Buffer.from(body.rt_envelope.slice(5),'base64').toString('utf8'));
    assert.equal(original.measurementAllowed,false);
    assert.equal(original.customerName,'Not provided');
    assert.equal(original.phone,'85855501'+String(i+1).padStart(2,'0'));
    assert.equal(original.service,c.service);assert.equal(original.size,c.size);
    assert.equal(original.zip,'92131');
    assert.ok(!Object.keys(original).some(k=>k.startsWith('attribution_')));
    assert.ok(!Object.keys(body).some(k=>k.startsWith('attribution_')));
    assert.match(original.requestId,/^[0-9a-f-]{36}$/);
    assert.equal(body.requestId,original.requestId);
    requestId=original.requestId;
    const marker='RT_INTERNAL_TEST_20261231_MOBILE_QA_'+(i+1);
    const testPayload={...original,notes:marker,testLead:true,measurementAllowed:false};
    const modified={...body,notes:marker,testLead:true,rt_envelope:'RTP1:'+Buffer.from(JSON.stringify(testPayload)).toString('base64')};
    console.log('LIVE_INTERNAL_TEST',JSON.stringify({case:i+1,width:c.width,service:c.service,size:c.size,requestId,testLead:true,measurementAllowed:false}));
    return await route.continue({postData:JSON.stringify(modified)});
   }catch(e){routeError=e.message;return route.abort();}
  });
  p.on('response',r=>{if(new URL(r.url()).hostname==='formsubmit.co'&&r.request().method()==='POST')responseStatus=r.status();});
  await p.goto(base+(c.service==='essential'?'/essential-detail/':'/interior-detailing/'),{waitUntil:'domcontentloaded'});
  await p.locator('#rt-service-size').selectOption(c.size);
  await p.locator('.rt-service-hero-copy a[data-service-book]').tap();
  await p.waitForURL(u=>u.origin===base&&u.pathname==='/request-a-quote/');
  assert.equal(await p.locator('#quote-size').inputValue(),c.size);
  assert.equal(await p.locator('#quote-service').inputValue(),c.service);
  assert.equal(await p.locator('#quote-name').count(),0);
  assert.equal(await p.evaluate(()=>rtLeadTracking.canMeasure()),false);
  await p.locator('#quote-zip').fill('92131');await p.locator('#rt-step-next').tap();
  await p.locator('[data-size="'+c.size+'"]').tap();
  assert.equal(await p.locator('[data-service="'+c.service+'"] .rt-choice-price').textContent(),'From $'+c.expected);
  await p.locator('[data-service="'+c.service+'"]').tap();
  await p.locator('[data-skip-date]').tap();assert.equal(await p.locator('#rt-estimate-amount').textContent(),'$'+c.expected);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),c.width);
  await p.locator('#quote-phone').fill('85855501'+String(i+1).padStart(2,'0'));
  started=Date.now();await p.locator('#rt-booking-submit').tap();
  try{await p.getByText('Request received!',{exact:false}).waitFor({timeout:95000});accepted=true;}catch{}
  console.log('LIVE_QA_RESULT',JSON.stringify({case:i+1,width:c.width,service:c.service,size:c.size,expectedPrice:c.expected,requestId,posts,responseStatus,accepted,elapsedMs:Date.now()-started,routeError}));
  if(!accepted||posts!==1||routeError!==null){console.log('STOP after uncertain or rejected first delivery; do not retry');return false;}
  assert.equal(await p.locator('#rt-booking-submit').isDisabled(),true);
  assert.equal(await p.evaluate(()=>rtLeadTracking.canMeasure()),false);
  return true;
 }catch(e){console.log('LIVE_QA_STOP',JSON.stringify({case:i+1,width:c.width,posts,requestId,responseStatus,error:String(e.message).slice(0,300)}));return false;}
 finally{await context.close();}
}
(async()=>{const b=await chromium.launch({headless:true});let passed=0;try{for(let i=0;i<cases.length;i++){if(!await run(b,cases[i],i))break;passed++;}console.log('LIVE_QA_SUMMARY',JSON.stringify({planned:cases.length,acknowledged:passed,note:'CRM and notification readback required independently; all submissions marked Test TRUE'}));if(passed!==cases.length)process.exitCode=1;}finally{await b.close();}})().catch(e=>{console.error('LIVE_QA_ERROR',e.message);process.exitCode=1;});
