import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEdgeHandler} from '../server/nxg-event-pilot-edge.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',order='NXGEVT'+'a'.repeat(32),token='b'.repeat(32),mid='mock-mid';
const foo={resultCode:'0000',merchantId:mid,orderNumber:order,amount:2123,reserved:token,paymentKey:'fake-token'};
const approved={resultCode:'3001',merchantId:mid,orderNumber:order,amount:2123,tid:'MOCK-TID',card:{approvalNumber:'MOCK-APPROVAL'},approvedAt:'20270101123456'};
const request=(body=foo)=>new Request('https://exampleproject.supabase.co/functions/v1/nxg-event-pilot-return',{method:'POST',body:new URLSearchParams(body)});
test('unauthenticated GET/invalid token cannot acquire approval lock or call PG',async()=>{
 const f=makeEdgeHandler({rpc:async()=>{throw Error('should not call')},fetcher:async()=>{throw Error('should not call')}});
 assert.equal((await f(new Request('https://exampleproject.supabase.co/functions/v1/nxg-event-pilot-return'))).status,405);
 assert.equal((await f(request({...foo,reserved:'bad'}))).status,400);
});
test('edge callback accepts one bound approval and stores true PG result',async()=>{
 const calls=[];let confirms=0;
 const rpc=async(n,p)=>{calls.push([n,p]);return n.endsWith('_lock')?{status:'confirming',id}:true};
 const f=makeEdgeHandler({rpc,fetcher:async(url,opt)=>{confirms++;assert.equal(opt.method,'POST');assert.ok(url.endsWith('paymentKey=fake-token'));return new Response(JSON.stringify(approved),{status:200})}});
 assert.equal((await f(request())).status,200);assert.equal(confirms,1);assert.equal(calls[0][1].p_amount,2123);assert.equal(calls[1][1].p_tid,'MOCK-TID');
});
test('edge callback retry and MID/amount mismatch never creates a second approval record',async()=>{
 let count=0;const blocked=makeEdgeHandler({rpc:async()=>({status:'review'}),fetcher:async()=>{count++;return new Response('{}')}});
 assert.equal((await blocked(request())).status,409);assert.equal(count,0);
 const calls=[];const wrong=makeEdgeHandler({rpc:async(n,p)=>{calls.push(p);return n.endsWith('_lock')?{status:'confirming',id}:true},fetcher:async()=>new Response(JSON.stringify({...approved,amount:999}),{status:200})});
 assert.equal((await wrong(request())).status,502);assert.equal(calls[1].p_status,'review');
});
