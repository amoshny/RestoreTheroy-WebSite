const {chromium}=require('playwright'),{execFileSync}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const out='sitewide-lighthouse-artifacts';fs.mkdirSync(out,{recursive:true});
const routes=['/mobile-detailing-poway/','/results/tesla-model-3-sale-prep-torrey-highlands/','/blog/how-long-does-mobile-detailing-take/','/service-areas/','/request-a-quote/'];
const rows=[];
function run(route,kind,attempt){
 const origin=kind==='baseline'?'http://127.0.0.1:8001':'http://127.0.0.1:8000';
 const file=path.join(out,route.replaceAll('/','-')+kind+'-'+attempt+'.json');
 execFileSync(path.resolve('node_modules/.bin/lighthouse'),[origin+route,'--quiet','--output=json','--output-path='+file,'--only-categories=performance,accessibility,seo','--blocked-url-patterns=https://*','--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage'],{env:{...process.env,CHROME_PATH:chromium.executablePath()},stdio:'pipe',timeout:180000});
 const l=JSON.parse(fs.readFileSync(file,'utf8'));assert.ok(!l.runtimeError,JSON.stringify(l.runtimeError));
 const audit=id=>l.audits[id]?.numericValue??null;
 const r={route,kind,attempt,performance:l.categories.performance.score*100,accessibility:l.categories.accessibility.score*100,seo:l.categories.seo.score*100,lcp:audit('largest-contentful-paint'),fcp:audit('first-contentful-paint'),cls:audit('cumulative-layout-shift'),tbt:audit('total-blocking-time'),bytes:audit('total-byte-weight')};
 rows.push(r);fs.writeFileSync(out+'/report.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(r));return r;
}
function acceptable(a,b){return b.seo===a.seo&&b.accessibility>=a.accessibility-3&&b.performance>=a.performance-5&&b.lcp<=a.lcp+Math.max(250,.10*a.lcp)&&b.cls<=a.cls+.02&&b.tbt<=a.tbt+100;}
for(const route of routes){
 const a=[run(route,'baseline',1)],b=[run(route,'candidate',1)];
 if(!acceptable(a[0],b[0])){for(let i=2;i<=3;i++){a.push(run(route,'baseline',i));b.push(run(route,'candidate',i));}}
 const median=arr=>{const r={};for(const k of ['performance','accessibility','seo','lcp','fcp','cls','tbt','bytes'])r[k]=arr.map(x=>x[k]).sort((a,b)=>a-b)[Math.floor(arr.length/2)];return r;};
 const aa=median(a),bb=median(b);assert.ok(acceptable(aa,bb),'material Lighthouse regression '+route+' baseline '+JSON.stringify(aa)+' candidate '+JSON.stringify(bb));
}
console.log('Representative mobile Lighthouse comparisons PASS; third-party HTTPS blocked, no form or analytics requests.');