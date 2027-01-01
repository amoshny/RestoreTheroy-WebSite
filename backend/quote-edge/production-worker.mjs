// Production candidate: reviewed/deployed separately from staging. No route or secret in source.
import {Reject,reject,reply,secret,safeEqual,verifyTurnstile,validateText,acceptQuote,poll,ack} from './worker.mjs';
const ORIGIN='https://restoretheory.net';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RESERVED=/^85855501[0-9]{2}$/;
const SERVICES=new Set(['interior-only','essential']);
const SIZES=new Set(['','sedan','compact-suv','mid-suv','large-suv','truck','rv']);
const IDS=['gclid','gbraid','wbraid'];
const UTMS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id'];
const KEYS=new Set(['version','requestId','createdAt','customerName','phone','zip','service','size','vehicle','condition','date','time','email','notes','requestedArea','measurementAllowed','testLead','website','turnstileToken','attribution_capturedAt',...IDS.concat(UTMS).map(k=>'attribution_'+k)]);
const enc=new TextEncoder();
export function normalizeProductionQuote(input,{test=false,now=Date.now()}={}) {
 if(Object.keys(input).some(k=>!KEYS.has(k)))reject(400,'unexpected_fields');
 if(input.version!==1||typeof input.requestId!=='string'||!UUID.test(input.requestId))reject(400,'invalid_reference');
 if(input.testLead!==test||typeof input.measurementAllowed!=='boolean'||input.website)reject(400,'invalid_flags');
 if(test&&input.measurementAllowed)reject(400,'test_measurement_forbidden');
 const created=Date.parse(input.createdAt);
 if(typeof input.createdAt!=='string'||!Number.isFinite(created)||created>now+60000||created<now-86400000)reject(400,'invalid_timestamp');
 const customerName=validateText(input.customerName,60,true);
 let phone=validateText(input.phone,24,true);if(!/^\+?[0-9(). -]+$/.test(phone))reject(400,'invalid_phone');
 phone=phone.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');if(!/^\d{10}$/.test(phone)||RESERVED.test(phone)!==test)reject(400,'invalid_phone');
 if(test&&customerName!=='Not provided'&&!/^RT QA TEST ONLY [A-Z0-9 -]{1,35}$/.test(customerName))reject(400,'internal_test_only');
 const zip=validateText(input.zip,5,true);if(!/^\d{5}$/.test(zip))reject(400,'invalid_zip');
 const service=validateText(input.service,20,true),size=validateText(input.size??'',20);
 if(!SERVICES.has(service)||!SIZES.has(size))reject(400,'invalid_service');
 const vehicle=validateText(input.vehicle??'',80),condition=validateText(input.condition??'',1);
 if(condition&&!/^[0-5]$/.test(condition))reject(400,'invalid_fields');
 const date=validateText(input.date??'',10);
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))reject(400,'invalid_date');
 const time=validateText(input.time??'',12);if(time&&!['Morning','Afternoon','Flexible'].includes(time))reject(400,'invalid_time');
 const email=validateText(input.email??'',120);
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))reject(400,'invalid_email');
 if(test&&email&&!/^[a-z0-9._+-]+@example\.test$/i.test(email))reject(400,'internal_test_only');
 const notes=validateText(input.notes??'',320),requestedArea=validateText(input.requestedArea??'',80);
 const out={version:1,requestId:input.requestId.toLowerCase(),createdAt:new Date(created).toISOString(),customerName,phone,zip,service,size,vehicle,condition,date,time,email,notes,requestedArea,measurementAllowed:input.measurementAllowed,testLead:test};
 for(const key of [...IDS,...UTMS]){
  const k='attribution_'+key;
  if(!Object.hasOwn(input,k))continue;
  if(!input.measurementAllowed||test)reject(400,'attribution_requires_consent');
  const v=validateText(input[k],200);
  if(IDS.includes(key)&&v&&!/^[A-Za-z0-9._~-]{5,200}$/.test(v))reject(400,'invalid_attribution');
  if(v)out[k]=v;
 }
 if(Object.hasOwn(input,'attribution_capturedAt')){
  if(!input.measurementAllowed||test||!Number.isFinite(input.attribution_capturedAt)||input.attribution_capturedAt<now-30*86400000||input.attribution_capturedAt>now+60000)reject(400,'invalid_attribution');
  out.attribution_capturedAt=input.attribution_capturedAt;
 }
 return out;
}
function keyBytes(env) {
 try {const bytes=Uint8Array.from(atob(env.PAYLOAD_ENCRYPTION_KEY),c=>c.charCodeAt(0));if(bytes.length===32)return bytes;}catch{}
 reject(503,'configuration_missing');
}
async function importKey(env){return crypto.subtle.importKey('raw',keyBytes(env),'AES-GCM',false,['encrypt','decrypt']);}
const b64=bytes=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function encrypt(payload,env){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await importKey(env);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(payload)));
 return 'RTE1:'+b64(iv)+':'+b64(new Uint8Array(ciphertext));
}
async function decrypt(value,env){
 if(typeof value!=='string'||!/^RTE1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(value))reject(503,'invalid_payload');
 const [,i,c]=value.split(':');const key=await importKey(env);
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(i)},key,unb64(c))));
}
function productionGate(env,request){
 // Different Worker entry, explicit enable, canonical origin & dedicated config; stage cannot be promoted merely by MODE.
 const u=new URL(request.url);
 if(env.MODE!=='production'||env.PRODUCTION_ENABLED!=='true'||env.PRODUCTION_ORIGIN!==ORIGIN||
 !env.PRODUCTION_WORKER_HOST||u.protocol!=='https:'||u.host!==env.PRODUCTION_WORKER_HOST||
 env.PRODUCTION_WORKER_HOST.includes('quote-stage')||!env.DB||!secret(env.OUTBOX_TOKEN)||!secret(env.IDEMPOTENCY_SECRET))reject(503,'production_disabled');
 keyBytes(env);
}
export async function handleProductionRequest(request,env,{verifyToken=verifyTurnstile}={}){
 let origin='',test=false;
 try{
  productionGate(env,request);
  const path=new URL(request.url).pathname;
  if(path==='/internal/health'){
   if(request.method!=='GET')reject(405,'method_not_allowed');
   if(!await safeEqual(request.headers.get('Authorization')||'','Bearer '+env.OUTBOX_TOKEN))reject(401,'not_authorized');
   const result=await env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN ack_at IS NULL THEN 1 ELSE 0 END) AS pending, MIN(CASE WHEN ack_at IS NULL THEN received_at END) AS oldest_pending FROM quote_outbox").all();
   const row=result?.results?.[0];if(!row||!Number.isInteger(row.total))reject(503,'storage_unavailable');
   return reply(200,{ok:true,total:row.total,pending:Number(row.pending||0),oldestPending:row.oldest_pending||null});
  }
  if(path==='/internal/outbox')return await poll(request,env,decrypt);
  if(path==='/internal/ack')return await ack(request,env);
  if(path!=='/v1/quote'&&path!=='/v1/internal-test-quote')reject(404,'not_found');
  if(request.headers.get('Origin')!==ORIGIN)reject(403,'origin_not_allowed');
  origin=ORIGIN;test=path==='/v1/internal-test-quote';
  if(test){
   if(env.INTERNAL_TEST_ENABLED!=='true'||!secret(env.INTERNAL_TEST_TOKEN)||env.INTERNAL_TEST_TOKEN===env.OUTBOX_TOKEN||env.INTERNAL_TEST_TOKEN===env.IDEMPOTENCY_SECRET)reject(403,'internal_test_disabled');
   if(request.method==='OPTIONS'){const r=reply(204,null,origin);r.headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');return r;}
   if(!await safeEqual(request.headers.get('Authorization')||'','Bearer '+env.INTERNAL_TEST_TOKEN))reject(401,'not_authorized');
  }
  const r=await acceptQuote(request,env,origin,verifyToken,{normalize:input=>normalizeProductionQuote(input,{test}),serialize:encrypt});
  if(test)r.headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');
  return r;
 }catch(e){
  const r=reply(e instanceof Reject?e.status:503,{ok:false,code:e instanceof Reject?e.code:'temporarily_unavailable'},origin);
  if(test&&origin)r.headers.set('Access-Control-Allow-Headers','Content-Type, Authorization');
  return r;
 }
}
export default {fetch(request,env){return handleProductionRequest(request,env);}};
