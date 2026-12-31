import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleProductionRequest} from '../backend/quote-edge/production-worker.mjs';
const ORIGIN='https://restoretheory.net',HOST='https://restore-theory-quote-prod.arsenij-moshko.workers.dev';
const TOKEN='synthetic-owner-outbox-token-01234567890123456789';
const TEST_TOKEN='synthetic-internal-test-token-01234567890123456789';
const KEY='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const uuid=i=>String(i).padStart(8,'0')+'-1111-4111-8111-111111111111';
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../backend/quote-edge/schema.sql',import.meta.url),'utf8'));
 function prepare(sql){let args=[];return{bind(...v){args=v;return this;},all(){return Promise.resolve(this.execute());},
 execute(){const stmt=db.prepare(sql);if(sql.startsWith('SELECT'))return{results:stmt.all(...args)};stmt.run(...args);return{results:[]};}};}
 return {MODE:'production',PRODUCTION_ENABLED:'true',PRODUCTION_ORIGIN:ORIGIN,PRODUCTION_WORKER_HOST:new URL(HOST).host,
 OUTBOX_TOKEN:TOKEN,IDEMPOTENCY_SECRET:'synthetic-hmac-secret-01234567890123456789',PAYLOAD_ENCRYPTION_KEY:KEY,
 INTERNAL_TEST_ENABLED:'true',INTERNAL_TEST_TOKEN:TEST_TOKEN,QUOTE_RATE_LIMITER:{async limit(){return{success:true};}},
 DB:{db,prepare,async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(s=>s.execute());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}}};
}
const verifyToken=async token=>token==='mock-token';
const call=(r,e)=>handleProductionRequest(r,e,{verifyToken});
function p(i=1,overrides={}){return{version:1,requestId:uuid(i),createdAt:new Date().toISOString(),customerName:'Not provided',phone:'(858) 555-0101',zip:'92131',service:'essential',size:'sedan',vehicle:'Sedan / Coupe',date:'',time:'Flexible',notes:'Preferred appointment: Flexible',measurementAllowed:false,testLead:true,turnstileToken:'mock-token',...overrides};}
function post(data,{path='/v1/internal-test-quote',origin=ORIGIN,bearer=TEST_TOKEN,method='POST'}={}){
 return new Request(HOST+path,{method,headers:{Origin:origin,Authorization:'Bearer '+bearer,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.100'},...(method==='POST'?{body:JSON.stringify(data)}:{})});
}
function internal(path,method='GET',body,token=TOKEN){return new Request(HOST+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});}
const rows=e=>e.DB.db.prepare('SELECT * FROM quote_outbox').all();
test('five marked test package/size scenarios durable, encrypted, no click IDs, exact ACK replay and cleanup',async()=>{
 const e=fixture(),cases=[['essential','sedan'],['essential','mid-suv'],['essential','large-suv'],['interior-only','sedan'],['interior-only','large-suv']];
 for(let i=0;i<cases.length;i++){const [service,size]=cases[i],data=p(i+1,{service,size});const res=await call(post(data),e);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{ok:true,requestId:data.requestId});assert.equal((await call(post(data),e)).status,200);}
 assert.equal(rows(e).length,5);assert.equal((await call(internal('/internal/health','GET',null,'wrong'),e)).status,401);
 const health=await(await call(internal('/internal/health'),e)).json();assert.equal(health.total,5);assert.equal(health.pending,5);assert.ok(health.oldestPending);
 assert.ok(rows(e).every(x=>/^RTE1:/.test(x.payload)&&!x.payload.includes('555-0101')));
 const q=await(await call(internal('/internal/outbox'),e)).json();assert.equal(q.leads.length,5);
 for(const l of q.leads){assert.equal(l.payload.testLead,true);assert.equal(l.payload.measurementAllowed,false);assert.ok(!Object.keys(l.payload).some(k=>k.startsWith('attribution_')));
 assert.equal((await call(internal('/internal/ack','POST',{requestId:l.requestId}),e)).status,200);
 assert.equal((await call(internal('/internal/ack','POST',{requestId:l.requestId}),e)).status,200);}
 assert.ok(rows(e).every(x=>x.payload===null&&x.ack_at));
 assert.deepEqual(await(await call(internal('/internal/health'),e)).json(),{ok:true,total:5,pending:0,oldestPending:null});
});
test('stage origin/host and disabled production cannot touch storage; test requires different token and protected route',async()=>{
 const e=fixture();assert.equal((await call(post(p()),{...e,PRODUCTION_ENABLED:'false'})).status,503);
 assert.equal((await call(post(p()),{...e,MODE:'staging'})).status,503);
 assert.equal((await call(post(p(),{origin:'https://quote-stage.example.test'}),e)).status,403);
 assert.equal((await call(post(p(),{bearer:'wrong'}),e)).status,401);
 assert.equal((await call(post(p(),{path:'/v1/quote'}),e)).status,400);
 assert.equal((await call(post(p()),{...e,INTERNAL_TEST_ENABLED:'false'})).status,403);
 assert.equal((await call(post(p()),{...e,INTERNAL_TEST_TOKEN:TOKEN})).status,403);
 assert.equal((await call(post(p(),{method:'OPTIONS'}),e)).headers.get('access-control-allow-headers'),'Content-Type, Authorization');
 assert.equal(rows(e).length,0);
});
test('rejects no-consent attribution, real phone on test route, nonexact fields, malformed date/ZIP and wrong Turnstile',async()=>{
 const e=fixture();
 for(const patch of [{measurementAllowed:true},{attribution_gclid:'fake-id'},{phone:'8585550201'},{unknown:'x'},{date:'2026-02-30'},{zip:'1234'}])assert.equal((await call(post(p(1,patch)),e)).status,400);
 assert.equal((await call(post(p(1,{turnstileToken:'wrong'})),e)).status,403);assert.equal(rows(e).length,0);
});
test('real-route simulated nonreserved payload with explicit permission only; encryption and dedup conflict',async()=>{
 const e=fixture(),data=p(2,{testLead:false,measurementAllowed:true,phone:'2025550199',attribution_gclid:'mock-click-only',attribution_utm_source:'google',attribution_capturedAt:Date.now()});
 const opt={path:'/v1/quote'};assert.equal((await call(post(data,opt),e)).status,200);
 assert.equal((await call(post(data,opt),e)).status,200);assert.equal(rows(e).length,1);
 assert.equal((await call(post({...data,zip:'92130'},opt),e)).status,409);
 assert.equal((await call(post({...data,measurementAllowed:false},opt),e)).status,400);
 assert.equal((await call(internal('/internal/outbox','GET',null,'wrong'),e)).status,401);
 const q=await(await call(internal('/internal/outbox'),e)).json();assert.equal(q.leads[0].payload.attribution_gclid,'mock-click-only');
});
test('storage or encryption failures never return success; no public QA route',async()=>{
 const e=fixture();assert.equal((await call(post(p()),{...e,PAYLOAD_ENCRYPTION_KEY:'bad'})).status,503);
 assert.equal((await call(post(p()),{...e,DB:{prepare:e.DB.prepare,async batch(){throw Error('mock private failure');}}})).status,503);
 assert.equal((await call(new Request(HOST+'/qa'),e)).status,404);assert.equal(rows(e).length,0);
});
