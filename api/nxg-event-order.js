import {makeOrderHandler,runtime} from '../server/nxg-event-order-core.js';
export default async function handler(req,res){
 try{const cfg=runtime(process.env);return makeOrderHandler(cfg)(req,res)}catch{return res.status(503).json({error:'테스트 연결 설정 확인 필요'})}
}
