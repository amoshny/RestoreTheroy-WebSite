// INACTIVE STAGING PROTOTYPE. Only synthetic requests; no production deployment
// or browser/CRM wiring. A production mode does not exist in this module.
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TEST_NAME = /^RT QA TEST ONLY [A-Z0-9 -]{1,35}$/;
const TEST_PHONE = /^85855501[0-9]{2}$/;
const SERVICES = new Set(['interior-only','essential']);
const SIZES = new Set(['','sedan','compact-suv','mid-suv','large-suv','truck','rv']);
const MAX_BODY_BYTES=12288;
const enc=new TextEncoder();
export class Reject extends Error {constructor(status,code){super(code);this.status=status;this.code=code;}}
export const reject=(status,code)=>{throw new Reject(status,code);};
export function reply(status,data,origin='') {
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 if(origin){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Methods']='POST, OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type';}
 return new Response(status===204?null:JSON.stringify(data),{status,headers});
}
function stageOrigin(request,env) {
 const origin=request.headers.get('Origin')||'';
 // Stage origin must be a dedicated HTTPS test host, not production or wildcard.
 const configured=env.STAGING_ORIGIN;
 try {
   const u=new URL(configured);
   if(u.protocol!=='https:'||u.origin!==configured||['restoretheory.net','www.restoretheory.net'].includes(u.hostname)||!origin||origin!==configured)return '';
   return origin;
 } catch {return '';}
}
export function secret(value) {return typeof value==='string'&&value.length>=32;}
export async function safeEqual(a,b) {
 if(typeof a!=='string'||typeof b!=='string')return false;
 const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',enc.encode(v))));
 const xx=new Uint8Array(x),yy=new Uint8Array(y);let mismatch=0;
 for(let i=0;i<xx.length;i++)mismatch|=xx[i]^yy[i];
 return mismatch===0;
}
async function authenticated(request,env) {
 if(!secret(env.OUTBOX_TOKEN))return false;
 return safeEqual(request.headers.get('Authorization')||'', 'Bearer '+env.OUTBOX_TOKEN);
}
async function readJson(request) {
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))reject(415,'invalid_content_type');
 const len=Number(request.headers.get('Content-Length'));
 if(len>MAX_BODY_BYTES)reject(413,'body_too_large');
 if(!request.body)reject(400,'invalid_body');
 const reader=request.body.getReader();const chunks=[];let size=0;
 try {
  while(true){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>MAX_BODY_BYTES){await reader.cancel();reject(413,'body_too_large');}
   chunks.push(value);
  }
  const bytes=new Uint8Array(size);let pos=0;
  for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(bytes));
  if(!obj||typeof obj!=='object'||Array.isArray(obj))reject(400,'invalid_body');
  return obj;
 } catch(e){if(e instanceof Reject)throw e;reject(400,'invalid_body');}
}
export function validateText(value,max,required=false) {
 if(typeof value!=='string'||value.length>max||/[\x00-\x1f\x7f]/.test(value))reject(400,'invalid_fields');
 const v=value.trim();if(required&&!v)reject(400,'invalid_fields');return v;
}
export function normalizeStageQuote(input,now=Date.now()) {
 const allow=new Set(['version','requestId','createdAt','customerName','phone','zip','service','size','vehicle','condition','date','time','email','notes','requestedArea','measurementAllowed','testLead','website','turnstileToken']);
 if(Object.keys(input).some(k=>!allow.has(k)))reject(400,'unexpected_fields');
 if(input.version!==1||typeof input.requestId!=='string'||!UUID.test(input.requestId))reject(400,'invalid_reference');
 if(input.measurementAllowed!==false||input.testLead!==true||input.website)reject(400,'stage_test_only');
 const created=Date.parse(input.createdAt);
 if(typeof input.createdAt!=='string'||!Number.isFinite(created)||created>now+60000||created<now-86400000)reject(400,'invalid_timestamp');
 const customerName=validateText(input.customerName,60,true);
 const phone=validateText(input.phone,10,true);
 if(!TEST_NAME.test(customerName)||!TEST_PHONE.test(phone))reject(400,'stage_test_only');
 const zip=validateText(input.zip,5,true);
 if(!/^\d{5}$/.test(zip))reject(400,'invalid_zip');
 const service=validateText(input.service,20,true);
 const size=validateText(input.size??'',20);
 if(!SERVICES.has(service)||!SIZES.has(size))reject(400,'invalid_service');
 const email=validateText(input.email??'',120);
 // Intentionally never accept real contact data or freeform notes in staging.
 if(email&&!/^[a-z0-9._+-]+@example\.test$/i.test(email))reject(400,'stage_test_only');
 const notes=validateText(input.notes??'',80);
 if(notes&&!/^QA[A-Z0-9 .-]*$/i.test(notes))reject(400,'stage_test_only');
 const vehicle=validateText(input.vehicle??'',40);
 if(vehicle&&!/^QA[A-Z0-9 .-]*$/i.test(vehicle))reject(400,'stage_test_only');
 const condition=validateText(input.condition??'',1);
 if(condition&&!/^[0-5]$/.test(condition))reject(400,'invalid_fields');
 const date=validateText(input.date??'',10);
 if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))reject(400,'invalid_date');
 const time=validateText(input.time??'',12);
 if(time&&!['Morning','Afternoon','Flexible'].includes(time))reject(400,'invalid_time');
 const requestedArea=validateText(input.requestedArea??'',50);
 if(requestedArea&&!/^QA[A-Z0-9 .-]*$/i.test(requestedArea))reject(400,'stage_test_only');
 return {version:1,requestId:input.requestId.toLowerCase(),createdAt:new Date(created).toISOString(),customerName,phone,zip,service,size,vehicle,condition,date,time,email,notes,requestedArea,measurementAllowed:false,testLead:true};
}
async function fingerprint(payload,env) {
 if(!secret(env.IDEMPOTENCY_SECRET))reject(503,'configuration_missing');
 const key=await crypto.subtle.importKey('raw',enc.encode(env.IDEMPOTENCY_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify(payload))));
 return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
