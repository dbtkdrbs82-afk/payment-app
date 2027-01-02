// Real event approvals and allocations. Deliberately not added to ordinary payment
// totals or the bank-transfer selection: a single provider approval is not 3 PG transactions.
type Allocation = { merchantName:string; amount:number; feeRate:number|null; fee:number|null; net:number|null; cycle:string|null; dueDate:string|null; status:string; backfill:boolean|null; capturedAt:string|null }
type Approval = { eventName:string; approvedAt:string; approvalNumber:string; orderNumber:string; amount:number; allocations:Allocation[] }
type Result = { totalCount:number; payments:Approval[] }
const won=(value:number|null)=>value===null||value===undefined?'확인 필요':Number(value).toLocaleString('ko-KR')+'원'
const kstDay=(d:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(d)
const dateTime=(iso:string)=>new Date(iso).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})
function node<K extends keyof HTMLElementTagNameMap>(tag:K,label='',style?:string):HTMLElementTagNameMap[K]{
 const el=document.createElement(tag);el.textContent=label;if(style)el.style.cssText=style;return el
}
function row(values:string[],header=false){
 const tr=node('tr');for(const value of values)tr.append(node(header?'th':'td',value,'text-align:left;padding:7px 8px;border-bottom:1px solid #e2e8f0;white-space:nowrap;'));return tr
}
export function mountNxgEventFinance(anchor:Element|null,mode:'payment'|'payout',range?:{start:string;end:string}){
 if(!anchor||String(sessionStorage.getItem('admin_role')||'').toUpperCase()!=='MASTER')return
 anchor.querySelector('[data-nxg-event-finance]')?.remove()
 const panel=node('section','','box-sizing:border-box;width:100%;flex-basis:100%;margin:12px 0 4px;padding:12px 14px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;')
 panel.dataset.nxgEventFinance=mode
 const bar=node('div','','display:flex;flex-wrap:wrap;gap:8px;align-items:center;');panel.append(bar)
 bar.append(node('strong',mode==='payment'?'행사장 결제내역':'행사장 가맹점별 출금예정내역','margin-right:8px;'))
 bar.append(node('span','승인일 기준'))
 const start=node('input'),end=node('input');start.type=end.type='date'
 const now=new Date();start.value=range?.start||kstDay(mode==='payment'?now:new Date(now.getTime()-30*86400000));end.value=range?.end||kstDay(now)
 const refresh=node('button','조회');refresh.type='button'
 bar.append(start,node('span','~'),end,refresh)
 const info=node('p','','margin:8px 0;font-size:13px;color:#475569;');panel.append(info)
 const body=node('div','','overflow-x:auto;');panel.append(body);anchor.append(panel)
 let revision=0
 async function load(){
  const current=++revision;refresh.disabled=true;info.textContent='행사장 내역 조회 중…';body.replaceChildren()
  try{
   const query=new URLSearchParams({action:'finance',start:start.value,end:end.value})
   const response=await fetch('/api/nxg-event-admin?'+query,{credentials:'include',cache:'no-store'})
   const data:Result=await response.json()
   if(!response.ok||!Array.isArray(data.payments)||!Number.isSafeInteger(data.totalCount))throw Error('조회 실패')
   if(current!==revision||!panel.isConnected)return
   const payments=data.payments
   if(!payments.length){info.textContent='조회 기간에 실제 승인된 행사장 결제가 없습니다.';return}
   const total=payments.reduce((sum,p)=>sum+Number(p.amount),0)
   const count=payments.reduce((sum,p)=>sum+p.allocations.length,0)
   const truncated=data.totalCount>payments.length?' · 최근 200건 표시, 기간을 좁혀주세요.':''
   const table=node('table','','width:100%;border-collapse:collapse;font-size:13px;')
   const head=node('thead'),tb=node('tbody');table.append(head,tb);body.append(table)
   if(mode==='payment'){
    info.textContent='실제 승인 '+payments.length+'건 · '+won(total)+' · 가맹점 배분 '+count+'건 (기존 결제 원장과 별도 집계)'+truncated
    head.append(row(['승인일시','행사장','실제 승인번호','실승인액','가맹점별 배분','상태'],true))
    for(const p of payments){
     const names=p.allocations.map(a=>a.merchantName+' '+won(a.amount)).join(' / ')
     tb.append(row([dateTime(p.approvedAt),p.eventName,p.approvalNumber,won(p.amount),names,'승인 완료']))
    }
   }else{
    let net=0,missing=0
    for(const p of payments)for(const a of p.allocations){if(a.net===null||a.net===undefined)missing++;else net+=Number(a.net)}
    info.textContent='행사장 배분 '+count+'건 · 총 '+won(total)+' · 정산예정 '+won(net)+(missing?' (정산 기준 확인 '+missing+'건 제외)':'')+' · 현재 조회 전용 / 출금보류 (취소 연동 확인 전)'+truncated
    head.append(row(['승인일시','행사장','가맹점명','배분금액','수수료','정산예정금액','정산주기','정산예정일','출금상태'],true))
    for(const p of payments)for(const a of p.allocations){
     tb.append(row([dateTime(p.approvedAt),p.eventName,a.merchantName,won(a.amount),won(a.fee),won(a.net),a.cycle||'확인 필요',a.dueDate||'확인 필요',a.capturedAt?(a.backfill?'출금보류 (기존 승인 기준 확인)':'출금보류 (취소 연동 확인 전)'):'정산 기준 확인 필요']))
    }
   }
  }catch{if(current===revision&&panel.isConnected)info.textContent='행사장 내역을 불러오지 못했습니다. 다시 조회해 주세요.'}
  finally{if(current===revision)refresh.disabled=false}
 }
 refresh.addEventListener('click',()=>{void load()});void load()
}
