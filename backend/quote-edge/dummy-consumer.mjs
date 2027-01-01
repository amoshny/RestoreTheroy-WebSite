// Synthetic stage consumer only. No external communications and no live CRM adapter.
import {DatabaseSync} from 'node:sqlite';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function requireStageRecord(x){
 if(!x||!UUID.test(x.requestId||'')||x.payload?.requestId!==x.requestId||x.payload?.testLead!==true||x.payload?.measurementAllowed!==false||!/^RT QA TEST ONLY [A-Z0-9 -]{1,35}$/.test(x.payload.customerName||'')||!/^85855501\d{2}$/.test(x.payload.phone||'')||Object.keys(x.payload).some(k=>/gclid|gbraid|wbraid|utm|attribution/i.test(k)))throw new Error('not synthetic');
 if(x.payload.email&&!/^[a-z0-9._+-]+@example\.test$/i.test(x.payload.email))throw new Error('not synthetic');
 return x.requestId;
}
// A local SQLite process restart must preserve both rows and notification intent.
// We intentionally store no name, phone, email, or raw payload in this stage consumer.
export function openDummyStore(filename){
 const db=new DatabaseSync(filename);
 db.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS dummy_lead(request_id TEXT PRIMARY KEY, received_at TEXT NOT NULL, test_lead INTEGER NOT NULL CHECK(test_lead=1), measurement_allowed INTEGER NOT NULL CHECK(measurement_allowed=0)); CREATE TABLE IF NOT EXISTS notification_intent(request_id TEXT PRIMARY KEY REFERENCES dummy_lead(request_id), state TEXT NOT NULL CHECK(state IN (\'queued\',\'simulated\')));');
 return {db, close(){db.close();}, async recordOnce(record){
  const id=requireStageRecord(record);
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('INSERT INTO dummy_lead VALUES (?, ?, 1, 0) ON CONFLICT(request_id) DO NOTHING').run(id,record.receivedAt);
   db.prepare("INSERT INTO notification_intent VALUES (?, 'queued') ON CONFLICT(request_id) DO NOTHING").run(id);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  const saved=db.prepare('SELECT test_lead,measurement_allowed FROM dummy_lead WHERE request_id=?').get(id);
  const notification=db.prepare('SELECT state FROM notification_intent WHERE request_id=?').get(id);
  if(saved?.test_lead!==1||saved?.measurement_allowed!==0||!notification)throw new Error('persistence unconfirmed');
  return {requestId:id,confirmed:true};
 }, async simulateNotification(id){
  // Simulation only. No notification channels exist here.
  db.prepare("UPDATE notification_intent SET state='simulated' WHERE request_id=? AND state='queued'").run(id);
 }};
}
export async function importStageBatch({origin,token,fetcher,store}){
 if(typeof token!=='string'||token.length<32||typeof fetcher!=='function'||typeof store?.recordOnce!=='function')throw new Error('invalid configuration');
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||!(/(^|\.)example\.test$/.test(u.hostname)||u.hostname==='restore-theory-quote-stage.arsenij-moshko.workers.dev'))throw new Error('invalid stage origin');
 const headers={Authorization:'Bearer '+token};
 const polled=await fetcher(origin+'/internal/outbox',{headers,method:'GET'});
 if(!polled.ok)throw new Error('poll failed');
 const batch=await polled.json();if(batch.ok!==true||!Array.isArray(batch.leads)||batch.leads.length>20)throw new Error('invalid batch');
 const result={read:batch.leads.length,stored:0,acked:0,failed:0};
 for(const item of batch.leads){
  try{
   const id=requireStageRecord(item);
   const saved=await store.recordOnce(item);
   if(saved?.confirmed!==true||saved.requestId!==id)throw new Error('persistence unconfirmed');
   result.stored++;
   const ack=await fetcher(origin+'/internal/ack',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({requestId:id})});
   if(!ack.ok)throw new Error('ack failed');
   const body=await ack.json();if(body.ok!==true||body.requestId!==id)throw new Error('ack unconfirmed');
   result.acked++;
  }catch{result.failed++;}
 }
 return result;
}
