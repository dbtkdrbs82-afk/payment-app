import {makePgHandler,makePgStore,runtime} from '../server/nxg-event-order-core.js';
export default async function handler(req,res){
 try{const cfg=runtime(process.env);if(!cfg.enabled)return res.status(404).json({error:'테스트 기능 비활성'});if(!cfg.secret)return res.status(503).json({error:'관리자 인증 설정 필요'});return makePgHandler({...cfg,store:makePgStore(cfg.read,cfg.rpc)})(req,res)}catch{return res.status(503).json({error:'테스트 연결 설정 확인 필요'})}
}
