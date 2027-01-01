import {AdminEventError,requireMaster,validateSave,normalizeSearch,eventEnvironment,sameOrigin,eventLink,makeAdminStore} from '../server/nxg-event-admin-core.js';
import {ADMIN_PAGE} from '../server/nxg-event-admin-page.js';
const JSON_ERROR=(res,status,message)=>res.status(status).json({error:message});
export function handlerFactory({store,secret,origin,allowedOrigins=[origin],qr,enabled=true}){
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    if(!enabled)return JSON_ERROR(res,404,'테스트 기능 비활성');
    if(!['GET','POST'].includes(req.method))return JSON_ERROR(res,405,'허용되지 않은 요청');
    try{
      await requireMaster(req.headers,secret,store);
      if(req.method==='POST'){
        if(!sameOrigin(req.headers,allowedOrigins))throw new AdminEventError(403,'같은 관리자 페이지에서 다시 시도해 주세요.');
        let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{throw new AdminEventError(400,'입력값 확인 필요')}
        const value=validateSave(body);
        const id=await store.save(value);
        return res.status(200).json({success:true,id});
      }
      if(req.query?.view==='page'){
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline' https://payments.korpay.com; style-src 'unsafe-inline' https://payments.korpay.com; connect-src 'self' https://payments.korpay.com; img-src 'self' data: https://payments.korpay.com; frame-src https://payments.korpay.com; base-uri 'none'; frame-ancestors 'none'; form-action https://payments.korpay.com");
        return res.status(200).send(ADMIN_PAGE);
      }
      if(req.query?.action==='search')return res.status(200).json({merchants:await store.search(normalizeSearch(req.query.q))});
      if(req.query?.action==='qr'){
        const event=await store.event(req.query.id);
        if(!event||event.status!=='test')throw new AdminEventError(404,'테스트 상태 행사장이 없습니다.');
        const link=eventLink(origin,event.id),png=await qr(link);
        res.setHeader('Content-Type','image/png');res.setHeader('Content-Disposition','inline; filename="nxg-event-qr.png"');
        return res.status(200).send(png);
      }
      const events=await store.list();
      return res.status(200).json({events:events.map(e=>({...e,link:e.status==='test'?eventLink(origin,e.id):null}))});
    }catch(e){
      if(e instanceof AdminEventError){
        if(e.status===401&&req.method==='GET'&&req.query?.view==='page'){res.setHeader('Location','/admin-login');return res.status(302).end();}
        return JSON_ERROR(res,e.status,e.message);
      }
      return JSON_ERROR(res,503,'행사장 관리 처리에 실패했습니다.');
    }
  };
}
export default async function handler(req,res){
  const env=process.env;
  const base=env.SUPABASE_URL||env.VITE_SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,secret=env.ADMIN_SESSION_SECRET;
  if(!base||!key||!secret)return JSON_ERROR(res,503,'Preview 관리자 설정이 필요합니다.');
  try{
    const cfg=eventEnvironment(env);
    if(!cfg.enabled)return JSON_ERROR(res,404,'테스트 기능 비활성');
    const {origin,allowedOrigins}=cfg;
    const qr=async link=>{const mod=await import('qrcode');return (mod.default||mod).toBuffer(link,{type:'png',width:280,margin:3,errorCorrectionLevel:'M'});};
    return handlerFactory({store:makeAdminStore(base,key),secret,origin,allowedOrigins,qr})(req,res);
  }catch{return JSON_ERROR(res,503,'Preview 주소 설정 확인 필요');}
}
