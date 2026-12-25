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
const base = 'http://127.0.0.1:8000';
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
      assert.equal(await p.locator('main a[href="/guides/'+guide+'/"]').count(),1);
    }
   }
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
    }
    const cards=p.locator('.rt-area-image-grid .rt-area-image-card');
    assert.equal(await cards.count(),areas.length);
    const prioritySlugs = ["rancho-penasquitos","scripps-ranch","poway","rancho-bernardo","mira-mesa","4s-ranch","carmel-valley","pacific-beach","la-jolla","del-mar"];
    const expectedOrder = [...prioritySlugs, ...areas.filter(a => !prioritySlugs.includes(a.slug)).map(a => a.slug)];
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))), expectedOrder.map(slug => `/mobile-detailing-${slug}/`));
    const coverageText = await p.locator('main, section.rt-areas').allTextContents();
    for (const place of ['Tierrasanta', 'Solana Beach', 'Encinitas']) assert.ok(coverageText.join(' ').includes(place), place + ' missing from coverage text');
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
    assert.equal(await p.locator('#rt-quote-form [required]').count(),4);
    await p.goto(base+'/service-areas/');
   }
   assert.deepEqual(errors,[]);
   console.log(width+'px: nineteen cards on both hubs; all nineteen area pages, image dimensions, metadata, links, FAQ, contact actions, quote preselection and no overflow passed');
   await ctx.close();
  }
 } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
