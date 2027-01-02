import { EventError,loadEvent,makeRestReader,quoteCart } from '../server/nxg-event-core.js';
import { requireMaster,makeAdminStore,eventEnvironment,sameOrigin,AdminEventError } from '../server/nxg-event-admin-core.js';
import { renderEventPage } from '../server/nxg-event-page.js';
export function makeHandler({read,enabled=true,production=false,operationEnabled=false,operationEventId=null,secret,store,allowedOrigins}){
  return async function handler(req,res){
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(!enabled)return res.status(404).json({error:'테스트 기능 비활성'});
    if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'허용되지 않은 요청'});}
    try{
      if(production&&req.method==='POST'&&!sameOrigin(req.headers,allowedOrigins))throw new AdminEventError(403,'행사장 페이지에서 다시 시도해 주세요.');
      const eventId=req.query?.event;
      if(typeof eventId!=='string')throw new EventError(400,'행사장 주소를 확인해 주세요.');
      const canOperate=Boolean(operationEnabled&&(!operationEventId||eventId===operationEventId));
      const event=await loadEvent(read,eventId,canOperate);
      if(req.method==='GET'){
        if(req.query.view==='page'){
          res.setHeader('Content-Type','text/html; charset=utf-8');
          const operational=Boolean(canOperate&&event.status==='active');
          const csp=operational?"default-src 'none'; script-src 'unsafe-inline' https://payments.korpay.com; style-src 'unsafe-inline' https://payments.korpay.com; connect-src 'self' https://payments.korpay.com; img-src https: data:; frame-src 'self' https://payments.korpay.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://payments.korpay.com":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https: data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
          res.setHeader('Content-Security-Policy',csp);
          // Public QR visitors can browse and quote; only the existing master
          // session may expose the separate test-order action.
          let canSaveTestOrder=!production;
          if(production){try{await requireMaster(req.headers,secret,store);canSaveTestOrder=true}catch(e){if(!(e instanceof AdminEventError))throw e;}}
          return res.status(200).send(renderEventPage(canSaveTestOrder,operational));
        }
        return res.status(200).json(event.catalog);
      }
      const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='items'))throw new EventError(400,'주문 내용 확인 필요');
      return res.status(200).json(quoteCart(event,body.items).publicQuote);
    }catch(e){
      if(e instanceof SyntaxError)return res.status(400).json({error:'주문 내용 확인 필요'});
      if(e instanceof EventError||e instanceof AdminEventError)return res.status(e.status).json({error:e.message});
      return res.status(503).json({error:'행사장 조회가 지연되고 있습니다.'});
    }
  }
}
export default async function handler(req,res){
  // This route can never charge or write data, and is disabled by default.
  let cfg;try{cfg=eventEnvironment(process.env)}catch{return res.status(503).json({error:'테스트 주소 설정 필요'})};
  const {enabled,production,allowedOrigins,operationEnabled,operationEventId}=cfg;
  const base=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!enabled)return res.status(404).json({error:'테스트 기능 비활성'});
  const secret=process.env.ADMIN_SESSION_SECRET;
  if(!base||!key||(production&&!secret))return res.status(503).json({error:'테스트 연결 설정 필요'});
  return makeHandler({read:makeRestReader(base,key),enabled,production,operationEnabled,operationEventId,secret,allowedOrigins,store:makeAdminStore(base,key)})(req,res);
}
