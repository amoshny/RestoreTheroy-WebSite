// Runs only in the isolated PR preview job. No production form is submitted.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const kind = process.env.SEO_PREVIEW_KIND;
const areaRoutes = require('../service-areas.json').map(a => '/mobile-detailing-' + a.slug + '/');
const isArea = kind === 'areas' || kind === 'areas-stage3';
const routes = kind === 'areas-stage3' ? ['/', '/service-areas/', ...['poway','clairemont','carmel-valley','mission-valley','escondido','mira-mesa','4s-ranch'].map(s=>'/mobile-detailing-'+s+'/')]
  : kind === 'areas' ? areaRoutes
  : kind === 'cases'
    ? ['/results/toyota-prius-delivery-interior/', '/results/tesla-model-3-sale-prep-torrey-highlands/', '/results/toyota-tundra-work-truck-full-detail/']
    : ['/blog/mobile-detailing-cost-san-diego/', '/blog/car-detailing-before-selling/', '/blog/delivery-car-interior-cleaning/', '/blog/used-work-truck-detailing/'];
const comparison = isArea ? '/service-areas/' : kind === 'cases' ? '/results/' : '/blog/';
const out = path.resolve('seo-preview-artifacts');
fs.mkdirSync(out, { recursive: true });
const report = { kind, date: new Date().toISOString(), pages: [], lighthouse: [] };

