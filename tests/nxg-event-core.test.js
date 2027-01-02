import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createCatalog,quoteCart,loadEvent,makeRestReader} from '../server/nxg-event-core.js';
import {makeHandler} from '../api/nxg-event-test.js';
const event={id:'3d77b815-6539-4d28-993e-b97af1c5c401',name:'테스트 행사장',status:'test'};
const members=[40,42,43].map((merchant_id,i)=>({id:'11111111-1111-4111-8111-11111111111'+i,merchant_id,sort_order:i}));
const merchants=[40,42,43,99].map(id=>({id,merchant_name:'매장 '+id,status:id===99?'정지':'운영'}));
const products=[40,42,43,99].map((merchant_id,i)=>({id:i+1,merchant_id,product_name:'상품 '+i,price:1000+100*i,status:'판매중',image_url:null}));
const input=(ids=[1,2,3])=>ids.map(productId=>({productId,quantity:1}));
const index=createCatalog(event,members,merchants,products);
test('고객에게 실제 가맹점 ID 및 MID를 반환하지 않음',()=>{assert.equal(index.catalog.categories.length,3);assert(!JSON.stringify(index.catalog).includes('merchantId'));assert(!JSON.stringify(index.catalog).includes('merchant_id'));assert(!JSON.stringify(index.catalog).includes('korpay'));assert.deepEqual(index.catalog.categories.map(x=>x.name),['매장 40','매장 42','매장 43']);});
test('서버 가격으로 가맹점별 합산, 내부 가맹점 ID 유지',()=>{const result=quoteCart(index,input());assert.equal(result.publicQuote.total,3300);assert.deepEqual(result.internal.map(p=>p.merchantId),['40','42','43']);assert(!JSON.stringify(result.publicQuote).includes('merchantId'));});
test('외부 가맹점 상품 차단',()=>assert.throws(()=>quoteCart(index,input([4])),{status:409}));
test('상품 가격이나 가맹점 ID 변조 거부',()=>assert.throws(()=>quoteCart(index,[{productId:1,quantity:1,price:1,merchantId:99}]),{status:400}));
test('중복·잘못된 수량 거부',()=>{assert.throws(()=>quoteCart(index,input([1,1])),{status:400});assert.throws(()=>quoteCart(index,[{productId:1,quantity:0}]),{status:400});});
test('품절 상품 제외 및 정지 가맹점 제외',()=>{const changed=createCatalog(event,members,merchants.map(m=>m.id===42?{...m,status:'정지'}:m),products.map(p=>p.id===3?{...p,status:'품절'}:p));assert.equal(changed.catalog.categories.length,2);assert.throws(()=>quoteCart(changed,input([3])),{status:409});});
test('draft/active/closed는 이 테스트 API에서 차단',()=>{for(const status of ['draft','active','closed'])assert.throws(()=>createCatalog({...event,status},members,merchants,products),{status:404});});
const reader=async(table)=>({nxg_event_groups:[event],nxg_event_group_members:members,merchants,products}[table]||[]);
function mockResponse(){return {statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}}}
test('실제 API 처리기 GET·POST, 비활성 차단',async()=>{const handler=makeHandler({read:reader});const res=mockResponse();await handler({method:'GET',query:{event:event.id}},res);assert.equal(res.statusCode,200);assert.equal(res.body.categories.length,3);const q=mockResponse();await handler({method:'POST',query:{event:event.id},body:{items:input()}},q);assert.equal(q.body.total,3300);assert.equal(q.body.mode,'quote-only');const no=mockResponse();await makeHandler({read:reader,enabled:false})({method:'GET',query:{event:event.id}},no);assert.equal(no.statusCode,404);});
test('테스트 페이지 제공, 결제 실행 코드 없음',async()=>{const r=mockResponse();await makeHandler({read:reader})({method:'GET',query:{event:event.id,view:'page'}},r);assert.equal(r.statusCode,200);assert.match(r.body,/행사장 실제 상품 조회 테스트/);assert(!r.body.includes('paymentKey'));assert(!r.body.includes('korpay_pg_mid'));});
test('서버 조회는 그룹의 merchant ID만, 민감 필드 제외',async()=>{const calls=[];await loadEvent(async (table,params)=>{calls.push([table,params]);return reader(table)},event.id);const merchantCall=calls.find(([t])=>t==='merchants')[1];assert.match(merchantCall.id,/in\.\(40,42,43\)/);assert.equal(merchantCall.select,'id,merchant_name,status');assert(!JSON.stringify(calls).includes('mkey'));});
test('REST 페이지네이션: 1000건 첫 페이지 이후 계속 조회',async()=>{let calls=0;const r=makeRestReader('https://mock.invalid','dummy',async()=>{calls++;return {ok:true,json:async()=>calls===1?Array(1000).fill({id:1}):[{id:2}]}});assert.equal((await r('products',{select:'id'})).length,1001);assert.equal(calls,2);});

test('운영 QR 고객은 로그인 없이 행사 메뉴와 견적 조회만 가능',async()=>{
 const origin='https://app.nxgsoft.co.kr';
 const h=makeHandler({read:reader,production:true,secret:'test',store:{},allowedOrigins:[origin]});
 const page=mockResponse();await h({method:'GET',headers:{},query:{event:event.id,view:'page'}},page);
 assert.equal(page.statusCode,200);assert.match(page.body,/id="createOrder" hidden disabled/);
 const catalog=mockResponse();await h({method:'GET',headers:{},query:{event:event.id}},catalog);
 assert.equal(catalog.statusCode,200);assert.equal(catalog.body.categories.length,3);
 assert(!JSON.stringify(catalog.body).includes('merchantId'));
 const quote=mockResponse();await h({method:'POST',headers:{origin},query:{event:event.id},body:{items:input()}},quote);
 assert.equal(quote.statusCode,200);assert.equal(quote.body.total,3300);
 for(const headers of [{},{origin:'https://evil.invalid'}]){const r=mockResponse();await h({method:'POST',headers,query:{event:event.id},body:{items:input()}},r);assert.equal(r.statusCode,403)}
 const missing=mockResponse();await h({method:'GET',headers:{},query:{event:'not-a-uuid'}},missing);assert.equal(missing.statusCode,400);
});

test('본사 관리자 QR 화면은 기존 테스트 주문 저장 기능 유지',async()=>{
 const secret='test';
 const body=Buffer.from(JSON.stringify({id:1,login_id:'master',exp:Date.now()+60000})).toString('base64url');
 const cookie='nxg_admin_session='+body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
 const store={actor:async()=>({id:1,login_id:'master',role:'MASTER',status:'사용중'})};
 const h=makeHandler({read:reader,production:true,secret,store});
 const r=mockResponse();await h({method:'GET',headers:{cookie},query:{event:event.id,view:'page'}},r);
 assert.equal(r.statusCode,200);assert.match(r.body,/id="createOrder" disabled/);assert(!r.body.includes('id="createOrder" hidden'));
});
