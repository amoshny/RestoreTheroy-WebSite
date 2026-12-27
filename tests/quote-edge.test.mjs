import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDummyStore,importStageBatch} from '../backend/quote-edge/dummy-consumer.mjs';
import {handleRequest} from '../backend/quote-edge/worker.mjs';
const ORIGIN='https://quote-stage.example.test';
const HOST='https://stage-worker.example.test';
const UUID='11111111-1111-4111-8111-111111111111';
const TOKEN='fake-test-only-outbox-token-012345678901234567890123';
function dbFixture(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../backend/quote-edge/schema.sql',import.meta.url),'utf8'));
 function prepare(sql){
  let args=[];
  return {bind(...values){args=values;return this;},all(){return Promise.resolve(this.execute());},execute(){
   const stmt=db.prepare(sql);
   if(sql.startsWith('SELECT'))return {success:true,results:stmt.all(...args)};
   stmt.run(...args);return {success:true,results:[]};
  }};
 }
 return {db,prepare,async batch(statements){
  db.exec('BEGIN');try{const result=statements.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
 }};
}
function envFixture(){
 return {MODE:'staging',STAGING_ORIGIN:ORIGIN,TURNSTILE_SECRET_KEY:'dummy',OUTBOX_TOKEN:TOKEN,IDEMPOTENCY_SECRET:'fake-test-idempotency-secret-012345678901234567890123',DB:dbFixture(),QUOTE_RATE_LIMITER:{async limit(){return {success:true};}}};
}
function payload(overrides={}){
 return {version:1,requestId:UUID,createdAt:new Date().toISOString(),customerName:'RT QA TEST ONLY LOCAL',phone:'8585550101',zip:'92131',service:'essential',size:'sedan',email:'',notes:'QA TEST ONLY',measurementAllowed:false,testLead:true,website:'',turnstileToken:'dummy-token',...overrides};
}
const verifier=async token=>token==='dummy-token';
function post(data,origin=ORIGIN){
 return new Request(HOST+'/v1/quote',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(data)});
}
function internal(path,method='GET',body,token=TOKEN){
 return new Request(HOST+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
const call=(request,env)=>handleRequest(request,env,{verifyToken:verifier});
const rows=env=>env.DB.db.prepare('SELECT * FROM quote_outbox').all();
test('durable acceptance precedes response, one stored record, exact UUID replay idempotent',async()=>{
 const env=envFixture(),p=payload();
 let r=await call(post(p),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,requestId:UUID});
 assert.equal(rows(env).length,1);assert.equal(JSON.parse(rows(env)[0].payload).testLead,true);
 assert.equal(JSON.parse(rows(env)[0].payload).measurementAllowed,false);
 assert.ok(!rows(env)[0].payload.includes('dummy-token'));
 r=await call(post(p),env);assert.equal(r.status,200);assert.equal(rows(env).length,1);
 r=await call(post({...p,zip:'92129'}),env);assert.equal(r.status,409);
 assert.equal(JSON.parse(rows(env)[0].payload).zip,'92131');
});
test('stage only, strict origin, required consent/test provenance, no real contact or ad IDs',async()=>{
 const env=envFixture();
 assert.equal((await call(post(payload(),'https://restoretheory.net'),env)).status,403);
 assert.equal((await call(post(payload(),'https://example.net'),env)).status,403);
 assert.equal((await call(post(payload({measurementAllowed:true})),env)).status,400);
 assert.equal((await call(post(payload({testLead:false})),env)).status,400);
 assert.equal((await call(post(payload({attribution_gclid:'fake-click'})),env)).status,400);
 assert.equal((await call(post(payload({phone:'8585550200'})),env)).status,400);
 assert.equal((await call(post(payload({customerName:'Example Person'})),env)).status,400);
 assert.equal((await call(post(payload({email:'person@example.com'})),env)).status,400);
 assert.equal((await call(post(payload({notes:'a real note'})),env)).status,400);
 assert.equal((await call(post(payload({zip:'1234'})),env)).status,400);
 assert.equal((await call(post(payload({website:'bot'})),env)).status,400);
 assert.equal((await call(post(payload()),{...env,MODE:'production'})).status,503);
 assert.equal(rows(env).length,0);
});
test('rate limit, Turnstile rejection and storage failure never acknowledge or store',async()=>{
 const env=envFixture();
 assert.equal((await call(post(payload({turnstileToken:'invalid'})),env)).status,403);
 assert.equal((await call(post(payload()),{...env,QUOTE_RATE_LIMITER:{async limit(){return {success:false};}}})).status,429);
 const r=await call(post(payload()),{...env,DB:{prepare:env.DB.prepare,async batch(){throw Error('secret failure detail');}}});
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,code:'temporarily_unavailable'});assert.equal(rows(env).length,0);
});
test('owner outbox auth, retry-safe poll and ack remove PII only after confirmed consumer acknowledgement',async()=>{
 const env=envFixture();await call(post(payload()),env);
 assert.equal((await call(internal('/internal/outbox','GET',undefined,'wrong'),env)).status,401);
 assert.equal((await call(internal('/internal/ack','POST',{requestId:UUID},'wrong'),env)).status,401);
 assert.equal((await call(new Request(HOST+'/internal/outbox'),env)).status,401);
 const first=await (await call(internal('/internal/outbox'),env)).json();
 const second=await (await call(internal('/internal/outbox'),env)).json();
 assert.equal(first.leads.length,1);assert.deepEqual(first,second);assert.equal(first.leads[0].payload.testLead,true);
 const ack=await call(internal('/internal/ack','POST',{requestId:UUID}),env);
 assert.equal(ack.status,200);assert.equal(rows(env)[0].payload,null);assert.ok(rows(env)[0].ack_at);
 assert.equal((await call(internal('/internal/ack','POST',{requestId:UUID}),env)).status,200);
 assert.equal((await (await call(internal('/internal/outbox'),env)).json()).leads.length,0);
 assert.equal((await call(internal('/internal/ack','POST',{requestId:'00000000-0000-4000-8000-000000000000'}),env)).status,404);
});
test('CORS preflight exact allowlist, bounded body, no public data retrieval',async()=>{
 const env=envFixture();
 const response=await call(new Request(HOST+'/v1/quote',{method:'OPTIONS',headers:{Origin:ORIGIN}}),env);
 assert.equal(response.status,204);assert.equal(response.headers.get('access-control-allow-origin'),ORIGIN);
 const other=await call(new Request(HOST+'/v1/quote',{method:'OPTIONS',headers:{Origin:'https://other.example.test'}}),env);
 assert.equal(other.status,403);assert.equal(other.headers.get('access-control-allow-origin'),null);
 assert.equal((await call(post(payload({notes:'A'.repeat(13000)})),env)).status,413);
 assert.equal((await call(new Request(HOST+'/v1/quote',{headers:{Origin:ORIGIN}}),env)).status,405);
 assert.equal(rows(env).length,0);
});

