import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {eventReceiptPath} from './nxg-event-pickup.js';
import {AdminEventError,requireMaster,sameOrigin} from './nxg-event-admin-core.js';
import {EventError,UUID,loadEvent,quoteCart} from './nxg-event-core.js';
import {runtime,makePgStore} from './nxg-event-order-core.js';
const text=v=>typeof v==='string'?v.trim():'';
const validUuid=v=>typeof v==='string'&&UUID.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const validAmount=v=>Number.isSafeInteger(Number(v))&&Number(v)>=100;
const safeDate=v=>{
 const t=text(v);
 if(/^\d{14}$/.test(t))return `${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)}T${t.slice(8,10)}:${t.slice(10,12)}:${t.slice(12,14)}+09:00`;
 if(t&&Number.isFinite(Date.parse(t)))return new Date(t).toISOString();
 return null;
};
export function ediDate(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const v=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return v.year+v.month+v.day+v.hour+v.minute+v.second;
}
export function pilotConfig(env){
 const cfg=runtime(env);
 if(!cfg.enabled)return {enabled:false};
 // Separate activation after approval of the dedicated MID and its return/noti route.
 // Default: status inspection only; no allocation, preparation, or provider request.
 const maxAmount=cfg.production?2123:Number(env.NXG_EVENT_PILOT_MAX_AMOUNT);
 const testEventId=cfg.production?'3d77b815-6539-4d28-993e-b97af1c5c401':null;
 let returnUrl=null;
 try{const u=new URL(env.SUPABASE_URL||env.VITE_SUPABASE_URL);if(u.protocol==='https:'&&/^[a-z0-9-]+\.supabase\.co$/i.test(u.hostname))returnUrl=u.origin+'/functions/v1/nxg-event-pilot-return';}catch{}
 const live=Boolean(returnUrl)&&(cfg.production?env.NXG_EVENT_PRODUCTION_PILOT_ENABLED==='1':env.NXG_EVENT_PILOT_ENABLED==='1'&&env.VERCEL_GIT_COMMIT_REF==='feature/nxg-event-test-20270101'&&Number.isSafeInteger(maxAmount)&&maxAmount>=100);
 return {...cfg,live,maxAmount,testEventId,returnUrl,store:makePgStore(cfg.read,cfg.rpc)};
}
export function sdkData(row,token,returnUrl,now=new Date(),operational=false){
 const amount=Number(row?.amount),mid=text(row?.mid),mkey=text(row?.mkey),order=text(row?.pgOrderNo);
 if(!validAmount(amount)||!mid||!mkey||!/^NXGEVT[0-9a-f]{32}$/.test(order)||!(/^[0-9a-f]{32}$/.test(token)))throw new Error('Invalid payment preparation');
 const date=ediDate(now);
 // The hosted PG SDK needs the public merchant identifier and signed amount.
 // MKEY never leaves the server.
 return {merchantId:mid,productName:operational?(text(row.eventName)||'NXG 행사장 주문').slice(0,80):'NXG 행사장 결제 테스트',orderNumber:order,amount,payMethod:'card',returnUrl,ediDate:date,hashKey:hash(mid+date+String(amount)+mkey),customerName:operational?'행사장 고객':'NXG 행사장 테스트',reserved:token,language:'ko'};
}
function input(req){
 if(typeof req.body==='string'){
  if(String(req.headers?.['content-type']||'').includes('application/x-www-form-urlencoded')||!req.body.trim().startsWith('{'))return Object.fromEntries(new URLSearchParams(req.body));
  return JSON.parse(req.body);
 }
 return req.body;
}
function err(e){return e instanceof AdminEventError||e instanceof EventError?e.message:'행사장 실승인 테스트 확인 필요';}
function headers(res){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');}
export function makePilotAdmin({enabled,live,operationEnabled=false,operationEventId=null,maxAmount,testEventId=null,origin,returnUrl,allowedOrigins,secret,store,rpc}){
 return async function handler(req,res){
  headers(res);
  if(!enabled)return res.status(404).json({error:'테스트 기능 비활성'});
  try{
   await requireMaster(req.headers,secret,store);
   const event=req.query?.event;if(!validUuid(event))throw new AdminEventError(400,'행사장 확인 필요');
   const e=await store.event(event),eventLive=live&&(!testEventId||event===testEventId);if(!e)throw new AdminEventError(404,'행사장 확인 필요');
   if(req.method==='GET'){
    const out=await rpc('nxg_event_pilot_status',{p_event_id:event});
    return res.status(200).json({live:Boolean(eventLive),maxAmount:eventLive?maxAmount:null,slot:out.slot,slots:out.slots||[out.slot].filter(Boolean),payments:out.payments,operational:Boolean(operationEnabled),eventStatus:e.status});
   }
   if(req.method!=='POST')return res.status(405).json({error:'POST 요청만 가능합니다.'});
   if(!sameOrigin(req.headers,allowedOrigins))throw new AdminEventError(403,'관리자 페이지에서 다시 시도해 주세요.');
   if(!((eventLive&&e.status==='test')||(operationEnabled&&(['draft','test'].includes(e.status)||(e.status==='active'&&(!operationEventId||event===operationEventId))))))throw new AdminEventError(409,'행사장 PG 등록 가능 상태 확인 필요');
   const body=input(req);
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['action','id','confirm'].includes(k))||!validUuid(body.id)||body.confirm!==true)throw new AdminEventError(400,'테스트 요청 확인 필요');
   if(body.action==='bind'){
    const out=await rpc('nxg_event_pilot_bind',{p_event_id:event,p_candidate_id:body.id});
    return res.status(200).json({success:true,slot:out});
   }
   if(body.action==='prepare'&&(!eventLive||e.status!=='test'))throw new AdminEventError(409,'운영 결제는 고객 QR에서 진행합니다.');
   if(body.action!=='prepare')throw new AdminEventError(400,'테스트 요청 확인 필요');
   // Random one-use order number and callback secret; the browser cannot choose MID or amount.
   const pgOrder='NXGEVT'+randomUUID().replace(/-/g,''),token=randomBytes(16).toString('hex');
   const row=await rpc('nxg_event_pilot_prepare',{p_event_id:event,p_order_id:body.id,p_pg_order_no:pgOrder,p_token_hash:hash(token),p_max_amount:maxAmount});
   return res.status(200).json({success:true,paymentData:sdkData(row,token,returnUrl)});
  }catch(e){return res.status(e instanceof AdminEventError||e instanceof EventError?e.status:e instanceof SyntaxError?400:503).json({error:err(e)});}
 };
}
export function approvedFields(result,expected){
 if(text(result?.resultCode)!=='3001'||text(result?.merchantId)!==expected.mid||text(result?.orderNumber)!==expected.orderNo||Number(result?.amount)!==expected.amount)return null;
 const tid=text(result.tid),approval=text(result.card?.approvalNumber),approvedAt=safeDate(result.approvedAt);
 if(!tid||tid.length>200||!approval||approval.length>100||!approvedAt)return null;
 return {tid,approval,approvedAt};
}
function reply(res,status,headline,detail,operational=false,receipt=null){
 headers(res);
 res.setHeader('Content-Type','text/html; charset=utf-8');
 // All displayed strings are fixed server messages; no raw PG response/card data is shown.
 return res.status(status).send('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;padding:24px"><h2>'+headline+'</h2><p>'+detail+'</p><p>'+(operational?'NXG PICK 행사장':'기존 가맹점 결제·정산에는 반영되지 않는 본사 테스트입니다.')+'</p>'+(receipt?'<a href="'+receipt+'">주문번호 · 고객 호출 알림 확인</a><script>location.replace('+JSON.stringify(receipt)+')</script>':'')+'</body></html>');
}
export function makePilotReturn({enabled,live,rpc,fetcher=fetch,operational=false,pickupSecret=process.env.NXG_PUSH_WEBHOOK_SECRET}){
 return async function handler(req,res){
  if(!enabled||!live)return reply(res,404,'실승인 테스트 비활성','관리자에게 확인해 주세요.');
  if(req.method!=='POST')return reply(res,405,'요청 확인 필요','POST 요청만 허용됩니다.');
  let lockId;
  try{
   const b=input(req),mid=text(b?.merchantId),orderNo=text(b?.orderNumber),token=text(b?.reserved),key=text(b?.paymentKey),amount=Number(b?.amount);
   if(text(b?.resultCode)!=='0000'||!mid||mid.length>150||!/^NXGEVT[0-9a-f]{32}$/.test(orderNo)||!(/^[0-9a-f]{32}$/.test(token))||!key||key.length>500||!validAmount(amount))return reply(res,400,'카드 인증 확인 필요','승인하지 않았습니다. 결제내역을 먼저 확인해 주세요.');
   const locked=await rpc('nxg_event_pilot_lock',{p_pg_order_no:orderNo,p_mid:mid,p_amount:amount,p_token_hash:hash(token)});
   if(locked.status==='approved')return reply(res,200,operational?'결제 완료':'테스트 승인 확인 완료','이미 승인된 주문입니다. 다시 결제하지 마세요.',operational,operational?eventReceiptPath(orderNo,pickupSecret):null);
   if(locked.status!=='confirming'||!validUuid(locked.id))return reply(res,409,'결제 상태 확인 필요','중복 승인하지 않습니다. 본사에서 거래내역을 확인해 주세요.');
   lockId=locked.id;
   // Known existing Korpay SDK confirmation endpoint. Never change MID/amount or retry
   // a confirmation after timeout/uncertain result. One authenticated transaction.
   const response=await fetcher('https://payments.korpay.com/v1/payments/confirm?paymentKey='+encodeURIComponent(key),{method:'POST',headers:{Accept:'application/json','User-Agent':'NXG-Korpay-Confirm/1.0'},signal:AbortSignal.timeout(20000),redirect:'error'});
   const result=await response.json().catch(()=>null);
   const approved=response.ok?approvedFields(result,{mid,orderNo,amount}):null;
   if(!approved){
    await rpc('nxg_event_pilot_finish',{p_id:lockId,p_status:'review',p_tid:null,p_approval:null,p_approved_at:null});
    return reply(res,502,'승인 확인 필요','코페이 거래내역을 조회해 주세요. 재결제하지 마세요.');
   }
   const saved=await rpc('nxg_event_pilot_finish',{p_id:lockId,p_status:'approved',p_tid:approved.tid,p_approval:approved.approval,p_approved_at:approved.approvedAt});
   if(saved!==true)throw Error('Save not confirmed');
   return reply(res,200,operational?'카드 결제 완료':'테스트 카드 승인 완료',operational?'행사장 주문을 접수했습니다.':'실제 승인 결과를 검증해 행사장 테스트 원장에 저장했습니다. 본사에서 결제내역을 확인한 후 취소해 주세요.',operational,operational?eventReceiptPath(orderNo,pickupSecret):null);
  }catch{
   if(lockId){try{await rpc('nxg_event_pilot_finish',{p_id:lockId,p_status:'review',p_tid:null,p_approval:null,p_approved_at:null});}catch{}}
   return reply(res,502,'결제 상태 확인 필요','승인 여부가 불확실합니다. 코페이 거래내역을 확인하고 재결제하지 마세요.');
  }
 };
}

