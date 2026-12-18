
const API = '/api/customer-pickup-push'
function supported(merchantId: number): boolean {
  return (Number.isSafeInteger(Number(merchantId)) && Number(merchantId) > 0) && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !((window as any).Capacitor?.isNativePlatform?.())
}
function storageKey(merchantId: number, pg: string): string { return `nxg_pickup_claim_${merchantId}_${pg}` }
export function nxgPickupOrderTail(merchantId: number): string {
  if (!supported(merchantId)) return String(Date.now())
  // Same length as the previous timestamp; cryptographically unpredictable.
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const random = crypto.getRandomValues(new Uint8Array(13))
  return Array.from(random, x => alphabet[x % 36]).join('')
}
async function post(body: object, timeout = 4500): Promise<any> {
  const r = await fetch(API, {method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)})
  if (!r.ok) throw new Error('Pickup notification unavailable')
  const result=await r.json()
  if(!result.success) throw new Error('Pickup notification unavailable')
  return result
}
export async function nxgPrepareCustomerPickup(merchantId: number, pg: string): Promise<void> {
  if (!supported(merchantId)) return
  try {
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
    await post({action:'prepare',merchantId,pgOrderId:pg,token},2200)
    localStorage.setItem(storageKey(merchantId,pg),JSON.stringify({token,expires:Date.now()+86400000}))
  } catch { /* pickup is optional; checkout is never blocked by notification failure */ }
}
export async function nxgEnableCustomerPickupPush(merchantId: number, pg: string): Promise<boolean> {
  if(!supported(merchantId)) return false
  try {
    const c=JSON.parse(localStorage.getItem(storageKey(merchantId,pg))||'null')
    if(!c||c.expires<=Date.now()||!/^[a-f0-9]{64}$/.test(c.token)) return false
    // Request permission before the first await that is not a user gesture.
    const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission()
    if(permission!=='granted') return false
    const auth={merchantId,pgOrderId:pg,token:c.token}
    const key=await post({action:'key',...auth})
    const base=String(key.publicKey).replace(/-/g,'+').replace(/_/g,'/')
    const bytes=Uint8Array.from(atob(base+'='.repeat((4-base.length%4)%4)),c=>c.charCodeAt(0))
    const reg=await navigator.serviceWorker.register('/customer-pickup/sw.js',{scope:'/customer-pickup/'})
    for(let i=0;!reg.active&&i<30;i++) await new Promise(r=>setTimeout(r,200))
    if(!reg.active) return false
    let sub=await reg.pushManager.getSubscription()
    if(!sub) sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes.buffer as ArrayBuffer})
    await post({action:'register',...auth,subscription:sub.toJSON()})
    return true
  } catch {return false}
}
export async function nxgNotifyCustomerPickup(orderId: number, headers: Record<string,string> = {}, native = false): Promise<void> {
  try {
    const r=await fetch((native?'https://app.nxgsoft.co.kr':'')+API,{method:'POST',headers:{'Content-Type':'application/json',...headers},credentials:'include',body:JSON.stringify({action:'call',orderId}),keepalive:true,signal:AbortSignal.timeout(12000)})
    if(!r.ok && r.status!==401 && r.status!==403) console.warn('NXG pickup push unavailable')
  } catch { /* preserve existing customer call */ }
}
