// Local-only browser QA for all nineteen service areas. No live submissions, Ads, or outside requests.
const {chromium} = require('playwright'), assert = require('node:assert/strict');
const areas = require('../service-areas.json');
const fs = require('node:fs'), path = require('node:path');
let cardBytes = 0;
for (const area of areas) {
  const card = area.card_image;
  assert.ok(area.hero_image && card.src !== area.hero_image.src, area.slug + ' requires a separate lightweight card');
  assert.ok(card.width <= 480 && card.height <= 600, area.slug + ' card dimensions exceed budget');
  const bytes = fs.statSync(path.join(__dirname, '..', card.src.slice(1))).size;
  assert.ok(bytes < 100000, area.slug + ' card exceeds 100 KB');
  cardBytes += bytes;
}
assert.ok(cardBytes <= 900000, 'Area grid exceeds 900 KB combined image budget');
const expanded = areas.filter(a => a.card_image);
assert.equal(new Set(areas.map(a => (a.hero_image || a.card_image).src)).size, areas.length,
  'Every area needs a distinct hero image');
assert.equal(new Set(areas.map(a => a.interior_image?.src)).size, areas.length,
  'Each area needs a distinct interior portfolio image');
assert.equal(new Set(areas.flatMap(a => [a.hero_image.src, a.interior_image.src])).size, 2 * areas.length,
  'Hero and interior assets must also be distinct across all areas');
