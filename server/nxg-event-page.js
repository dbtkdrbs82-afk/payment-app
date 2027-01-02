export const EVENT_PAGE = `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NXG PICK 행사장</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#142237;font:16px system-ui,sans-serif}main{max-width:920px;margin:auto;padding:16px}header{padding:22px;border-radius:16px;background:#102541;color:white}h1{margin:8px 0;font-size:25px}h2{font-size:19px}.badge{background:#ffdf91;color:#4b3100;padding:5px 10px;border-radius:7px;font-weight:bold;font-size:12px}.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}.tabs button{border-radius:22px;background:#fff;border:1px solid #aab9cc;padding:10px 15px}.tabs button.active,button.primary{background:#1559e0;color:#fff;border:0;font-weight:bold}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}article,section.box{background:#fff;border:1px solid #dce2ec;border-radius:14px;padding:16px}article{padding:8px;display:flex;flex-direction:column;gap:4px;min-width:0}article img{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:10px;flex-shrink:0}article h3{margin:0;font-size:18px;line-height:1.2;overflow-wrap:anywhere}article p{margin:0;line-height:1.2}article>.primary{margin-top:auto;padding:9px 12px}.muted{font-size:13px;color:#53647b}.row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px 0;border-bottom:1px solid #edf0f4}.box{margin-top:16px}button{cursor:pointer;font:inherit;border:1px solid #ccd4e0;background:#fff;border-radius:9px;padding:8px 12px}button:disabled{opacity:.55;cursor:not-allowed}.primary{width:100%;padding:13px;margin-top:10px}.total{font-weight:bold;font-size:22px}.note{color:#745100;background:#fff6de;padding:12px;border-radius:9px}.qty{display:flex;align-items:center;gap:8px}.name{font-weight:bold}.empty{color:#53647b}</style>
<main><header><span class="badge">행사장 실제 상품 조회 테스트 · 결제 미연동</span><h1 id="title">NXG PICK 행사장</h1><p>참여 매장 메뉴를 한 장바구니에서 주문하세요.</p></header>
<p id="notice" aria-live="polite">상품을 불러오는 중입니다.</p><nav id="tabs" class="tabs"></nav><div id="products" class="grid"></div>
<section class="box"><h2>장바구니</h2><div id="cart"></div><div class="row total"><span>총 주문금액</span><span id="total">0원</span></div><button class="primary" id="quote" disabled>가맹점별 주문금액 확인</button><div id="result" aria-live="polite"></div><button class="primary" id="createOrder" disabled>테스트 주문 저장</button><div id="orderResult" aria-live="polite"></div><p class="note">실제 상품 및 서버 금액 검증, 테스트 주문 원장 저장까지 수행합니다. 카드 승인·기존 주문·정산에는 반영되지 않습니다.</p></section></main>
<script>
const el=id=>document.getElementById(id),money=n=>n.toLocaleString('ko-KR')+'원';
const params=new URLSearchParams(location.search),endpoint='/api/nxg-event-test?event='+encodeURIComponent(params.get('event')||'');
let categories=[],filter='all',cart=new Map(),products=new Map(),busy=false,quoteReady=false,requestId=null,orderSaved=false;
let checkoutFrozen=false;
const operational=Boolean(el('checkout'));
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function button(label,handler,cls){const b=node('button',label,cls);b.type='button';b.onclick=handler;return b}
function render(){el('tabs').replaceChildren();for(const c of [{key:'all',name:'전체'},...categories])el('tabs').append(button(c.name,()=>{filter=c.key;render()},filter===c.key?'active':''));
el('products').replaceChildren();for(const c of categories.filter(c=>filter==='all'||filter===c.key)){if(!c.products.length&&filter===c.key)el('products').append(node('p','판매 중인 상품이 없습니다.','empty'));for(const p of c.products){const a=node('article');if(p.imageUrl){const img=node('img');img.alt=p.name;img.src=p.imageUrl;img.loading='lazy';a.append(img)}a.append(node('p',c.name,'muted'),node('h3',p.name),node('p',money(p.price),'name'),button('담기',()=>change(p.id,1),'primary'));el('products').append(a)}}renderCart()}
function change(id,delta){if(busy||checkoutFrozen)return;const q=Math.min(99,Math.max(0,(cart.get(id)||0)+delta));if(q)cart.set(id,q);else cart.delete(id);el('result').replaceChildren();el('orderResult').replaceChildren();quoteReady=false;requestId=null;orderSaved=false;renderCart()}
function renderCart(){const box=el('cart');box.replaceChildren();let total=0;for(const [id,qty] of cart){const p=products.get(id),row=node('div',undefined,'row'),desc=node('div');desc.append(node('p',p.name,'name'),node('small',p.store,'muted'));const controls=node('div',undefined,'qty');controls.append(button('−',()=>change(id,-1)),node('span',String(qty)),button('+',()=>change(id,1)));total+=p.price*qty;row.append(desc,controls,node('b',money(p.price*qty)));box.append(row)}if(!cart.size)box.append(node('p','메뉴를 선택해 주세요.','empty'));el('total').textContent=money(total);el('quote').disabled=busy||!cart.size;el('createOrder').disabled=busy||!quoteReady||orderSaved;if(operational)el('checkout').disabled=busy||checkoutFrozen||!cart.size}
el('quote').onclick=async()=>{if(busy||!cart.size)return;busy=true;quoteReady=false;renderCart();el('result').replaceChildren();try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:[...cart].map(([productId,quantity])=>({productId,quantity}))})});const q=await response.json();if(!response.ok)throw Error(q.error||'금액 확인 실패');el('result').append(node('h2','서버 확인 결과'));for(const g of q.groups){const row=node('div',undefined,'row');row.append(node('span',g.name),node('b',money(g.amount)));el('result').append(row)}el('result').append(node('p','확인된 총액 '+money(q.total),'name'));quoteReady=true;}catch(e){el('result').append(node('p',e.message,'note'))}finally{busy=false;renderCart()}};
el('createOrder').onclick=async()=>{if(busy||!quoteReady||orderSaved)return;busy=true;renderCart();try{if(!requestId)requestId=crypto.randomUUID();const response=await fetch('/api/nxg-event-order?event='+encodeURIComponent(params.get('event')||''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId,items:[...cart].map(([productId,quantity])=>({productId,quantity}))})});const data=await response.json();if(!response.ok)throw Error(data.error||'테스트 주문 저장 실패');el('orderResult').replaceChildren(node('p','테스트 주문 저장 완료 · '+money(data.total),'name'),node('p','주문 참조: '+data.orderId.slice(0,8)+' · 결제 전 테스트','muted'));orderSaved=true;}catch(e){el('orderResult').replaceChildren(node('p',e.message,'note'))}finally{busy=false;renderCart()}};

const checkoutEndpoint='/api/nxg-event-payment?event='+encodeURIComponent(params.get('event')||'');
const checkoutStorage='nxg-event-order:'+String(params.get('event')||'');
let checkoutRef=null,checkoutDiagnostic='';
function checkoutMessage(message){if(operational)el('checkoutResult').textContent=checkoutDiagnostic||message}
function saveCheckoutRef(ref){checkoutRef=ref;try{sessionStorage.setItem(checkoutStorage,JSON.stringify(ref));}catch{}}
async function checkoutStatus(){
 if(!checkoutRef)return;
 try{
 const r=await fetch(checkoutEndpoint+'&action=checkout-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(checkoutRef)});
 const data=await r.json();if(!r.ok)throw Error('결제 상태 확인 중입니다. 재결제하지 마세요.');
 if(data.status==='paid'){checkoutDiagnostic='';checkoutMessage('결제 완료 · '+money(data.total)+' · 가맹점별 주문 접수 완료');checkoutFrozen=true;el('newCart').hidden=false;if(typeof data.pickupUrl==='string'&&data.pickupUrl.startsWith('/customer-pickup/event.html#')){const a=node('a','주문번호 · 고객 호출 알림 확인');a.href=data.pickupUrl;el('checkoutResult').append(node('br'),a);}}
 else if(data.status==='expired'){checkoutDiagnostic='';checkoutMessage('인증 시간 만료 · 승인되지 않은 주문입니다. 새 주문을 시작해 주세요.');el('newCart').hidden=false;}
 else if(data.status==='review')checkoutMessage('승인 여부 확인 필요 · 행사장 관리자에게 문의해 주세요.');
 else checkoutMessage('결제 승인 확인 중입니다. 다시 결제하지 마세요.');
 }catch(e){checkoutMessage(e.message||'결제 상태 확인 필요');}
 renderCart();
}
if(operational){
 document.addEventListener('securitypolicyviolation',e=>{
  if(!checkoutFrozen||!['frame-src','child-src','form-action','script-src-elem','connect-src'].includes(String(e.effectiveDirective)))return;
  let blocked='브라우저 내부 주소';try{blocked=new URL(e.blockedURI).origin}catch{}
  checkoutDiagnostic='결제창 연결 오류: '+e.effectiveDirective+' · '+blocked+' · 재결제하지 마세요.';checkoutMessage('');
 });
 try{const prev=JSON.parse(sessionStorage.getItem(checkoutStorage)||'null');if(prev&&typeof prev.requestId==='string'){checkoutRef=prev;checkoutFrozen=true;checkoutStatus()}}catch{}
 el('checkStatus').onclick=checkoutStatus;
 el('newCart').onclick=()=>{try{sessionStorage.removeItem(checkoutStorage)}catch{};checkoutRef=null;checkoutFrozen=false;checkoutDiagnostic='';cart.clear();el('newCart').hidden=true;el('checkoutResult').textContent='';renderCart()};
 el('checkout').onclick=async()=>{
  if(busy||checkoutFrozen||!cart.size)return;
  if(typeof window.KorpaySdk?.payment!=='function'){checkoutMessage('코페이 결제창을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.');return}
  const items=[...cart].map(([productId,quantity])=>({productId,quantity}));
  const expectedTotal=[...cart].reduce((sum,[id,qty])=>sum+products.get(id).price*qty,0);
  busy=true;checkoutFrozen=true;checkoutDiagnostic='';renderCart();
  saveCheckoutRef({requestId:crypto.randomUUID()});
  checkoutMessage('결제 준비 중...');
  try{
   const r=await fetch(checkoutEndpoint+'&action=checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:checkoutRef.requestId,items,expectedTotal})});
   const data=await r.json();if(!r.ok)throw Error(data.error||'결제 준비 확인 필요');
   if(data.total!==expectedTotal)throw Error('주문 금액을 확인해주세요. 재결제하지 마세요.');
   saveCheckoutRef({...checkoutRef,orderId:data.orderId});
   window.KorpaySdk.paymentTimeout=30000;
   window.KorpaySdk.payment('https://payments.korpay.com/v1',data.paymentData,{onStart:()=>checkoutMessage('카드 결제창을 열었습니다.'),onError:()=>{checkoutMessage('결제 상태 확인 필요. 재결제하지 마세요.');checkoutStatus()},onClose:()=>checkoutStatus()});
  }catch(e){checkoutMessage(e.message||'결제 상태 확인 필요.');}
  finally{busy=false;renderCart()}
 };
}

(async()=>{try{const response=await fetch(endpoint),data=await response.json();if(!response.ok)throw Error(data.error||'조회 실패');el('title').textContent=data.event.name;categories=data.categories;for(const c of categories)for(const p of c.products)products.set(p.id,{...p,store:c.name});el('notice').textContent=categories.length?'참여 매장 '+categories.length+'곳':'참여 매장이 없습니다.';render()}catch(e){el('notice').textContent=e.message;}})();
</script></html>`;

