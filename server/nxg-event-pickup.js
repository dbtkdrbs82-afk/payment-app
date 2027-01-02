import {createHmac,timingSafeEqual} from 'node:crypto';

const UUID_PATTERN='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const isEventAllocationRef=x=>typeof x==='string'&&new RegExp('^NXGEVTALLOC-'+UUID_PATTERN+'$').test(x);
export const isEventReceiptRef=x=>typeof x==='string'&&new RegExp('^(?:NXGEVT[0-9a-f]{32}|'+UUID_PATTERN+')$').test(x);
const sig=(secret,scope,ref)=>createHmac('sha256',secret).update(scope+':'+ref).digest('hex');
export function eventReceiptPath(ref,secret=process.env.NXG_PUSH_WEBHOOK_SECRET){
 if(!secret||!isEventReceiptRef(ref))return null;
 return '/customer-pickup/event.html#'+ref+'.'+sig(secret,'nxg-event-receipt-v1',ref);
}
export function validEventReceipt(ref,proof,secret=process.env.NXG_PUSH_WEBHOOK_SECRET){
 if(!secret||!isEventReceiptRef(ref)||typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return false;
 return timingSafeEqual(Buffer.from(proof),Buffer.from(sig(secret,'nxg-event-receipt-v1',ref)));
}
export function eventClaimHash(ref,secret=process.env.NXG_PUSH_WEBHOOK_SECRET){
 if(!secret||!isEventAllocationRef(ref))throw Error('Event claim unavailable');
 return sig(secret,'nxg-event-pickup-claim-v1',ref);
}
const ageOk=(time,now)=>{const age=now-Date.parse(time);return Number.isFinite(age)&&age>=-60000&&age<=86400000};
const matches=(a,o,p,parent)=>a&&o&&p&&parent&&
 String(a.order_id)===String(parent.order_id)&&String(a.merchant_id)===String(o.merchant_id)&&String(o.merchant_id)===String(p.merchant_id)&&
 String(o.nxg_event_allocation_id)===String(a.id)&&String(p.nxg_event_allocation_id)===String(a.id)&&String(p.nxg_event_approval_id)===String(parent.id)&&
 String(o.payment_id)===String(p.id)&&o.pg_order_id==='NXGEVTALLOC-'+a.id&&p.order_id===o.pg_order_id&&
 Number(a.amount)>0&&Number(a.amount)===Number(o.total_amount)&&Number(o.total_amount)===Number(p.amount);
export const eventOrderMatches=matches;
export const eventOrderPaid=(a,o,p)=>a.status==='paid'&&o.payment_status==='결제완료'&&o.order_status!=='취소완료'&&p.status==='paid';
export const eventOrderReady=o=>o.order_status==='완료'&&Boolean(o.last_called_at)&&Number.isFinite(Date.parse(o.last_called_at));
async function rows(query){const r=await query;if(r.error)throw Error('Event order lookup failed');return r.data||[];}
export async function loadEventPickup(db,ref,now=Date.now()){
 if(!isEventReceiptRef(ref))return null;
 const parents=await rows(db.from('nxg_event_pilot_payments').select('id,order_id,amount,approved_at,mode,status').eq(ref.startsWith('NXGEVT')?'pg_order_no':'order_id',ref).eq('mode','operational').eq('status','approved').limit(2));
 if(parents.length!==1||!ageOk(parents[0].approved_at,now))return null;
 const parent=parents[0];
 const allocations=await rows(db.from('nxg_event_test_allocations').select('id,order_id,merchant_id,merchant_name,amount,status').eq('order_id',parent.order_id).order('merchant_id'));
 if(!allocations.length||allocations.reduce((n,a)=>n+Number(a.amount),0)!==Number(parent.amount))return null;
 const ids=allocations.map(a=>a.id);
 const [orders,payments]=await Promise.all([
  rows(db.from('orders').select('id,merchant_id,pg_order_id,payment_id,nxg_event_allocation_id,order_no,call_number,items,total_amount,payment_status,order_status,last_called_at,created_at').in('nxg_event_allocation_id',ids)),
  rows(db.from('payments').select('id,merchant_id,nxg_event_allocation_id,nxg_event_approval_id,order_id,amount,status').in('nxg_event_allocation_id',ids))
 ]);
 if(orders.length!==ids.length||payments.length!==ids.length)return null;
 const entries=allocations.map(a=>({allocation:a,order:orders.find(o=>o.nxg_event_allocation_id===a.id),payment:payments.find(p=>p.nxg_event_allocation_id===a.id)}));
 if(entries.some(e=>!matches(e.allocation,e.order,e.payment,parent)))return null;
 return {parent,entries};
}
export async function verifiedEventCall(db,o,p,now=Date.now()){
 if(!o||!p||!isEventAllocationRef(o.pg_order_id))return false;
 const [allocations,parents]=await Promise.all([
  rows(db.from('nxg_event_test_allocations').select('id,order_id,merchant_id,amount,status').eq('id',o.nxg_event_allocation_id).limit(2)),
  rows(db.from('nxg_event_pilot_payments').select('id,order_id,approved_at,mode,status').eq('id',p.nxg_event_approval_id).eq('mode','operational').eq('status','approved').limit(2))
 ]);
 return allocations.length===1&&parents.length===1&&ageOk(parents[0].approved_at,now)&&matches(allocations[0],o,p,parents[0])&&eventOrderPaid(allocations[0],o,p);
}

// Re-arm a previously sent event notification only for a newly recorded merchant call.
// A duplicate request or an older call must not enqueue another notification.
export async function rearmEventPickup(db,claim,order,details,now=Date.now()){
 if(!claim||!order||!isEventAllocationRef(order.pg_order_id)||claim.pg_order_id!==order.pg_order_id||
    Number(claim.merchant_id)!==Number(order.merchant_id)||Number(claim.order_id)!==Number(order.id)||!eventOrderReady(order))return false;
 const called=Date.parse(order.last_called_at), previous=claim.ready_at?Date.parse(claim.ready_at):null;
 if(!Number.isFinite(called)||Math.abs(now-called)>600000||(previous!==null&&(!Number.isFinite(previous)||called<=previous)))return false;
 // Advance to the exact call timestamp. Compare-and-set prevents duplicate HTTP calls
 // from re-arming a notification that was already sent for this particular press.
 const next=new Date(called).toISOString();
 let q=db.from('customer_pickup_push_claims').update({...details,ready_at:next})
  .eq('pg_order_id',order.pg_order_id).eq('merchant_id',order.merchant_id).eq('order_id',order.id)
  .gt('expires_at',new Date(now).toISOString());
 q=claim.ready_at?q.eq('ready_at',claim.ready_at):q.is('ready_at',null);
 const changed=await q.select('order_id');
 if(changed.error)throw Error('Event call update failed');
 if(changed.data?.length!==1)return false;
 // Pending/sending subscriptions are not reset. Existing delivery still obtains
 // its per-device pending -> sending lock.
 const reset=await db.from('customer_pickup_push_subscriptions').update({status:'pending',sent_at:null})
  .eq('order_id',order.id).in('status',['sent','failed']).gt('expires_at',new Date(now).toISOString());
 if(reset.error)throw Error('Event recall queue update failed');
 return true;
}
