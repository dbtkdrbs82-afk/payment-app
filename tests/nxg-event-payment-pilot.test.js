import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {sdkData,approvedFields,pilotConfig,makePilotAdmin,makePilotReturn} from '../server/nxg-event-payment-pilot.js';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',order='NXGEVT'+'a'.repeat(32),token='b'.repeat(32),mid='mock-mid',secret='mock-secret',origin='https://payment-app-lv6a-test-nxg-s-projects.vercel.app';
const response=()=>({statusCode:0,headers:{},payload:null,setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},json(x){this.payload=x;return this},send(x){this.payload=x;return this}});
const returnUrl='https://exampleproject.supabase.co/functions/v1/nxg-event-pilot-return';
const cb={method:'POST',headers:{},body:{resultCode:'0000',merchantId:mid,orderNumber:order,amount:2123,reserved:token,paymentKey:'fake-authorization-token'}};
const result={resultCode:'3001',merchantId:mid,orderNumber:order,amount:2123,tid:'TEST-TID',card:{approvalNumber:'TEST-APPROVAL',cardNumber:'never-save'},approvedAt:'20270101123456'};
function session(role='MASTER'){
 const body=Buffer.from(JSON.stringify({id:'1',login_id:'test-user',exp:Date.now()+60000})).toString('base64url');
 const sig=createHmac('sha256',secret).update(body).digest('base64url');
 return {headers:{cookie:'nxg_admin_session='+body+'.'+sig,origin},store:{actor:async()=>({id:1,login_id:'test-user',status:'사용중',role}),event:async()=>({id,status:'test'})}};
}
test('default and production are not allowed to start a real approval',()=>{
 const env={NXG_EVENT_TEST_ENABLED:'1',VERCEL_ENV:'preview',VERCEL_BRANCH_URL:origin.slice(8),VERCEL_URL:origin.slice(8),SUPABASE_URL:'https://exampleproject.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake-service-key',ADMIN_SESSION_SECRET:secret,VERCEL_GIT_COMMIT_REF:'feature/nxg-event-test-20270101'};
 assert.equal(pilotConfig(env).live,false);
 assert.equal(pilotConfig({...env,VERCEL_ENV:'production',NXG_EVENT_PILOT_ENABLED:'1',NXG_EVENT_PILOT_MAX_AMOUNT:'2123'}).enabled,false);
 assert.equal(pilotConfig({...env,VERCEL_GIT_COMMIT_REF:'main',NXG_EVENT_PILOT_ENABLED:'1',NXG_EVENT_PILOT_MAX_AMOUNT:'2123'}).live,false);
 assert.equal(pilotConfig({...env,NXG_EVENT_PILOT_ENABLED:'1',NXG_EVENT_PILOT_MAX_AMOUNT:'2123'}).live,true);
});
test('signed SDK request uses only stored amount and no MKEY exposure',()=>{
 const out=sdkData({mid,mkey:'fake-mkey',pgOrderNo:order,amount:2123},token,returnUrl,new Date('2027-01-01T00:00:00Z'));
 assert.equal(out.ediDate,'20270101090000');
 assert.equal(out.hashKey,createHash('sha256').update(mid+'20270101090000'+'2123'+'fake-mkey').digest('hex'));
 assert.equal(out.amount,2123);assert.equal(out.returnUrl,returnUrl);assert.equal(out.reserved,token);
 assert.ok(!JSON.stringify(out).includes('fake-mkey'));
});
test('provider approval requires exact MID/order/amount and true approval identity',()=>{
 const expected={mid,orderNo:order,amount:2123};
 assert.deepEqual(approvedFields(result,expected),{tid:'TEST-TID',approval:'TEST-APPROVAL',approvedAt:'2027-01-01T12:34:56+09:00'});
 for(const x of [{...result,resultCode:'0000'},{...result,merchantId:'wrong'},{...result,orderNumber:'wrong'},{...result,amount:1},{...result,tid:''},{...result,card:{}},{...result,approvedAt:''}])assert.equal(approvedFields(x,expected),null);
});
test('master, origin and explicit activation required before bind/prepare',async()=>{
 const {headers,store}=session(),calls=[];const rpc=async(...a)=>{calls.push(a);return {slot:null,payments:[]}};
 for(const args of [{enabled:true,live:false,headers},{enabled:true,live:true,headers:{...headers,origin:'https://evil.invalid'}},{enabled:true,live:true,headers:{origin}},{enabled:false,live:true,headers}]){
  const res=response();await makePilotAdmin({...args,origin,allowedOrigins:[origin],secret,store,rpc,maxAmount:2123})({method:'POST',query:{event:id},headers:args.headers,body:{action:'bind',id,confirm:true}},res);assert.ok(res.statusCode>=400);
 }
 assert.equal(calls.length,0);
 const res=response();await makePilotAdmin({enabled:true,live:true,origin,allowedOrigins:[origin],secret,store:session('AGENCY').store,rpc,maxAmount:2123})({method:'POST',query:{event:id},headers,body:{action:'bind',id,confirm:true}},res);assert.equal(res.statusCode,403);
});
test('read-only status visible even when activation off',async()=>{
 const {headers,store}=session(),calls=[];const res=response();
 await makePilotAdmin({enabled:true,live:false,secret,store,rpc:async(n,p)=>{calls.push(n);return {slot:null,payments:[]}}})({method:'GET',query:{event:id},headers},res);
 assert.equal(res.statusCode,200);assert.equal(res.payload.live,false);assert.deepEqual(calls,['nxg_event_pilot_status']);
});
test('admin preparation passes only validated internal identifiers; no client amount or MID accepted',async()=>{
 const {headers,store}=session(),calls=[];const rpc=async(n,p)=>{calls.push([n,p]);return {mid,mkey:'server-only',amount:2123,pgOrderNo:p.p_pg_order_no}};
 const handler=makePilotAdmin({enabled:true,live:true,secret,store,rpc,origin,returnUrl,allowedOrigins:[origin],maxAmount:2123});
 let r=response();await handler({method:'POST',query:{event:id},headers,body:{action:'prepare',id,confirm:true,amount:1}},r);assert.equal(r.statusCode,400);assert.equal(calls.length,0);
 r=response();await handler({method:'POST',query:{event:id},headers,body:{action:'prepare',id,confirm:true}},r);
 assert.equal(r.statusCode,200);assert.equal(r.payload.paymentData.amount,2123);assert.ok(!JSON.stringify(r.payload).includes('server-only'));assert.equal(calls[0][0],'nxg_event_pilot_prepare');
});
test('successful callback confirms exactly once and stores only true approval result',async()=>{
 const calls=[];let charged=0;
 const rpc=async(n,p)=>{calls.push([n,p]);return n.endsWith('_lock')?{status:'confirming',id}:true};
 const res=response();await makePilotReturn({enabled:true,live:true,rpc,fetcher:async(url,opt)=>{charged++;assert.equal(opt.method,'POST');assert.equal(url,'https://payments.korpay.com/v1/payments/confirm?paymentKey=fake-authorization-token');return {ok:true,json:async()=>result}}})(cb,res);
 assert.equal(charged,1);assert.equal(res.statusCode,200);assert.equal(calls[0][0],'nxg_event_pilot_lock');assert.equal(calls[1][1].p_status,'approved');assert.equal(calls[1][1].p_tid,'TEST-TID');assert.ok(!JSON.stringify(calls).includes('never-save'));
});
test('already paid, lock conflict, invalid callback and disabled flag never call PG',async()=>{
 let charged=0;const fetcher=async()=>{charged++;throw Error('must not run')};
 for(const [enabled,live,body,lock] of [[true,true,cb.body,'approved'],[true,true,cb.body,'review'],[true,true,{...cb.body,reserved:'bad'},'confirming'],[true,false,cb.body,'confirming'],[false,true,cb.body,'confirming']]){
  const r=response();await makePilotReturn({enabled,live,rpc:async()=>({status:lock}),fetcher})({...cb,body},r);
 }
 assert.equal(charged,0);
});
test('PG timeout/mismatched result never mark approved or retry',async()=>{
 for(const fetcher of [async()=>{throw Error('timeout')},async()=>({ok:true,json:async()=>({...result,amount:1})})]){
  let called=0;const calls=[],r=response();
  await makePilotReturn({enabled:true,live:true,rpc:async(n,p)=>{calls.push([n,p]);return n.endsWith('_lock')?{status:'confirming',id}:true},fetcher:async(...args)=>{called++;return fetcher(...args)}})(cb,r);
  assert.equal(called,1);assert.equal(r.statusCode,502);assert.equal(calls[1][1].p_status,'review');
 }
});
test('SQL isolates pilot, locks approval, checks existing MID use and never writes existing financial tables',()=>{
 const sql=readFileSync(new URL('../sql/05_event_payment_pilot.sql',import.meta.url),'utf8');
 assert.match(sql,/FOR UPDATE/);assert.match(sql,/UNIQUE REFERENCES public.nxg_event_test_orders/);assert.match(sql,/CALLBACK_TOKEN_HASH/i);assert.match(sql,/REVOKE ALL ON FUNCTION/);assert.match(sql,/nxg_event_pilot_mid_unused/);assert.match(sql,/DELETE FROM public.korpay_mid_pool WHERE id=v_p.id/);
 assert.doesNotMatch(sql,/(INSERT INTO|UPDATE|DELETE FROM) public\.(payments|orders|merchants|merchant_korpay_pg_mids|merchant_korpay_manual_mids)\b/i);
});

test('운영 관리자에서 승인 기능은 명시 활성화 및 기존 시험 행사 하나로 제한',async()=>{
 const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_URL:'https://exampleproject.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',ADMIN_SESSION_SECRET:secret};
 assert.equal(pilotConfig(env).live,false);
 const cfg=pilotConfig({...env,NXG_EVENT_PRODUCTION_PILOT_ENABLED:'1'});assert.equal(cfg.live,true);assert.equal(cfg.maxAmount,2123);assert.equal(cfg.testEventId,'3d77b815-6539-4d28-993e-b97af1c5c401');
 const {headers,store}=session();let calls=0;const handler=makePilotAdmin({...cfg,store,rpc:async()=>{calls++;return {slot:null,payments:[]}}});const req={method:'POST',query:{event:id},headers:{...headers,origin:'https://app.nxgsoft.co.kr'},body:{action:'bind',id,confirm:true}};const r=response();await handler(req,r);assert.equal(r.statusCode,409);assert.equal(calls,0);
 const get=response();await handler({...req,method:'GET'},get);assert.equal(get.payload.live,false);
});
