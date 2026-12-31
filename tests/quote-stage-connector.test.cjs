const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../backend/quote-stage-connector/Stage.gs'),'utf8');
const notifySource=fs.readFileSync(path.join(__dirname,'../backend/quote-stage-connector/Notify.gs'),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../backend/quote-stage-connector/appsscript.json'),'utf8'));
const ID='11111111-1111-4111-8111-111111111111';
const ID2='22222222-2222-4222-8222-222222222222';
const BOOK='isolated-stage-fake-sheet-id-12345';
const TOKEN='synthetic-only-not-a-credential-1234567890';
const HEADER=['Stage reference','Received UTC','Test','Measurement Allowed','Provenance','Notification Intent','Ack State'];
const stamp='2026-12-29T21:00:00.000Z';
const origin='https://restore-theory-quote-stage.arsenij-moshko.workers.dev';
function fixture(id=ID,overrides={}) {
 return {requestId:id,receivedAt:stamp,payload:{version:1,requestId:id,createdAt:stamp,
  customerName:'RT QA TEST ONLY MOCK',phone:'8585550101',zip:'92131',service:'essential',
  size:'sedan',vehicle:'QA CAR',condition:'',date:'',time:'',email:'',notes:'QA ONLY',
  requestedArea:'',measurementAllowed:false,testLead:true,...overrides}};
}
function runtime(opts={}) {
 const rows=opts.rows||[HEADER.slice()], pending=opts.pending||new Map([[ID,fixture()]]);
 const acknowledged=opts.acknowledged||new Set(), calls=[], flags={saveFail:false,loseAck:false,writeFail:false,lock:false,bookName:'Restore Theory - Isolated Quote QA',sheetName:'Synthetic Lead Outbox',bookID:BOOK,extraSheet:false,mailFail:false,...opts.flags};
 const props={RT_STAGE_ENABLED:'true',RT_STAGE_BOOK_ID:BOOK,RT_STAGE_OUTBOX_TOKEN:TOKEN,...opts.props};
 let lockReleased=false, mail=[];
 const sheet={getName:()=>flags.sheetName,getLastRow:()=>rows.length,getLastColumn:()=>7,
 getRange:(r,c,n=1,w=1)=>({getValues:()=>rows.slice(r-1,r-1+n).map(x=>x.slice(c-1,c-1+w)),
  getValue:()=>rows[r-1][c-1],
  setValue:v=>{if(flags.writeFail)throw Error('MOCK_WRITE_FAILURE');rows[r-1][c-1]=v;}}),
 appendRow:r=>{if(flags.saveFail)throw Error('MOCK_STORAGE_OUTAGE');rows.push(Array.from(r));}};
 const book={getId:()=>flags.bookID,getName:()=>flags.bookName,getSheets:()=>flags.extraSheet?[sheet,sheet]:[sheet]};
 const response=(code,obj)=>({getResponseCode:()=>code,getContentText:()=>JSON.stringify(obj)});
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>{props[k]=v;}})},
  Utilities:{getUuid:()=>ID2},
  LockService:{getScriptLock:()=>({tryLock:()=>!flags.lock,releaseLock:()=>{lockReleased=true;}})},
  SpreadsheetApp:{getActiveSpreadsheet:()=>book,flush:()=>{}},
  MailApp:{sendEmail:msg=>{mail.push(msg);if(flags.mailFail)throw Error('MOCK_SEND_UNKNOWN');}},
  UrlFetchApp:{fetch:(url,o)=>{
   assert.ok(url===origin+'/internal/outbox'||url===origin+'/internal/ack');
   assert.equal(o.headers.Authorization,'Bearer '+TOKEN);
   assert.equal(o.followRedirects,false);assert.equal(o.validateHttpsCertificates,true);
   calls.push({url,method:o.method});
   if(url.endsWith('/outbox'))return response(200,{ok:true,leads:[...pending.values()]});
   const {requestId}=JSON.parse(o.payload);
   const persisted=rows.find(r=>r[0]===requestId);
   assert.ok(persisted,'ACK attempted before receipt');
   assert.equal(persisted[2],true);assert.equal(persisted[3],false);
   assert.equal(persisted[4],'AUTHENTICATED_STAGE_WORKER');assert.equal(persisted[5],'QUEUED_NO_EMAIL');
   if(pending.delete(requestId))acknowledged.add(requestId);
   if(flags.loseAck){flags.loseAck=false;throw Error('MOCK_LOST_ACK_AFTER_COMMIT');}
   return response(acknowledged.has(requestId)?200:404,{ok:true,requestId});
  }}});
 vm.runInContext(source,ctx);vm.runInContext(notifySource,ctx);
 return {rows,pending,acknowledged,calls,flags,props,mail,probe:()=>JSON.parse(JSON.stringify(ctx.rtStageMailCapabilityProbe())),notify:()=>JSON.parse(JSON.stringify(ctx.rtStageNotifyOne())),run:()=>JSON.parse(JSON.stringify(ctx.rtStagePollOnce())),released:()=>lockReleased};
}
test('manifest grants only isolated current workbook plus HTTPS, no notification or real CRM scopes',()=>{
 assert.deepEqual(manifest.oauthScopes,['https://www.googleapis.com/auth/spreadsheets.currentonly','https://www.googleapis.com/auth/script.external_request']);
 assert.doesNotMatch(source,/GmailApp\.|MailApp\.|ScriptApp\.|SpreadsheetApp\.openById/);
});
test('refuses wrong workbook, multi-sheet workbook, wrong tab, invalid header, disabled stage, and concurrent run before network',()=>{
 for(const r of [runtime({flags:{bookName:'Live CRM'}}),runtime({flags:{bookID:'different'}}),runtime({flags:{extraSheet:true}}),
  runtime({flags:{sheetName:'Leads'}}),runtime({rows:[['unrelated']]}),runtime({props:{RT_STAGE_ENABLED:'false'}}),runtime({flags:{lock:true}})]) {
  assert.throws(()=>r.run(),/ISOLATED_STAGE_GUARD/);assert.equal(r.calls.length,0);
 }
});
test('rejects malformed/real customer-like data, ad IDs, and test/measurement mismatch before any write',()=>{
 for(const patch of [{testLead:false},{measurementAllowed:true},{customerName:'Customer'},{phone:'8585550299'},{email:'real@example.com'},
  {attribution_gclid:'FAKE_ID'},{notes:'personal note'}]) {
  const r=runtime({pending:new Map([[ID,fixture(ID,patch)]])});assert.throws(()=>r.run(),/ISOLATED_STAGE_GUARD/);
  assert.equal(r.rows.length,1);assert.equal(r.calls.length,1);assert.equal(r.pending.size,1);assert.equal(r.released(),true);
 }
});
test('durable receipt precedes ACK, no real PII is stored; repeated poll never duplicates',()=>{
 const r=runtime();assert.deepEqual(r.run(),{read:1,persisted:1,ackConfirmed:1,failures:0,pending:0});
 assert.equal(r.pending.size,0);assert.equal(r.rows.length,2);
 assert.deepEqual(r.rows[1],[ID,'UTC '+stamp,true,false,'AUTHENTICATED_STAGE_WORKER','QUEUED_NO_EMAIL','ACKED']);
 assert.equal(r.run().read,0);assert.equal(r.rows.length,2);assert.equal(r.released(),true);
});
test('storage failure leaves source unacknowledged; next run recovers',()=>{
 const r=runtime({flags:{saveFail:true}});assert.deepEqual(r.run(),{read:1,persisted:0,ackConfirmed:0,failures:1,pending:0});
 assert.equal(r.calls.length,1);assert.equal(r.pending.size,1);r.flags.saveFail=false;
 assert.equal(r.run().ackConfirmed,1);assert.equal(r.rows.length,2);
});
test('network loss after actual ACK and process restart retries idempotently without duplicate receipt',()=>{
 const r=runtime({flags:{loseAck:true}});assert.deepEqual(r.run(),{read:1,persisted:1,ackConfirmed:0,failures:1,pending:1});
 assert.equal(r.pending.size,0);assert.equal(r.rows[1][6],'PENDING');
 const next=runtime({pending:r.pending,rows:r.rows,acknowledged:r.acknowledged});
 assert.deepEqual(next.run(),{read:0,persisted:0,ackConfirmed:1,failures:0,pending:0});assert.equal(next.rows.length,2);
});
test('sheet ACK-state write failure retains pending receipt for idempotent retry',()=>{
 const r=runtime({flags:{writeFail:true}});const s=r.run();assert.equal(s.ackConfirmed,0);assert.equal(s.pending,1);assert.equal(r.pending.size,0);
 r.flags.writeFail=false;assert.equal(r.run().ackConfirmed,1);assert.equal(r.rows[1][6],'ACKED');
});
test('rejects inconsistent existing receipt before acknowledging, with no raw data exposure',()=>{
 const rows=[HEADER.slice(),[ID,'UTC 2026-12-28T21:00:00.000Z',true,false,'AUTHENTICATED_STAGE_WORKER','QUEUED_NO_EMAIL','PENDING']];
 const r=runtime({rows});assert.throws(()=>r.run(),/ISOLATED_STAGE_GUARD/);assert.equal(r.calls.length,1);assert.equal(r.pending.size,1);
});
test('multiple synthetic records retain one notification intent each and distinct stage-only provenance',()=>{
 const r=runtime({pending:new Map([[ID,fixture()],[ID2,fixture(ID2)]])});assert.deepEqual(r.run(),{read:2,persisted:2,ackConfirmed:2,failures:0,pending:0});
 assert.equal(r.rows.length,3);assert.ok(r.rows.slice(1).every(x=>x[2]===true&&x[3]===false&&x[5]==='QUEUED_NO_EMAIL'));
});

