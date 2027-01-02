import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {validateFinanceRange,makeAdminStore} from '../server/nxg-event-admin-core.js';
import {handlerFactory} from '../api/nxg-event-admin.js';
import {readFileSync} from 'node:fs';
const origin='https://app.nxgsoft.co.kr', secret='finance-fixture';
const body=Buffer.from(JSON.stringify({id:1,login_id:'master',exp:Date.now()+60000})).toString('base64url');
const headers={cookie:'nxg_admin_session='+body+'.'+createHmac('sha256',secret).update(body).digest('base64url')};
const master={id:1,login_id:'master',role:'MASTER',status:'사용중'};
const response=()=>({code:0,body:null,setHeader(){},status(x){this.code=x;return this},json(x){this.body=x;return this}});
test('event finance rejects invalid or overlong dates',()=>{
 assert.deepEqual(validateFinanceRange('2027-01-01','2027-01-02'),{start:'2027-01-01',end:'2027-01-02'});
 for(const args of [['2027-02-30','2027-03-03'],['2027-01-02','2027-01-01'],['2027-01-01','2028-01-05'],[null,'2027-01-01']])assert.throws(()=>validateFinanceRange(...args));
});
test('only MASTER can see event finance read-only and request validation runs',async()=>{
 let calls=0;const store={actor:async()=>master,finance:async r=>{calls++;assert.deepEqual(r,{start:'2027-01-01',end:'2027-01-02'});return {totalCount:1,payments:[]}}};
 const cfg={secret,origin,store},req={method:'GET',headers,query:{action:'finance',start:'2027-01-01',end:'2027-01-02'}};
 let res=response();await handlerFactory(cfg)(req,res);assert.equal(res.code,200);assert.equal(calls,1);
 res=response();await handlerFactory(cfg)({...req,headers:{}},res);assert.equal(res.code,401);
 res=response();await handlerFactory({...cfg,store:{...store,actor:async()=>({...master,role:'BRANCH'})}})(req,res);assert.equal(res.code,403);
 res=response();await handlerFactory(cfg)({...req,query:{...req.query,start:'2027-01-50'}},res);assert.equal(res.code,400);assert.equal(calls,1);
});
test('finance RPC receives only verified range, not credentials or merchant identities in URL',async()=>{
 let passed;const store=makeAdminStore('https://db.invalid','server-key',async(url,options)=>{passed={url,options};return {ok:true,json:async()=>({totalCount:0,payments:[]})}});
 await store.finance({start:'2027-01-01',end:'2027-01-02'});
 assert.match(passed.url,/rpc\/nxg_event_finance_list$/);assert.equal(passed.options.method,'POST');
 assert.deepEqual(JSON.parse(passed.options.body),{p_start:'2027-01-01',p_end:'2027-01-02'});assert(!passed.url.includes('server-key'));
});
test('event finance does not create fake payment records or bank actions',()=>{
 const sql=readFileSync(new URL('../sql/08_event_finance.sql',import.meta.url),'utf8');
 assert(!/\b(?:INSERT INTO|UPDATE|DELETE FROM|ALTER TABLE)\s+public\.payments\b/i.test(sql));
 const ui=readFileSync(new URL('../src/nxg-event-finance.ts',import.meta.url),'utf8');
 assert.match(ui,/기존 결제 원장과 별도 집계/);assert.match(ui,/출금보류/);assert(!ui.includes('innerHTML'));assert(!ui.includes('admin-payout-complete'));
});
