type Schedule = { id: string; schedule_date: string; title: string; merchant_name: string; memo: string; completed: boolean; completed_at: string | null }
type Access = { enabled: boolean; canManagePermissions: boolean; dueCount: number; today: string; accountId: number }
type Scope = 'pending' | 'due' | 'completed'
type Account = { id: number; login_id: string; admin_name: string; company_name: string; role: string; enabled: boolean }
const css = `
#nxg-schedule-dialog{width:min(94vw,680px);max-height:88vh;max-height:88dvh;box-sizing:border-box;padding:18px;border:0;border-radius:14px;background:#fff;color:#17263b;text-align:left;font:15px/1.5 Arial,'Noto Sans KR',sans-serif;overflow:auto;overscroll-behavior:contain;z-index:2147483600}
#nxg-schedule-dialog::backdrop{background:rgba(0,0,0,.55)}
#nxg-schedule-dialog *{box-sizing:border-box}
#nxg-schedule-dialog h2{font-size:21px;margin:0;color:#174981}
#nxg-schedule-dialog h3{font-size:16px;margin:8px 0;color:#174981}
#nxg-schedule-dialog p{margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}
#nxg-schedule-dialog .nxgs-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
#nxg-schedule-dialog button{width:auto;min-width:0;min-height:38px;padding:8px 12px;margin:0;background:#174981;color:white;border:1px solid #174981;border-radius:8px;font:inherit;font-weight:700;white-space:normal;cursor:pointer}
#nxg-schedule-dialog button.nxgs-secondary{background:#f0f5fb;color:#174981;border-color:#cbd8e7}
#nxg-schedule-dialog button:disabled{opacity:.5;cursor:default}
#nxg-schedule-dialog label{display:block;font-weight:700;margin:8px 0}
#nxg-schedule-dialog input,#nxg-schedule-dialog textarea{display:block;width:100%;min-width:0;min-height:40px;border:1px solid #cbd8e7;border-radius:8px;padding:9px;margin:4px 0;background:white;color:#17263b;font:inherit}
#nxg-schedule-dialog article{border-top:1px solid #dbe4ef;padding:12px 0;overflow-wrap:anywhere}
#nxg-schedule-dialog .nxgs-note{color:#536478;font-size:13px}
#nxg-schedule-dialog .nxgs-late{color:#b91c1c;font-weight:700}
#nxg-schedule-dialog .nxgs-status{color:#174981;font-size:14px}
#nxg-schedule-menu{flex:1 1 auto;min-width:0;white-space:nowrap;cursor:pointer}
`
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n }
function btn(label: string, fn: () => void, secondary = false) { const b = el('button', label, secondary ? 'nxgs-secondary' : ''); b.type = 'button'; b.onclick = fn; return b }
async function api<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch('/api/admin-schedules', { method: 'POST', credentials: 'include', cache: 'no-store', headers: {'Content-Type':'application/json'}, body: JSON.stringify({action,...body}) })
  const r = await res.json().catch(() => null)
  if (!res.ok || r?.success !== true) throw new Error(r?.message || '일정관리 서버에 연결하지 못했습니다.')
  return r as T
}
const errorText = (e: unknown) => e instanceof Error ? e.message : '처리 중 오류가 발생했습니다.'
export function mountNxgAdminSchedules(mode: 'pc' | 'mobile') {
  const route = mode === 'pc' ? '/pg-admin' : '/pg-admin-mobile'
  const menu = document.querySelector<HTMLElement>(mode === 'pc' ? '.admin-menu' : '.nxg-mobile-admin-tabs')
  const loginId = sessionStorage.getItem('admin_id')
  if (!menu || !loginId || menu.dataset.nxgScheduleMounted) return
  menu.dataset.nxgScheduleMounted = '1'
  if (!document.getElementById('nxg-schedule-style')) { const style = el('style',css); style.id='nxg-schedule-style'; document.head.append(style) }
  const live = () => location.pathname === route && menu.isConnected && sessionStorage.getItem('admin_id') === loginId
  let access: Access | null = null
  let checking = false
  let lastPopup = ''
  let dialog: HTMLDialogElement | null = null
  let originalColumns = menu.style.gridTemplateColumns
  const remove = () => { if (dialog?.open) dialog.close(); dialog?.remove(); dialog = null; document.getElementById('nxg-schedule-menu')?.remove(); if(mode==='mobile') menu.style.gridTemplateColumns=originalColumns }
  const button = btn('일정관리', () => { void open('pending') })
  button.id = 'nxg-schedule-menu'
  button.style.cssText = mode === 'mobile' ? 'min-height:46px;border:1px solid #cbd7e5;background:white;color:#174981;border-radius:8px;font-size:clamp(11px,3.3vw,14px);font-weight:800;padding:4px 2px;' : 'margin:4px;padding:8px 10px;border:0;border-radius:6px;background:#174981;color:#fff;font-weight:800;'
  const paint = () => {
    if (!live() || !access?.enabled) { remove(); return }
    if (!button.isConnected) { menu.append(button); if (mode==='mobile') menu.style.gridTemplateColumns=`repeat(${menu.querySelectorAll('.nxg-mobile-admin-tab').length + 1}, minmax(0,1fr))` }
    button.textContent = '일정관리' + (access.dueCount ? ` (${access.dueCount})` : '')
  }
  async function refresh(auto = true) {
    if (!live() || checking) return
    checking = true
    try {
      const next = await api<Access>('access')
      if (!live()) return
      if (access && access.accountId !== next.accountId) { remove(); lastPopup = '' }
      access = next; paint()
      if (auto && next.enabled && next.dueCount > 0 && lastPopup !== next.today && !dialog?.open && !document.querySelector('dialog[open]') && !document.getElementById('nxg-admin-notice-dialog') && document.visibilityState === 'visible') {
        lastPopup = next.today
        void open('due', true)
      }
    } catch (e) { console.warn('NXG schedule access check:', errorText(e)) }
    finally { checking = false }
  }
  async function open(initial: Scope, automatic = false) {
    if (!live() || dialog?.open) return
    try { access = await api<Access>('access'); if (!live()) return; paint(); if (!access.enabled || dialog?.open) return }
    catch(e) { if (!automatic) alert(errorText(e)); else lastPopup=''; return }
    const d = el('dialog'); d.id = 'nxg-schedule-dialog'; d.setAttribute('aria-label','업무 일정관리'); dialog=d
    const close = () => d.close()
    const top = el('div','','nxgs-row'); const heading=el('h2', initial==='due'?'오늘의 업무 일정':'일정관리'); heading.style.flex='1'; top.append(heading,btn('닫기',close,true))
    const status = el('p','','nxgs-status'); status.setAttribute('role','status')
    const controls = el('div','','nxgs-row'); const body = el('div'); d.append(top,controls,status,body)
    let scope: Scope=initial, page=1, sequence=0, busy=false
    const say=(s:string)=>{status.textContent=s}
    const safe=async(fn:()=>Promise<void>)=>{if(busy||!d.open)return;busy=true;try{await fn()}catch(e){say(errorText(e))}finally{busy=false}}
    const setMode=(next:Scope)=>{if(busy)return;scope=next;page=1;void list()}
    controls.append(btn('오늘 / 미처리',()=>setMode('due'),true),btn('전체 미완료',()=>setMode('pending'),true),btn('완료내역',()=>setMode('completed'),true),btn('+ 일정 등록',()=>edit()))
    if(access.canManagePermissions)controls.append(btn('사용 권한 설정',()=>{if(!busy)void permissions(1)},true))
    const paginate=(total:number,size:number,p:number,fn:(v:number)=>void)=>{const bar=el('div','','nxgs-row');const prev=btn('이전',()=>fn(p-1),true);prev.disabled=p<=1;const next=btn('다음',()=>fn(p+1),true);next.disabled=p*size>=total;bar.append(prev,el('span',`${p} / ${Math.max(1,Math.ceil(total/size))} 페이지`,'nxgs-note'),next);return bar}
    const list=async()=>{
      const seq=++sequence; heading.textContent=scope==='due'?'오늘의 업무 일정':scope==='completed'?'완료 일정':'일정관리'; say('불러오는 중...');body.replaceChildren()
      try{const r=await api<{schedules:Schedule[];total:number;pageSize:number;today:string}>('list',{scope,page});if(seq!==sequence||!d.open||!live())return
        if(!r.schedules.length&&page>1){page--;void list();return}
        say(`${r.total}건 · ${r.today} (한국시간)`);if(!r.schedules.length)body.append(el('p','등록된 일정이 없습니다.'))
        for(const s of r.schedules){const item=el('article');const late=!s.completed&&s.schedule_date<r.today;item.append(el('p',s.schedule_date+(late?' · 미처리':s.completed?' · 완료':''),late?'nxgs-late':'nxgs-note'),el('h3',s.title));if(s.merchant_name)item.append(el('p',s.merchant_name));if(s.memo)item.append(el('p',s.memo,'nxgs-note'));const actions=el('div','','nxgs-row');actions.append(btn(s.completed?'미완료로 변경':'처리완료',()=>{void safe(async()=>{await api('complete',{id:s.id,completed:!s.completed});await list();void refresh(false)})}),btn('수정',()=>edit(s),true),btn('삭제',()=>{if(confirm('이 일정만 삭제할까요?'))void safe(async()=>{await api('delete',{id:s.id});await list();void refresh(false)})},true));item.append(actions);body.append(item)}
        body.append(paginate(r.total,r.pageSize,page,p=>{if(!busy){page=p;void list()}}))
      }catch(e){if(seq===sequence)say(errorText(e))}
    }
    const edit=(s?:Schedule)=>{if(busy)return;++sequence;heading.textContent=s?'일정 수정':'일정 등록';say('');body.replaceChildren();const form=el('form');const field=(label:string,input:HTMLInputElement|HTMLTextAreaElement)=>{const l=el('label',label);l.append(input);form.append(l)};const date=el('input');date.type='date';date.required=true;date.value=s?.schedule_date||access?.today||'';field('알림 날짜',date);const title=el('input');title.required=true;title.maxLength=200;title.placeholder='예: 해지처리, 단말기 회수';title.value=s?.title||'';field('업무 제목',title);const name=el('input');name.maxLength=200;name.placeholder='가맹점명 / CPID (선택)';name.value=s?.merchant_name||'';field('가맹점명',name);const memo=el('textarea');memo.maxLength=2000;memo.rows=4;memo.value=s?.memo||'';field('상세 내용',memo);const row=el('div','','nxgs-row');const save=el('button',s?'수정 저장':'일정 등록');save.type='submit';row.append(save,btn('취소',()=>{if(!busy)void list()},true));form.append(row);form.onsubmit=e=>{e.preventDefault();void safe(async()=>{save.disabled=true;try{await api(s?'update':'create',{...(s?{id:s.id}:{}),scheduleDate:date.value,title:title.value,merchantName:name.value,memo:memo.value});scope=s?.completed?'completed':'pending';page=1;await list();void refresh(false)}finally{save.disabled=false}})};body.append(form)}
    const permissions=async(p:number)=>{const seq=++sequence;heading.textContent='일정관리 사용 권한';say('불러오는 중...');body.replaceChildren();try{const r=await api<{users:Account[];total:number;pageSize:number}>('permissions',{page:p});if(seq!==sequence||!d.open||!live())return;say('최고관리자 기본 허용 · 다른 계정의 일정 내용은 조회하지 않습니다.');for(const u of r.users){const item=el('article');item.append(el('h3',`${u.admin_name||u.company_name||u.login_id} (${u.login_id})`),el('p',({BRANCH:'지사',AGENCY:'대리점',MANAGER:'담당자'} as Record<string,string>)[u.role]||u.role,'nxgs-note'));const b=btn(u.enabled?'사용 차단':'사용 허용',()=>{void safe(async()=>{await api('setPermission',{adminUserId:u.id,enabled:!u.enabled});await permissions(p)})},u.enabled);item.append(el('p',u.enabled?'현재: 사용 가능':'현재: 사용 제한'),b);body.append(item)}if(!r.users.length)body.append(el('p','설정할 계정이 없습니다.'));body.append(paginate(r.total,r.pageSize,p,v=>{if(!busy)void permissions(v)}))}catch(e){if(seq===sequence)say(errorText(e))}}
    d.addEventListener('close',()=>{++sequence;d.remove();if(dialog===d)dialog=null;void refresh(false)},{once:true})
    document.body.append(d);d.showModal();void list()
  }
  const timer=window.setInterval(()=>{if(!live()){window.clearInterval(timer);remove();return}if(document.visibilityState==='visible')void refresh()},60000)
  document.addEventListener('visibilitychange',()=>{if(live()&&document.visibilityState==='visible')void refresh()})
  void refresh()
}
