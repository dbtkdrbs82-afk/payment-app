import {pilotConfig,makePilotReturn} from '../server/nxg-event-payment-pilot.js';
export default async function handler(req,res){
 // Production approvals return only to the dedicated Supabase function, not this legacy Preview route.
 if(process.env.VERCEL_ENV==='production'&&process.env.NXG_EVENT_OPERATION_ENABLED!=='1')return res.status(404).send('결제 결과 수신 전용 주소를 확인해 주세요.');
 try{const cfg=pilotConfig(process.env);return await makePilotReturn({...cfg,live:cfg.production?cfg.operationEnabled:cfg.live,operational:cfg.production&&cfg.operationEnabled})(req,res)}
 catch{return res.status(503).send('테스트 결제 상태 확인 필요. 재결제하지 마세요.')}
}
