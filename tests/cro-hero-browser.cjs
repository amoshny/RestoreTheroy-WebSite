const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
  const routes = [
    ['/', '.rt-hero-copy', '.rt-book-primary', '.rt-hero-rate', '/request-a-quote/'],
    ['/essential-detail/', '.rt-service-hero-copy', '.rt-book-primary', '.rt-service-hero-facts', '/request-a-quote/?service=essential'],
    ['/interior-detailing/', '.rt-service-hero-copy', '.rt-book-primary', '.rt-service-hero-facts', '/request-a-quote/?service=interior-only'],
  ];
  try {
    for (const [width,height] of [[320,720],[390,844],[430,932],[1440,900]]) {
      const context = await browser.newContext({viewport:{width,height}});
      const page = await context.newPage();
      await page.route('https://**/*', route => route.abort());
      for (const [path,copySelector,ctaSelector,priceSelector,expectedHref] of routes) {
        await page.goto('http://127.0.0.1:8000'+path);
        await page.evaluate(()=>document.fonts.ready);
        const copy=page.locator(copySelector);
        const proof=copy.locator('.rt-quick-proof');
        const cta=copy.locator(ctaSelector).first();
        const price=copy.locator(priceSelector);
        const [proofBox,ctaBox,priceBox]=await Promise.all([proof.boundingBox(),cta.boundingBox(),price.boundingBox()]);
        assert.equal(await proof.getAttribute('href'),'https://maps.app.goo.gl/646HvqYnGiE1Yz1LA');
        assert.match(await proof.innerText(),/5\.0\s*84 Google reviews\s*as of Dec 27, 2026/);
        const actual=new URL(await cta.getAttribute('href'),'http://127.0.0.1:8000'), expected=new URL(expectedHref,'http://127.0.0.1:8000');
        assert.equal(actual.pathname,expected.pathname);
        assert.equal(actual.searchParams.get('service'),expected.searchParams.get('service'));
        assert.ok([proofBox,ctaBox,priceBox].every(box=>box && box.x>=0 && box.x+box.width<=width+1));
        assert.ok(ctaBox.height>=44);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        if(width>=390) assert.ok([proofBox,ctaBox,priceBox].every(box=>box.y+box.height<=height),`${path} ${width}: ${JSON.stringify({proofBox,ctaBox,priceBox})}`);
        const after=Math.round(ctaBox.y+ctaBox.height);
        if(process.env.CRO_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.CRO_SCREENSHOT_DIR}/${path.replaceAll('/','-')}-${width}-after.png`});
        // Approximate the previous layout on the same rendering: remove just the
        // new scoped CSS, proof and price emphasis. No network or analytics calls.
        await page.evaluate(()=>{
          document.querySelector('#rt-hero-cro').remove();
          document.querySelector('.rt-quick-proof').remove();
          const strong=document.querySelector('.rt-hero-rate');
          if(strong)strong.replaceWith(document.createTextNode(strong.textContent));
        });
        const beforeBox=await cta.boundingBox();
        if(process.env.CRO_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.CRO_SCREENSHOT_DIR}/${path.replaceAll('/','-')}-${width}-before.png`});
        console.log(JSON.stringify({path,width,height,previousCtaBottom:Math.round(beforeBox.y+beforeBox.height),newCtaBottom:after,reviewProofBottom:Math.round(proofBox.y+proofBox.height),priceBottom:Math.round(priceBox.y+priceBox.height)}));
      }
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1});
