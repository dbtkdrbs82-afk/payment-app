import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {readSession,requireMaster,validateSave,normalizeSearch,sameOrigin,previewOrigin,eventLink,makeAdminStore} from '../server/nxg-event-admin-core.js';
import {handlerFactory,eventAdminCsp} from '../api/nxg-event-admin.js';
import {ADMIN_PAGE} from '../server/nxg-event-admin-page.js';
import vm from 'node:vm';
const secret='unit-test-only-not-an-actual-secret';
const origin='https://payment-app-lv6a-git-feature-nxg-event-te-32ac6d-nxg-s-projects.vercel.app';
const eventId='3d77b815-6539-4d28-993e-b97af1c5c401';
function token(p={id:1,login_id:'demo',role:'MASTER',exp:Date.now()+60_000}){
 const body=Buffer.from(JSON.stringify(p)).toString('base64url');return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
}
const headers={cookie:'nxg_admin_session='+token(),origin};
const master={id:1,login_id:'demo',role:'MASTER',status:'사용중'};
const valid={id:eventId,name:'행사장',status:'test',merchantIds:['40','42','43']};
const store={actor:async()=>master,list:async()=>[{id:eventId,name:'행사장',status:'test',members:[]}],search:async()=>[{id:'40',name:'테스트'}],save:async()=>eventId,event:async()=>({id:eventId,status:'test'})};
const response=()=>({setHeader(){},status(n){this.code=n;return this},json(v){this.body=v;return this},send(v){this.body=v;return this},end(){return this}});
test('현재 NXG 쿠키 서명과 유효기간 검증',()=>{assert.deepEqual(readSession(headers,secret),{id:'1',login_id:'demo'});assert.equal(readSession({...headers,cookie:'nxg_admin_session='+token()+'bad'},secret),null);assert.equal(readSession({...headers,cookie:'nxg_admin_session='+token({id:1,login_id:'demo',exp:Date.now()-100})},secret),null);});
test('실제 DB에서 MASTER 권한 재확인: 쿠키 role만 신뢰하지 않음',async()=>{assert.equal((await requireMaster(headers,secret,store)).role,'MASTER');await assert.rejects(requireMaster(headers,secret,{...store,actor:async()=>({...master,role:'AGENCY'})}),{status:403});await assert.rejects(requireMaster(headers,secret,{...store,actor:async()=>({...master,status:'정지'})}),{status:401});});
test('잘못된 행사 상태, 가맹점 중복, 원치 않는 필드 차단',()=>{assert.deepEqual(validateSave(valid),valid);assert.throws(()=>validateSave({...valid,status:'active'}),{status:400});assert.throws(()=>validateSave({...valid,merchantIds:['40','40']}),{status:400});assert.throws(()=>validateSave({...valid,mid:'fake'}),{status:400});assert.throws(()=>validateSave({...valid,merchantIds:[]}),{status:400});});
test('신규 등록 id null 및 가맹점 목록',()=>assert.deepEqual(validateSave({id:null,name:'  행사장  ',status:'draft',merchantIds:['40']}),{id:null,name:'행사장',status:'draft',merchantIds:['40']}));
test('교차 사이트 POST 차단',()=>{assert(sameOrigin(headers,[origin]));assert(!sameOrigin({origin:'https://example.invalid'},[origin]));assert(!sameOrigin({},[origin]));});
test('허용 Preview 주소만 QR에 사용, 임의 도메인 차단',()=>{assert.equal(previewOrigin({VERCEL_BRANCH_URL:origin.slice(8)}),origin);assert.throws(()=>previewOrigin({VERCEL_URL:'evil.invalid'}),{status:503});assert.equal(eventLink(origin,eventId),origin+'/api/nxg-event-test?view=page&event='+eventId);});
test('실제 API: 무인증 요청 DB 수정 접근 전 차단',async()=>{let mutated=0;const h=handlerFactory({store:{...store,save:async()=>{mutated++;return eventId}},secret,origin,qr:async()=>Buffer.from('fake')});const r=response();await h({method:'POST',headers:{origin},body:valid},r);assert.equal(r.code,401);assert.equal(mutated,0);});
test('실제 API: MASTER 아닌 사용자는 조회/저장/QR 차단',async()=>{const h=handlerFactory({store:{...store,actor:async()=>({...master,role:'BRANCH'})},secret,origin,qr:async()=>Buffer.from('fake')});for(const req of [{method:'GET',query:{}},{method:'POST',body:valid},{method:'GET',query:{action:'qr',id:eventId}}]){const r=response();await h({...req,headers},r);assert.equal(r.code,403);}});
test('실제 API: 등록·목록·가맹점 검색·QR',async()=>{let payload;const h=handlerFactory({store:{...store,save:async v=>{payload=v;return eventId}},secret,origin,qr:async link=>Buffer.from(link)});const save=response();await h({method:'POST',headers,body:valid,query:{}},save);assert.equal(save.code,200);assert.deepEqual(payload,valid);const list=response();await h({method:'GET',headers,query:{}},list);assert.equal(list.body.events[0].link,eventLink(origin,eventId));const q=response();await h({method:'GET',headers,query:{action:'search',q:'40'}},q);assert.equal(q.body.merchants[0].name,'테스트');const qr=response();await h({method:'GET',headers,query:{action:'qr',id:eventId}},qr);assert.equal(qr.code,200);assert.equal(qr.body.toString(),eventLink(origin,eventId));});
test('API CSRF 및 승인 기능 연결 금지',async()=>{const h=handlerFactory({store,secret,origin,qr:async()=>Buffer.from('fake')});const r=response();await h({method:'POST',headers:{...headers,origin:'https://evil.invalid'},body:valid},r);assert.equal(r.code,403);const flag=response();await handlerFactory({store,secret,origin,enabled:false})({method:'GET',headers,query:{}},flag);assert.equal(flag.code,404);assert(!ADMIN_PAGE.includes('MKEY'));});
test('테스트 그룹 상태가 아니면 QR 생성 안 함',async()=>{const h=handlerFactory({store:{...store,event:async()=>({id:eventId,status:'closed'})},secret,origin,qr:async()=>{throw Error('must not call')} });const r=response();await h({method:'GET',headers,query:{action:'qr',id:eventId}},r);assert.equal(r.code,404);});
test('관리자 화면 JavaScript 문법 검사',()=>{const script=ADMIN_PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];assert.doesNotThrow(()=>new vm.Script(script));assert(ADMIN_PAGE.includes('행사장 관리'));});
test('서버 RPC와 검색: 키는 헤더에, 최소 필드만 조회',async()=>{const calls=[];const s=makeAdminStore('https://mock.invalid','dummy',async(url,opt)=>{calls.push({url,opt});return {ok:true,json:async()=>url.includes('rpc/')?eventId:[{id:40,merchant_name:'테스트',status:'운영'}]}});await s.search('40');assert(calls[0].url.includes('select=id%2Cmerchant_name%2Cstatus'));assert(!calls[0].url.includes('dummy'));await s.save(valid);assert(calls[1].url.includes('rpc/nxg_event_admin_save'));assert.deepEqual(JSON.parse(calls[1].opt.body).p_merchant_ids,['40','42','43']);});

