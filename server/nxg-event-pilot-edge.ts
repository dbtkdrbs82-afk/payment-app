// Public-facing callback for isolated event pilot only. No other routes, no card storage.
// verify_jwt=false is necessary for provider callbacks; a random one-use reserved token, DB lock,
// stored order/MID/amount and server-to-server approval verification authorize each request.
type Rpc = (name: string, params: Record<string, unknown>) => Promise<unknown>;
const str = (v: unknown) => typeof v === "string" ? v.trim() : "";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
}
function approvedTime(value: unknown) {
  const t = str(value);
  if (/^\d{14}$/.test(t)) return t.slice(0,4)+"-"+t.slice(4,6)+"-"+t.slice(6,8)+"T"+t.slice(8,10)+":"+t.slice(10,12)+":"+t.slice(12,14)+"+09:00";
  return t && Number.isFinite(Date.parse(t)) ? new Date(t).toISOString() : null;
}
function reply(status: number, title: string, detail: string) {
  return new Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;padding:24px"><h2>'+title+'</h2><p>'+detail+'</p><p>NXG PICK 행사장 본사 테스트</p></body></html>', {
    status, headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}
  });
}
export function makeEdgeHandler({rpc,fetcher=fetch}: {rpc: Rpc,fetcher?: typeof fetch}) {
  return async (req: Request) => {
    // GET is an access probe only; does not read database or disclose state.
    if (req.method !== "POST") return reply(405,"결제 결과 수신 전용","POST 요청만 허용합니다.");
    let lockId: string | null = null;
    try {
      const size=Number(req.headers.get("content-length") || "0");
      if (size>8192) return reply(413,"인증 정보 확인 필요","요청이 너무 큽니다.");
      const raw=await req.text();
      if(raw.length>8192)return reply(413,"인증 정보 확인 필요","요청이 너무 큽니다.");
      const b=raw.trim().startsWith("{")?JSON.parse(raw):Object.fromEntries(new URLSearchParams(raw));
      const mid=str(b?.merchantId),orderNo=str(b?.orderNumber),token=str(b?.reserved),key=str(b?.paymentKey),amount=Number(b?.amount);
      if(str(b?.resultCode)!=="0000"||!mid||mid.length>150||!/^NXGEVT[0-9a-f]{32}$/.test(orderNo)||!(/^[0-9a-f]{32}$/.test(token))||!key||key.length>500||!Number.isSafeInteger(amount)||amount<100)
        return reply(400,"카드 인증 확인 필요","승인하지 않았습니다. 결제내역을 먼저 확인해 주세요.");
      const locked=await rpc("nxg_event_pilot_lock",{p_pg_order_no:orderNo,p_mid:mid,p_amount:amount,p_token_hash:await sha256(token)}) as {status:string,id?:string};
      if(locked.status==="approved")return reply(200,"테스트 승인 확인 완료","이미 승인된 주문입니다. 다시 결제하지 마세요.");
      if(locked.status!=="confirming"||!locked.id||!uuid.test(locked.id))return reply(409,"결제 상태 확인 필요","본사에서 코페이 거래내역을 확인해 주세요. 재결제하지 마세요.");
      lockId=locked.id;
      const response=await fetcher("https://payments.korpay.com/v1/payments/confirm?paymentKey="+encodeURIComponent(key),{method:"POST",headers:{Accept:"application/json","User-Agent":"NXG-Korpay-Confirm/1.0"},signal:AbortSignal.timeout(20000),redirect:"error"});
      const result=await response.json().catch(()=>null);
      const tid=str(result?.tid),approval=str(result?.card?.approvalNumber),at=approvedTime(result?.approvedAt);
      if(!response.ok||str(result?.resultCode)!=="3001"||str(result?.merchantId)!==mid||str(result?.orderNumber)!==orderNo||Number(result?.amount)!==amount||!tid||tid.length>200||!approval||approval.length>100||!at){
        await rpc("nxg_event_pilot_finish",{p_id:lockId,p_status:"review",p_tid:null,p_approval:null,p_approved_at:null});
        return reply(502,"승인 확인 필요","코페이 거래내역을 조회해 주세요. 재결제하지 마세요.");
      }
      const saved=await rpc("nxg_event_pilot_finish",{p_id:lockId,p_status:"approved",p_tid:tid,p_approval:approval,p_approved_at:at});
      if(saved!==true)throw Error("Save not confirmed");
      return reply(200,"테스트 카드 승인 완료","실제 승인 결과를 별도 테스트 원장에 저장했습니다. 본사에서 확인 후 취소해 주세요.");
    } catch {
      if(lockId){try{await rpc("nxg_event_pilot_finish",{p_id:lockId,p_status:"review",p_tid:null,p_approval:null,p_approved_at:null});}catch{/* preserve confirming lock */}}
      return reply(502,"결제 상태 확인 필요","승인 여부가 불확실합니다. 코페이 거래내역을 확인하고 재결제하지 마세요.");
    }
  };
}
if(typeof Deno!=="undefined"){
  const base=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const rpc: Rpc=async(name,params)=>{
    if(!base||!key||!["nxg_event_pilot_lock","nxg_event_pilot_finish"].includes(name))throw Error("Unavailable");
    const r=await fetch(base.replace(/\/$/,"")+"/rest/v1/rpc/"+name,{
      method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(params),cache:"no-store"
    });
    if(!r.ok)throw Error("Unavailable");
    return r.json();
  };
  Deno.serve(makeEdgeHandler({rpc}));
}