test('notification remains disabled unless owner-only explicit enable and approved destination',()=>{
 const r=runtime();r.run();assert.throws(()=>r.notify(),/ISOLATED_STAGE_GUARD/);
 r.props.RT_STAGE_NOTIFY_ENABLED='true';r.props.RT_STAGE_NOTIFY_TO='not-owner@example.test';
 assert.throws(()=>r.notify(),/ISOLATED_STAGE_GUARD/);assert.equal(r.mail.length,0);
});
test('stage notification only after ACK, stores attempt, sends marked test only to owner once',()=>{
 const r=runtime({props:{RT_STAGE_NOTIFY_ENABLED:'true',RT_STAGE_NOTIFY_TO:'arsenij.moshko@gmail.com'}});
 assert.equal(r.notify().attempted,0);r.run();assert.deepEqual(r.notify(),{attempted:1,sentUnverified:1,unknown:0});
 assert.equal(r.mail.length,1);assert.match(r.mail[0].subject,/INTERNAL STAGE QA receipt/);
 assert.equal(r.mail[0].to,'arsenij.moshko@gmail.com');assert.equal(r.rows[1][5],'EMAIL_SENT_UNVERIFIED');
 assert.equal(r.notify().attempted,0);r.run();assert.equal(r.mail.length,1);
});
test('unknown email outcome is not retried; durable attempt state survives restart',()=>{
 const r=runtime({props:{RT_STAGE_NOTIFY_ENABLED:'true',RT_STAGE_NOTIFY_TO:'arsenij.moshko@gmail.com'},flags:{mailFail:true}});
 r.run();assert.equal(r.notify().unknown,1);assert.equal(r.rows[1][5],'EMAIL_UNKNOWN');
 assert.equal(r.notify().attempted,0);assert.equal(r.mail.length,1);
 r.rows[1][5]='EMAIL_ATTEMPTED';assert.equal(r.notify().attempted,0);assert.equal(r.mail.length,1);
});

