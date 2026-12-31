const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8000', services=[['essential','/essential-detail/',239],['interior-only','/interior-detailing/',179]];
const variants=[['',0],['sedan',0],['mid-suv',25],['large-suv',50],['compact-suv',null],['truck',null],['rv','2x']];
const params='gclid=TEST_ONLY&gbraid=TEST_GB&wbraid=TEST_WB&utm_source=google&utm_medium=cpc&utm_campaign=test&utm_content=test-ad&utm_term=detailing&utm_id=test-id&area=poway&extra=deep-clean';
const expectedParams=new URLSearchParams(params);
// Verify every sitemap page keeps links to the moved gallery and legacy heading target.
{
 const fs=require('node:fs'),path=require('node:path');
 const sitemap=fs.readFileSync('sitemap.xml','utf8');
 const routes=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname);
 const homepage=fs.readFileSync('index.html','utf8');
 assert.equal((homepage.match(/\bid="gallery"/g)||[]).length,1);
 assert.equal((homepage.match(/\bid="gallery-title"/g)||[]).length,1);
 assert.equal((homepage.match(/\bid="rt-pgh-compare-title"/g)||[]).length,1);
 let anchors=0;
 for(const route of routes){
  const file=route==='/'?'index.html':path.join(route.replace(/^\//,''),'index.html');
  const html=fs.readFileSync(file,'utf8');
  anchors+=(html.match(/href="\/(?:index\.html)?#(?:gallery|gallery-title|rt-pgh-compare-title)"/g)||[]).length;
 }
 assert.ok(anchors>0);console.log(routes.length+' sitemap pages checked; '+anchors+' legacy gallery fragment references remain valid');
}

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
 assert.deepEqual(await homeSelect.locator('option').evaluateAll(o=>o.map(x=>x.value)),['','sedan','mid-suv','large-suv']);
 const fullCard=page.locator('#full-detail-panel .rt-package-featured');
 const interiorCard=page.locator('#full-detail-panel .rt-package-interior');
 const fullBox=await fullCard.boundingBox(),interiorBox=await interiorCard.boundingBox();
 assert.ok(fullBox.y<interiorBox.y,'Full Detail must precede Interior on mobile');
 assert.equal(await page.locator('#full-detail-panel').evaluate(e=>e.firstElementChild.classList.contains('rt-package-featured')),true);
 assert.ok(fullBox.x>=0&&fullBox.x+fullBox.width<=width);
 assert.ok(interiorBox.x>=0&&interiorBox.x+interiorBox.width<=width);
 assert.equal(await page.locator('#gallery').count(),1);
 assert.equal(await page.locator('#gallery [role="slider"]').count(),6);
 assert.equal(await page.locator('#gallery a[href="/results/"]').count(),1);
 const badge=page.locator('.rt-hero .rt-review-proof');
 assert.equal(await badge.innerText(),'100+ Google reviews');
 const badgeGeometry=await badge.evaluate(e=>{
  const logo=e.querySelector('svg'),label=e.querySelector('strong'),a=e.getBoundingClientRect(),g=logo.getBoundingClientRect(),b=label.getBoundingClientRect(),cs=getComputedStyle(e);
  return {logoTop:g.top,logoBottom:g.bottom,labelTop:b.top,labelBottom:b.bottom,badgeTop:a.top,badgeBottom:a.bottom,border:cs.borderTopWidth,background:cs.backgroundColor,logoInside:g.left>=a.left&&g.right<=a.right,labelInside:b.left>=a.left&&b.right<=a.right,pathColors:[...logo.querySelectorAll('path')].map(p=>p.getAttribute('fill'))};
 });
 assert.ok(badgeGeometry.logoBottom<=badgeGeometry.labelTop&&badgeGeometry.logoInside&&badgeGeometry.labelInside);
 assert.equal(badgeGeometry.border,'0px');assert.equal(badgeGeometry.background,'rgba(0, 0, 0, 0)');
 assert.deepEqual(badgeGeometry.pathColors,['#EA4335','#4285F4','#FBBC05','#34A853']);
 assert.equal(await page.locator('.rt-hero-description').count(),0);
 assert.equal(await page.locator('.rt-services-heading > p').count(),0);
 assert.equal(await page.locator('#full-detail-panel .rt-package-for').count(),0);
 assert.equal(await page.locator('.rt-areas .rt-area-intro').count(),0);
 assert.ok(await page.locator('#rt-vehicle-estimate').evaluate(e=>e.classList.contains('sr-only')&&e.getBoundingClientRect().width<=1));
 console.log(label,width+'px Google icon above text; unboxed, no overlap, ornamental text absent PASS');
 if(process.env.CI && label.startsWith('Chromium')){
  const fs=require('node:fs');fs.mkdirSync('test-artifacts/mobile-polish',{recursive:true});
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'test-artifacts/mobile-polish/home-fold-'+width+'.png',animations:'disabled'});
  await page.locator('#full-detail-panel').screenshot({path:'test-artifacts/mobile-polish/home-cards-'+width+'.png',animations:'disabled'});
 }
 assert.equal(await badge.getAttribute('href'),'https://maps.app.goo.gl/646HvqYnGiE1Yz1LA');
 assert.ok(await badge.evaluate(e=>{const b=e.getBoundingClientRect();return b.x>=0&&b.right<=innerWidth&&b.height>=44}));
 assert.equal(await page.locator('.rt-results-compact').count(),0);
 assert.equal(await page.locator('.rt-service-pricing-note').count(),0);
 assert.equal(await page.locator('#gallery .rt-pgh-compare-head p:not(.rt-section-kicker)').count(),0);
 assert.equal(await page.locator('#reviews .review-card').count(),6);
 console.log(label,width+'px Full top '+fullBox.y+'px, Interior top '+interiorBox.y+'px; three choices, badge, anchors and uncluttered sections PASS');
 for(const [size,adjust] of variants.filter(([s])=>['','sedan','mid-suv','large-suv'].includes(s))){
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
 assert.equal(await page.locator('[data-step="0"]').isVisible(),true);
 assert.equal(await page.locator('#rt-quote-form [required]').count(),3);
 assert.match(await page.locator('#quote-notes').inputValue(),/deep cleaning/);
 await page.getByText(/Requested area: Poway/).waitFor();await noClip();
 // Real guided flow: invalid ZIP blocks advancement; card selection and back preserve values.
 await page.locator('#rt-step-next').tap();assert.equal(await page.locator('[data-step="0"]').isVisible(),true);
 await page.locator('#quote-zip').fill('92131');await page.locator('#rt-step-next').tap();
 assert.equal(await page.locator('[data-step="1"]').isVisible(),true);
 if(process.env.CI&&label.startsWith('Chromium'))await page.screenshot({path:'test-artifacts/mobile-polish/quote-vehicles-'+width+'.png',animations:'disabled'});
 assert.equal(await page.locator('[data-size=large-suv]').getAttribute('aria-pressed'),'true');
 assert.deepEqual(await page.locator('#rt-vehicle-choices button').evaluateAll(b=>b.map(x=>x.dataset.size)),['sedan','mid-suv','large-suv']);
 await page.locator('[data-size=mid-suv]').tap();
 assert.equal(await page.locator('[data-step="2"]').isVisible(),true);
 assert.equal(await page.locator('[data-service=essential] .rt-choice-price').textContent(),'From $264');
 await page.waitForFunction(()=>[...document.querySelectorAll('#rt-service-choices img')].length===2&&[...document.querySelectorAll('#rt-service-choices img')].every(i=>i.complete&&i.naturalWidth>0));
 if(process.env.CI&&label.startsWith('Chromium'))await page.screenshot({path:'test-artifacts/mobile-polish/quote-services-'+width+'.png',animations:'disabled'});
 await page.locator('[data-service=essential]').tap();
 const preferredDate=await page.locator('#quote-date').getAttribute('min');
 await page.locator('#quote-date').fill(preferredDate);await page.locator('#quote-time').selectOption('Morning');
 await page.locator('#rt-step-next').tap();
 assert.equal(await page.locator('[data-step="4"]').isVisible(),true);
 assert.match(await page.locator('#rt-wizard-summary').textContent(),/Morning/);
 assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$264');
 assert.equal(await page.locator('#quote-name').count(),0);
 assert.equal(await page.locator('#quote-phone').count(),1);
 assert.ok((await page.locator('#rt-booking-submit').boundingBox()).height>=44);
 await noClip();
 if(process.env.CI&&label.startsWith('Chromium'))await page.screenshot({path:'test-artifacts/mobile-polish/guided-quote-'+width+'.png',animations:'disabled'});
 await page.locator('#rt-step-back').tap();assert.equal(await page.locator('[data-step="3"]').isVisible(),true);assert.equal(await page.locator('#quote-time').inputValue(),'Morning');
 await page.locator('#rt-step-back').tap();assert.equal(await page.locator('[data-service=essential]').getAttribute('aria-pressed'),'true');
  for(const [service,route,basePrice] of services){
  await page.goto(base+route+'?'+params);
  const sel=page.locator('#rt-service-size'),links=page.locator('a[href^="/request-a-quote/"]');await sel.waitFor();
  assert.equal(await sel.inputValue(),'');
  assert.equal(await page.locator('.rt-service-hero-copy .rt-service-fine').count(),0);
  assert.equal(await page.locator('#results p.rt-service-intro').filter({hasText:'Drag the divider'}).count(),0);
  assert.equal(await page.locator('#portfolio p.rt-service-intro').count(),0);
  assert.equal(await page.locator('#reviews div.rt-service-review-grid blockquote').count(),4);
  assert.equal(await page.locator('#rt-service-price').textContent(),'From $'+basePrice);
  assert.equal(await page.locator('.rt-service-hero-copy .rt-service-lead').count(),0);
  assert.equal(await page.locator('#included .rt-service-intro').count(),0);
  assert.equal(await page.locator('#pricing > .container > .rt-service-intro').count(),0);
  assert.ok(await page.locator('#rt-service-price-note').evaluate(e=>e.classList.contains('sr-only')&&e.getBoundingClientRect().width<=1));
  if(process.env.CI && label.startsWith('Chromium')){
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'test-artifacts/mobile-polish/'+service+'-fold-'+width+'.png',animations:'disabled'});
    await page.locator('.rt-service-price-panel').screenshot({path:'test-artifacts/mobile-polish/'+service+'-price-'+width+'.png',animations:'disabled'});
  }
  for(const [size,adjust] of variants){
   await sel.selectOption(size);
   for(const link of await links.all())await urlLink(link,service,size);
   assert.equal(await page.locator('#rt-service-price').textContent(),adjust===null?'Quote required':'From $'+(adjust==='2x'?basePrice*2:basePrice+adjust));
   assert.equal(await page.locator('#rt-service-price-note').evaluate(e=>e.classList.contains('sr-only')),adjust!==null);
  }
  await sel.selectOption('large-suv');await noClip();
  await page.locator('.rt-service-price-panel a[href^="/request-a-quote/"]').tap();
  await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('service')===service);
  assert.equal(await page.locator('#quote-size').inputValue(),'large-suv');
  assert.equal(await page.locator('#rt-estimate-amount').textContent(),'$'+(basePrice+50));
  assert.equal(await page.locator('[data-step="0"]').isVisible(),true);await noClip();
  // Untouched service CTA passes no inferred vehicle.
  await page.goto(base+route);
  assert.equal(await page.locator('#rt-service-size').inputValue(),'');
  await page.locator('.rt-service-hero-copy a[data-service-book]').tap();
  await page.waitForURL(u=>u.pathname==='/request-a-quote/');
  assert.equal(new URL(page.url()).searchParams.get('size'),null);
  assert.equal(await page.locator('#quote-size').inputValue(),'');
  assert.match(await page.locator('#rt-estimate-amount').textContent(),new RegExp('From .'+basePrice+' \\(standard sedan\\)'));
  assert.equal(await page.locator('[data-step="0"]').isVisible(),true);await noClip();
  // Explicit deep-linked compact SUV and pickup remain individual quotes.
  for(const s of ['compact-suv','truck']){
   await page.goto(base+route+'?size='+s);
   assert.equal(await page.locator('#rt-service-size').inputValue(),s);
   await page.locator('.rt-service-price-panel a[href^="/request-a-quote/"]').tap();
   await page.waitForURL(u=>u.pathname==='/request-a-quote/'&&u.searchParams.get('size')===s);
   assert.equal(await page.locator('#rt-estimate-amount').textContent(),'Individual quote required');
   assert.equal(await page.locator('[data-step="0"]').isVisible(),true);await noClip();
  }
 }
 assert.deepEqual(errors,[]);
 console.log(label,width+'px all sizes, parameters, quote routes, no clipping and guided quote PASS');
 }finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
 try{for(const [width,height] of [[320,720],[375,812],[390,844],[430,932]])await testBrowser(b,'Chromium touch emulation',width,height);}finally{await b.close()}
 let desktop=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});try{const p=await desktop.newPage({viewport:{width:1440,height:900}});await p.route('https://**/*',r=>r.abort());await p.goto(base+'/');await p.locator('#rt-vehicle-size').waitFor();assert.equal(await p.locator('#full-detail-panel').evaluate(e=>e.firstElementChild.classList.contains('rt-package-interior')),true);const a=await p.locator('#full-detail-panel .rt-package-interior').boundingBox(),b=await p.locator('#full-detail-panel .rt-package-featured').boundingBox();assert.ok(a.x<b.x);if(process.env.CI){await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'test-artifacts/mobile-polish/home-fold-1440.png',animations:'disabled'});await p.locator('#full-detail-panel').screenshot({path:'test-artifacts/mobile-polish/home-cards-1440.png',animations:'disabled'});}console.log('Desktop 1440px established Interior left, Full right PASS');}finally{await desktop.close()}
 let w;try{w=await webkit.launch({headless:true});}catch(e){console.log('WebKit not installed/available: '+e.message.split('\n')[0]);return;}
 try{await testBrowser(w,'WebKit touch emulation',390,844);}finally{await w.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
