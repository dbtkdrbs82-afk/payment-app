-- Isolated pilot approval ledger. Does not write payments, orders, payouts or tax records.
-- Installing this migration does not allocate a MID or call a PG.
BEGIN;
SET LOCAL lock_timeout='3s';

CREATE TABLE public.nxg_event_pilot_mids (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL UNIQUE REFERENCES public.nxg_event_groups(id),
 source_pool_id uuid NOT NULL UNIQUE,
 mid text NOT NULL UNIQUE CHECK(length(btrim(mid))>0),
 mkey text NOT NULL CHECK(length(btrim(mkey))>0),
 settlement_cycle text NOT NULL CHECK(settlement_cycle IN ('1일','3일')),
 monthly_limit bigint NOT NULL CHECK(monthly_limit>0),
 assigned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.nxg_event_pilot_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.nxg_event_groups(id),
 order_id uuid NOT NULL UNIQUE REFERENCES public.nxg_event_test_orders(id),
 slot_id uuid NOT NULL REFERENCES public.nxg_event_pilot_mids(id),
 pg_order_no text NOT NULL UNIQUE,
 callback_token_hash text NOT NULL UNIQUE,
 pg_mid text NOT NULL,
 amount bigint NOT NULL CHECK(amount>=100),
 status text NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared','confirming','approved','review')),
 tid text UNIQUE,
 approval_number text,
 approved_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now()+interval '15 minutes'),
 CHECK(status<>'approved' OR (tid IS NOT NULL AND approval_number IS NOT NULL AND approved_at IS NOT NULL))
);
ALTER TABLE public.nxg_event_pilot_mids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nxg_event_pilot_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nxg_event_pilot_mids,public.nxg_event_pilot_payments FROM PUBLIC,anon,authenticated;
GRANT SELECT(id,event_id,source_pool_id,settlement_cycle,monthly_limit,assigned_at) ON public.nxg_event_pilot_mids TO service_role;
GRANT SELECT(id,event_id,order_id,slot_id,pg_order_no,amount,status,tid,approval_number,approved_at,created_at,expires_at) ON public.nxg_event_pilot_payments TO service_role;

-- Never use an already assigned/used MID. These checks supplement, not replace,
-- the requirement that the MID be authorized for the event and its return/notification route.
CREATE FUNCTION public.nxg_event_pilot_mid_unused(p_mid text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT NOT EXISTS(SELECT 1 FROM public.merchants m WHERE p_mid IN
   (m.korpay_pg_mid,m.korpay_manual_mid,m.korpay_terminal_mid,m.korpay_terminal_mid_2,m.korpay_mid,m.pg_mid,m.terminal_mid))
 AND NOT EXISTS(SELECT 1 FROM public.merchant_korpay_pg_mids m WHERE m.mid=p_mid)
 AND NOT EXISTS(SELECT 1 FROM public.merchant_korpay_manual_mids m WHERE m.mid=p_mid)
 AND NOT EXISTS(SELECT 1 FROM public.payments p WHERE p.pg_mid=p_mid);
$$;

-- Explicit MASTER action only, after approval of a dedicated test MID.
-- The pool record is moved, rather than left available for a second merchant.
CREATE FUNCTION public.nxg_event_pilot_bind(p_event_id uuid,p_candidate_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_c public.nxg_event_pg_candidates%rowtype;
 v_p public.korpay_mid_pool%rowtype;
 v_slot uuid;
BEGIN
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='test' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
 IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_mids WHERE event_id=p_event_id) THEN RAISE EXCEPTION '이미 전용 테스트 MID 등록'; END IF;
 SELECT * INTO v_c FROM public.nxg_event_pg_candidates WHERE id=p_candidate_id AND event_id=p_event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PG 후보 확인 필요'; END IF;
 SELECT * INTO v_p FROM public.korpay_mid_pool WHERE id=v_c.pool_mid_id AND mid_type='pg' FOR UPDATE;
 IF NOT FOUND OR v_p.settlement_cycle NOT IN ('1일','3일') OR coalesce(length(btrim(v_p.mkey)),0)=0 THEN RAISE EXCEPTION 'PG 보관함 확인 필요'; END IF;
 IF NOT public.nxg_event_pilot_mid_unused(v_p.mid) OR
    (SELECT count(*) FROM public.korpay_mid_pool WHERE mid=v_p.mid)<>1 THEN RAISE EXCEPTION '다른 가맹점 또는 사용 이력 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pilot_mids(event_id,source_pool_id,mid,mkey,settlement_cycle,monthly_limit)
 VALUES(p_event_id,v_p.id,v_p.mid,v_p.mkey,v_p.settlement_cycle,v_c.monthly_limit) RETURNING id INTO v_slot;
 DELETE FROM public.nxg_event_pg_candidates WHERE id=v_c.id;
 DELETE FROM public.korpay_mid_pool WHERE id=v_p.id;
 IF NOT FOUND THEN RAISE EXCEPTION '보관함 이동 실패'; END IF;
 RETURN jsonb_build_object('id',v_slot,'maskedMid','••••'||right(v_p.mid,4),'cycle',v_p.settlement_cycle);
END;
$$;

CREATE FUNCTION public.nxg_event_pilot_status(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'slot',(SELECT jsonb_build_object('id',m.id,'maskedMid','••••'||right(m.mid,4),'cycle',m.settlement_cycle,'monthlyLimit',m.monthly_limit)
          FROM public.nxg_event_pilot_mids m WHERE m.event_id=p_event_id),
 'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('orderId',p.order_id,'status',p.status,'amount',p.amount,'pgOrderNo',p.pg_order_no,'tid',p.tid,'approvalNumber',p.approval_number,'approvedAt',p.approved_at) ORDER BY p.created_at DESC)
 FROM public.nxg_event_pilot_payments p WHERE p.event_id=p_event_id),'[]'::jsonb)
 );
