import {createHmac,timingSafeEqual} from 'node:crypto';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID=/^[1-9][0-9]{0,18}$/;
export class AdminEventError extends Error{constructor(status,message){super(message);this.status=status}}
function cookie(header,name){
  for(const part of String(header||'').split(';')){const i=part.indexOf('=');if(i>=0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}
  return '';
}
export function readSession(headers,secret,now=Date.now()){
  const token=cookie(headers?.cookie,'nxg_admin_session');
  if(!secret||!token||token.length>4096)return null;
  const parts=token.split('.');if(parts.length!==2)return null;
  const [body,sig]=parts, expected=createHmac('sha256',secret).update(body).digest('base64url');
  const a=Buffer.from(sig),b=Buffer.from(expected);
  if(a.length!==b.length||!timingSafeEqual(a,b))return null;
  try{const p=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
    if(!ID.test(String(p.id))||typeof p.login_id!=='string'||!p.login_id||!Number.isSafeInteger(p.exp)||p.exp<=now)return null;
    return {id:String(p.id),login_id:p.login_id};
  }catch{return null}
}
export async function requireMaster(headers,secret,store){
  const session=readSession(headers,secret);
  if(!session)throw new AdminEventError(401,'관리자 로그인이 필요합니다.');
  const actor=await store.actor(session);
  if(!actor||actor.status!=='사용중'||String(actor.id)!==session.id||actor.login_id!==session.login_id)throw new AdminEventError(401,'관리자 로그인이 필요합니다.');
  if(actor.role!=='MASTER')throw new AdminEventError(403,'본사 관리자만 사용할 수 있습니다.');
  return actor;
}
export function validateSave(body,operationEnabled=false){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['id','name','status','merchantIds'].includes(k)))throw new AdminEventError(400,'행사장 정보를 확인해 주세요.');
  const name=typeof body.name==='string'?body.name.trim():'';
  const id=body.id??null,status=body.status;
  if((id!==null&&(typeof id!=='string'||!UUID.test(id)))||!name||name.length>120||!(operationEnabled?['draft','test','active','closed']:['draft','test','closed']).includes(status))throw new AdminEventError(400,'행사장 정보를 확인해 주세요.');
  if(!Array.isArray(body.merchantIds)||body.merchantIds.length<1||body.merchantIds.length>100)throw new AdminEventError(400,'참여 가맹점을 선택해 주세요.');
  const merchantIds=body.merchantIds.map(x=>String(x));
  if(merchantIds.some(x=>!ID.test(x))||new Set(merchantIds).size!==merchantIds.length)throw new AdminEventError(400,'가맹점 목록을 확인해 주세요.');
  return {id,name,status,merchantIds};
}
export function validateFinanceRange(start,end){
  const date=/^\d{4}-\d{2}-\d{2}$/;
  const parse=x=>{if(typeof x!=='string'||!date.test(x))return NaN;const t=Date.parse(x+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===x?t:NaN;};
  const a=parse(start),b=parse(end);
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<a||b-a>366*86400000)throw new AdminEventError(400,'조회 기간을 확인해 주세요.');
  return {start,end};
}
export function normalizeSearch(input){
  if(typeof input!=='string')throw new AdminEventError(400,'검색어를 확인해 주세요.');
  const q=input.trim();
  if(q.length<1||q.length>40||/[\u0000-\u001f]/.test(q))throw new AdminEventError(400,'가맹점명 또는 번호를 입력해 주세요.');
  return q;
}
export function previewOrigin(env){
  const host=String(env.VERCEL_BRANCH_URL||env.VERCEL_URL||'').trim();
  if(!/^payment-app-lv6a-[a-z0-9-]+-nxg-s-projects\.vercel\.app$/i.test(host))throw new AdminEventError(503,'테스트 주소를 확인해 주세요.');
  return 'https://'+host;
}
// Production access is limited to the verified NXG administrator domains.
// Admin and test-order writes require a verified MASTER session; catalogue and quotes are public via the event QR.
export const PRODUCTION_EVENT_ORIGIN='https://app.nxgsoft.co.kr';
export function eventEnvironment(env){
  if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main')return {enabled:true,production:true,operationEnabled:env.NXG_EVENT_OPERATION_ENABLED==='1'&&UUID.test(String(env.NXG_EVENT_OPERATION_EVENT_ID||'')),operationEventId:UUID.test(String(env.NXG_EVENT_OPERATION_EVENT_ID||''))?env.NXG_EVENT_OPERATION_EVENT_ID:null,origin:PRODUCTION_EVENT_ORIGIN,allowedOrigins:[PRODUCTION_EVENT_ORIGIN,'https://payment-app-ybtf.vercel.app']};
  if(env.VERCEL_ENV==='preview'&&env.NXG_EVENT_TEST_ENABLED==='1')return {enabled:true,production:false,origin:previewOrigin(env),allowedOrigins:[previewOrigin(env),previewOrigin({VERCEL_URL:env.VERCEL_URL})]};
  return {enabled:false};
}
export function sameOrigin(headers,allowed){
  const origin=headers?.origin;
  if(typeof origin!=='string')return false;
  try{return allowed.includes(new URL(origin).origin)&&new URL(origin).origin===origin}catch{return false}
}
export function eventLink(origin,id){
  if(!UUID.test(String(id)))throw new AdminEventError(400,'행사장 정보를 확인해 주세요.');
  return origin+'/api/nxg-event-test?view=page&event='+encodeURIComponent(id);
}
export function makeAdminStore(base,key,fetcher=fetch){
  const root=String(base).replace(/\/$/,'')+'/rest/v1/';
  async function request(path,params={},method='GET',body){
    const url=root+path+(Object.keys(params).length?'?'+new URLSearchParams(params):'');
    const r=await fetcher(url,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},cache:'no-store',...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!r.ok){
      if(path==='rpc/nxg_event_admin_save')throw new AdminEventError(409,'가맹점 상태 또는 행사장 정보를 확인해 주세요.');
      throw new AdminEventError(503,'조회에 실패했습니다.');
    }
    return r.json();
  }
  async function readAll(path,params){
    const result=[];
    for(let offset=0;offset<20000;offset+=1000){const rows=await request(path,{...params,limit:'1000',offset:String(offset)});if(!Array.isArray(rows))throw new AdminEventError(503,'조회에 실패했습니다.');result.push(...rows);if(rows.length<1000)return result;}
    throw new AdminEventError(503,'조회 범위를 확인해 주세요.');
  }
  return {
    async actor(session){const rows=await request('admin_users',{select:'id,login_id,role,status',id:'eq.'+session.id,login_id:'eq.'+session.login_id,status:'eq.사용중',limit:'1'});return rows[0]||null;},
    async list(){
      const groups=await readAll('nxg_event_groups',{select:'id,name,status,created_at',status:'in.(draft,test,active,closed)',order:'created_at.desc,id.asc'});
      if(!groups.length)return [];
      const members=await readAll('nxg_event_group_members',{select:'event_id,merchant_id,sort_order',event_id:'in.('+groups.map(x=>x.id).join(',')+')',order:'sort_order.asc,id.asc'});
      const ids=[...new Set(members.map(m=>String(m.merchant_id)))];
      const merchants=[];
      for(let i=0;i<ids.length;i+=100){merchants.push(...await request('merchants',{select:'id,merchant_name,status',id:'in.('+ids.slice(i,i+100).join(',')+')',limit:'100'}))}
      const names=new Map(merchants.map(m=>[String(m.id),m]));
      return groups.map(g=>({...g,members:members.filter(m=>m.event_id===g.id).map(m=>{const p=names.get(String(m.merchant_id));return {id:String(m.merchant_id),name:p?.merchant_name||'가맹점 확인 필요',status:p?.status||'확인필요'}})}));
    },
    async search(q){
      const normalized=normalizeSearch(q);
      const filter=ID.test(normalized)?{id:'eq.'+normalized}:{merchant_name:'ilike.*'+normalized.replace(/[\\%_*]/g,x=>'\\'+x)+'*'};
      return (await request('merchants',{...filter,select:'id,merchant_name,status',status:'eq.운영',order:'merchant_name.asc,id.asc',limit:'30'})).map(m=>({id:String(m.id),name:m.merchant_name,status:m.status}));
    },
    async finance(range){return request('rpc/nxg_event_finance_list',{},'POST',{p_start:range.start,p_end:range.end});},
    async save(value){return request('rpc/nxg_event_admin_save',{},'POST',{p_event_id:value.id,p_name:value.name,p_status:value.status,p_merchant_ids:value.merchantIds})},
    async event(id){if(!UUID.test(String(id)))throw new AdminEventError(400,'행사장 정보를 확인해 주세요.');const rows=await request('nxg_event_groups',{select:'id,name,status',id:'eq.'+id,status:'in.(test,active)',limit:'1'});return rows[0]||null;}
  }
}