// The anonymous QR page is a catalogue/quote preview, not a charge or an order writer.
export function renderEventPage(canSaveTestOrder,operational=false){
 if(operational)return EVENT_PAGE
  .replace('<main>','<main>')
  .replace('행사장 실제 상품 조회 테스트 · 결제 미연동','NXG PICK 행사장 주문')
  .replace('<button class="primary" id="quote" disabled>','<button class="primary" id="quote" hidden disabled>')
  .replace('<button class="primary" id="createOrder" disabled>','<button class="primary" id="createOrder" hidden disabled>')
  .replace('<p class="note">실제 상품 및 서버 금액 검증, 테스트 주문 원장 저장까지 수행합니다. 카드 승인·기존 주문·정산에는 반영되지 않습니다.</p>','<button class="primary" id="checkout" disabled>모바일 결제</button><p id="checkoutResult" aria-live="polite"></p><button id="checkStatus">결제 상태 확인</button> <button id="newCart" hidden>새 주문</button>')
  .replace('<script>','<script src="https://payments.korpay.com/js/korpay-sdk.js"></script><script>');
 return canSaveTestOrder?EVENT_PAGE:EVENT_PAGE
  .replace('<button class="primary" id="createOrder" disabled>','<button class="primary" id="createOrder" hidden disabled>')
  .replace('실제 상품 및 서버 금액 검증, 테스트 주문 원장 저장까지 수행합니다. 카드 승인·기존 주문·정산에는 반영되지 않습니다.','메뉴와 주문금액을 확인할 수 있습니다. 현재 테스트 중이며 실제 주문 및 결제는 진행되지 않습니다.');
}
