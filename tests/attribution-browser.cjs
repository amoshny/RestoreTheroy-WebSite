// Run with NODE_PATH pointing to the installed Playwright package directory; local server required.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});try{
for(const width of [390,1440]){
const ctx=await b.newContext({viewport:{width,height:880}}),p=await ctx.newPage(),errors=[],payloads=[];p.on('pageerror',e=>errors.push(e.message));
await p.route('https://**/*',r=>{if(r.request().url().includes('formsubmit.co/ajax/')){payloads.push(r.request().postDataJSON());return r.fulfill({json:payloads.length===1?{success:false}:{success:true}})}return r.abort()});
const base='http://127.0.0.1:8000';await p.goto(base+'/?gclid=TEST_ONLY_NOT_A_REAL_CLICK&utm_source=google&utm_medium=cpc');
assert.equal(await p.evaluate(()=>rtLeadTracking.canMeasure()),true);
await p.goto(base+'/essential-detail/');await p.goto(base+'/request-a-quote/?service=essential');
const fill=async()=>{await p.locator('#rt-optional-details').evaluate(d=>d.open=true);await p.locator('#quote-size').selectOption('mid-suv');await p.locator('#quote-condition').selectOption('3');await p.locator('#quote-zip').fill('92131');await p.locator('#quote-name').fill('LOCAL TEST ONLY');await p.locator('#quote-phone').fill('8585550101')};await fill();
await p.evaluate(()=>document.addEventListener('click',e=>{if(e.target.closest('a[href^="sms:"]'))e.preventDefault()},true));
await p.locator('button[value="sms"]').click();const sms=decodeURIComponent(await p.locator('#rt-quote-draft').getAttribute('href'));assert.match(sms,/Reference: [a-f0-9-]{36}/);assert.ok(!sms.includes('TEST_ONLY_NOT_A_REAL_CLICK'));assert.equal(payloads.length,0);await p.waitForTimeout(1500);
await p.locator('#rt-booking-submit').click();await p.getByText('Delivery could not be confirmed.',{exact:false}).waitFor();assert.equal(await p.evaluate(()=>dataLayer.filter(x=>x.event==='booking_request_submitted').length),0);
const firstId=payloads[0].requestId;assert.ok(sms.includes(firstId));assert.equal(payloads[0].attribution_gclid,'TEST_ONLY_NOT_A_REAL_CLICK');const envelope=JSON.parse(Buffer.from(payloads[0].rt_envelope.slice(5),'base64').toString('utf8'));assert.equal(envelope.requestId,firstId);assert.equal(envelope.customerName,'LOCAL TEST ONLY');assert.equal(envelope.measurementAllowed,true);
await p.reload();await fill();await p.locator('#rt-booking-submit').click();await p.locator('#rt-quote-form').evaluate(f=>{f.requestSubmit();f.requestSubmit()});await p.getByText('Request received!',{exact:false}).waitFor();assert.equal(payloads.length,2);assert.equal(payloads[1].requestId,firstId);
let events=await p.evaluate(()=>dataLayer.filter(x=>x.event==='booking_request_submitted'));assert.equal(events.length,1);assert.equal(events[0].lead_id,firstId);assert.ok(!JSON.stringify(events).includes('8585550101'));
await p.reload();await fill();await p.locator('#rt-booking-submit').click();await p.getByText('This request has already been received.',{exact:false}).waitFor();assert.equal(payloads.length,2);
assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);assert.deepEqual(errors,[]);
// Denied consent still allows normal email delivery, without attribution or measurement event.
await p.evaluate(()=>rtLeadTracking.setConsent(false));await p.reload();await fill();await p.locator('#quote-name').fill('SECOND LOCAL TEST');await p.locator('#rt-booking-submit').click();await p.getByText('Request received!',{exact:false}).waitFor();assert.ok(!Object.keys(payloads[2]).some(k=>k.startsWith('attribution_')));const deniedEnvelope=JSON.parse(Buffer.from(payloads[2].rt_envelope.slice(5),'base64').toString('utf8'));assert.equal(deniedEnvelope.measurementAllowed,false);assert.ok(!Object.keys(deniedEnvelope).some(k=>k.startsWith('attribution_')));assert.equal(await p.evaluate(()=>dataLayer.filter(x=>x.event==='booking_request_submitted').length),0);
// A minimal form needs only service, ZIP, name and phone. No actual email or Ads traffic.
await p.reload();await p.locator('#quote-zip').fill('92129');await p.locator('#quote-name').fill('MINIMAL LOCAL TEST');await p.locator('#quote-phone').fill('8585550101');
assert.equal(await p.locator('#rt-optional-details').evaluate(d=>d.open),false);
assert.equal(await p.locator('#rt-quote-form [required]').count(),4);
assert.match(await p.locator('#rt-estimate-amount').textContent(),/From \$239/);
await p.locator('#rt-booking-submit').click();await p.getByText('Request received!',{exact:false}).waitFor();
assert.equal(payloads[3].size,'Not specified');
const minimum=JSON.parse(Buffer.from(payloads[3].rt_envelope.slice(5),'base64').toString('utf8'));assert.equal(minimum.size,'');assert.equal(minimum.condition,'');
// A slow provider acknowledgement must never show success prematurely or enable a second request.
await p.evaluate(()=>rtLeadTracking.setConsent(true)); await p.reload();
await p.locator('#quote-zip').fill('92131');await p.locator('#quote-name').fill('SLOW DELIVERY LOCAL TEST');await p.locator('#quote-phone').fill('8585550101');
let releaseSlow;const slowGate=new Promise(resolve=>{releaseSlow=resolve});
let countBeforeSlow=payloads.length;
await p.route('https://formsubmit.co/ajax/**',async r=>{payloads.push(r.request().postDataJSON());await slowGate;return r.fulfill({json:{success:true}})});
try {
 await p.locator('#rt-booking-submit').click();
 await p.getByText('Still sending.',{exact:false}).waitFor({timeout:12000});
 assert.equal(await p.locator('#rt-booking-submit').isDisabled(),true);
 assert.equal(await p.locator('button[value="sms"]').isDisabled(),true);
 assert.equal(await p.locator('#rt-quote-status a').getAttribute('href'),'tel:+18588882707');
 assert.ok((await p.locator('#rt-quote-status').textContent()).includes(payloads[countBeforeSlow].requestId));
 assert.equal(await p.evaluate(()=>dataLayer.filter(x=>x.event==='booking_request_submitted').length),0);
 await p.locator('#rt-quote-form').evaluate(f=>f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 assert.equal(payloads.length,countBeforeSlow+1);
} finally {releaseSlow();}
await p.getByText('Request received!',{exact:false}).waitFor();
assert.equal(await p.locator('#rt-quote-status a').count(),0);
assert.equal(await p.evaluate(()=>dataLayer.filter(x=>x.event==='booking_request_submitted').length),1);
await p.unroute('https://formsubmit.co/ajax/**');
await p.evaluate(()=>rtLeadTracking.setConsent(false));
// An explicit FormSubmit rejection in a 4xx JSON response is retryable.
await p.reload();await p.locator('#quote-zip').fill('92129');await p.locator('#quote-name').fill('HTTP REJECTION LOCAL TEST');await p.locator('#quote-phone').fill('8585550101');
await p.route('https://formsubmit.co/ajax/**',r=>{payloads.push(r.request().postDataJSON());return r.fulfill({status:422,json:{success:false,message:'Invalid request'}})});
await p.locator('#rt-booking-submit').click();await p.getByText('The service did not accept the request.',{exact:false}).waitFor();
assert.equal(await p.evaluate(()=>sessionStorage.getItem('rt.delivery-uncertain.v1')),null);
await p.unroute('https://formsubmit.co/ajax/**');
await p.reload();await p.locator('#quote-zip').fill('92129');await p.locator('#quote-name').fill('UNCERTAIN LOCAL TEST');await p.locator('#quote-phone').fill('8585550101');
await p.route('https://formsubmit.co/ajax/**',r=>{payloads.push(r.request().postDataJSON());return r.abort()});
await p.locator('#rt-booking-submit').click();await p.getByText('Your request may already have arrived.',{exact:false}).waitFor();const attempts=payloads.length;
await p.locator('#rt-booking-submit').click();await p.getByText('Your request may already have arrived.',{exact:false}).waitFor();assert.equal(payloads.length,attempts);
await p.locator('#quote-name').fill('CHANGED AFTER UNCERTAIN');await p.locator('#rt-booking-submit').click();await p.getByText('Your request may already have arrived.',{exact:false}).waitFor();assert.equal(payloads.length,attempts);
await p.reload();await p.getByText('Your request may already have arrived.',{exact:false}).waitFor();assert.equal(payloads.length,attempts);
assert.deepEqual(errors,[]);
console.log(width+'px passed: short form, optional details, consent, SMS, rejection retry, uncertain-delivery protection and accepted-only event');await ctx.close();
}}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
