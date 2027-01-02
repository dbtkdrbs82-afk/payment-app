export const ADMIN_PAGE=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NXG PICK 행사장 관리</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f2f5fa;font:15px system-ui,sans-serif;color:#1c2a40}main{max-width:1100px;margin:auto;padding:20px}header{background:#102541;color:white;border-radius:14px;padding:19px;display:flex;align-items:center;justify-content:space-between;gap:12px}h1{font-size:23px;margin:4px 0}h2{font-size:18px}button,input,select{font:inherit}button{cursor:pointer;border:1px solid #b9c6d6;border-radius:8px;background:white;color:#233b59;padding:8px 12px;font-weight:700}button.primary{background:#1559e0;color:white;border:0;padding:11px 15px}button:disabled{cursor:not-allowed;opacity:.5}a{color:#1559e0}header a{color:#fff;font-weight:bold}.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:14px;margin-top:16px}.card{min-width:0;overflow-wrap:anywhere;background:#fff;border:1px solid #dce2ec;border-radius:13px;padding:16px}.row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:11px 0;border-bottom:1px solid #edf0f4}.row:last-child{border:0}.row b{display:block;overflow-wrap:anywhere}.row>div{min-width:0}.row button{flex-shrink:0}.muted{color:#63758a;font-size:13px}.search{display:flex;gap:6px}input,select{border:1px solid #b9c6d6;border-radius:8px;padding:10px;width:100%;background:white}.search input{min-width:0;flex:1}.search button{white-space:nowrap}label{display:block;font-weight:750;margin:13px 0 5px}.pill{border-radius:7px;padding:4px 8px;background:#e7efff;color:#2151a6;font-size:12px;font-weight:800}.notice{padding:12px;border-radius:8px;background:#fff7df;color:#694b06;line-height:1.5}.qr{max-width:280px;width:100%;display:block;margin:12px auto}.hidden{display:none}.link{word-break:break-all}#save{width:100%;margin-top:15px}#statusMsg{min-height:22px}@media(max-width:760px){main{padding:12px}.grid{grid-template-columns:minmax(0,1fr)}header{padding:14px;flex-wrap:wrap}.card{padding:12px}.row{flex-wrap:wrap;align-items:flex-start}.row>div{flex:1;min-width:120px}.row button{min-height:42px}}</style>
<main><header><div><span class="pill">행사장 본사 테스트</span><h1>행사장 관리</h1></div><a href="/pg-admin">관리자 돌아가기</a></header><p class="notice">본사 관리자 전용 · 테스트 주문 및 실승인 검증 · 실제 가맹점 정산 미연동.</p>
<div class="grid"><section class="card"><div class="row"><h2>등록 행사장</h2><button id="new" class="primary">+ 신규 행사</button></div><div id="list">불러오는 중...</div><div id="qrArea" class="hidden"><h2>행사장 주문 QR (본사 검증용)</h2><img class="qr" id="qrImg" alt="행사장 주문 QR (본사 검증용)"><a id="orderLink" class="link" target="_blank" rel="noopener"></a><p><button id="copy">주소 복사</button> <a id="qrDownload" download="nxg-event-qr.png">QR 다운로드</a></p></div></section>
<section class="card"><h2 id="formTitle">신규 행사장 등록</h2><label for="name">행사명</label><input id="name" maxlength="120" placeholder="예: 봄축제 푸드트럭 행사"><label for="state">행사 상태</label><select id="state"><option value="draft">준비중</option><option value="test">테스트 주문창 사용</option><option value="closed">종료</option></select>
<label for="search">기존 가맹점 검색</label><div class="search"><input id="search" maxlength="40" placeholder="상호명 또는 가맹점 번호"><button id="searchBtn">검색</button></div><div id="searchResult"></div>
<h2>참여 가맹점 <span id="count" class="pill">0곳</span></h2><div id="selected"></div><p class="muted">행사 QR은 동일하게 유지되며 참여 매장 변경은 즉시 테스트 주문창에 반영됩니다.</p>
<button id="save" class="primary">행사장 저장</button><p id="statusMsg" aria-live="polite"></p><section id="pgSection" class="hidden"><h2>행사장 전용 PG MID 후보</h2><p class="notice">PG 보관함에서 후보만 연결합니다. 실제 MID 배정·예약·결제는 하지 않으며 사용 가능한 MID만 보관함에서 선택하세요. MID와 인증키는 고객에게 노출하지 않습니다.</p><div id="pgSlots"></div><label for="pgSelect">PG 보관함 항목 선택</label><select id="pgSelect"><option value="">선택</option></select><button id="pgAdd" type="button">+ PG MID 후보 등록</button><p id="pgMsg" class="muted"></p><div class="row"><h2>테스트 주문내역</h2><button id="pgRefresh">새로고침</button></div><div id="eventOrders"></div><h2>행사장 실승인 테스트</h2><div id="pilotArea"><p class="muted">상태 조회 중...</p></div><p id="pilotMsg" role="status" aria-live="polite"></p></section></section></div></main>
<script>
const ep='/api/nxg-event-admin',el=id=>document.getElementById(id),statusName={draft:'준비중',test:'테스트',active:'운영',closed:'종료'};
let events=[],selected=new Map(),editing=null,busy=false,searchVersion=0,pgVersion=0,pgBusy=false;
function node(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x}
function button(name,fn,cls){const b=node('button',name,cls);b.type='button';b.onclick=fn;return b}
function msg(s){el('statusMsg').textContent=s}
async function api(path='',opt={}){const response=await fetch(ep+path,opt);let data;try{data=await response.json()}catch{throw Error('응답을 확인할 수 없습니다.')}if(response.status===401){location.href='/admin-login';throw Error('로그인이 필요합니다.')}if(!response.ok)throw Error(data.error||'처리에 실패했습니다.');return data}
function renderSelected(){const box=el('selected');box.replaceChildren();el('count').textContent=selected.size+'곳';for(const m of selected.values()){const r=node('div',undefined,'row');const d=node('div');d.append(node('b',m.name),node('small','가맹점 번호 '+m.id,'muted'));r.append(d,button('제외',()=>{if(busy)return;selected.delete(m.id);renderSelected()}));box.append(r)}if(!selected.size)box.append(node('p','가맹점을 검색해 추가하세요.','muted'))}
function reset(){pgVersion++;el('pgSection').classList.add('hidden');editing=null;selected.clear();el('name').value='';el('state').value='draft';el('formTitle').textContent='신규 행사장 등록';el('search').value='';el('searchResult').replaceChildren();el('qrArea').classList.add('hidden');msg('');renderSelected()}
function open(e){if(busy)return;searchVersion++;editing=e.id;selected=new Map(e.members.map(m=>[m.id,m]));el('name').value=e.name;el('state').value=e.status;el('formTitle').textContent='행사장 수정';el('searchResult').replaceChildren();el('search').value='';renderSelected();msg('');
if(e.link){const a=el('orderLink');a.href=e.link;a.textContent=e.link;const q=ep+'?action=qr&id='+encodeURIComponent(e.id);el('qrImg').src=q;el('qrDownload').href=q;el('qrArea').classList.remove('hidden')}else el('qrArea').classList.add('hidden');el('pgSection').classList.remove('hidden');loadPg()}
async function refresh(id=null){const data=await api();events=data.events;const box=el('list');box.replaceChildren();if(!events.length)box.append(node('p','아직 등록된 행사장이 없습니다.','muted'));for(const e of events){const r=node('div',undefined,'row');const d=node('div');d.append(node('b',e.name),node('small',(statusName[e.status]||e.status)+' · '+e.members.length+'곳','muted'));r.append(d,button('관리',()=>open(e)));box.append(r)}if(id){const e=events.find(x=>x.id===id);if(e)open(e)}}
async function search(){if(busy)return;const q=el('search').value.trim(),version=++searchVersion;el('searchResult').replaceChildren();if(!q){el('searchResult').append(node('p','검색어를 입력하세요.','muted'));return;}try{const {merchants}=await api('?action=search&q='+encodeURIComponent(q));if(version!==searchVersion)return;const box=el('searchResult');if(!merchants.length)box.append(node('p','검색 결과가 없습니다.','muted'));for(const m of merchants){const row=node('div',undefined,'row');const d=node('div');d.append(node('b',m.name),node('small','가맹점 번호 '+m.id,'muted'));const add=button(selected.has(m.id)?'선택됨':'추가',()=>{if(busy)return;selected.set(m.id,m);renderSelected();add.disabled=true;add.textContent='선택됨'});add.disabled=selected.has(m.id);row.append(d,add);box.append(row)}}catch(e){if(version===searchVersion)el('searchResult').append(node('p',e.message,'notice'))}}
el('new').onclick=()=>{if(!busy){searchVersion++;reset()}};
el('searchBtn').onclick=search;el('search').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search()}};
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('orderLink').href);msg('주문 주소 복사 완료')}catch{msg('주소를 직접 선택해 복사해주세요.')}};
el('save').onclick=async()=>{if(busy)return;const name=el('name').value.trim(),state=el('state').value;if(!name||!selected.size){msg('행사명과 참여 가맹점을 입력하세요.');return;}busy=true;el('save').disabled=true;msg('저장 중...');try{const data=await api('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editing,name,status:state,merchantIds:[...selected.keys()]})});busy=false;await refresh(data.id);msg('행사장 저장 완료');}catch(e){msg(e.message)}finally{busy=false;el('save').disabled=false}};
async function pgApi(path='',opt={}){if(!editing)throw Error('행사장을 먼저 저장해 주세요.');const r=await fetch('/api/nxg-event-pg-config?event='+encodeURIComponent(editing)+path,opt),data=await r.json();if(!r.ok)throw Error(data.error||'조회 실패');return data}
async function loadPg(){if(!editing)return;const version=++pgVersion,selectedId=editing;el('pgMsg').textContent='조회 중...';const slots=el('pgSlots'),pool=el('pgSelect'),orders=el('eventOrders');slots.replaceChildren();const placeholder=node('option','선택');placeholder.value='';pool.replaceChildren(placeholder);orders.replaceChildren();el('pilotArea').replaceChildren(node('p','상태 조회 중...','muted'));try{const data=await pgApi();if(version!==pgVersion||selectedId!==editing)return;for(const slot of data.slots){const row=node('div',undefined,'row');const d=node('div');d.append(node('b',slot.maskedMid),node('small',(slot.cycle||'')+' · '+(slot.available?'후보 등록':'보관함 확인 필요')+' · 월 한도 '+Number(slot.monthlyLimit).toLocaleString('ko-KR')+'원','muted'));row.append(d,button('후보 제외',()=>changePg('remove',slot.id)));slots.append(row)}if(!data.slots.length)slots.append(node('p','등록한 PG 후보가 없습니다.','muted'));for(const p of data.pool){const o=node('option',p.maskedMid+' · '+p.cycle+' 정산');o.value=p.id;pool.append(o)}for(const o of data.orders){const row=node('div',undefined,'row');const d=node('div');d.append(node('b','주문 '+o.id.slice(0,8)),node('small',({paid:'승인 완료',review:'확인 필요',payment_pending:'결제 대기',expired:'인증 만료 · 미승인',test_pending:'테스트 주문'}[o.status]||o.status)+' · '+o.allocations.map(x=>x.name+' '+Number(x.amount).toLocaleString('ko-KR')+'원').join(' / '),'muted'));row.append(d,node('b',Number(o.total).toLocaleString('ko-KR')+'원'));orders.append(row)}if(!data.orders.length)orders.append(node('p','아직 테스트 주문이 없습니다.','muted'));el('pgMsg').textContent='PG 후보 '+data.slots.length+'개 · 보관함 유지';await loadPilot(data,version,selectedId);}catch(e){if(version===pgVersion)el('pgMsg').textContent=e.message}}
async function changePg(action,id){if(pgBusy||!id||!editing)return;pgBusy=true;el('pgAdd').disabled=true;const group=editing;try{await pgApi('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id})});if(group===editing)await loadPg();}catch(e){el('pgMsg').textContent=e.message}finally{pgBusy=false;el('pgAdd').disabled=false}}

let pilotBusy=false,pilotDiagnostic='';
function paymentPolicyMessage(e){
 const directive=String(e.effectiveDirective||'');
 if(!['frame-src','child-src','form-action','script-src-elem','connect-src'].includes(directive))return '';
 let source='브라우저 내부 주소';
 try{const u=new URL(e.blockedURI);if(['https:','http:'].includes(u.protocol))source=u.origin;else source=u.protocol;}catch{}
 return '결제창 연결 차단: '+directive+' · '+source+' · 재결제하지 마세요.';
}
document.addEventListener('securitypolicyviolation',e=>{
 if(!pilotBusy&&!el('pilotArea').textContent.includes('인증 준비 완료'))return;
 const message=paymentPolicyMessage(e);
 if(message){pilotDiagnostic=message;pilotMessage(message)}
});
async function pilotApi(group,action=null,id=null){
 const opt=action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,confirm:true})}:{};
 const r=await fetch('/api/nxg-event-payment?event='+encodeURIComponent(group),opt),data=await r.json();
 if(!r.ok)throw Error(data.error||'실승인 테스트 확인 필요');return data;
}
async function loadPilot(data,version,group){
 const box=el('pilotArea');
 try{
 const state=await pilotApi(group);
 if(version!==pgVersion||group!==editing)return;
 box.replaceChildren(node('p',state.eventStatus==='active'&&state.operational?'운영 중 · 고객 QR에서 결제 진행':state.operational?'행사장 전용 MID 확정 후 운영 상태로 변경 가능':state.live?'실제 카드 승인 테스트 사용 가능 (본사 전용)':'실승인 비활성 · 전용 MID 및 콜백 설정 확인 후 사용','notice'));
 const assigned=Array.isArray(state.slots)?state.slots:[state.slot].filter(Boolean);
 if(assigned.length){
  box.append(node('p','행사장 전용 PG MID '+assigned.length+'개','name'));
  assigned.forEach((m,i)=>{const row=node('div',undefined,'row'),d=node('div');d.append(node('b',(i+1)+'번 MID '+m.maskedMid+' · '+m.cycle));d.append(node('small','월 한도 '+Number(m.monthlyLimit).toLocaleString('ko-KR')+'원'+(m.remainingAmount!==undefined?' · 승인 '+Number(m.usedAmount).toLocaleString('ko-KR')+'원 · 예약 '+Number(m.reservedAmount).toLocaleString('ko-KR')+'원 · 잔여 '+Number(m.remainingAmount).toLocaleString('ko-KR')+'원':''),'muted'));row.append(d,node('b',m.available===false?'확인 필요':m.remainingAmount===0?'한도 소진':'사용 가능'));box.append(row)});
 }else box.append(node('p','행사장 전용 PG MID 미배정','muted'));
 if(state.eventStatus!=='closed'&&(state.operational||!assigned.length)){
  for(const slot of data.slots.filter(s=>s.available)){const r=node('div',undefined,'row');r.append(node('b',slot.maskedMid+' · '+slot.cycle));const b=button('전용 MID 확정',()=>bindPilot(group,slot));b.disabled=!state.live&&!state.operational;r.append(b);box.append(r)}
 }
 const names={expired:'인증 만료 · 미승인',prepared:'인증 대기',confirming:'승인 확인 중',approved:'카드 승인 완료',review:'거래내역 확인 필요'};
 for(const o of data.orders){
  const prior=state.payments.find(p=>p.orderId===o.id),r=node('div',undefined,'row');
  const d=node('div');d.append(node('b','주문 '+o.id.slice(0,8)+' · '+Number(o.total).toLocaleString('ko-KR')+'원'),node('small',prior?(names[prior.status]||prior.status):'승인 전','muted'));if(prior){d.append(node('small','PG 주문번호: '+prior.pgOrderNo,'muted'));if(prior.approvalNumber)d.append(node('small',' · 승인번호: '+prior.approvalNumber+' · TID: '+prior.tid,'muted'))}r.append(d);
  const b=button('실승인 테스트',()=>payPilot(group,o));b.hidden=state.eventStatus==='active';b.disabled=!state.live||!state.slot||Boolean(prior)||state.payments.some(p=>p.status!=='expired')||Number(o.total)>Number(state.maxAmount)||Number(o.total)<100;r.append(b);box.append(r)
 }
 }catch(e){if(version===pgVersion&&group===editing)box.replaceChildren(node('p',e.message,'notice'));}
}
async function bindPilot(group,slot){
 if(pilotBusy||group!==editing)return;
 if(!window.confirm(slot.maskedMid+'을 행사장 전용으로 확정할까요? 해당 MID의 별도 승인 한도 및 행사장 사용 승인이 확인된 경우만 등록하세요. 기존 PG 보관함에서 이동됩니다.'))return;
 pilotBusy=true;try{await pilotApi(group,'bind',slot.id);if(group===editing)await loadPg()}catch(e){el('pilotArea').append(node('p',e.message,'notice'))}finally{pilotBusy=false}
}
function loadPgSdk(){
 if(window.KorpaySdk)return Promise.resolve();
 return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://payments.korpay.com/js/korpay-sdk.js';const timer=setTimeout(()=>{s.remove();reject(Error('코페이 결제창 로딩 시간이 초과됐습니다. 승인 요청 전입니다.'))},15000);s.onload=()=>{clearTimeout(timer);resolve()};s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('코페이 결제창을 불러올 수 없습니다. 승인 요청 전입니다.'))};document.head.append(s)})
}
function pilotMessage(message){const box=el('pilotMsg');box.textContent=pilotDiagnostic||message;box.className=(pilotDiagnostic||message)?'notice':''}
async function payPilot(group,o){
 if(pilotBusy||group!==editing)return;
 if(!window.confirm('실제 카드 '+Number(o.total).toLocaleString('ko-KR')+'원 승인 테스트입니다. 승인 이후 코페이에서 직접 취소해야 합니다. 진행할까요?'))return;
 pilotBusy=true;
 pilotDiagnostic='';
 let requested=false;
 try{
 pilotMessage('코페이 결제창을 준비하고 있습니다.');
 await loadPgSdk();if(typeof window.KorpaySdk?.payment!=='function')throw Error('코페이 결제창 확인 필요. 승인 요청 전입니다.');
 if(group!==editing)throw Error('행사장 확인 필요.');
 requested=true;
 const {paymentData}=await pilotApi(group,'prepare',o.id);
 if(group!==editing)throw Error('행사장 확인 필요.');
 // Use a fresh tap for payment SDK launch on mobile webviews. Never prepare again.
 const launch=button('카드 결제창 열기',()=>{
   launch.disabled=true;
   if(group!==editing){pilotMessage('행사장 확인 필요. 재결제하지 마세요.');return;}
   try{window.KorpaySdk.paymentTimeout=30000;
   window.KorpaySdk.payment('https://payments.korpay.com/v1',paymentData,{onStart:()=>pilotMessage('카드 인증창을 열었습니다.'),onError:()=>pilotMessage('승인 여부를 먼저 확인해 주세요. 재결제하지 마세요.'),onClose:()=>{pilotMessage('결제창이 닫혔습니다. 승인 상태를 확인해 주세요. 재결제하지 마세요.');if(group===editing)loadPg()}});
   }catch{pilotMessage('결제창 오류. 승인 여부를 확인해 주세요. 재결제하지 마세요.');}
 });
 pilotMessage(Number(o.total).toLocaleString('ko-KR')+'원 카드 결제창 열기 버튼을 눌러 인증을 진행해 주세요.');
 el('pilotArea').replaceChildren(node('p','인증 준비 완료 · 페이지를 닫거나 새로고침하지 마세요.','notice'),launch);
 return;
 }catch(e){pilotMessage(requested?'승인 상태 확인이 필요합니다. 재결제하지 마세요.':e.message);if(group===editing)await loadPg()}
 finally{pilotBusy=false}
}
el('pgAdd').onclick=()=>{if(el('pgSelect').value)changePg('add',el('pgSelect').value);else el('pgMsg').textContent='보관함 MID 후보를 선택해주세요.'};el('pgRefresh').onclick=loadPg;
reset();refresh().catch(e=>{el('list').textContent=e.message;msg(e.message)});
</script></html>`;


export function renderAdminPage(operationEnabled){
 if(!operationEnabled)return ADMIN_PAGE;
 return ADMIN_PAGE
  .replace('<option value="closed">종료</option>','<option value="active">운영</option><option value="closed">종료</option>')
  .replace('행사장 본사 테스트','NXG PICK 행사장 관리')
  .replace('본사 관리자 전용 · 테스트 주문 및 실승인 검증 · 실제 가맹점 정산 미연동.','행사 등록 · 참여 가맹점 지정 · 전용 PG MID · 주문 및 승인내역 관리')
  .replaceAll('행사장 주문 QR (본사 검증용)','행사장 주문 QR')
  .replace('행사 QR은 동일하게 유지되며 참여 매장 변경은 즉시 테스트 주문창에 반영됩니다.','행사 QR은 동일하게 유지되며 참여 매장 변경은 고객 주문창에 반영됩니다.')
  .replace('PG 보관함에서 후보만 연결합니다. 실제 MID 배정·예약·결제는 하지 않으며 사용 가능한 MID만 보관함에서 선택하세요. MID와 인증키는 고객에게 노출하지 않습니다.','보관함에서 행사장 사용이 승인된 MID를 선택한 후 전용으로 확정하세요. 신규 주문은 각 MID의 잔여 한도에 맞춰 배정됩니다.')
  .replace('테스트 주문내역','행사 주문내역').replace('행사장 실승인 테스트','PG 승인내역');
}
