const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const core=fs.readFileSync(path.join(__dirname,'../tracking/apps-script/lead-core.js'),'utf8');
const source=fs.readFileSync(path.join(__dirname,'../tracking/apps-script/Worker.gs'),'utf8');
const {RT_HEADERS}=require('../tracking/apps-script/lead-core.js');
const HOST='https://restore-theory-quote-prod.arsenij-moshko.workers.dev';
const TOKEN='synthetic-only-outbox-token-012345678901234567890';
const BOOK='mock-private-crm-book';
const uuid=i=>String(i).padStart(8,'0')+'-1111-4111-8111-111111111111';
const stamp='2026-12-31T21:00:00.000Z';
function lead(i=1,patch={}){const id=uuid(i);return{requestId:id,receivedAt:stamp,payload:{version:1,requestId:id,createdAt:stamp,customerName:'Not provided',phone:'8585550101',zip:'92131',
 service:i%2?'essential':'interior-only',size:i%3?'sedan':'large-suv',vehicle:'Sedan / Coupe',condition:'',date:'',time:'Flexible',email:'',notes:'Preferred appointment: Flexible',requestedArea:'',measurementAllowed:false,testLead:true,...patch}};}
function fixture(opts={}){
 const leads=opts.leads||[RT_HEADERS.slice()],journal=opts.journal||[['At','ID','Event']],pending=opts.pending||new Map([[uuid(1),lead()]]),acked=opts.acked||new Set(),mail=[],calls=[],triggers=[];
 const flags={saveFail:false,loseAck:false,mailFail:false,lock:false,...opts.flags};
 const props={RT_WORKER_ENABLED:'true',RT_WORKER_ORIGIN:HOST,RT_WORKER_OUTBOX_TOKEN:TOKEN,LEADS_SHEET_ID:BOOK,...opts.props};
 function sheet(rows){return{getLastRow:()=>rows.length,getRange:(r,c,n=1,w=1)=>({getValues:()=>rows.slice(r-1,r-1+n).map(x=>x.slice(c-1,c-1+w))}),
 appendRow:r=>{if(rows===leads&&flags.saveFail)throw Error('save fail');rows.push(Array.from(r));}};}
 const book={getId:()=>BOOK,getSheetByName:n=>n==='Leads'?sheet(leads):n==='Journal'?sheet(journal):null};
 const response=(code,obj)=>({getResponseCode:()=>code,getContentText:()=>JSON.stringify(obj)});
 const ctx=vm.createContext({Date,rtBook_:()=>book,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
 LockService:{getScriptLock:()=>({tryLock:()=>!flags.lock,releaseLock:()=>{}})},SpreadsheetApp:{flush:()=>{}},
 ScriptApp:{getProjectTriggers:()=>triggers.map(name=>({getHandlerFunction:()=>name})),newTrigger:name=>({timeBased:()=>({everyMinutes:minutes=>({create:()=>{assert.ok([1,5].includes(minutes));triggers.push(name);}})})})},
 MailApp:{sendEmail:m=>{mail.push(m);assert.ok(journal.some(r=>r[2]==='WORKER_NOTIFICATION_ATTEMPTED'));if(flags.mailFail)throw Error('unknown delivery');}},
 UrlFetchApp:{fetch:(url,o)=>{
  assert.equal(o.headers.Authorization,'Bearer '+TOKEN);assert.equal(o.followRedirects,false);calls.push(url);
  if(url===HOST+'/internal/outbox')return response(200,{ok:true,leads:[...pending.values()]});
  assert.equal(url,HOST+'/internal/ack');const {requestId}=JSON.parse(o.payload);
  assert.ok(leads.some(r=>r[0]===requestId));assert.ok(journal.some(r=>r[1]===requestId&&r[2]==='WORKER_NOTIFICATION_INTENT'));
  if(pending.delete(requestId))acked.add(requestId);
  if(flags.loseAck){flags.loseAck=false;throw Error('lost ack');}
  return response(acked.has(requestId)?200:404,{ok:true,requestId});
 }}});
 vm.runInContext(core,ctx);vm.runInContext(source,ctx);
 return{leads,journal,pending,acked,mail,calls,flags,props,triggers,install:()=>JSON.parse(JSON.stringify(ctx.rtInstallWorkerTrigger())),cycle:()=>JSON.parse(JSON.stringify(ctx.rtWorkerRunCycle())),poll:()=>JSON.parse(JSON.stringify(ctx.rtWorkerPollOnce())),notify:()=>JSON.parse(JSON.stringify(ctx.rtWorkerNotifyOne()))};
}
test('five simulated booking receipts map existing CRM schema and exact test flags; one note/ACK each; no export provenance',()=>{
 const r=fixture({pending:new Map(Array.from({length:5},(_,i)=>[uuid(i+1),lead(i+1)]))});
 assert.deepEqual(r.poll(),{read:5,persisted:5,acked:5,failures:0});assert.equal(r.leads.length,6);assert.equal(r.pending.size,0);
 assert.ok(r.leads.slice(1).every(x=>x[24]===true&&x[23]===false&&!x[12]&&!x[13]&&!x[14]&&x[15]==='New'));
 assert.equal(r.journal.filter(x=>x[2]==='WORKER_RECEIPT').length,5);
 assert.equal(r.journal.filter(x=>x[2]==='AUTHENTICATED_NOTIFICATION'||x[2]==='REGISTERED_NEW').length,0);
 assert.deepEqual(r.poll(),{read:0,persisted:0,acked:0,failures:0});assert.equal(r.leads.length,6);
});
test('guard rejects disabled/wrong endpoint, concurrent execution, invalid test consent before network/write',()=>{
 for(const opts of [{props:{RT_WORKER_ENABLED:'false'}},{props:{RT_WORKER_ORIGIN:'https://other.test'}},{flags:{lock:true}}]){
 const r=fixture(opts);assert.throws(()=>r.poll(),/WORKER_GUARD/);assert.equal(r.calls.length,0);}
 const r=fixture({pending:new Map([[uuid(1),lead(1,{measurementAllowed:true})]])});assert.throws(()=>r.poll(),/WORKER_GUARD/);assert.equal(r.leads.length,1);
});
test('CRM storage failure leaves pending source and no ACK until successful recovery',()=>{
 const r=fixture({flags:{saveFail:true}});assert.equal(r.poll().failures,1);assert.equal(r.pending.size,1);
 assert.equal(r.calls.length,1);r.flags.saveFail=false;assert.equal(r.poll().acked,1);assert.equal(r.leads.length,2);
});
test('lost ACK after durable CRM receipt is reconciled on process restart without duplicate',()=>{
 const r=fixture({flags:{loseAck:true}});assert.equal(r.poll().failures,1);assert.equal(r.pending.size,0);
 const next=fixture({leads:r.leads,journal:r.journal,pending:r.pending,acked:r.acked});
 assert.equal(next.poll().acked,1);assert.equal(next.leads.length,2);
});
test('explicitly enabled owner-only notification after CRM + ACK; five distinct refs, no automatic duplicate',()=>{
 const r=fixture({pending:new Map(Array.from({length:5},(_,i)=>[uuid(i+1),lead(i+1)]))});r.poll();
 assert.throws(()=>r.notify(),/WORKER_GUARD/);r.props.RT_WORKER_NOTIFY_ENABLED='true';r.props.RT_WORKER_NOTIFY_TO='arsenij.moshko@gmail.com';
 for(let i=0;i<5;i++)assert.equal(r.notify().sentUnverified,1);
 assert.equal(r.notify().attempted,0);assert.equal(r.mail.length,5);assert.ok(r.mail.every(x=>x.to==='arsenij.moshko@gmail.com'&&/INTERNAL TEST/.test(x.subject)));
});
test('notification timeout or crash remains unknown, never automatically resent',()=>{
 const r=fixture({flags:{mailFail:true},props:{RT_WORKER_NOTIFY_ENABLED:'true',RT_WORKER_NOTIFY_TO:'arsenij.moshko@gmail.com'}});r.poll();
 assert.equal(r.notify().unknown,1);assert.equal(r.notify().attempted,0);assert.equal(r.mail.length,1);
 const next=fixture({leads:r.leads,journal:r.journal,pending:r.pending,acked:r.acked,props:r.props});assert.equal(next.notify().attempted,0);
});
test('existing different payload for same reference is not overwritten or ACKed',()=>{
 const r=fixture();r.leads.push([uuid(1),new Date(stamp),'Different Name','8585550101','','essential','Sedan / Coupe','92131','Unknown','','','','','','','New','','','','','','',false,false,true]);
 assert.equal(r.poll().failures,1);assert.equal(r.pending.size,1);assert.equal(r.leads.length,2);assert.equal(r.journal.length,1);
});

test('bounded cycle drains only five and trigger duplicate guard requires explicit enable',()=>{
 const r=fixture({pending:new Map(Array.from({length:6},(_,i)=>[uuid(i+1),lead(i+1)])),props:{RT_WORKER_NOTIFY_ENABLED:'true',RT_WORKER_NOTIFY_TO:'arsenij.moshko@gmail.com'}});
 assert.throws(()=>r.install(),/WORKER_GUARD/);
 r.triggers.push('rtImportMail');r.props.RT_WORKER_TRIGGER_ENABLED='true';
 assert.equal(r.install().installed,1);assert.equal(r.install().existing,1);
 assert.deepEqual(r.triggers,['rtImportMail','rtWorkerRunCycle']);
 assert.equal(r.cycle().sentUnverified,5);assert.equal(r.cycle().sentUnverified,1);assert.equal(r.cycle().sentUnverified,0);
});
