import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('event allocates verified gross receipts once, preserves true PG transaction',()=>{
 const sql=read('sql/09_event_unified_ledger.sql');
 assert.match(sql,/mode='operational' AND status='approved'/);
 assert.match(sql,/nxg_event_payment_allocation_unique/);
 assert.match(sql,/v_posted_total<>v_total/);
 assert.match(sql,/payment_key IS NULL AND approval_number IS NULL AND pg_order_no IS NULL AND pg_mid IS NULL/);
 assert.match(sql,/'행사장 온라인인증'/);
 assert.match(sql,/'출금보류',true/);
 assert(!/DELETE FROM public\.payments/i.test(sql));
});
test('payment and payout manager use original ledger and still exclude held records from payout/export',()=>{
 const s=read('src/main.ts');
 assert(!s.includes('mountNxgEventFinance'));
 assert.match(s,/eventHold = Boolean\(row.nxg_event_allocation_id\)/);
 assert.match(s,/row.payout_hold === true && !row.eventHold/);
 assert.match(s,/행사장 보류/);
 assert.match(s,/p\.payout_hold === true \|\|/);
 assert.match(s,/nxg_event_provider_cost/);
 assert.match(s,/nxg_event_shared_approval_number/);
});
test('legacy automatic payout and actual direct cancel do not use shared event allocation',()=>{
 const cron=read('api/auto-payout.ts'),cancel=read('api/korpay-cancel.ts');
 assert.match(cron,/\.is\('nxg_event_allocation_id', null\)/);
 assert.match(cancel,/if \(payment.nxg_event_allocation_id\)/);
 assert(cancel.indexOf('if (payment.nxg_event_allocation_id)')<cancel.indexOf('const pgOrderNo ='));
});
test('existing payout grouping and date filter render 3 held event rows with normal records',async()=>{
 const vm=await import('node:vm'), ts=await import('typescript');
 const s=read('src/main.ts');
 const grouping=s.slice(s.indexOf('const payoutGroupMap: Record<string, PayoutGroup>'),s.indexOf('const payoutOrgMerchantsLoadStart = performance.now()'));
 const filtering=s.slice(s.indexOf('const getFilteredPayoutRows = () =>'),s.indexOf('const getTossDepositDate = (createdAt: string) =>'));
 assert(grouping.includes('const payoutRows: PayoutGroup[]'));
 const payments=[
  {id:100,merchant_id:40,merchant_name:'A',amount:1000,fee_amount:33,settlement_amount:967,settlement_cycle:'3일',settlement_due_date:'2027-01-06'},
  {id:101,merchant_id:42,merchant_name:'B',amount:123,fee_amount:4,settlement_amount:119,settlement_cycle:'4일',settlement_due_date:'2027-01-07'},
  {id:102,merchant_id:43,merchant_name:'C',amount:1000,fee_amount:0,settlement_amount:1000,settlement_cycle:'3일',settlement_due_date:'2027-01-06'},
 ].map(x=>({...x,status:'paid',settlement_status:'정산대기',payout_hold:true,payout_status:'출금보류',pg_company:'코페이',created_at:'2027-01-02T04:49:57Z',nxg_event_allocation_id:'event-'+x.id,nxg_event_provider_due_date:'2027-01-06'}));
 payments.push({id:3,merchant_id:7,merchant_name:'normal',amount:100,fee_amount:3,settlement_amount:97,settlement_cycle:'3일',settlement_due_date:'2027-01-06',status:'paid',settlement_status:'정산대기',payout_status:'출금대기',payout_hold:false,pg_company:'코페이',created_at:'2027-01-02T04:49:57Z'});
 const inputs={'#payout-start-date':'2027-01-06','#payout-end-date':'2027-01-07','#payout-pg-filter':'전체','#payout-status-filter':'전체','#payout-target-filter':'전체','#payout-keyword':''};
 const ctx={payments,settlementCycleMap:new Map(),getPayoutDate(){throw Error('unexpected fallback')},isBlockedPayoutPayment:p=>p.payout_hold,document:{querySelector:k=>({value:inputs[k]})},payoutCardView:'normal',getPayoutMerchantOrganization:()=>({})};
 vm.createContext(ctx);
 const code=ts.transpileModule(grouping+'\n'+filtering+'\n this.result=getFilteredPayoutRows(); this.getFiltered=getFilteredPayoutRows;', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInContext(code,ctx);
 assert.equal(ctx.result.length,4);
 assert.equal(ctx.result.filter(x=>x.eventHold).length,3);
 assert.equal(ctx.result.filter(x=>x.eventHold).reduce((s,x)=>s+x.settlement_amount,0),2086);
 assert.equal(ctx.result.filter(x=>!x.payout_hold).reduce((s,x)=>s+x.settlement_amount,0),97);
 inputs['#payout-start-date']='2027-01-07';assert.equal(ctx.getFiltered().length,1);assert.equal(ctx.getFiltered()[0].settlement_amount,119);
 inputs['#payout-start-date']='2027-01-06';inputs['#payout-status-filter']='출금대기';assert.equal(ctx.getFiltered().length,1);
});