export async function verifyTurnstile(token,origin,env) {
 if(typeof env.TURNSTILE_SECRET_KEY!=='string'||!env.TURNSTILE_SECRET_KEY)reject(503,'configuration_missing');
 const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token}),
   signal:AbortSignal.timeout(5000)
 });
 if(!response.ok)reject(503,'verification_unavailable');
 const result=await response.json();
 // Verify challenge action and exact staging origin hostname, not success alone.
 return result.success===true&&result.hostname===new URL(origin).hostname&&result.action==='quote_request';
}
export async function acceptQuote(request,env,origin,verifyToken,{normalize=normalizeStageQuote,serialize=JSON.stringify}={}) {
 if(request.method==='OPTIONS')return reply(204,null,origin);
 if(request.method!=='POST')reject(405,'method_not_allowed');
 if(!env.QUOTE_RATE_LIMITER||!env.DB||!secret(env.IDEMPOTENCY_SECRET))reject(503,'configuration_missing');
 const ip=request.headers.get('CF-Connecting-IP'); // trusted platform header; never persisted
 if(!ip)reject(403,'rate_limit_identity_missing');
 const limit=await env.QUOTE_RATE_LIMITER.limit({key:ip});
 if(!limit.success)reject(429,'rate_limited');
 const input=await readJson(request);
 const payload=await normalize(input);
 const token=validateText(input.turnstileToken,2048,true);
 if(!await verifyToken(token,origin,env))reject(403,'verification_failed');
 const digest=await fingerprint(payload,env);
 const receivedAt=new Date().toISOString();
 const stored=await serialize(payload,env);
 // Single D1 batch transaction: commit first; return success only after durable
 // row exists and exact payload fingerprint matches. UUID reuse never rewrites data.
 const [,selected]=await env.DB.batch([
  env.DB.prepare('INSERT INTO quote_outbox (request_id, fingerprint, payload, received_at, ack_at) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(request_id) DO NOTHING').bind(payload.requestId,digest,stored,receivedAt),
  env.DB.prepare('SELECT fingerprint FROM quote_outbox WHERE request_id = ?').bind(payload.requestId)
 ]);
 if(!selected?.results?.[0])reject(503,'storage_unavailable');
 if(!await safeEqual(selected.results[0].fingerprint,digest))reject(409,'reference_conflict');
 return reply(200,{ok:true,requestId:payload.requestId},origin);
}
export async function poll(request,env,deserialize=JSON.parse) {
 if(request.method!=='GET')reject(405,'method_not_allowed');
 if(!await authenticated(request,env))reject(401,'not_authorized');
 if(!env.DB)reject(503,'configuration_missing');
 const result=await env.DB.prepare('SELECT request_id, payload, received_at FROM quote_outbox WHERE ack_at IS NULL ORDER BY received_at, request_id LIMIT 20').all();
 const leads=await Promise.all(result.results.map(async r=>({requestId:r.request_id,receivedAt:r.received_at,payload:await deserialize(r.payload,env)})));
 return reply(200,{ok:true,leads});
}
export async function ack(request,env) {
 if(request.method!=='POST')reject(405,'method_not_allowed');
 if(!await authenticated(request,env))reject(401,'not_authorized');
 if(!env.DB)reject(503,'configuration_missing');
 const data=await readJson(request);
 if(Object.keys(data).length!==1||typeof data.requestId!=='string'||!UUID.test(data.requestId))reject(400,'invalid_reference');
 const id=data.requestId.toLowerCase();
 const [,selected]=await env.DB.batch([
  env.DB.prepare('UPDATE quote_outbox SET payload = NULL, ack_at = ? WHERE request_id = ? AND ack_at IS NULL').bind(new Date().toISOString(),id),
  env.DB.prepare('SELECT ack_at FROM quote_outbox WHERE request_id = ?').bind(id)
 ]);
 if(!selected?.results?.[0]?.ack_at)reject(404,'reference_not_found');
 // Retain only the keyed digest and reference for replay dedup; no contact data.
 return reply(200,{ok:true,requestId:id});
}
export async function handleRequest(request,env,{verifyToken=verifyTurnstile}={}) {
 let origin='';
 try {
  // Deliberate fail-closed stage lock. No production mode and no real PII accepted.
  if(env.MODE!=='staging')reject(503,'staging_only');
  const path=new URL(request.url).pathname;
  if(path==='/qa'&&request.method==='GET'&&new URL(request.url).origin===env.STAGING_ORIGIN) return new Response("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"viewport\" content=\"width=device-width\"><title>RT QA — synthetic only</title></head><body><h1>Restore Theory staging QA — synthetic only</h1><p>No actual customer information, advertising, analytics, CRM or email. Fixed synthetic data only.</p><label>Turnstile site key (public) <input id=\"sitekey\"></label> <button id=\"widget\">Load widget</button><div id=\"challenge\"></div><p><button id=\"send\" disabled>Submit synthetic request</button> <button id=\"new\" disabled>New reference</button> <button id=\"conflict\" disabled>Submit conflict for same reference</button></p><p id=\"result\" role=\"status\">Waiting for challenge.</p><hr><label>Stage outbox token <input id=\"secret\" type=\"password\" autocomplete=\"off\"></label> <button id=\"poll\">Poll outbox</button> <button id=\"ack\">Acknowledge current reference</button><p id=\"out\" role=\"status\"></p><script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit\" async defer></script><script>\nconst el=id=>document.getElementById(id);\nlet token='',wid=null,staged={};\nfunction resetRef(){staged={version:1,requestId:crypto.randomUUID(),createdAt:new Date().toISOString(),customerName:'RT QA TEST ONLY STAGE',phone:'8585550101',zip:'92131',service:'essential',measurementAllowed:false,testLead:true};}\nresetRef();\nfunction disable(){token='';el('send').disabled=true;el('conflict').disabled=true;}\nfunction ready(t){token=t;el('send').disabled=false;el('conflict').disabled=false;el('result').textContent='Challenge verified; ready for synthetic request.';}\nel('widget').onclick=()=>{if(!window.turnstile)return;disable();if(wid!==null)turnstile.remove(wid);wid=turnstile.render('#challenge',{sitekey:el('sitekey').value.trim(),action:'quote_request',callback:ready,'expired-callback':disable,'error-callback':disable});el('new').disabled=false;};\nel('new').onclick=()=>{resetRef();el('result').textContent='New synthetic reference ready.';};\nasync function submit(conflict){if(!token)return;const data={...staged,turnstileToken:token};if(conflict)data.zip='92130';disable();let start=performance.now();try{const r=await fetch('/v1/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let j=await r.json();el('result').textContent='HTTP '+r.status+'; '+Math.round(performance.now()-start)+' ms; '+JSON.stringify(j);}catch{el('result').textContent='Network error; no success claimed.';}finally{if(wid!==null)turnstile.reset(wid);}}\nel('send').onclick=()=>submit(false);el('conflict').onclick=()=>submit(true);\nasync function outbox(ack){const token=el('secret').value;try{const req={method:ack?'POST':'GET',headers:{Authorization:'Bearer '+token}};if(ack){req.headers['Content-Type']='application/json';req.body=JSON.stringify({requestId:staged.requestId});}const r=await fetch(ack?'/internal/ack':'/internal/outbox',req);const j=await r.json();const summary=j.leads?{ok:j.ok,count:j.leads.length,matching:j.leads.filter(x=>x.requestId===staged.requestId).length,allSynthetic:j.leads.every(x=>x.payload.testLead===true&&x.payload.measurementAllowed===false)}:j;el('out').textContent='HTTP '+r.status+'; '+JSON.stringify(summary);}catch{el('out').textContent='Network error.';}}\nel('poll').onclick=()=>outbox(false);el('ack').onclick=()=>outbox(true);\n</script></body></html>",{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});
  if(path==='/v1/quote'){
   origin=stageOrigin(request,env);if(!origin)reject(403,'origin_not_allowed');
   return await acceptQuote(request,env,origin,verifyToken);
  }
  if(path==='/internal/outbox')return await poll(request,env);
  if(path==='/internal/ack')return await ack(request,env);
  reject(404,'not_found');
 }catch(e){
  // Never return exception strings or log body/phone/name/email/attribution.
  return reply(e instanceof Reject?e.status:503,{ok:false,code:e instanceof Reject?e.code:'temporarily_unavailable'},origin);
 }
}
export default {fetch(request,env){return handleRequest(request,env);}};
