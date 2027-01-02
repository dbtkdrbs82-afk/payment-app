import {EventError, UUID,loadEvent,quoteCart,makeRestReader} from './nxg-event-core.js';
import {AdminEventError,requireMaster,sameOrigin,eventEnvironment} from './nxg-event-admin-core.js';
const uuid=v=>typeof v==='string'&&UUID.test(v);
export function rpcClient(base,key,fetcher=fetch){
 const root=String(base).replace(/\/$/,'')+'/rest/v1/rpc/';
 return async (name,params)=>{
  const response=await fetcher(root+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(params),cache:'no-store'});
  if(!response.ok){
   // Only this explicit pre-authentication capacity refusal is exposed.
   if(name==='nxg_event_checkout_operational'){const error=await response.json().catch(()=>null);if(error?.message==='행사장 PG 승인 한도 또는 전용 MID 확인 필요')throw new EventError(409,'현재 행사장 결제 가능 한도를 확인 중입니다. 관리자에게 문의해 주세요.');}
   throw new EventError(409,'상품·행사장 상태 또는 저장 정보를 다시 확인해 주세요.');
  }
  return response.json();
 };
}
export function makeOrderHandler({read,rpc,enabled=true,production=false,secret,allowedOrigins,store}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(!enabled)return res.status(404).json({error:'테스트 기능 비활성'});
  if(req.method!=='POST')return res.status(405).json({error:'POST 요청만 가능합니다.'});
  try{
   if(production){await requireMaster(req.headers,secret,store);if(!sameOrigin(req.headers,allowedOrigins))throw new AdminEventError(403,'관리자 페이지에서 다시 시도해 주세요.');}
   const id=req.query?.event,body=typeof req.body==='string'?JSON.parse(req.body):req.body;
   if(!uuid(id)||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['items','requestId'].includes(k))||!uuid(body.requestId))throw new EventError(400,'테스트 주문 요청 확인 필요');
   const event=await loadEvent(read,id);
   const quoted=quoteCart(event,body.items);
   const items=body.items.map(x=>({productId:String(x.productId),quantity:x.quantity}));
   const result=await rpc('nxg_event_create_test_order',{p_event_id:id,p_request_id:body.requestId,p_items:items,p_expected_total:quoted.publicQuote.total});
   if(!result||result.status!=='test_pending'||!uuid(result.orderId)||Number(result.total)!==quoted.publicQuote.total)throw new EventError(503,'저장 상태 확인 필요');
   return res.status(200).json({orderId:result.orderId,total:Number(result.total),groups:quoted.publicQuote.groups,status:'test_pending'});
  }catch(e){return res.status(e instanceof EventError||e instanceof AdminEventError?e.status:e instanceof SyntaxError?400:503).json({error:e instanceof EventError||e instanceof AdminEventError?e.message:'테스트 주문 확인 필요'});}
 };
}
function mask(mid){return mid?'••••'+String(mid).slice(-4):'사용 불가'}
export function makePgStore(read,rpc){
 return {
  async actor(session){const rows=await read('admin_users',{select:'id,login_id,role,status',id:'eq.'+session.id,login_id:'eq.'+session.login_id,status:'eq.사용중'});return rows[0]||null},
  async event(id){const rows=await read('nxg_event_groups',{select:'id,name,status',id:'eq.'+id});return rows[0]||null},
  async config(id){
   const slots=await read('nxg_event_pg_candidates',{select:'id,pool_mid_id,monthly_limit,created_at',event_id:'eq.'+id,order:'created_at.asc,id.asc'});
   const allCandidates=await read('nxg_event_pg_candidates',{select:'pool_mid_id'});
   const used=new Set(allCandidates.map(x=>String(x.pool_mid_id)));
   // MID only; MKEY is never selected or sent. No live assignment; no pool mutation.
   const pool=await read('korpay_mid_pool',{select:'id,mid,mid_type,settlement_cycle',mid_type:'eq.pg',order:'created_at.asc,id.asc'});
   const byId=new Map(pool.map(p=>[String(p.id),p]));
   const available=pool.filter(p=>!used.has(String(p.id))&&['1일','3일'].includes(p.settlement_cycle)).map(p=>({id:p.id,maskedMid:mask(p.mid),cycle:p.settlement_cycle}));
   const candidateSlots=slots.map(s=>{const p=byId.get(String(s.pool_mid_id));return {id:s.id,maskedMid:mask(p?.mid),cycle:p?.settlement_cycle||null,monthlyLimit:Number(s.monthly_limit),available:Boolean(p),status:'candidate'}});
   const allOrders=await read('nxg_event_test_orders',{select:'id,total_amount,status,created_at',event_id:'eq.'+id,order:'created_at.desc,id.desc'});
   const orders=allOrders.slice(0,20);
   const allocations=orders.length?await read('nxg_event_test_allocations',{select:'order_id,merchant_name,amount,status',order_id:'in.('+orders.map(o=>o.id).join(',')+')',order:'merchant_name.asc,id.asc'}):[];
   return {slots:candidateSlots,pool:available,orders:orders.map(o=>({id:o.id,total:Number(o.total_amount),status:o.status,createdAt:o.created_at,allocations:allocations.filter(a=>a.order_id===o.id).map(a=>({name:a.merchant_name,amount:Number(a.amount),status:a.status}))}))};
  },
  async add(event,id){return rpc('nxg_event_pg_candidate_save',{p_event_id:event,p_pool_mid_id:id})},
  async remove(event,id){return rpc('nxg_event_pg_candidate_remove',{p_event_id:event,p_id:id})}
 };
}
export function makePgHandler({store,secret,allowedOrigins,enabled=true,operationEnabled=false,operationEventId=null}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(!enabled)return res.status(404).json({error:'테스트 기능 비활성'});
  try{
   await requireMaster(req.headers,secret,store);
   const id=req.query?.event;if(!uuid(id))throw new AdminEventError(400,'행사장 확인 필요');
   const event=await store.event(id);if(!event||!['draft','test','active','closed'].includes(event.status))throw new AdminEventError(404,'테스트 행사장 확인 필요');
   if(req.method==='GET')return res.status(200).json(await store.config(id));
   if(req.method!=='POST')return res.status(405).json({error:'허용되지 않은 요청'});
   if(!sameOrigin(req.headers,allowedOrigins))throw new AdminEventError(403,'관리자 페이지에서 다시 시도해 주세요.');
   const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['action','id'].includes(k))||!uuid(body.id)||!['add','remove'].includes(body.action))throw new AdminEventError(400,'PG 후보 정보 확인 필요');
   if(body.action==='add'&&!(['draft','test'].includes(event.status)||(event.status==='active'&&operationEnabled&&(!operationEventId||id===operationEventId))))throw new AdminEventError(409,'종료된 행사장입니다.');
   if(body.action==='add')await store.add(id,body.id);else await store.remove(id,body.id);
   return res.status(200).json({success:true,mode:'candidate-only'});
  }catch(e){return res.status(e instanceof EventError||e instanceof AdminEventError?e.status:e instanceof SyntaxError?400:503).json({error:e instanceof EventError||e instanceof AdminEventError?e.message:'PG 후보 조회 또는 변경 확인 필요'});}
 };
}
export function runtime(env){
 const cfg=eventEnvironment(env);
 const base=env.SUPABASE_URL||env.VITE_SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,secret=env.ADMIN_SESSION_SECRET;
 if(!cfg.enabled)return {enabled:false};
 if(!base||!key||(cfg.production&&!secret))throw new EventError(503,'테스트 연결 설정 확인 필요');
 const read=makeRestReader(base,key),rpc=rpcClient(base,key);
 return {...cfg,read,rpc,secret,store:makePgStore(read,rpc)};
}
