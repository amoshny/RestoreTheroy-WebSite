const {test}=require('node:test'), assert=require('node:assert/strict');
const {createClarityConsent}=require('../consent-controls.js');
function fixture({path='/',search='',hash='',referrer='',gpc=false,google=true,persisted,form=false}={}) {
 const values=new Map(persisted ? [['rt.clarity-consent.v1',JSON.stringify(persisted)]] : []);
 const handlers={}, scripts=[];
 const win={navigator:{globalPrivacyControl:gpc},location:{pathname:path,search,hash},localStorage:{
 getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},addEventListener:(n,f)=>(handlers[n]||=[]).push(f)};
 const doc={referrer,body:{},querySelector:s=>s.startsWith('script')?null:form?{}:null,
 createElement:()=>({addEventListener(n,f){this[n]=f},remove(){this.removed=true}}),
 head:{append:s=>scripts.push(s)}};
 const tracking={canMeasure:()=>google};
 const emit=(name,e={})=>(handlers[name]||[]).forEach(f=>f(e));
 const c=createClarityConsent(win,doc,tracking);
 return {c,win,doc,scripts,values,emit,denyGoogle:()=>{google=false;emit('rt-consent-change')},commands:()=>Array.from(win.clarity?.q||[],a=>Array.from(a))};
}
const grant={granted:true,at:Date.now()};
test('no request before separate opt in; one script and no advertising consent',()=>{
 const f=fixture();assert.equal(f.scripts.length,0);assert.equal(f.c.selected(),false);
 f.c.set(true);assert.equal(f.scripts.length,1);assert.equal(f.scripts[0].src,'https://www.clarity.ms/tag/100ssr5lueg');
 assert.deepEqual(f.commands(),[['consentv2',{analytics_Storage:'granted',ad_Storage:'denied'}]]);
 f.c.set(true);f.emit('pageshow');assert.equal(f.scripts.length,1);
});
test('denial, GPC, general opt-out, expired record fail closed',()=>{
 for(const opts of [{gpc:true},{google:false},{persisted:{granted:false,at:Date.now()}},{persisted:{granted:true,at:Date.now()-181*86400000}}]){
 const f=fixture(opts);assert.equal(f.scripts.length,0);
 if(opts.gpc||opts.google===false){f.c.set(true);assert.equal(f.scripts.length,0);}
 }
});
test('quote, other routes, query, hash, unsafe referrer and sensitive input excluded even after opt-in',()=>{
 for(const opts of [{path:'/request-a-quote/'},{path:'/privacy/'},{search:'?gclid=synthetic'},{search:'?email=synthetic'},{hash:'#unknown'},{referrer:'https://restoretheory.net/?gclid=synthetic'},{referrer:'https://restoretheory.net/request-a-quote/'},{form:true}]){
 const f=fixture({...opts,persisted:grant});assert.equal(f.scripts.length,0);
 f.c.set(true);assert.equal(f.scripts.length,0);
 }
});
test('grant persists on clean service pages, revoke queues stop/deny/stop, including in-flight load',()=>{
 const f=fixture({path:'/essential-detail/',persisted:grant});assert.equal(f.scripts.length,1);
 f.c.set(false);assert.equal(f.c.selected(),false);assert.equal(f.scripts[0].removed,true);
 assert.deepEqual(f.commands().slice(-3),[['stop'],['consentv2',{analytics_Storage:'denied',ad_Storage:'denied'}],['stop']]);
 f.scripts[0].load();assert.deepEqual(f.commands().slice(-3),[['stop'],['consentv2',{analytics_Storage:'denied',ad_Storage:'denied'}],['stop']]);
 f.c.set(true);assert.equal(f.scripts.length,1);assert.equal(f.c.deferred(),true);
});
test('global measurement revoke / cross-tab revoke stops once and clears opt in',()=>{
 const f=fixture({persisted:grant});f.denyGoogle();assert.equal(f.c.selected(),false);
 assert.equal(JSON.parse(f.values.get('rt.clarity-consent.v1')).granted,false);
 assert.equal(f.scripts[0].removed,true);
 const g=fixture({persisted:grant});g.values.set('rt.ads-consent.v1',JSON.stringify({granted:false,at:Date.now()}));g.emit('storage',{key:'rt.ads-consent.v1',newValue:g.values.get('rt.ads-consent.v1')});
 assert.equal(g.c.selected(),false);assert.equal(g.scripts[0].removed,true);g.c.set(true);assert.equal(g.c.selected(),false);
});
test('runtime navigation away stops; localStorage write failure does not load',()=>{
 const f=fixture({persisted:grant});f.win.location.pathname='/request-a-quote/';f.emit('popstate');assert.equal(f.scripts[0].removed,true);
 const g=fixture();g.win.localStorage.setItem=()=>{throw Error('blocked')};g.c.set(true);assert.equal(g.scripts.length,0);
});