test('QA page restricted to stage origin, no indexing or embedded credentials',async()=>{
 const env=envFixture();
 const r=await call(new Request(ORIGIN+'/qa'),env);
 assert.equal(r.status,200);assert.equal(r.headers.get('x-robots-tag'),'noindex,nofollow');
 assert.match(r.headers.get('content-security-policy'),/default-src 'none'/);
 const html=await r.text();assert.match(html,/RT QA TEST ONLY STAGE/);assert.match(html,/measurementAllowed:false,testLead:true/);assert.ok(!html.includes(TOKEN));
 assert.equal((await call(new Request(HOST+'/qa'),env)).status,404);
 assert.equal((await call(new Request(ORIGIN+'/qa'),{...env,MODE:'production'})).status,503);
 assert.equal(rows(env).length,0);
});

test('durable dummy lead and notification intent survive process restart, failed import and lost ACK',async()=>{
 const env=envFixture();assert.equal((await call(post(payload()),env)).status,200);
 const dir=mkdtempSync(join(tmpdir(),'rt-dummy-'));const filename=join(dir,'dummy.sqlite');let store=openDummyStore(filename);let failAck=false,ackCalls=0;
 const fetcher=async(url,options)=>{if(url.endsWith('/internal/ack')){ackCalls++;if(failAck)return new Response('{}',{status:503});}return call(new Request(url,options),env);};
 const options={origin:ORIGIN,token:TOKEN,fetcher};
 try{
  // Failing the durable commit must leave edge data queued and send no ACK.
  assert.deepEqual(await importStageBatch({...options,store:{recordOnce:async()=>{throw new Error('dummy storage outage');}}}),{read:1,stored:0,acked:0,failed:1});
  assert.equal(ackCalls,0);assert.ok(rows(env)[0].payload);
  // Record and enqueue intent first; ACK failure must retain the source record.
  failAck=true;
  assert.deepEqual(await importStageBatch({...options,store}),{read:1,stored:1,acked:0,failed:1});
  assert.ok(rows(env)[0].payload);assert.equal(store.db.prepare('SELECT count(*) AS n FROM dummy_lead').get().n,1);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM notification_intent').get().n,1);
  // Close/reopen durable store: exact duplicate is ignored; ACK succeeds.
  store.close();store=openDummyStore(filename);failAck=false;
  assert.deepEqual(await importStageBatch({...options,store}),{read:1,stored:1,acked:1,failed:0});
  assert.equal(rows(env)[0].payload,null);assert.ok(rows(env)[0].ack_at);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM dummy_lead').get().n,1);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM notification_intent').get().n,1);
  await store.simulateNotification(UUID);await store.simulateNotification(UUID);
  assert.equal(store.db.prepare('SELECT state FROM notification_intent').get().state,'simulated');
  assert.deepEqual(await importStageBatch({...options,store}),{read:0,stored:0,acked:0,failed:0});
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