function lighthouse(origin, label, preset, sample, route = comparison) {
  const file = path.join(out, `${kind}-${label}-${preset}-${sample}-${route.replace(/\W/g,'_')}.json`);
  const args = [origin + route, '--quiet', '--output=json', `--output-path=${file}`,
    '--only-categories=performance,accessibility,seo',
    '--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage'];
  if (preset === 'desktop') args.push('--preset=desktop');
  execFileSync(path.resolve('node_modules/.bin/lighthouse'), args, {
    env: { ...process.env, CHROME_PATH: chromium.executablePath() },
    stdio: 'pipe', timeout: 180000,
  });
  const lhr = JSON.parse(fs.readFileSync(file, 'utf8'));
  const metric = id => lhr.audits[id]?.numericValue ?? null;
  return { label, preset, sample, path: route,
    performance: lhr.categories.performance.score * 100,
    accessibility: lhr.categories.accessibility.score * 100,
    seo: lhr.categories.seo.score * 100,
    lcpMs: metric('largest-contentful-paint'), cls: metric('cumulative-layout-shift'),
    tbtMs: metric('total-blocking-time'), requestCount: lhr.audits['network-requests']?.details?.items?.length ?? null,
    transferredBytes: metric('total-byte-weight') };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of isArea ? [320, 390, 768, 1440] : [375, 390, 768, 1440, 1920]) {
      for (const route of routes) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        const page = await context.newPage();
        const pageErrors = [], consoleErrors = [];
        page.on('pageerror', e => pageErrors.push(e.message));
        page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
        await page.route('https://**/*', r => r.abort());
        const response = await page.goto('http://127.0.0.1:8000' + route, { waitUntil: 'networkidle' });
        const initial = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          width: innerWidth,
          h1: document.querySelector('main h1')?.innerText || '',
          booking: !!document.querySelector('main a[href*="request-a-quote"]'),
          images: [...document.querySelectorAll('main img')].map(i => {
            const r = i.getBoundingClientRect(), card = i.closest('.rt-area-image-card');
            return { alt: i.getAttribute('alt'), src: i.currentSrc, loaded: i.complete && i.naturalWidth > 0,
              hidden: r.width === 0 && r.height === 0 && !i.getClientRects().length,
              decorative: i.getAttribute('alt') === '' && Boolean(card?.querySelector('span')?.textContent.trim()),
              inInitialView: r.bottom > 0 && r.top < innerHeight * 1.5,
              loading: i.loading, srcset: i.getAttribute('srcset') };
          }),
          requestCount: performance.getEntriesByType('resource').length + 1,
          initialResourceBytes: performance.getEntriesByType('resource').reduce((n, r) => n + (r.encodedBodySize || r.transferSize || 0), 0),
        }));
        const record = { route, width, status: response.status(), ...initial, pageErrors, consoleErrors };
        report.pages.push(record);
        if (record.status !== 200 || !record.h1 || !record.booking || record.scrollWidth > width + 1 ||
            record.pageErrors.length || record.images.some(i => !i.hidden && ((!i.alt && !i.decorative) || (i.inInitialView && !i.loaded)))) {
          throw new Error(`Visual gate failed: ${JSON.stringify(record)}`);
        }
        if (kind === 'cases' && (await page.locator('main figure.rt-detail-photo').count()) < 2) {
          throw new Error(`Missing before/after figures: ${route}`);
        }
        const more = page.locator('main .rt-compare-more');
        if (await more.count() && await more.isVisible() && await more.getAttribute('aria-expanded') === 'false') {
          await more.click();
          await more.evaluate(el => { if (el.getAttribute('aria-expanded') !== 'true') throw Error('Results did not reveal'); });
        }
        for (const image of await page.locator('main img').all()) {
          const hidden = await image.evaluate(i => { const r=i.getBoundingClientRect(); return r.width===0 && r.height===0 && !i.getClientRects().length; });
          if (hidden) continue;
          await image.scrollIntoViewIfNeeded();
          await image.evaluate(async i => {
            await i.decode();
            const card = i.closest('.rt-area-image-card');
            if (!i.naturalWidth || (!i.getAttribute('alt') && !(i.getAttribute('alt') === '' && card?.querySelector('span')?.textContent.trim()))) {
              throw Error('Visible image is broken or lacks accessible text: ' + i.src);
            }
          });
        }
        await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
        await page.waitForFunction(() => window.scrollY === 0);
        const stem = route === '/' ? 'home' : route.split('/').filter(Boolean).pop();
        await page.screenshot({ path: path.join(out, `${stem}-${width}.png`), fullPage: true });
        if (kind === 'areas-stage3') {
          const baseline = await context.newPage();
          await baseline.route('https://**/*', r => r.abort());
          const prior = await baseline.goto('http://127.0.0.1:8001' + route, {waitUntil:'networkidle'});
          if (prior.status() !== 200) throw new Error(`Baseline route failed: ${route}`);
          await baseline.screenshot({path:path.join(out, `${stem}-${width}-before.png`),fullPage:true});
          await baseline.close();
        }
        await context.close();
      }
    }
  } finally { await browser.close(); }
  for (const preset of ['mobile', 'desktop']) {
    for (let sample = 1; sample <= 3; sample++) {
      report.lighthouse.push(lighthouse('http://127.0.0.1:8001', 'baseline', preset, sample));
      report.lighthouse.push(lighthouse('http://127.0.0.1:8000', 'candidate', preset, sample));
    }
  }
  if (kind === 'areas-stage3') {
    for (const route of ['/mobile-detailing-poway/', '/mobile-detailing-carmel-valley/']) {
      report.lighthouse.push(lighthouse('http://127.0.0.1:8001', 'baseline', 'mobile', 1, route));
      report.lighthouse.push(lighthouse('http://127.0.0.1:8000', 'candidate', 'mobile', 1, route));
    }
  }
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(report, null, 2));
  const median = values => [...values].sort((a, b) => a - b)[1];
  const medians = (label, preset) => {
    const rows = report.lighthouse.filter(x => x.label === label && x.preset === preset && x.path === comparison);
    return Object.fromEntries(['performance', 'accessibility', 'seo', 'lcpMs', 'cls', 'tbtMs', 'requestCount', 'transferredBytes']
      .map(key => [key, median(rows.map(x => x[key]))]));
  };
  for (const preset of ['mobile', 'desktop']) {
    const before = medians('baseline', preset);
    const after = medians('candidate', preset);
    // The unchanged Results page sometimes reports either ~0.07 or ~0.27 CLS
    // in the same CI run. Treat a shift as a regression only if it exceeds
    // both the baseline median and the baseline's observed sample range.
    const baselineClsMax = Math.max(...report.lighthouse
      .filter(x => x.label === 'baseline' && x.preset === preset && x.path === comparison).map(x => x.cls));
    if (after.performance < before.performance - 10 || after.accessibility < before.accessibility - 5 ||
        after.seo < before.seo - 5 || after.lcpMs > before.lcpMs * 1.2 + 500 ||
        (after.cls > before.cls + 0.05 && after.cls > baselineClsMax + 0.05) ||
        after.tbtMs > before.tbtMs + 200) {
      throw new Error(`Substantial ${preset} regression: ${JSON.stringify({ before, after })}`);
    }
  }
  if (kind === 'areas-stage3') {
    for (const route of ['/mobile-detailing-poway/', '/mobile-detailing-carmel-valley/']) {
      const prior=report.lighthouse.find(x=>x.label==='baseline'&&x.path===route);
      const current=report.lighthouse.find(x=>x.label==='candidate'&&x.path===route);
      if(current.lcpMs > prior.lcpMs*1.2+500 || current.cls > prior.cls+0.05 ||
         current.transferredBytes > prior.transferredBytes+350000)
        throw new Error(`Area hero regression: ${JSON.stringify({route,prior,current})}`);
    }
  }
  console.log(JSON.stringify({ pagesChecked: report.pages.length, lighthouse: report.lighthouse }, null, 2));
})().catch(e => { fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(report, null, 2)); console.error(e); process.exitCode = 1; });
