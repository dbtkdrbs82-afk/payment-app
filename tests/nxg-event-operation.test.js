import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { makeOperationalCheckout, makePilotReturn, pilotConfig } from '../server/nxg-event-payment-pilot.js';
import { makeHandler } from '../api/nxg-event-test.js';
import { renderAdminPage } from '../server/nxg-event-admin-page.js';
import { renderEventPage } from '../server/nxg-event-page.js';
import { validateSave } from '../server/nxg-event-admin-core.js';
const event='3d77b815-6539-4d28-993e-b97af1c5c401';
const orderId='22222222-2222-4222-8222-222222222222';
const requestId='33333333-3333-4333-8333-333333333333';
const origin='https://app.nxgsoft.co.kr';
const members=[40,42,43].map((merchant_id,i)=>({id:'11111111-1111-4111-8111-11111111111'+i,merchant_id,sort_order:i}));
const merchants=[40,42,43].map(id=>({id,merchant_name:'매장 '+id,status:'운영'}));
const products=members.map((m,i)=>({id:i+1,merchant_id:m.merchant_id,product_name:'메뉴',price:i===1?1111:1000,status:'판매중'}));
const read=async(table)=>({nxg_event_groups:[{id:event,name:'행사장',status:'active'}],nxg_event_group_members:members,merchants,products,nxg_event_test_orders:[{id:orderId,total_amount:3111,status:'paid'}]}[table]||[]);
const req={method:'POST',headers:{origin},query:{event,action:'checkout'},body:{requestId,items:[1,2,3].map(productId=>({productId,quantity:1})),expectedTotal:3111}};
const res=()=>({setHeader(){},status(n){this.code=n;return this},json(b){this.body=b;return this},send(b){this.body=b;return this}});
const mocks=()=>{const calls=[];const rpc=async(name,p)=>{calls.push({name,p});return {orderId,total:3111,mid:'AUTHORIZED-MOCK-MID',mkey:'SERVER-ONLY',amount:3111,pgOrderNo:p.p_pg_order_no,eventName:'행사장'}};
 return {calls,rpc}};
