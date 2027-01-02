import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {makePgHandler,rpcClient} from '../server/nxg-event-order-core.js';
import {makePilotAdmin} from '../server/nxg-event-payment-pilot.js';
import {renderAdminPage} from '../server/nxg-event-admin-page.js';
const event='3d77b815-6539-4d28-993e-b97af1c5c401',id='11111111-1111-4111-8111-111111111111',secret='fixture',origin='https://app.nxgsoft.co.kr';
const body=Buffer.from(JSON.stringify({id:1,login_id:'master',exp:Date.now()+100000})).toString('base64url');
const headers={cookie:'nxg_admin_session='+body+'.'+createHmac('sha256',secret).update(body).digest('base64url'),origin};
const res=()=>({setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}});
const store={actor:async()=>({id:1,login_id:'master',status:'사용중',role:'MASTER'}),event:async()=>({id:event,status:'active'}),add:async()=>id};
test('운영 행사에 대한 전용 MID 후보 등록과 확정은 본사 승인 기능에서만 가능',async()=>{
 for(const [operationEnabled,operationEventId,code] of [[true,event,200],[false,event,409],[true,id,409]]){
  const g=res(),p=res(),calls=[];
  await makePgHandler({store,secret,allowedOrigins:[origin],operationEnabled,operationEventId})({headers,method:'POST',query:{event},body:{action:'add',id}},g);
  await makePilotAdmin({enabled:true,live:false,operationEnabled,operationEventId,secret,store,allowedOrigins:[origin],rpc:async(...a)=>{calls.push(a);return {id}}})({headers,method:'POST',query:{event},body:{action:'bind',id,confirm:true}},p);
  assert.equal(g.code,code);assert.equal(p.code,code);assert.equal(calls.length,code===200?1:0);
 }
});
test('승인 대상과 무관한 카드 승인 테스트 및 임의 한도 입력은 기존처럼 차단',async()=>{
 const handler=makePilotAdmin({enabled:true,live:false,operationEnabled:true,operationEventId:event,secret,store,allowedOrigins:[origin],rpc:async()=>{throw Error('unexpected')}});
 for(const body of [{action:'bind',id,confirm:false},{action:'bind',id,confirm:true,monthlyLimit:999999999},{action:'prepare',id,confirm:true}]){const r=res();await handler({method:'POST',query:{event},headers,body},r);assert(r.code>=400)}
});
test('관리자 응답은 여러 슬롯별 마스킹·잔여 한도와 기존 첫 슬롯 모두 지원',async()=>{
 const slots=[{id,maskedMid:'••••1234',monthlyLimit:30000000,usedAmount:29999900,reservedAmount:100,remainingAmount:0},{id:event,maskedMid:'••••5678',monthlyLimit:30000000,usedAmount:0,reservedAmount:0,remainingAmount:30000000}];
 const r=res();await makePilotAdmin({enabled:true,operationEnabled:true,operationEventId:event,secret,store,rpc:async()=>({slot:slots[0],slots,payments:[]})})({method:'GET',headers,query:{event}},r);
 assert.equal(r.code,200);assert.deepEqual(r.data.slots,slots);assert.equal(r.data.slot.id,id);
 const page=renderAdminPage(true);assert.match(page,/잔여 한도/);assert.match(page,/잔여 /);assert.match(page,/별도 승인 한도/);assert.match(page,/전용 MID 확정/);
 assert.doesNotThrow(()=>new vm.Script(page.match(/<script>([\s\S]*?)<\/script>/)[1]));
});
test('전체 승인 한도 미달 오류는 카드인증 전 상황만 표시',async()=>{
 const rpc=rpcClient('https://mock.invalid','dummy',async()=>({ok:false,json:async()=>({message:'행사장 PG 승인 한도 또는 전용 MID 확인 필요'})}));
 await assert.rejects(()=>rpc('nxg_event_checkout_operational',{}),/결제 가능 한도/);
 await assert.rejects(()=>rpc('nxg_event_pilot_finish',{}),/저장 정보/);
});
test('복수 MID 마이그레이션은 행사 슬롯 단일 제약만 해제하고 결제·가맹점 원장을 직접 변경하지 않는다',()=>{
 const sql=readFileSync(new URL('../sql/11_event_multi_mid.sql',import.meta.url),'utf8');
 assert.match(sql,/DROP CONSTRAINT nxg_event_pilot_mids_event_id_key/);
 assert.match(sql,/v_o\.total_amount<=m\.monthly_limit-u\.used_amount-u\.reserved_amount/);
 assert.match(sql,/ORDER BY m.assigned_at,m.id LIMIT 1 FOR UPDATE OF m/);
 assert.match(sql,/이미 결제 진행 중인 주문입니다/);
 assert.match(sql,/status IN \('prepared','confirming','review'\)/);
 assert.doesNotMatch(sql,/(INSERT INTO|UPDATE|DELETE FROM) public\.(payments|orders|merchants|merchant_korpay_pg_mids|merchant_korpay_manual_mids)\b/i);
});
