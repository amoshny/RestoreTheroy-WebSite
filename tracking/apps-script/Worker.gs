// Candidate private CRM adapter. Disabled unless owner explicitly sets RT_WORKER_ENABLED.
// Install only in existing owner project after production cutover approval. No public web app.
const RT_WORKER_ORIGIN='https://restore-theory-quote-prod.arsenij-moshko.workers.dev'; // proposed, not deployed
const RT_WORKER_EVENTS=['WORKER_RECEIPT','WORKER_NOTIFICATION_INTENT','WORKER_ACKED',
 'WORKER_NOTIFICATION_ATTEMPTED','WORKER_NOTIFICATION_SENT_UNVERIFIED','WORKER_NOTIFICATION_UNKNOWN'];
const RT_WORKER_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const RT_WORKER_ATTR=['gclid','gbraid','wbraid','utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','capturedAt'].map(k=>'attribution_'+k);
function rtWorkerAssert_(v){if(!v)throw Error('WORKER_GUARD');}
function rtWorkerSettings_(){
 const p=PropertiesService.getScriptProperties();
 rtWorkerAssert_(p.getProperty('RT_WORKER_ENABLED')==='true' &&
 p.getProperty('RT_WORKER_ORIGIN')===RT_WORKER_ORIGIN);
 const token=p.getProperty('RT_WORKER_OUTBOX_TOKEN');
 rtWorkerAssert_(typeof token==='string'&&token.length>=32&&token.length<=512&&!/[\s\x00-\x1f\x7f]/.test(token));
 return {token,bookId:p.getProperty('LEADS_SHEET_ID'),notify:p.getProperty('RT_WORKER_NOTIFY_ENABLED')==='true'&&p.getProperty('RT_WORKER_NOTIFY_TO')==='arsenij.moshko@gmail.com'};
}
function rtWorkerText_(v,n){return typeof v==='string'&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);}
function rtWorkerIso_(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
function rtWorkerLead_(item){
 rtWorkerAssert_(item&&Object.keys(item).length===3&&RT_WORKER_UUID.test(item.requestId||'')&&rtWorkerIso_(item.receivedAt));
 const x=item.payload,keys=['version','requestId','createdAt','customerName','phone','zip','service','size','vehicle','condition','date','time','email','notes','requestedArea','measurementAllowed','testLead'];
 rtWorkerAssert_(x&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k))&&Object.keys(x).every(k=>keys.includes(k)||RT_WORKER_ATTR.includes(k)));
 rtWorkerAssert_(x.version===1&&x.requestId===item.requestId&&rtWorkerIso_(x.createdAt)&&
 rtWorkerText_(x.customerName,60)&&x.customerName.length>0&&/^\d{10}$/.test(x.phone)&&/^\d{5}$/.test(x.zip)&&
 ['interior-only','essential'].includes(x.service)&&['','sedan','compact-suv','mid-suv','large-suv','truck','rv'].includes(x.size)&&
 rtWorkerText_(x.vehicle,80)&&rtWorkerText_(x.condition,1)&&rtWorkerText_(x.date,10)&&rtWorkerText_(x.time,12)&&
 rtWorkerText_(x.email,120)&&rtWorkerText_(x.notes,320)&&rtWorkerText_(x.requestedArea,80)&&
 typeof x.testLead==='boolean'&&typeof x.measurementAllowed==='boolean'&&/^85855501\d{2}$/.test(x.phone)===x.testLead);
 const present=RT_WORKER_ATTR.filter(k=>Object.hasOwn(x,k));
 rtWorkerAssert_((!present.length||x.measurementAllowed)&&(!x.testLead||(!x.measurementAllowed&&!present.length&&(!x.email||/@example\.test$/i.test(x.email)))));
 for(const k of present)rtWorkerAssert_(k==='attribution_capturedAt'?Number.isFinite(x[k]):rtWorkerText_(x[k],200));
 return {id:item.requestId,row:rtLeadRow(x,item.receivedAt)};
}
function rtWorkerTables_(s){
 const b=rtBook_();rtWorkerAssert_(s.bookId&&b.getId()===s.bookId);
 const leads=b.getSheetByName('Leads'),journal=b.getSheetByName('Journal');
 rtWorkerAssert_(leads&&journal&&JSON.stringify(leads.getRange(1,1,1,RT_HEADERS.length).getValues()[0])===JSON.stringify(RT_HEADERS));
 const byId=new Map();
 if(leads.getLastRow()>1)leads.getRange(2,1,leads.getLastRow()-1,1).getValues().forEach(([id],i)=>{
  if(!id)return;rtWorkerAssert_(!byId.has(id));byId.set(id,i+2);
 });
 const events=new Map();
 if(journal.getLastRow()>1)journal.getRange(2,2,journal.getLastRow()-1,2).getValues().forEach(([id,code])=>{
  if(!RT_WORKER_UUID.test(String(id))||!RT_WORKER_EVENTS.includes(code))return;
  if(!events.has(id))events.set(id,new Set());events.get(id).add(code);
 });
 return {leads,journal,byId,events};
}
function rtWorkerEvent_(t,id,code){
 rtWorkerAssert_(RT_WORKER_UUID.test(id)&&RT_WORKER_EVENTS.includes(code));
 if(!t.events.has(id))t.events.set(id,new Set());
 if(t.events.get(id).has(code))return;
 t.journal.appendRow([new Date(),id,code]);SpreadsheetApp.flush();
 const actual=t.journal.getRange(t.journal.getLastRow(),2,1,2).getValues()[0];
 rtWorkerAssert_(actual[0]===id&&actual[1]===code);t.events.get(id).add(code);
}
function rtWorkerReadback_(table,id){
 const index=table.byId.get(id);rtWorkerAssert_(index);
 const row=table.leads.getRange(index,1,1,RT_HEADERS.length).getValues()[0];
 rtWorkerAssert_(row[0]===id&&typeof row[23]==='boolean'&&typeof row[24]==='boolean'&&(!row[24]||(!row[23]&&!row[12]&&!row[13]&&!row[14])));
 return row;
}
function rtWorkerSame_(actual,expected){
 // Existing mutable statuses/timestamps/qualification/source are never overwritten.
 // A leading apostrophe from rtSafeCell is Sheets' literal marker, not stored display text.
 const normalize=v=>v instanceof Date?v.getTime():String(v??'').replace(/^'(?=[=+@\-\t\r\n])/,'');
 const stringColumns=[0,2,3,4,5,6,7,9,10,11,12,13,14,21];
 return stringColumns.every(i=>normalize(actual[i])===normalize(expected[i]))&&
 actual[23]===expected[23]&&actual[24]===expected[24];
}
function rtWorkerReceipt_(t,candidate){
 if(!t.byId.has(candidate.id)){
  // Persist first. A lost write response is recovered by the unique row on the next poll.
  t.leads.appendRow(candidate.row);SpreadsheetApp.flush();
  t.byId.set(candidate.id,t.leads.getLastRow());
 }
 const actual=rtWorkerReadback_(t,candidate.id);
 rtWorkerAssert_(rtWorkerSame_(actual,candidate.row));
 rtWorkerEvent_(t,candidate.id,'WORKER_RECEIPT');
 rtWorkerEvent_(t,candidate.id,'WORKER_NOTIFICATION_INTENT');
}
function rtWorkerHttp_(path,method,token,body){
 rtWorkerAssert_(['/internal/outbox','/internal/ack'].includes(path));
 const opts={method,headers:{Authorization:'Bearer '+token},muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true};
 if(body){opts.contentType='application/json';opts.payload=JSON.stringify(body);}
 const r=UrlFetchApp.fetch(RT_WORKER_ORIGIN+path,opts);
 rtWorkerAssert_(r.getResponseCode()===200);const raw=r.getContentText();rtWorkerAssert_(raw.length<=512000);
 return JSON.parse(raw);
}
function rtWorkerPollOnce(){
 const s=rtWorkerSettings_(),lock=LockService.getScriptLock();rtWorkerAssert_(lock.tryLock(5000));
 try{
  const t=rtWorkerTables_(s),polled=rtWorkerHttp_('/internal/outbox','get',s.token);
  rtWorkerAssert_(polled&&Object.keys(polled).length===2&&polled.ok===true&&Array.isArray(polled.leads)&&polled.leads.length<=20);
  const candidates=polled.leads.map(rtWorkerLead_);rtWorkerAssert_(new Set(candidates.map(c=>c.id)).size===candidates.length);
  let persisted=0,acked=0,failures=0;
  for(const c of candidates)try{rtWorkerReceipt_(t,c);persisted++;}catch(e){failures++;}
  // Also reconcile prior uncertain ACKs even if already erased by the edge.
  for(const [id,states] of [...t.events].filter(([,e])=>e.has('WORKER_RECEIPT')&&e.has('WORKER_NOTIFICATION_INTENT')&&!e.has('WORKER_ACKED')).slice(0,20))try{
   rtWorkerReadback_(t,id);
   const r=rtWorkerHttp_('/internal/ack','post',s.token,{requestId:id});
   rtWorkerAssert_(r&&Object.keys(r).length===2&&r.ok===true&&r.requestId===id);
   rtWorkerEvent_(t,id,'WORKER_ACKED');acked++;
  }catch(e){failures++;}
  return {read:candidates.length,persisted,acked,failures}; // no PII or credentials
 }finally{lock.releaseLock();}
}
function rtWorkerNotifyOne(){
 const s=rtWorkerSettings_();rtWorkerAssert_(s.notify);
 const lock=LockService.getScriptLock();rtWorkerAssert_(lock.tryLock(5000));
 try{
  const t=rtWorkerTables_(s);
  const entry=[...t.events].find(([,e])=>e.has('WORKER_RECEIPT')&&e.has('WORKER_NOTIFICATION_INTENT')&&e.has('WORKER_ACKED')&&!e.has('WORKER_NOTIFICATION_ATTEMPTED'));
  if(!entry)return {attempted:0,sentUnverified:0,unknown:0};
  const [id]=entry,row=rtWorkerReadback_(t,id);
  rtWorkerEvent_(t,id,'WORKER_NOTIFICATION_ATTEMPTED');
  try{MailApp.sendEmail({to:'arsenij.moshko@gmail.com',subject:(row[24]?'Restore Theory INTERNAL TEST receipt ':'Restore Theory — new booking request ')+id,
   body:(row[24]?'Internal synthetic test. Do not count as customer or conversion. ':'New booking request. Review private CRM for details. ')+'Reference: '+id});}
  catch(e){rtWorkerEvent_(t,id,'WORKER_NOTIFICATION_UNKNOWN');return {attempted:1,sentUnverified:0,unknown:1};}
  rtWorkerEvent_(t,id,'WORKER_NOTIFICATION_SENT_UNVERIFIED');
  return {attempted:1,sentUnverified:1,unknown:0};
 }finally{lock.releaseLock();}
}
function rtWorkerRunCycle(){
 rtWorkerAssert_(PropertiesService.getScriptProperties().getProperty('RT_WORKER_TRIGGER_ENABLED')==='true');
 let polled=null,pollFailed=0;try{polled=rtWorkerPollOnce();}catch(e){pollFailed=1;}
 let sentUnverified=0,unknown=0;
 // A bounded owner-only notification drain; actual inbox delivery still requires readback.
 for(let n=0;n<5;n++){const r=rtWorkerNotifyOne();sentUnverified+=r.sentUnverified;unknown+=r.unknown;if(!r.attempted)break;}
 return {polled,pollFailed,sentUnverified,unknown};
}
function rtInstallWorkerTrigger(){
 const s=rtWorkerSettings_(),p=PropertiesService.getScriptProperties();
 rtWorkerAssert_(s.notify&&p.getProperty('RT_WORKER_TRIGGER_ENABLED')==='true');
 const minutes=Number(p.getProperty('RT_WORKER_POLL_MINUTES')||'5');rtWorkerAssert_([1,5].includes(minutes));
 const lock=LockService.getScriptLock();rtWorkerAssert_(lock.tryLock(5000));
 try{
  const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='rtWorkerRunCycle');
  rtWorkerAssert_(existing.length<=1);
  if(existing.length)return {installed:0,existing:1}; // never silently replace existing cadence
  ScriptApp.newTrigger('rtWorkerRunCycle').timeBased().everyMinutes(minutes).create();
  rtWorkerAssert_(ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='rtWorkerRunCycle').length===1);
  return {installed:1,existing:0};
 }finally{lock.releaseLock();}
}
// No trigger auto-installation, no Google Ads calls, no export/provenance broadening.
// Existing FormSubmit auth Journal and export guard remain intact until separately reviewed.
