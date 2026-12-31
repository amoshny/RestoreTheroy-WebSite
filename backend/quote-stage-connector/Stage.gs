// Private, bound Google Apps Script pilot. Never add to the live CRM project.
// Manual execution only; no web app, triggers, Gmail, MailApp, or Ads integration.
const RT_STAGE_ORIGIN = 'https://restore-theory-quote-stage.arsenij-moshko.workers.dev';
const RT_STAGE_BOOK_NAME = 'Restore Theory - Isolated Quote QA';
const RT_STAGE_TAB = 'Synthetic Lead Outbox';
const RT_STAGE_HEADER = ['Stage reference','Received UTC','Test','Measurement Allowed','Provenance','Notification Intent','Ack State'];
const RT_STAGE_PROVENANCE = 'AUTHENTICATED_STAGE_WORKER';
const RT_STAGE_INTENT = 'QUEUED_NO_EMAIL';
const RT_STAGE_INTENTS = [RT_STAGE_INTENT,'EMAIL_ATTEMPTED','EMAIL_SENT_UNVERIFIED','EMAIL_UNKNOWN'];
const RT_STAGE_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const RT_STAGE_PAYLOAD_KEYS = ['version','requestId','createdAt','customerName','phone','zip','service','size','vehicle','condition','date','time','email','notes','requestedArea','measurementAllowed','testLead'];
function rtStageAssert_(value) { if (!value) throw new Error('ISOLATED_STAGE_GUARD'); }
function rtStageExactKeys_(obj, keys) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(obj,k));
}
function rtStageIso_(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function rtStageOnly_(item) {
  rtStageAssert_(rtStageExactKeys_(item,['requestId','receivedAt','payload']) &&
    RT_STAGE_UUID.test(item.requestId || '') && rtStageIso_(item.receivedAt));
  const p=item.payload;
  rtStageAssert_(rtStageExactKeys_(p,RT_STAGE_PAYLOAD_KEYS) && p.requestId===item.requestId &&
    p.version===1 && rtStageIso_(p.createdAt) && p.testLead===true && p.measurementAllowed===false &&
    /^RT QA TEST ONLY [A-Z0-9 -]{1,35}$/.test(p.customerName || '') && /^85855501\d{2}$/.test(p.phone || '') &&
    /^\d{5}$/.test(p.zip || '') && ['interior-only','essential'].includes(p.service) &&
    ['','sedan','compact-suv','mid-suv','large-suv','truck','rv'].includes(p.size) &&
    typeof p.email==='string' && (!p.email || /^[a-z0-9._+-]+@example\.test$/i.test(p.email)) &&
    ['vehicle','notes','requestedArea'].every(k=>typeof p[k]==='string' && (!p[k] || /^QA[A-Z0-9 .-]*$/i.test(p[k]))) &&
    typeof p.condition==='string' && (!p.condition || /^[0-5]$/.test(p.condition)) &&
    typeof p.date==='string' && (!p.date || /^\d{4}-\d{2}-\d{2}$/.test(p.date)) &&
    ['','Morning','Afternoon','Flexible'].includes(p.time));
  // Store no customer-like fields, even simulated ones. Timestamp is prefixed to keep it text.
  return [item.requestId,'UTC '+item.receivedAt,true,false,RT_STAGE_PROVENANCE,RT_STAGE_INTENT,'PENDING'];
}
function rtStageValidRow_(r) {
  return Array.isArray(r) && r.length===7 && RT_STAGE_UUID.test(r[0] || '') &&
    typeof r[1]==='string' && r[1].startsWith('UTC ') && rtStageIso_(r[1].slice(4)) &&
    r[2]===true && r[3]===false && r[4]===RT_STAGE_PROVENANCE &&
    RT_STAGE_INTENTS.includes(r[5]) && ['PENDING','ACKED'].includes(r[6]);
}
function rtStageRows_(sheet) {
  rtStageAssert_(sheet.getLastRow()>=1 && sheet.getLastRow()<=10001 && sheet.getLastColumn()===7);
  const header=sheet.getRange(1,1,1,7).getValues()[0];
  rtStageAssert_(RT_STAGE_HEADER.every((v,i)=>header[i]===v));
  const rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,7).getValues():[];
  const byId=new Map();
  rows.forEach((row,i)=>{rtStageAssert_(rtStageValidRow_(row) && !byId.has(row[0]));byId.set(row[0],{row,index:i+2});});
  return byId;
}
function rtStageHttp_(path, method, token, body) {
  rtStageAssert_(['/internal/outbox','/internal/ack'].includes(path));
  const opts={method,headers:{Authorization:'Bearer '+token},muteHttpExceptions:true,
    followRedirects:false,validateHttpsCertificates:true};
  if(body){opts.contentType='application/json';opts.payload=JSON.stringify(body);}
  let response; try {response=UrlFetchApp.fetch(RT_STAGE_ORIGIN+path,opts);}
  catch(e){throw new Error('STAGE_NETWORK_UNCONFIRMED');}
  rtStageAssert_(response.getResponseCode()===200);
  const raw=response.getContentText();
  rtStageAssert_(raw.length<=512000);
  let result;try {result=JSON.parse(raw);}catch(e){throw new Error('STAGE_RESPONSE_INVALID');}
  return result;
}
function rtStageAck_(sheet, receipt, token) {
  // Prove the exact receipt still exists before ACK, including on restart/retry.
  const stored=sheet.getRange(receipt.index,1,1,7).getValues()[0];
  rtStageAssert_(rtStageValidRow_(stored) && stored.slice(0,5).every((v,i)=>v===receipt.row[i]));
  const id=stored[0];
  const ack=rtStageHttp_('/internal/ack','post',token,{requestId:id});
  rtStageAssert_(rtStageExactKeys_(ack,['ok','requestId']) && ack.ok===true && ack.requestId===id);
  sheet.getRange(receipt.index,7).setValue('ACKED');
  SpreadsheetApp.flush();
  rtStageAssert_(sheet.getRange(receipt.index,7).getValue()==='ACKED');
  receipt.row[6]='ACKED';
}
function rtStagePollOnce() {
  // Fail closed unless the owner separately created the isolated bound spreadsheet
  // and supplied this exact workbook ID and the pre-existing stage-only token.
  const props=PropertiesService.getScriptProperties();
  rtStageAssert_(props.getProperty('RT_STAGE_ENABLED')==='true');
  const id=props.getProperty('RT_STAGE_BOOK_ID'), token=props.getProperty('RT_STAGE_OUTBOX_TOKEN');
  rtStageAssert_(typeof id==='string' && /^[a-zA-Z0-9_-]{20,100}$/.test(id) &&
    typeof token==='string' && token.length>=32 && token.length<=512 && !/[\s\x00-\x1f\x7f]/.test(token));
  const lock=LockService.getScriptLock();
  rtStageAssert_(lock.tryLock(5000));
  try {
    const book=SpreadsheetApp.getActiveSpreadsheet();
    rtStageAssert_(book && book.getId()===id && book.getName()===RT_STAGE_BOOK_NAME);
    const sheets=book.getSheets();
    rtStageAssert_(sheets.length===1 && sheets[0].getName()===RT_STAGE_TAB);
    const sheet=sheets[0], receipts=rtStageRows_(sheet);
    const summary={read:0,persisted:0,ackConfirmed:0,failures:0,pending:0};
    // Obtain and validate the entire bounded batch before any write or ACK.
    const polled=rtStageHttp_('/internal/outbox','get',token);
    rtStageAssert_(rtStageExactKeys_(polled,['ok','leads']) && polled.ok===true &&
      Array.isArray(polled.leads) && polled.leads.length<=20);
    const candidates=polled.leads.map(rtStageOnly_);
    rtStageAssert_(new Set(candidates.map(r=>r[0])).size===candidates.length);
    summary.read=candidates.length;
    for(const candidate of candidates) {
      let receipt=receipts.get(candidate[0]);
      if(receipt) {
        // Do not acknowledge an inconsistent reference, even with valid token.
        rtStageAssert_(candidate.slice(0,5).every((v,i)=>receipt.row[i]===v));
      } else {
        // Single durable row combines the deduplicated lead and owner
        // notification intent. No separate Sheet write that could be lost.
        try {
          rtStageAssert_(sheet.getLastRow()<10001);
          sheet.appendRow(candidate); SpreadsheetApp.flush();
          const index=sheet.getLastRow(), actual=sheet.getRange(index,1,1,7).getValues()[0];
          rtStageAssert_(actual.every((v,i)=>v===candidate[i]));
          receipt={row:actual,index};receipts.set(candidate[0],receipt);summary.persisted++;
        } catch(e) {summary.failures++; continue;}
      }
    }
    // Retry unresolved prior ACKs even if their source was already erased
    // (e.g., network loss after successful ACK). Limit each run to 20 ACKs.
    const pending=[...receipts.values()].filter(r=>r.row[6]==='PENDING').slice(0,20);
    for(const receipt of pending) {
      try {rtStageAck_(sheet,receipt,token);summary.ackConfirmed++;}
      catch(e){summary.failures++;}
    }
    summary.pending=[...rtStageRows_(sheet).values()].filter(r=>r.row[6]==='PENDING').length;
    return summary; // only aggregates; no token, IDs, contact details, or raw errors
  } finally {lock.releaseLock();}
}
