import {pilotConfig,makePilotReturn} from '../server/nxg-event-payment-pilot.js';
export default async function handler(req,res){
 try{return await makePilotReturn(pilotConfig(process.env))(req,res)}
 catch{return res.status(503).send('테스트 결제 상태 확인 필요. 재결제하지 마세요.')}
}