test('관리자 결제창 CSP는 공식 PG와 지정된 반환 경로만 허용한다',async()=>{
 const h=handlerFactory({store,secret,origin,qr:async()=>Buffer.from('fake')});
 const r=response(),headersOut={};r.setHeader=(k,v)=>{headersOut[k]=v};
 await h({method:'GET',headers,query:{view:'page'}},r);assert.equal(r.code,200);
 const csp=headersOut['Content-Security-Policy'];
 assert.match(csp,/script-src 'unsafe-inline' https:\/\/payments\.korpay\.com;/);
 assert.match(csp,/frame-src 'self' https:\/\/payments\.korpay\.com;/);
 assert.match(csp,/form-action 'self' https:\/\/payments\.korpay\.com$/);
 assert.match(csp,/default-src 'none'/);assert.match(csp,/frame-ancestors 'none'/);
 assert(!csp.includes('*'));
 const callback=eventAdminCsp('https://rnmptlxdeihvfwegoqnf.supabase.co');
 assert(callback.includes("frame-src 'self' https://payments.korpay.com https://rnmptlxdeihvfwegoqnf.supabase.co/functions/v1/nxg-event-pilot-return;"));
 assert(callback.endsWith("form-action 'self' https://payments.korpay.com https://rnmptlxdeihvfwegoqnf.supabase.co/functions/v1/nxg-event-pilot-return"));
 assert(!eventAdminCsp('https://evil.invalid').includes('evil.invalid'));
});
test('결제창 차단 진단은 주소 경로와 토큰을 노출하지 않는다',()=>{
 const code=ADMIN_PAGE.match(/function paymentPolicyMessage\(e\)\{[\s\S]*?\n\}/)[0];
 const ctx={URL};vm.createContext(ctx);vm.runInContext(code,ctx);
 const msg=ctx.paymentPolicyMessage({effectiveDirective:'frame-src',blockedURI:'https://example.invalid/path?token=test-secret'});
 assert(msg.includes('https://example.invalid'));assert(!msg.includes('test-secret'));assert(!msg.includes('/path'));
 assert.equal(ctx.paymentPolicyMessage({effectiveDirective:'img-src',blockedURI:'https://example.invalid'}),'');
});

