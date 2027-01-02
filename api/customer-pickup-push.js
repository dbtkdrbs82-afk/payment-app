import { createClient } from '@supabase/supabase-js'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import * as pushModule from 'web-push'
import {isEventAllocationRef,validEventReceipt,eventClaimHash,loadEventPickup,verifiedEventCall,eventOrderPaid,eventOrderReady,rearmEventPickup} from '../server/nxg-event-pickup.js'

const webPush = pushModule.default ?? pushModule
// Validate merchant identity for every pickup request.
const validMerchant = x => Number.isSafeInteger(x) && x > 0
const ORIGIN = 'https://app.nxgsoft.co.kr'
const NATIVE = ['https://localhost', 'http://localhost', 'capacitor://localhost']
const hash = x => createHash('sha256').update(x).digest('hex')
const same = (a,b) => { const x=Buffer.from(String(a)); const y=Buffer.from(String(b)); return x.length===y.length && timingSafeEqual(x,y) }
const validOrder = x => /^(?:KORPAY|TOSS)[0-9]+[A-Z0-9]{13}$/.test(x) && x.length <= 64
const validPickupRef=x=>validOrder(x)||isEventAllocationRef(x)
const validToken = x => /^[a-f0-9]{64}$/.test(x)
const short = (x,n) => String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n)
function cleanSubscription(raw) {
  if (!raw || typeof raw.endpoint !== 'string' || raw.endpoint.length > 2048) return null
  try {
    const u = new URL(raw.endpoint)
    if (u.origin !== 'https://fcm.googleapis.com' || u.username || u.password || u.search || u.hash || !/^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:\-]+$/.test(u.pathname)) return null
    const p256dh = raw.keys?.p256dh, auth = raw.keys?.auth
    if (typeof p256dh !== 'string' || typeof auth !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return null
    if (Buffer.from(p256dh,'base64url').length!==65 || Buffer.from(auth,'base64url').length!==16) return null
    return {endpoint:u.href, keys:{p256dh,auth}}
  } catch { return null }
}
function session(req) {
  const secret = process.env.MERCHANT_SESSION_SECRET?.trim() || process.env.ADMIN_SESSION_SECRET?.trim() || ''
  const cookie = String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('nxg_merchant_session='))?.slice('nxg_merchant_session='.length) || ''
  const bearer = String(req.headers.authorization||'').replace(/^Bearer\s+/i,'')
  const token = bearer || cookie
  if (!secret || token.length > 4096) return null
  try {
    const parts=token.split('.')
    if(parts.length!==2 || !same(parts[1],createHmac('sha256',secret).update(parts[0]).digest('base64url'))) return null
    const s=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'))
    if(!validMerchant(Number(s.id)) || !s.login_id || !Number.isFinite(Number(s.exp)) || Number(s.exp)<=Date.now()) return null
    return s
  } catch {return null}
}
function getKeys() {
  const k=JSON.parse(process.env.NXG_CUSTOMER_PUSH_VAPID_JSON||'{}')
  if(!/^[A-Za-z0-9_-]{87}$/.test(k.publicKey||'') || !/^[A-Za-z0-9_-]{43}$/.test(k.privateKey||'')) throw new Error('VAPID unavailable')
  return k
}
const claims='customer_pickup_push_claims', subs='customer_pickup_push_subscriptions'
async function activeClaim(db, pgOrderId, merchantId = null) {
  let q=db.from(claims).select('*').eq('pg_order_id',pgOrderId).gt('expires_at',new Date().toISOString())
  if(merchantId!==null) q=q.eq('merchant_id',merchantId)
  const r=await q.maybeSingle()
  if(r.error) throw new Error('Claim lookup failed')
  return r.data
}
async function paidOrder(db, merchantId, pgOrderId, id) {
  let q=db.from('orders').select('id,merchant_id,pg_order_id,order_no,call_number,items,total_amount,payment_status,order_status,last_called_at,created_at,payment_id,nxg_event_allocation_id').eq('merchant_id',merchantId)
  q=id ? q.eq('id',id) : q.eq('pg_order_id',pgOrderId)
  const r=await q.maybeSingle()
  if(r.error) throw new Error('Order lookup failed')
  const o=r.data
  if(!o || o.payment_status!=='결제완료' || !validPickupRef(String(o.pg_order_id||'')) || o.order_status==='취소완료') return null
  const age=Date.now()-Date.parse(o.created_at)
  if(!Number.isFinite(age)||age< -60000||age>86400000) return null
  const event=isEventAllocationRef(o.pg_order_id)
  const p=await db.from('payments').select(event?'id,amount,merchant_id,order_id,status,nxg_event_allocation_id,nxg_event_approval_id':'id,amount').eq('merchant_id',merchantId).eq('order_id',o.pg_order_id).eq('status','paid').limit(2)
  if(p.error) throw new Error('Payment lookup failed')
  if(p.data?.length!==1||Number(p.data[0].amount)!==Number(o.total_amount))return null
  if(event&&!(await verifiedEventCall(db,o,p.data[0])))return null
  return o
}
function viewSignature(pgOrderId) {
  const secret=process.env.NXG_PUSH_WEBHOOK_SECRET||''
  if(!secret) throw new Error('View key unavailable')
  return createHmac('sha256',secret).update('customer-pickup-view-v1:'+pgOrderId).digest('hex')
}
async function deliver(db,claim) {
  if(!claim?.ready_at || !claim.order_id) return {sent:0,failed:0}
  const keys=getKeys()
  const list=await db.from(subs).select('endpoint_hash,subscription').eq('order_id',claim.order_id).eq('status','pending').gt('expires_at',new Date().toISOString()).limit(3)
  if(list.error) throw new Error('Subscription lookup failed')
  const payload=JSON.stringify({title:short(claim.merchant_name,60)+' | 준비 완료',body:'주문번호 '+short(claim.order_no,20)+'번\n'+short(claim.item_summary,120)+'\n상품을 픽업해 주세요.',tag:'nxg-pickup-'+claim.order_id,url:'/customer-pickup/status.html#'+claim.pg_order_id+'.'+viewSignature(claim.pg_order_id)})
  let sent=0,failed=0
  for(const row of list.data||[]) {
    const locked=await db.from(subs).update({status:'sending'}).eq('order_id',claim.order_id).eq('endpoint_hash',row.endpoint_hash).eq('status','pending').select('endpoint_hash')
    if(locked.error || !locked.data?.length) continue
    let ok=false
    try {
      const sub=cleanSubscription(row.subscription)
      if(!sub) throw new Error('Invalid push endpoint')
      await webPush.sendNotification(sub,payload,{TTL:600,urgency:'high',timeout:5000,vapidDetails:{subject:ORIGIN,publicKey:keys.publicKey,privateKey:keys.privateKey}})
      ok=true
    } catch { /* no sensitive endpoint or key in logs */ }
    if(ok) sent++; else failed++
    await db.from(subs).update({status:ok?'sent':'failed',sent_at:ok?new Date().toISOString():null}).eq('order_id',claim.order_id).eq('endpoint_hash',row.endpoint_hash)
  }
  return {sent,failed}
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Vary','Origin')
  const origin=String(req.headers.origin||'')
  const own='https://'+String(req.headers.host||'')
  const native=NATIVE.includes(origin)
  if(native) {
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Credentials','true')
  }
  if(req.method==='OPTIONS') return res.status(native?204:403).end()
  const fail=(code)=>res.status(code).json({success:false})
  if(req.method!=='POST') return fail(405)
  if(origin && origin!==own && origin!==ORIGIN && !native) return fail(403)
  if(process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production') return fail(403)
  const base=process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || ''
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ''
  if(!base||!service) return fail(503)
  try {
    const b=req.body||{}, action=String(b.action||'')
    const db=createClient(base,service,{auth:{persistSession:false,autoRefreshToken:false}})
    const pg=String(b.pgOrderId||''), token=String(b.token||'')
    const merchantId=Number(b.merchantId)
    const now=new Date().toISOString()
    if(action==='prepare') {
      if(native || !validMerchant(merchantId) || !validOrder(pg)||!validToken(token)) return fail(400)
      getKeys()
      const m=await db.from('merchants').select('id').eq('id',merchantId).eq('status','운영').maybeSingle()
      if(m.error || !m.data) return fail(403)
      // No overwrites, including after payment. The claim must precede checkout.
      const old=await db.from('orders').select('id').eq('merchant_id',merchantId).eq('pg_order_id',pg).limit(1)
      if(old.error||old.data?.length) return fail(409)
      const r=await db.from(claims).insert({pg_order_id:pg,merchant_id:merchantId,token_hash:hash(token)})
      if(r.error) return fail(r.error.code==='23505'?409:500)
      return res.status(200).json({success:true})
    }
    if(action==='view') {
      if(!validPickupRef(pg)||!validToken(token)||!same(token,viewSignature(pg))) return fail(403)
      const c=await activeClaim(db,pg)
      if(!c?.ready_at) return fail(404)
      return res.status(200).json({success:true,merchantName:c.merchant_name,orderNo:c.order_no,items:c.item_summary})
    }
    if(action==='key'||action==='register') {
      if(native || !validMerchant(merchantId) || !validOrder(pg)||!validToken(token)) return fail(403)
      const c=await activeClaim(db,pg,merchantId)
      if(!c||!same(c.token_hash,hash(token))) return fail(403)
      const o=await paidOrder(db,merchantId,pg,null)
      if(!o||c.order_id&&Number(c.order_id)!==Number(o.id)) return fail(409)
      if(action==='key') return res.status(200).json({success:true,publicKey:getKeys().publicKey})
      const sub=cleanSubscription(b.subscription)
      if(!sub) return fail(400)
      const bind=await db.from(claims).update({order_id:o.id}).eq('pg_order_id',pg).eq('merchant_id',merchantId).or('order_id.is.null,order_id.eq.'+o.id).select('pg_order_id')
      if(bind.error||!bind.data?.length) return fail(409)
      const endpointHash=hash(sub.endpoint)
      const insert=await db.from(subs).insert({order_id:o.id,endpoint_hash:endpointHash,subscription:sub,expires_at:c.expires_at})
      if(insert.error && insert.error.code!=='23505') return fail(500)
      const latest=await activeClaim(db,pg,merchantId)
      if(latest?.ready_at) await deliver(db,latest)
      return res.status(200).json({success:true})
    }
    if(action==='event-view'||action==='event-key'||action==='event-register') {
      if(native||!validEventReceipt(b.ref,b.proof))return fail(403)
      const scoped=await loadEventPickup(db,b.ref)
      if(!scoped)return fail(404)
      const entries=scoped.entries
      const eligible=entries.filter(e=>eventOrderPaid(e.allocation,e.order,e.payment))
      const summary=o=>Array.isArray(o.items)?o.items.map(x=>short(x?.name||x?.product_name||'상품',40)+(Number(x?.quantity)>0?' × '+Number(x.quantity):'')).join(', '):'주문 상품'
      if(action==='event-view')return res.status(200).json({success:true,total:Number(scoped.parent.amount),orders:entries.map(({allocation:a,order:o,payment:p})=>({merchantName:short(a.merchant_name,60),orderNo:short(o.call_number||o.order_no||'-',20),items:short(summary(o),120),amount:Number(o.total_amount),status:eventOrderPaid(a,o,p)?eventOrderReady(o)?'ready':'waiting':'unavailable'}))})
      if(!eligible.length)return fail(409)
      if(action==='event-key')return res.status(200).json({success:true,publicKey:getKeys().publicKey})
      const sub=cleanSubscription(b.subscription)
      if(!sub)return fail(400)
      getKeys()
      let registered=0
      const expires=new Date(Date.parse(scoped.parent.approved_at)+86400000).toISOString()
      const endpointHash=hash(sub.endpoint)
      // Register against the exact per-store order, not the parent PG transaction.
      // Only this signed, actually paid event receipt may create these claims.
      for(const {allocation:a,order:o} of eligible){
        const claimHash=eventClaimHash(o.pg_order_id)
        const created=await db.from(claims).insert({pg_order_id:o.pg_order_id,merchant_id:o.merchant_id,token_hash:claimHash,order_id:o.id,expires_at:expires})
        if(created.error&&created.error.code!=='23505')return fail(500)
        const c=await activeClaim(db,o.pg_order_id,o.merchant_id)
        if(!c||!same(c.token_hash,claimHash)||Number(c.order_id)!==Number(o.id))return fail(409)
        const added=await db.from(subs).insert({order_id:o.id,endpoint_hash:endpointHash,subscription:sub,expires_at:c.expires_at})
        if(added.error&&added.error.code!=='23505')return fail(500)
        // Cover a call already made, or racing registration. Do not fake readiness.
        const latestOrder=await paidOrder(db,Number(o.merchant_id),'',o.id)
        if(latestOrder&&eventOrderReady(latestOrder)){
          const ready=await db.from(claims).update({ready_at:latestOrder.last_called_at,merchant_name:short(a.merchant_name,60),order_no:short(latestOrder.call_number||latestOrder.order_no||'-',20),item_summary:short(summary(latestOrder),120)}).eq('pg_order_id',o.pg_order_id).eq('merchant_id',o.merchant_id).eq('order_id',o.id).is('ready_at',null)
          if(ready.error)return fail(500)
          await deliver(db,await activeClaim(db,o.pg_order_id,o.merchant_id))
        }
        registered++
      }
      return res.status(200).json({success:true,registered})
    }
    if(action==='call') {
      const s=session(req)
      if(!s) return fail(401)
      const merchantId=Number(s.id)
      const m=await db.from('merchants').select('id,merchant_name').eq('id',merchantId).eq('merchant_login_id',String(s.login_id)).eq('status','운영').maybeSingle()
      if(m.error||!m.data) return fail(403)
      const id=Number(b.orderId)
      if(!Number.isSafeInteger(id)||id<=0) return fail(400)
      const o=await paidOrder(db,merchantId,'',id)
      if(!o||o.order_status!=='완료'||!o.last_called_at||Math.abs(Date.now()-Date.parse(o.last_called_at))>600000) return fail(409)
      const c=await activeClaim(db,o.pg_order_id,merchantId)
      if(!c) return res.status(200).json({success:true,skipped:true})
      if(c.order_id&&Number(c.order_id)!==id) return fail(409)
      const items=Array.isArray(o.items)?o.items.map(x=>short(x?.name||x?.product_name||'상품',40)+(Number(x?.quantity)>0?' × '+Number(x.quantity):'')).join(', '):'주문 상품'
      if(isEventAllocationRef(o.pg_order_id)) {
        await rearmEventPickup(db,c,o,{merchant_name:short(m.data.merchant_name,60),order_no:short(o.call_number||o.order_no||'-',20),item_summary:short(items,120)})
      } else if(!c.ready_at) {
        const r=await db.from(claims).update({order_id:id,ready_at:now,merchant_name:short(m.data.merchant_name,60),order_no:short(o.call_number||o.order_no||'-',20),item_summary:short(items,120)}).eq('pg_order_id',o.pg_order_id).eq('merchant_id',merchantId).is('ready_at',null).or('order_id.is.null,order_id.eq.'+id)
        if(r.error) return fail(500)
      }
      return res.status(200).json({success:true,...await deliver(db,await activeClaim(db,o.pg_order_id,merchantId))})
    }
    return fail(400)
  } catch {return fail(500)}
}