// Public operating-event checkout. No manager session is required for a customer.
// The active event, server-side product prices, assigned MID, amount and lock are authoritative.
export function makeOperationalCheckout({enabled,operationEnabled,operationEventId=null,allowedOrigins=[],read,rpc,pickupSecret=process.env.NXG_PUSH_WEBHOOK_SECRET}){
 return async(req,res)=>{
  headers(res);
  if(!enabled||!operationEnabled)return res.status(404).json({error:'행사장 결제가 아직 준비되지 않았습니다.'});
  if(req.method!=='POST')return res.status(405).json({error:'POST 요청만 가능합니다.'});
  if(!sameOrigin(req.headers,allowedOrigins))return res.status(403).json({error:'행사장 주문 페이지에서 다시 시도해 주세요.'});
  try{
   const eventId=req.query?.event,action=req.query?.action,body=input(req);
   if(operationEventId&&eventId!==operationEventId)throw new EventError(404,'운영 행사장을 확인해 주세요.');
   if(!validUuid(eventId)||!body||typeof body!=='object'||Array.isArray(body)||!validUuid(body.requestId))throw new EventError(400,'주문 정보 확인 필요');
   if(action==='checkout-status'){
    if(Object.keys(body).some(k=>!['requestId','orderId'].includes(k))||(body.orderId!==undefined&&!validUuid(body.orderId)))throw new EventError(400,'주문 정보 확인 필요');
    const row=await rpc('nxg_event_customer_status',{p_event_id:eventId,p_request_id:body.requestId,p_order_id:body.orderId||null});
    if(!row)throw new EventError(404,'주문 확인 필요');
    const receipt=row.status==='paid'?eventReceiptPath(row.orderId,pickupSecret):null;
    return res.status(200).json({orderId:row.orderId,status:row.status,total:Number(row.total),...(receipt?{pickupUrl:receipt}:{})});
   }
   if(action!=='checkout' || Object.keys(body).some(k=>!['requestId','items','expectedTotal'].includes(k)))throw new EventError(400,'주문 내용 확인 필요');
   const index=await loadEvent(read,eventId,true);
   if(index.status!=='active')throw new EventError(409,'운영 중인 행사장이 아닙니다.');
   const quote=quoteCart(index,body.items);
   if(!Number.isSafeInteger(body.expectedTotal)||body.expectedTotal!==quote.publicQuote.total)throw new EventError(409,'상품 가격이 변경됐습니다. 메뉴와 금액을 다시 확인해 주세요.');
   const pgOrder='NXGEVT'+randomUUID().replace(/-/g,''),token=randomBytes(16).toString('hex');
   const row=await rpc('nxg_event_checkout_operational',{p_event_id:eventId,p_request_id:body.requestId,p_items:body.items.map(x=>({productId:String(x.productId),quantity:x.quantity})),p_expected_total:quote.publicQuote.total,p_pg_order_no:pgOrder,p_token_hash:hash(token)});
   if(!validUuid(row?.orderId)||Number(row.total)!==quote.publicQuote.total)throw new EventError(409,'주문 금액 확인 필요.');
   const returnUrl=req.headers.origin+'/api/nxg-event-payment-return';
   const paymentData=sdkData(row,token,returnUrl,new Date(),true);
   if(paymentData.amount!==quote.publicQuote.total)throw new EventError(409,'주문 금액 확인 필요.');
   return res.status(200).json({orderId:row.orderId,total:row.total,paymentData});
  }catch(e){return res.status(e instanceof EventError?e.status:e instanceof SyntaxError?400:503).json({error:e instanceof EventError?e.message:'주문 및 결제 상태를 확인해 주세요. 재결제하지 마세요.'});}
 };
}
