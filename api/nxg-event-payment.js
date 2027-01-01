import {pilotConfig,makePilotAdmin} from '../server/nxg-event-payment-pilot.js';
export default async function handler(req,res){
 try{return await makePilotAdmin(pilotConfig(process.env))(req,res)}
 catch{return res.status(503).json({error:'행사장 실승인 테스트 설정 확인 필요'})}
}
