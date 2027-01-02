import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {rearmEventPickup} from '../server/nxg-event-pickup.js';
const now=Date.now(),stamp=offset=>new Date(now+offset).toISOString();
const ref='NXGEVTALLOC-11111111-1111-4111-8111-111111111111';
const claim={pg_order_id:ref,merchant_id:42,order_id:90,ready_at:stamp(-60000),expires_at:stamp(3600000)};
const order={pg_order_id:ref,merchant_id:42,id:90,order_status:'완료',last_called_at:stamp(-1000)};
function fake(){
 const data={customer_pickup_push_claims:[{...claim}],customer_pickup_push_subscriptions:[
  {order_id:90,endpoint_hash:'A',status:'sent',sent_at:stamp(-59900),expires_at:stamp(3600000)},
  {order_id:90,endpoint_hash:'B',status:'failed',sent_at:null,expires_at:stamp(3600000)},
  {order_id:90,endpoint_hash:'C',status:'sending',sent_at:null,expires_at:stamp(3600000)},
  {order_id:90,endpoint_hash:'D',status:'sent',sent_at:stamp(-59900),expires_at:stamp(-1)},
  {order_id:91,endpoint_hash:'E',status:'sent',sent_at:stamp(-59900),expires_at:stamp(3600000)}
 ]};const changes=[];
 const db={from(table){let found=data[table],patch;return {update(v){patch=v;return this},eq(k,v){found=found.filter(r=>r[k]===v);return this},is(k,v){return this.eq(k,v)},in(k,v){found=found.filter(r=>v.includes(r[k]));return this},gt(k,v){found=found.filter(r=>r[k]>v);return this},select(){return this},then(resolve){for(const r of found)Object.assign(r,patch);changes.push({table,count:found.length});return Promise.resolve(resolve({data:found,error:null}))}}}};
 return {data,db,changes};
}
test('new event merchant call re-arms sent and failed devices for only the exact order',async()=>{
 const {db,data,changes}=fake();const list=data.customer_pickup_push_subscriptions;
 assert(await rearmEventPickup(db,claim,order,{merchant_name:'매장'},now));
 assert.equal(data.customer_pickup_push_claims[0].ready_at,order.last_called_at);
 assert.deepEqual(list.map(x=>x.status),['pending','pending','sending','sent','sent']);
 // Simulate successful first recall delivery.
 list[0].status='sent';list[0].sent_at=now;
 assert(!await rearmEventPickup(db,{...data.customer_pickup_push_claims[0]},order,{},now));
 assert.equal(list[0].status,'sent');
 // An identical delayed request with the old claim loses the CAS.
 assert(!await rearmEventPickup(db,claim,order,{},now));
 assert.equal(list[0].status,'sent');
 const later={...order,last_called_at:stamp(1000)};
 assert(await rearmEventPickup(db,{...data.customer_pickup_push_claims[0]},later,{},now+1000));
 assert.equal(list[0].status,'pending');
 assert.equal(changes.filter(x=>x.table==='customer_pickup_push_subscriptions').length,2);
});
test('ordinary order, mismatched merchant, expired or older call never re-arm',async()=>{
 for(const o of [{...order,pg_order_id:'KORPAY420123456789ABC'},{...order,merchant_id:43},{...order,id:91},{...order,order_status:'접수'},{...order,last_called_at:stamp(-1200000)},{...order,last_called_at:stamp(-61000)}]){
  const {db,changes}=fake();assert.equal(await rearmEventPickup(db,claim,o,{},now),false);assert.equal(changes.length,0);
 }
});
test('push worker re-notifies only event allocation alerts with the existing notification tag',async()=>{
 const handlers={};const options=[];
 const context={self:{addEventListener(name,fn){handlers[name]=fn},registration:{showNotification(title,opts){options.push(opts);return Promise.resolve()}}}};
 vm.runInNewContext(fs.readFileSync('public/customer-pickup/sw.js','utf8'),context);
 const run=pg=>handlers.push({data:{json:()=>({title:'준비 완료',body:'주문 1번',tag:'nxg-pickup-90',url:'/customer-pickup/status.html#'+pg+'.'+'a'.repeat(64)})},waitUntil(){}});
 run(ref);run(ref);run('KORPAY420123456789ABC');run('https://invalid.example');
 assert.equal(options.length,3);assert.equal(options[0].renotify,true);assert.equal(options[1].renotify,true);assert.equal(options[0].tag,options[1].tag);assert.equal(options[2].renotify,false);
});