test('운영 상태에서만 고객 결제 활성화, 기본 배포는 비활성',()=>{
 const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_URL:'https://exampleproject.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'dummy',ADMIN_SESSION_SECRET:'dummy'};
 assert.equal(pilotConfig(env).operationEnabled,false);
 assert.equal(pilotConfig({...env,NXG_EVENT_OPERATION_ENABLED:'1',NXG_EVENT_OPERATION_EVENT_ID:event}).operationEnabled,true);
 assert.throws(()=>validateSave({id:event,name:'행사장',status:'active',merchantIds:[40]}));
 assert.equal(validateSave({id:event,name:'행사장',status:'active',merchantIds:[40]},true).status,'active');
});
test('고객 카드 주문: 로그인 없이 3111원 서버 검증, 단일 MID 및 기존 동일 출처 콜백',async()=>{
 const {calls,rpc}=mocks(),r=res();
 await makeOperationalCheckout({enabled:true,operationEnabled:true,allowedOrigins:[origin],read,rpc})(req,r);
 assert.equal(r.code,200);assert.equal(r.body.total,3111);
 assert.equal(r.body.paymentData.amount,3111);assert.equal(r.body.paymentData.returnUrl,origin+'/api/nxg-event-payment-return');
 assert.ok(!JSON.stringify(r.body).includes('SERVER-ONLY'));assert.equal(calls.length,1);
 assert.equal(calls[0].name,'nxg_event_checkout_operational');assert.match(calls[0].p.p_token_hash,/^[0-9a-f]{64}$/);
});
test('비활성·교차 출처·상품 변조·가격 변경·테스트 행사 차단: PG 준비 RPC 없음',async()=>{
 for(const [patch,expected] of [[{op:false},404],[{req:{...req,headers:{origin:'https://evil.invalid'}}},403],[{req:{...req,body:{...req.body,expectedTotal:1}}},409],[{req:{...req,body:{...req.body,mid:'fake'}}},400],[{req:{...req,body:{...req.body,items:[{productId:999,quantity:1}]}}},409],[{read:async(table)=>table==='nxg_event_groups'?[{id:event,name:'행사장',status:'test'}]:read(table)},409]]){
 const {calls,rpc}=mocks(),r=res();
 await makeOperationalCheckout({enabled:true,operationEnabled:patch.op??true,allowedOrigins:[origin],read:patch.read||read,rpc})(patch.req||req,r);
 assert.equal(r.code,expected);assert.equal(calls.length,0);
 }
});
test('운영 고객 QR: 메뉴·결제 버튼, 비로그인 접근, 기존 테스트 버튼 숨김',async()=>{
 const r=res();
 await makeHandler({read,enabled:true,production:true,operationEnabled:true,secret:'dummy',store:{},allowedOrigins:[origin]})({method:'GET',headers:{},query:{event,view:'page'}},r);
 assert.equal(r.code,200);assert.match(r.body,/id="checkout" disabled>모바일 결제/);assert.match(r.body,/id="createOrder" hidden disabled/);
 assert.match(r.body,/https:\/\/payments\.korpay\.com\/js\/korpay-sdk.js/);
 const js=r.body.match(/<script>([\s\S]*?)<\/script>/)[1];assert.doesNotThrow(()=>new vm.Script(js));
 assert(!r.body.includes('행사장 실제 상품 조회 테스트'));
 const normal=renderEventPage(false);assert(!normal.includes('id="checkout" disabled>모바일 결제'));
});
test('관리자 운영 메뉴: 상태 설정, 주문·PG 내역 표시',()=>{
 const html=renderAdminPage(true);assert(html.includes('<option value="active">운영</option>'));assert(html.includes('PG 승인내역'));
 assert(!renderAdminPage(false).includes('<option value="active">운영</option>'));
 assert.doesNotThrow(()=>new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]));
});
test('고객 상태 조회는 이벤트 및 랜덤 주문요청 ID에 묶이고 실제 주문 상태만 제공',async()=>{
 let params;const r=res();
 const handler=makeOperationalCheckout({enabled:true,operationEnabled:true,allowedOrigins:[origin],read:async()=>{throw Error('status uses scoped RPC')},rpc:async(n,p)=>{assert.equal(n,'nxg_event_customer_status');params=p;return {orderId,status:'paid',total:3111}}});
 await handler({...req,query:{event,action:'checkout-status'},body:{requestId,orderId}},r);
 assert.equal(r.code,200);assert.deepEqual(r.body,{orderId,status:'paid',total:3111});
 assert.equal(params.p_request_id,requestId);assert.equal(params.p_order_id,orderId);assert.equal(params.p_event_id,event);
});
test('실제 운영 승인 콜백: PG 승인 전 성공 표시 금지, 승인 검증 후 완료',async()=>{
 const pgNo='NXGEVT'+'a'.repeat(32),token='b'.repeat(32),mid='MOCK-MID';
 const calls=[],r=res();let provider=0;
 const rpc=async(name,p)=>{calls.push({name,p});return name.endsWith('_lock')?{id:orderId,status:'confirming'}:true};
 await makePilotReturn({enabled:true,live:true,operational:true,rpc,fetcher:async()=>{provider++;return {ok:true,json:async()=>({resultCode:'3001',merchantId:mid,orderNumber:pgNo,amount:3111,tid:'mock-transaction',card:{approvalNumber:'mock-approval'},approvedAt:'20270102140000'})}}})({method:'POST',headers:{},body:{resultCode:'0000',merchantId:mid,orderNumber:pgNo,reserved:token,paymentKey:'mock-auth',amount:3111}},r);
 assert.equal(provider,1);assert.equal(r.code,200);assert.match(r.body,/카드 결제 완료/);assert.match(r.body,/행사장 주문을 접수했습니다/);assert.doesNotMatch(r.body,/본사 테스트/);assert.equal(calls[1].p.p_status,'approved');
});
