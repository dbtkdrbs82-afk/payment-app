import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('verified event approval creates one order per actual merchant allocation with existing number and payment id',()=>{
 const sql=read('sql/10_event_merchant_orders.sql');
 assert.match(sql,/mode='operational' AND status='approved'/);
 assert.match(sql,/nxg_event_order_allocation_unique/);
 assert.match(sql,/public\.get_next_call_number\(r.merchant_id\)/);
 assert.match(sql,/x.merchant_id=a.merchant_id AND x.amount=a.amount/);
 assert.match(sql,/r.linked_payment_id,r.internal_order_ref/);
 assert.match(sql,/'접수','결제완료'/);
 assert.match(sql,/v_item_total<>r.amount/);
 assert(!/INSERT INTO public\.payments|UPDATE public\.payments|DELETE FROM public\.orders/i.test(sql));
});
test('existing desktop and mobile merchant screens use ordinary orders and safe exact event payment association',()=>{
 const main=read('src/main.ts'),mobile=read('src/merchant-app.ts');
 for(const s of [main,mobile]){
  assert.match(s,/Number\(payment.id\) === Number\(order.payment_id\) && payment.nxg_event_allocation_id === order.nxg_event_allocation_id/);
  assert.match(s,/행사장 통합결제는 본사에서 실제 원거래 영수증/);
 }
 assert.match(main,/selectedOrder\?\.nxg_event_allocation_id \? 'none'/);
 assert.match(main,/paymentLookup\.eq\('id', Number\(order.payment_id\)\)\.eq\('merchant_id', Number\(order.merchant_id\)\)/);
 assert.match(mobile,/order.nxg_event_allocation_id \? 'hidden style="display:none" disabled'/);
});
test('existing merchant push for event uses exact paid allocation, ordinary merchant filters retained',()=>{
 const s=read('api/merchant-push-send.ts');
 assert.match(s,/if \(!order.nxg_event_allocation_id\)/);
 assert.match(s,/merchantQuery\.in\('merchant_type', \['일반매장','수기결제','테이블오더'\]\)/);
 assert.match(s,/\.eq\('nxg_event_allocation_id', order.nxg_event_allocation_id\)/);
 assert.match(s,/\.eq\('amount', Number\(order.total_amount\)\)\.eq\('status','paid'\)/);
 assert.match(s,/age > 15 \* 60 \* 1000/);
});
