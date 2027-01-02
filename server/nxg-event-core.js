// Group/catalog/quote only: no payment, no order mutation, no credentials sent to browser.
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[1-9][0-9]{0,18}$/;
export class EventError extends Error {
  constructor(status,message){super(message);this.status=status}
}
export function createCatalog(event, members, merchants, products, allowActive=false) {
  if (!event || (event.status !== 'test' && !(allowActive && event.status === 'active'))) throw new EventError(404,'테스트 행사장이 없습니다.');
  const active = new Map(merchants.filter(m=>m.status==='운영').map(m=>[String(m.id),String(m.merchant_name||'').trim()]));
  const categories = [];
  const byMerchant = new Map();
  for (const member of [...members].sort((a,b)=>Number(a.sort_order)-Number(b.sort_order))) {
    const mid=String(member.merchant_id);
    const name=active.get(mid);
    if (!name || !UUID.test(String(member.id))) continue;
    const c={key:String(member.id),name,products:[]};
    categories.push(c);byMerchant.set(mid,c);
  }
  const byProduct=new Map();
  for(const p of products){
    const merchantId=String(p.merchant_id), category=byMerchant.get(merchantId), productId=String(p.id);
    const price=Number(p.price),name=String(p.product_name||'').trim();
    if(!category||p.status!=='판매중'||!ID.test(productId)||!name||!Number.isSafeInteger(price)||price<=0)continue;
    if(byProduct.has(productId))throw new EventError(503,'상품 정보 확인이 필요합니다.');
    let imageUrl=null;
    try{const u=new URL(p.image_url||'');if(u.protocol==='https:')imageUrl=u.href}catch{}
    const publicProduct={id:productId,name,price,imageUrl};
    category.products.push(publicProduct);
    byProduct.set(productId,{...publicProduct,merchantId,category});
  }
  return {catalog:{event:{id:String(event.id),name:String(event.name)},categories},byProduct,status:event.status};
}
export function quoteCart(index, raw) {
  if(!Array.isArray(raw)||!raw.length||raw.length>100)throw new EventError(400,'상품을 선택해 주세요.');
  const seen=new Set(),groups=new Map();
  for(const item of raw){
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!['productId','quantity'].includes(k)))throw new EventError(400,'장바구니 항목이 올바르지 않습니다.');
    const productId=String(item.productId??'');
    const qty=item.quantity;
    if(!ID.test(productId)||!Number.isSafeInteger(qty)||qty<1||qty>99||seen.has(productId))throw new EventError(400,'상품 또는 수량을 확인해 주세요.');
    seen.add(productId);
    const p=index.byProduct.get(productId);
    if(!p)throw new EventError(409,'판매 중이 아니거나 행사장에 속하지 않은 상품입니다.');
    const group=groups.get(p.merchantId)||{merchantId:p.merchantId,name:p.category.name,key:p.category.key,items:[],amount:0};
    const amount=p.price*qty;
    group.items.push({productId,name:p.name,price:p.price,quantity:qty,amount});group.amount+=amount;
    if(!Number.isSafeInteger(group.amount))throw new EventError(400,'주문금액을 확인해 주세요.');
    groups.set(p.merchantId,group);
  }
  const internal=[...groups.values()];
  const total=internal.reduce((n,g)=>n+g.amount,0);
  if(!Number.isSafeInteger(total))throw new EventError(400,'주문금액을 확인해 주세요.');
  // Internal allocation is never sent to client as merchant ID. No charge or final order created.
  return {internal,publicQuote:{total,groups:internal.map(({merchantId,...g})=>g),mode:'quote-only'}};
}
export function makeRestReader(base,key,fetcher=fetch){
  const root=String(base).replace(/\/$/,'')+'/rest/v1/';
  return async function read(table,params) {
    const rows=[];
    for(let offset=0;offset<10000;offset+=1000){
      const query=new URLSearchParams({...params,limit:'1000',offset:String(offset)});
      const response=await fetcher(root+table+'?'+query,{headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json'},cache:'no-store'});
      if(!response.ok)throw new EventError(503,'행사장 자료 조회에 실패했습니다.');
      const batch=await response.json();
      if(!Array.isArray(batch))throw new EventError(503,'행사장 자료 조회에 실패했습니다.');
      rows.push(...batch);if(batch.length<1000)return rows;
    }
    throw new EventError(503,'상품 목록 조회 범위를 확인해 주세요.');
  };
}
export async function loadEvent(read,eventId,allowActive=false){
  if(!UUID.test(String(eventId)))throw new EventError(400,'행사장 주소를 확인해 주세요.');
  const [event]=await read('nxg_event_groups',{select:'id,name,status',id:'eq.'+eventId,status:allowActive?'in.(test,active)':'eq.test'});
  if(!event||(event.status!=='test'&&!(allowActive&&event.status==='active')))throw new EventError(404,'테스트 행사장이 없습니다.');
  const members=await read('nxg_event_group_members',{select:'id,merchant_id,sort_order',event_id:'eq.'+eventId,order:'sort_order.asc,id.asc'});
  const ids=[...new Set(members.map(m=>String(m.merchant_id)).filter(x=>ID.test(x)))];
  if(!ids.length)return createCatalog(event,members,[],[],allowActive);
  // Only registered member IDs and minimum public fields, no PG keys or private merchant records.
  const filter='in.('+ids.join(',')+')';
  const merchants=await read('merchants',{select:'id,merchant_name,status',id:filter,status:'eq.운영',order:'id.asc'});
  const products=await read('products',{select:'id,merchant_id,product_name,price,status,image_url,sort_order',merchant_id:filter,status:'eq.판매중',order:'sort_order.asc.nullslast,id.asc'});
  return createCatalog(event,members,merchants,products,allowActive);
}
