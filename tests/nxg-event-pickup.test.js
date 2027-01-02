import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {eventReceiptPath,validEventReceipt,isEventAllocationRef,eventClaimHash,loadEventPickup,verifiedEventCall,eventOrderReady,eventOrderPaid} from '../server/nxg-event-pickup.js';
import {makePilotReturn,makeOperationalCheckout} from '../server/nxg-event-payment-pilot.js';
const secret='unit-test-secret',orderId='22222222-2222-4222-8222-222222222222',pg='NXGEVT'+'a'.repeat(32),now=Date.now();
const parent={id:'parent',order_id:orderId,pg_order_no:pg,amount:1123,mode:'operational',status:'approved',approved_at:new Date(now).toISOString()};
const alloc=[{id:'11111111-1111-4111-8111-111111111111',order_id:orderId,merchant_id:40,merchant_name:'A',amount:1000,status:'paid'},{id:'33333333-3333-4333-8333-333333333333',order_id:orderId,merchant_id:42,merchant_name:'B',amount:123,status:'paid'}];
const orders=alloc.map((a,i)=>({id:100+i,merchant_id:a.merchant_id,pg_order_id:'NXGEVTALLOC-'+a.id,payment_id:200+i,nxg_event_allocation_id:a.id,total_amount:a.amount,payment_status:'결제완료',order_status:i?'접수':'완료',last_called_at:i?null:new Date(now).toISOString()}));
const payments=alloc.map((a,i)=>({id:200+i,merchant_id:a.merchant_id,order_id:orders[i].pg_order_id,nxg_event_allocation_id:a.id,nxg_event_approval_id:parent.id,amount:a.amount,status:'paid'}));
function fake(overrides={}){
 const tables={nxg_event_pilot_payments:[parent],nxg_event_test_allocations:alloc,orders,payments,...overrides};
 return {from(table){let data=[...tables[table]];return {select(){return this},eq(k,v){data=data.filter(r=>String(r[k])===String(v));return this},in(k,v){data=data.filter(r=>v.includes(r[k]));return this},limit(n){data=data.slice(0,n);return this},order(){return this},then(resolve){return Promise.resolve(resolve({data,error:null}))}}}}
}
const tok=(p)=>p.split('.').at(-1);
test('행사 주문 서명은 검증된 참조에만 묶이며 다른 주문이나 일반 주문에 사용 불가',()=>{
 for(const ref of [pg,orderId]){const path=eventReceiptPath(ref,secret);assert.match(path,/^\/customer-pickup\/event.html#/);assert(validEventReceipt(ref,tok(path),secret));assert(!validEventReceipt(ref,tok(path),'other'));assert(!validEventReceipt(ref,'a'.repeat(64),secret))}
 assert(!validEventReceipt(orderId,tok(eventReceiptPath(pg,secret)),secret));
 assert.equal(eventReceiptPath('https://bad.example',secret),null);assert.equal(eventReceiptPath(orderId,''),null);
 assert(!isEventAllocationRef('KORPAY123'));assert(isEventAllocationRef(orders[0].pg_order_id));assert.notEqual(eventClaimHash(orders[0].pg_order_id,secret),eventClaimHash(orders[1].pg_order_id,secret));
});
test('통합결제의 전체 매장 및 각 가맹점 호출 상태를 실제 주문·결제 참조로 검증',async()=>{
 for(const ref of [pg,orderId]){const r=await loadEventPickup(fake(),ref,now);assert.equal(r.entries.length,2);assert(eventOrderReady(r.entries[0].order));assert(!eventOrderReady(r.entries[1].order));assert(eventOrderPaid(r.entries[0].allocation,r.entries[0].order,r.entries[0].payment))}
 assert(await verifiedEventCall(fake(),orders[0],payments[0],now));
 assert(!await verifiedEventCall(fake(),orders[0],payments[1],now));
 for(const patch of [{orders:[orders[0]]},{orders:[{...orders[0],merchant_id:42},orders[1]]},{payments:[{...payments[0],amount:999},payments[1]]},{payments:[{...payments[0],nxg_event_approval_id:'other'},payments[1]]},{nxg_event_pilot_payments:[{...parent,status:'review'}]},{nxg_event_pilot_payments:[{...parent,mode:'pilot'}]}]){
  assert.equal(await loadEventPickup(fake(patch),pg,now),null)
 }
 assert.equal(await loadEventPickup(fake(),pg,now+86400001),null);
 assert(!eventOrderPaid(alloc[0],orders[0],{...payments[0],status:'cancelled'}));
});
const res=()=>({setHeader(){},status(n){this.code=n;return this},json(b){this.body=b;return this},send(b){this.body=b;return this}});
test('실승인 완료 혹은 이미 승인된 콜백에서만 고객 주문 링크 발급, 재승인 없음',async()=>{
 const r=res();let provider=0;
 const req={method:'POST',headers:{},body:{resultCode:'0000',merchantId:'MID',orderNumber:pg,reserved:'b'.repeat(32),paymentKey:'AUTH',amount:1123}};
 await makePilotReturn({enabled:true,live:true,operational:true,pickupSecret:secret,rpc:async()=>({status:'approved'}),fetcher:async()=>{provider++;throw Error('unexpected')}})(req,r);
 assert.equal(provider,0);assert.equal(r.code,200);assert(r.body.includes(eventReceiptPath(pg,secret)));
 const denied=res();await makePilotReturn({enabled:true,live:true,operational:true,pickupSecret:secret,rpc:async()=>({status:'review'})})(req,denied);assert.equal(denied.code,409);assert(!denied.body.includes('/customer-pickup/event.html'));
 const normal=res();await makePilotReturn({enabled:true,live:true,operational:false,pickupSecret:secret,rpc:async()=>({status:'approved'})})(req,normal);assert(!normal.body.includes('/customer-pickup/event.html'));
});
test('기존 고객 주문 조회 키로 결제완료 상태에만 재접속 링크 제공',async()=>{
 for(const status of ['paid','review','payment_pending']){
  const r=res();await makeOperationalCheckout({enabled:true,operationEnabled:true,pickupSecret:secret,allowedOrigins:['https://app.nxgsoft.co.kr'],rpc:async()=>({orderId,total:1123,status})})({method:'POST',headers:{origin:'https://app.nxgsoft.co.kr'},query:{event:orderId,action:'checkout-status'},body:{requestId:alloc[0].id,orderId}},r);
  assert.equal(r.code,200);assert.equal(r.body.pickupUrl,status==='paid'?eventReceiptPath(orderId,secret):undefined);
 }
});
test('고객 화면 및 기존 주문 알림 서비스워커 JS 구문 검사',()=>{
 for(const file of ['public/customer-pickup/event.html','public/customer-pickup/status.html']){const html=fs.readFileSync(file,'utf8');assert.doesNotThrow(()=>new vm.Script('(async()=>{'+html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1]+'})()'))}
 const sw=fs.readFileSync('public/customer-pickup/sw.js','utf8');assert.doesNotThrow(()=>new vm.Script(sw));assert(sw.includes('NXGEVTALLOC-'));
});