$$;

CREATE FUNCTION public.nxg_event_pilot_prepare(p_event_id uuid,p_order_id uuid,p_pg_order_no text,p_token_hash text,p_max_amount bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_o public.nxg_event_test_orders%rowtype;
 v_m public.nxg_event_pilot_mids%rowtype;
 v_total bigint;
BEGIN
 IF p_pg_order_no !~ '^NXGEVT[0-9a-f]{32}$' OR p_token_hash !~ '^[0-9a-f]{64}$' OR p_max_amount IS NULL OR p_max_amount<100 THEN RAISE EXCEPTION '테스트 주문 정보 확인 필요'; END IF;
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='test' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id AND event_id=p_event_id AND status='test_pending' FOR UPDATE;
 IF NOT FOUND OR v_o.total_amount NOT BETWEEN 100 AND p_max_amount THEN RAISE EXCEPTION '테스트 승인 금액 확인 필요'; END IF;
 SELECT * INTO v_m FROM public.nxg_event_pilot_mids WHERE event_id=p_event_id FOR UPDATE;
 IF NOT FOUND OR NOT public.nxg_event_pilot_mid_unused(v_m.mid) OR EXISTS(SELECT 1 FROM public.korpay_mid_pool WHERE mid=v_m.mid) THEN RAISE EXCEPTION '전용 MID 확인 필요'; END IF;
 SELECT coalesce(sum(amount),0)::bigint INTO v_total FROM public.nxg_event_test_allocations WHERE order_id=v_o.id;
 IF v_total<>v_o.total_amount THEN RAISE EXCEPTION '주문 분배 금액 불일치'; END IF;
 IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_payments WHERE event_id=p_event_id) THEN RAISE EXCEPTION '기존 실승인 테스트 확인 필요'; END IF;
 IF v_o.total_amount>v_m.monthly_limit THEN RAISE EXCEPTION 'MID 한도 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pilot_payments(event_id,order_id,slot_id,pg_order_no,callback_token_hash,pg_mid,amount)
 VALUES(p_event_id,p_order_id,v_m.id,p_pg_order_no,p_token_hash,v_m.mid,v_o.total_amount);
 RETURN jsonb_build_object('mid',v_m.mid,'mkey',v_m.mkey,'amount',v_o.total_amount,'pgOrderNo',p_pg_order_no,'eventName',(SELECT name FROM public.nxg_event_groups WHERE id=p_event_id));
END;
$$;

CREATE FUNCTION public.nxg_event_pilot_lock(p_pg_order_no text,p_mid text,p_amount bigint,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_p public.nxg_event_pilot_payments%rowtype;
BEGIN
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments
 WHERE pg_order_no=p_pg_order_no AND pg_mid=p_mid AND amount=p_amount AND callback_token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '주문·인증 정보 불일치'; END IF;
 IF v_p.status='approved' THEN RETURN jsonb_build_object('status','approved'); END IF;
 IF v_p.status<>'prepared' OR v_p.expires_at<=clock_timestamp() OR NOT public.nxg_event_pilot_mid_unused(v_p.pg_mid) OR EXISTS(SELECT 1 FROM public.korpay_mid_pool WHERE mid=v_p.pg_mid) THEN RETURN jsonb_build_object('status','review'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.nxg_event_groups WHERE id=v_p.event_id AND status='test') THEN RETURN jsonb_build_object('status','review'); END IF;
 UPDATE public.nxg_event_pilot_payments SET status='confirming' WHERE id=v_p.id;
 RETURN jsonb_build_object('status','confirming','id',v_p.id);
END;
$$;

CREATE FUNCTION public.nxg_event_pilot_finish(p_id uuid,p_status text,p_tid text,p_approval text,p_approved_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_status NOT IN ('approved','review') OR (p_status='approved' AND (coalesce(length(btrim(p_tid)),0)=0 OR coalesce(length(btrim(p_approval)),0)=0 OR p_approved_at IS NULL)) THEN RAISE EXCEPTION '실승인 내역 확인 필요'; END IF;
 UPDATE public.nxg_event_pilot_payments SET status=p_status,tid=CASE WHEN p_status='approved' THEN p_tid END,
 approval_number=CASE WHEN p_status='approved' THEN p_approval END,approved_at=CASE WHEN p_status='approved' THEN p_approved_at END
 WHERE id=p_id AND status='confirming';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.nxg_event_pilot_mid_unused(text),public.nxg_event_pilot_bind(uuid,uuid),public.nxg_event_pilot_status(uuid),public.nxg_event_pilot_prepare(uuid,uuid,text,text,bigint),public.nxg_event_pilot_lock(text,text,bigint,text),public.nxg_event_pilot_finish(uuid,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_pilot_bind(uuid,uuid),public.nxg_event_pilot_status(uuid),public.nxg_event_pilot_prepare(uuid,uuid,text,text,bigint),public.nxg_event_pilot_lock(text,text,bigint,text),public.nxg_event_pilot_finish(uuid,text,text,text,timestamptz) TO service_role;
COMMIT;
SELECT 'NXG EVENT PILOT LEDGER READY' AS result;