test('standalone capability probe requires separate enable, owner and isolated workbook',()=>{
 const r=runtime();assert.throws(()=>r.probe(),/ISOLATED_STAGE_GUARD/);
 r.props.RT_STAGE_NOTIFY_ENABLED='true';r.props.RT_STAGE_NOTIFY_TO='arsenij.moshko@gmail.com';
 assert.throws(()=>r.probe(),/ISOLATED_STAGE_GUARD/);r.props.RT_STAGE_MAIL_PROBE_ENABLED='true';
 r.flags.bookName='Live CRM';assert.throws(()=>r.probe(),/ISOLATED_STAGE_GUARD/);
 assert.equal(r.mail.length,0);assert.equal(r.rows.length,1);assert.equal(r.calls.length,0);
});
test('one-time owner mail capability probe has distinct subject, no edge/CRM/receipt write, persistent no retry',()=>{
 const r=runtime({props:{RT_STAGE_NOTIFY_ENABLED:'true',RT_STAGE_NOTIFY_TO:'arsenij.moshko@gmail.com',RT_STAGE_MAIL_PROBE_ENABLED:'true'}});
 assert.deepEqual(r.probe(),{attempted:1,reference:ID2,state:'EMAIL_SENT_UNVERIFIED'});
 assert.equal(r.mail.length,1);assert.equal(r.mail[0].to,'arsenij.moshko@gmail.com');
 assert.equal(r.mail[0].subject,'Restore Theory INTERNAL QA — MAIL CAPABILITY ONLY '+ID2);
 assert.match(r.mail[0].body,/No booking, D1 acceptance, CRM receipt/);
 assert.equal(r.rows.length,1);assert.equal(r.pending.size,1);assert.equal(r.calls.length,0);
 assert.equal(JSON.parse(r.props.RT_STAGE_MAIL_PROBE_RECORD).state,'EMAIL_SENT_UNVERIFIED');
 const next=runtime({props:r.props,rows:r.rows,pending:r.pending});
 assert.deepEqual(next.probe(),{attempted:0,reference:ID2,state:'EMAIL_SENT_UNVERIFIED'});assert.equal(next.mail.length,0);
});
test('capability mail unknown and prior durable ATTEMPTED or malformed state do not retry',()=>{
 const r=runtime({props:{RT_STAGE_NOTIFY_ENABLED:'true',RT_STAGE_NOTIFY_TO:'arsenij.moshko@gmail.com',RT_STAGE_MAIL_PROBE_ENABLED:'true'},flags:{mailFail:true}});
 assert.equal(r.probe().state,'EMAIL_UNKNOWN');assert.equal(r.mail.length,1);
 assert.equal(r.probe().attempted,0);assert.equal(r.mail.length,1);
 r.props.RT_STAGE_MAIL_PROBE_RECORD=JSON.stringify({reference:ID2,state:'EMAIL_ATTEMPTED'});
 assert.equal(r.probe().attempted,0);assert.equal(r.mail.length,1);
 r.props.RT_STAGE_MAIL_PROBE_RECORD='malformed';assert.throws(()=>r.probe(),/ISOLATED_STAGE_GUARD/);assert.equal(r.mail.length,1);
});