const accurateAlt = {
  clairemont: 'Dark Toyota RAV4 after exterior detailing',
  'carmel-valley': 'White SUV rear three-quarter view after exterior detailing',
  'mission-valley': 'White BMW SUV during a foam exterior wash',
  escondido: 'Gray Infiniti sedan after exterior detailing',
};
for (const [slug, alt] of Object.entries(accurateAlt)) assert.equal(areas.find(a=>a.slug===slug).hero_image.alt,alt);
const version = 'site-20261224-qa2';
function htmlFiles(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
    const file=path.join(dir,entry.name);
    return entry.isDirectory()?htmlFiles(file):entry.name==='index.html'?[file]:[];
  });
}
const publicHtml=htmlFiles(path.join(__dirname,'..'));
assert.equal(publicHtml.length,55);
for (const file of publicHtml) {
  const html=fs.readFileSync(file,'utf8');
  const relative=path.relative(path.join(__dirname,'..'),file).split(path.sep).join('/');
  const originalLanding=['index.html','essential-detail/index.html','interior-detailing/index.html'].includes(relative);
  const stylesheetVersion=originalLanding?version:'editorial-sitewide-20261229';
  assert.match(html,new RegExp('pgh-redesign\\.css\\?v='+stylesheetVersion+'"'),file);
  for(const match of html.matchAll(/pgh-redesign\.js(?:\?[^"']*)?["']/g)) {
    assert.equal(match[0].slice(0,-1),'pgh-redesign.js?v='+version,file);
  }
}
const base = 'http://127.0.0.1:8000';
async function checkMouseSlider(page) {
  const slider=page.locator('main .rt-pgh-split[role="slider"]').first();
  await slider.scrollIntoViewIfNeeded();
  const box=await slider.boundingBox();
  const x=f=>box.x+box.width*f, y=box.y+box.height*.5;
  await page.mouse.move(x(.25),y);
  await page.mouse.down();
  await page.mouse.move(x(.8),y,{steps:12});
  await page.mouse.up();
  const dragged=Number(await slider.getAttribute('aria-valuenow'));
  assert.ok(dragged>=77&&dragged<=83,'Mouse drag should move to 80%, actual '+dragged);
  await slider.focus();
  await slider.press('Home');
  assert.equal(await slider.getAttribute('aria-valuenow'),'0');
  await slider.press('ArrowRight');
  assert.equal(await slider.getAttribute('aria-valuenow'),'5');
  await slider.press('End');
  assert.equal(await slider.getAttribute('aria-valuenow'),'100');
  await slider.press('ArrowLeft');
  assert.equal(await slider.getAttribute('aria-valuenow'),'95');
  await slider.press('Home');
}
async function checkTouchSlider(browser) {
  const ctx=await browser.newContext({viewport:{width:390,height:900},hasTouch:true,isMobile:true});
  try {
    const page=await ctx.newPage();
    await page.route('https://**/*',route=>route.abort());
    assert.equal((await page.goto(base+'/')).status(),200);
    const slider=page.locator('main .rt-pgh-split[role="slider"]').first();
    await slider.scrollIntoViewIfNeeded();
    const cdp=await ctx.newCDPSession(page);
    const point=(b,fx,fy)=>({x:Math.round(b.x+b.width*fx),y:Math.round(b.y+b.height*fy)});
    async function gesture(from,to) {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
      for(let i=1;i<=8;i++) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(to.x-from.x)*i/8,y:from.y+(to.y-from.y)*i/8}]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    let box=await slider.boundingBox();
    await gesture(point(box,.25,.7),point(box,.4,.2));
    assert.equal(await slider.getAttribute('aria-valuenow'),'50','Vertical-dominant touch swipe must not change slider');
    await slider.scrollIntoViewIfNeeded();
    box=await slider.boundingBox();
    await gesture(point(box,.25,.5),point(box,.8,.5));
    const value=Number(await slider.getAttribute('aria-valuenow'));
    assert.ok(value>=77&&value<=83,'Horizontal touch drag should reach 80%, actual '+value);
  } finally {await ctx.close();}
}

async function checkMobileNav(page, width) {
  if (width > 768) return;
  const summary=page.locator('.rt-mobile-menu > summary');
  await summary.click();
  const nav=page.locator('.rt-mobile-menu[open] > nav');
  const box=await nav.boundingBox();
  assert.ok(box && box.x>=-1 && box.x+box.width<=width+1,'Mobile menu outside viewport at '+width);
  assert.equal(await nav.evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length),1);
  await summary.click();
}
(async()=>{
 const b = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
 try {
  for (const width of [320,390,768,1440]) {
   const ctx=await b.newContext({viewport:{width,height:900}});
   const p=await ctx.newPage(), errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.route('https://**/*',route=>route.abort());
   for (const entry of ['/', '/services/']) {
    assert.equal((await p.goto(base+entry)).status(),200);
    for (const guide of ['choose-a-detailing-package', 'prepare-for-mobile-detailing']) {
      // Homepage pricing guide shortcuts intentionally removed; services retains discoverability.
       assert.equal(await p.locator('main a[href="/guides/'+guide+'/"]').count(),entry==='/'?0:1);
    }
   }
   assert.equal((await p.goto(base+'/blog/how-long-does-mobile-detailing-take/')).status(),200);
   assert.equal(await p.locator('main h1').textContent(),'How Long Does Mobile Car Detailing Take in San Diego?');
   assert.equal(await p.locator('main .rt-hero-actions a[href="/request-a-quote/"]').count(),1);
   assert.equal(await p.locator('main .rt-hero-actions a[href="tel:+18588882707"]').count(),1);
   const blogCover=p.locator('main .rt-blog-cover img');
   await blogCover.evaluate(el=>el.decode());
   assert.ok(await blogCover.evaluate(el=>el.naturalWidth>0),'appointment timing guide cover loads');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,'appointment timing guide overflow');
   assert.equal((await p.goto(base+'/blog/mobile-detailing-cost-san-diego/')).status(),200);
   const table=p.locator('main .rt-price-comparison table');
   assert.equal(await table.getByRole('caption').count(),1);
   assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['Vehicle','Interior Detail','Full Detail']);
   assert.deepEqual(await table.locator('tbody tr').allTextContents(),[
     'Sedan / CoupeFrom $179From $239','Compact SUVRequest a quoteRequest a quote',
     'Mid-size SUVFrom $204From $264','Large SUV / MinivanFrom $229From $289',
     'Pickup truckRequest a quoteRequest a quote'
   ]);
   assert.equal(await table.getByRole('rowheader').count(),5);
   const wrapper=p.locator('.rt-price-comparison');
   assert.equal(await wrapper.evaluate(el=>getComputedStyle(el).overflowX),'auto');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,'pricing guide overflow');
   assert.equal(await p.locator('main .rt-hero-actions a[href="/request-a-quote/"]').count(),1);
   for (const hub of ['/', '/service-areas/']) {
    assert.equal((await p.goto(base+hub)).status(),200);
    await checkMobileNav(p,width);
    if (hub === '/') {
      const split=p.locator('.rt-pgh-split').first();
      assert.equal(await split.evaluate(el=>getComputedStyle(el).touchAction),'pan-y');
      await checkMouseSlider(p);
    }
    const cards=p.locator('.rt-area-image-grid .rt-area-image-card');
    assert.equal(await cards.count(),areas.length);
    const prioritySlugs = ["rancho-penasquitos","scripps-ranch","poway","rancho-bernardo","mira-mesa","4s-ranch","carmel-valley","pacific-beach","la-jolla","del-mar"];
    const expectedOrder = [...prioritySlugs, ...areas.filter(a => !prioritySlugs.includes(a.slug)).map(a => a.slug)];
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))), expectedOrder.map(slug => `/mobile-detailing-${slug}/`));
    const coverageText = await p.locator('main, section.rt-areas').allTextContents();
    if (hub === '/service-areas/') for (const place of ['Tierrasanta', 'Solana Beach', 'Encinitas']) assert.ok(coverageText.join(' ').includes(place), place + ' missing from dedicated coverage hub');
    assert.equal(await p.locator('#expanded-coverage').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    for (const area of expanded) {
      const card=cards.filter({hasText:area.name});
      assert.equal(await card.count(),1);
      assert.equal(await card.getAttribute('href'),'/mobile-detailing-'+area.slug+'/');
      const img=card.locator('img');
      assert.equal(await img.getAttribute('src'),area.card_image.src);
      assert.equal(Number(await img.getAttribute('width')),area.card_image.width);
      assert.equal(Number(await img.getAttribute('height')),area.card_image.height);
    }
   }
   for (const area of expanded) {
    const path='/mobile-detailing-'+area.slug+'/';
    const card=p.locator('.rt-area-image-grid a[href="'+path+'"]');
    await card.click();
    await p.waitForURL(base+path);
    assert.equal(await p.locator('h1').count(),1);
    assert.equal(await p.locator('h1').innerText().then(s=>s.toLowerCase()),('Mobile auto detailing in '+area.name).toLowerCase());
    assert.equal(await p.locator('link[rel="canonical"]').getAttribute('href'),'https://restoretheory.net'+path);
    const heroImage=area.hero_image || area.card_image;
    assert.equal(await p.locator('meta[property="og:image"]').getAttribute('content'),'https://restoretheory.net'+heroImage.src);
    assert.match(await p.title(),new RegExp(area.name));
    assert.equal(await p.locator('.rt-detail-hero img').count(),1);
    const hero=p.locator('.rt-detail-hero img');
    await hero.waitFor({state:'visible'});
    await p.waitForFunction(()=>{const i=document.querySelector('.rt-detail-hero img');return i?.complete&&i.naturalWidth>0});
    const dimensions=await hero.evaluate(img=>[img.naturalWidth,img.naturalHeight]);
    if (heroImage.alt) assert.equal(await hero.getAttribute('alt'),heroImage.alt);
    if (area.slug === '4s-ranch') await checkMobileNav(p,width);
    assert.equal(await hero.getAttribute('src'),heroImage.src);
    assert.deepEqual(dimensions,[heroImage.width,heroImage.height]);
    assert.match(await p.locator('.rt-detail-hero .rt-area-hero-prices').innerText(),/Interior from \$179.*Full from \$239/s);
    const interior=p.locator('.rt-interior-feature img');
    assert.equal(await interior.count(),1,area.slug+' needs an interior example');
    assert.equal(await interior.getAttribute('src'),area.interior_image.src);
    assert.equal(await interior.getAttribute('alt'),area.interior_image.alt);
    await interior.scrollIntoViewIfNeeded();
    await p.waitForFunction(()=>{const i=document.querySelector('.rt-interior-feature img');return i?.complete&&i.naturalWidth>0});
    const ratio=await interior.evaluate(img=>{const r=img.getBoundingClientRect();return (r.width/r.height)/(img.naturalWidth/img.naturalHeight);});
    assert.ok(Math.abs(ratio-1)<0.06,area.slug+' interior is distorted at '+width+'px: '+ratio);
    assert.notEqual(await hero.getAttribute('alt'),'Real Restore Theory detailing work shown as a portfolio example');
    if (area.slug === 'torrey-highlands') {
      assert.equal(await p.locator('main a[href="/results/toyota-prius-delivery-interior/"]').count(),1);
      assert.equal(await p.locator('main a[href="/results/tesla-model-3-sale-prep-torrey-highlands/"]').count(),1);
    }
    assert.equal(await p.locator('main a[href="/guides/prepare-for-mobile-detailing/"]').count(),1);
    assert.equal(await p.locator('.rt-faq-item').count(),3);
    assert.ok(await p.locator('a[href="/interior-detailing/"]').count()>0);
    assert.ok(await p.locator('a[href="/essential-detail/"]').count()>0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,area.slug+' overflow at '+width);
    const quote=p.locator('.rt-detail-hero .rt-hero-actions a[href^="/request-a-quote/"]');
    assert.equal(await quote.getAttribute('href'),'/request-a-quote/?area='+area.slug);
    assert.equal((await quote.innerText()).trim(),'Request a Quote');
    assert.equal(await p.locator('.rt-detail-hero .rt-hero-actions a[href="tel:+18588882707"]').isVisible(),true);
    if(width<=700){
      const dock=p.locator('.rt-mobile-call-dock.rt-booking-dock');
      await p.locator('.rt-faq-list').scrollIntoViewIfNeeded();
      await dock.waitFor({state:'visible'});
      const links=await dock.locator('a').count();assert.equal(links,2);
      for(const a of await dock.locator('a').all()){
        const box=await a.boundingBox();
        assert.ok(box&&box.height>=44&&box.x>=0&&box.x+box.width<=width,area.slug+' contact target');
      }
    }
    // Confirm the actual quote form receives the selected area without sending any request.
    await quote.click();
    await p.waitForURL(base+'/request-a-quote/?area='+area.slug);
    await p.locator('#rt-requested-area').waitFor({state:'visible'});
    assert.match(await p.locator('#rt-requested-area').innerText(),new RegExp(area.name));
    assert.equal(await p.locator('#rt-quote-form [required]').count(),3);
    await p.goto(base+'/service-areas/');
   }
   assert.deepEqual(errors,[]);
   console.log(width+'px: nineteen cards on both hubs; all nineteen area pages, image dimensions, metadata, links, FAQ, contact actions, quote preselection and no overflow passed');
   await ctx.close();
  }
  await checkTouchSlider(b);
 } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