test('모바일 결제창은 준비만 한 뒤 사용자가 직접 다시 누를 때 한 번 호출한다',async()=>{
 const code=ADMIN_PAGE.match(/async function payPilot\(group,o\)\{[\s\S]*?\n\}\nel\('pgAdd'\)/)[0].replace(/\nel\('pgAdd'\)$/,'');
 let calls=0,prepares=0,launch,msg;const order={id:'test',total:2123};
 const ctx={editing:'test',pilotBusy:false,window:{confirm:()=>true,KorpaySdk:{payment:()=>{calls++}}},loadPgSdk:async()=>{},pilotApi:async()=>{prepares++;return{paymentData:{amount:2123}}},pilotMessage:x=>{msg=x},button:(name,fn)=>{launch={name,disabled:false,click:fn};return launch},node:()=>({}),el:()=>({replaceChildren(){}}),loadPg:async()=>{}};
 vm.createContext(ctx);vm.runInContext(code,ctx);await ctx.payPilot('test',order);assert.equal(prepares,1);assert.equal(calls,0);assert.match(msg,/카드 결제창 열기/); assert.equal(launch.name,'카드 결제창 열기');launch.click();assert.equal(calls,1);assert(launch.disabled);
});

test('SDK 로딩 실패 시 결제 요청 없이 화면에 오류를 남긴다',async()=>{
 const code=ADMIN_PAGE.match(/async function payPilot\(group,o\)\{[\s\S]*?\n\}\nel\('pgAdd'\)/)[0].replace(/\nel\('pgAdd'\)$/,'');
 let prepares=0,msg;const ctx={editing:'test',pilotBusy:false,window:{confirm:()=>true},loadPgSdk:async()=>{throw Error('코페이 결제창을 불러올 수 없습니다. 승인 요청 전입니다.')},pilotApi:async()=>{prepares++;},pilotMessage:x=>{msg=x},loadPg:async()=>{}};
 vm.createContext(ctx);vm.runInContext(code,ctx);await ctx.payPilot('test',{id:'x',total:2123});assert.equal(prepares,0);assert.match(msg,/승인 요청 전/);
});


test('만료 기록이 있어도 새 주문 하나만 테스트할 수 있고 원 주문은 재결제 불가',()=>{
 const expression=ADMIN_PAGE.match(/b.disabled=(!state.live\|\|!state.slot\|\|Boolean\(prior\).*?);r.append\(b\)/)[1];
 const enabled=(payments,prior=null)=>!vm.runInNewContext(expression,{state:{live:true,slot:{id:'s'},payments,maxAmount:2123},prior,o:{total:2123}});
 const expired={status:'expired'};assert(enabled([expired]));assert(!enabled([expired],expired));
 for(const status of ['prepared','confirming','approved','review'])assert(!enabled([expired,{status}]));
});
