import {pilotConfig,makePilotAdmin,makeOperationalCheckout} from '../server/nxg-event-payment-pilot.js';
export default async function handler(req,res){
 try{const cfg=pilotConfig(process.env);return await (["checkout","checkout-status"].includes(req.query?.action)?makeOperationalCheckout(cfg):makePilotAdmin(cfg))(req,res)}
 catch{return res.status(503).json({error:'행사장 실승인 테스트 설정 확인 필요'})}
}
