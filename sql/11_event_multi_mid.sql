-- Separately authorized event MID capacity. No merchant financial table or PG approval modifications.
-- Each checkout uses a single selected MID before authentication. Preserve all prior slots/transactions.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.nxg_event_pilot_mids DROP CONSTRAINT nxg_event_pilot_mids_event_id_key;
CREATE INDEX nxg_event_pilot_mids_event_order_idx ON public.nxg_event_pilot_mids(event_id,assigned_at,id);
CREATE OR REPLACE FUNCTION public.nxg_event_pg_candidate_save(p_event_id uuid,p_pool_mid_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status IN ('draft','test','active') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '행사장 확인 필요'; END IF;
 PERFORM id FROM public.korpay_mid_pool WHERE id=p_pool_mid_id AND mid_type='pg' AND settlement_cycle IN ('1일','3일') AND length(btrim(mkey))>0;
 IF NOT FOUND THEN RAISE EXCEPTION '사용 가능한 PG 보관함 항목 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pg_candidates(event_id,pool_mid_id)
 VALUES(p_event_id,p_pool_mid_id)
 ON CONFLICT(pool_mid_id) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  SELECT id INTO v_id FROM public.nxg_event_pg_candidates WHERE event_id=p_event_id AND pool_mid_id=p_pool_mid_id;
  IF NOT FOUND THEN RAISE EXCEPTION '다른 행사장에 이미 후보 등록된 MID'; END IF;
 END IF;
 RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_bind(p_event_id uuid,p_candidate_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_c public.nxg_event_pg_candidates%rowtype;
 v_p public.korpay_mid_pool%rowtype;
 v_slot uuid;
BEGIN
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status IN ('draft','test','active') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '행사장 확인 필요'; END IF;
 SELECT * INTO v_c FROM public.nxg_event_pg_candidates WHERE id=p_candidate_id AND event_id=p_event_id FOR UPDATE;
 IF NOT FOUND OR v_c.monthly_limit>30000000 THEN RAISE EXCEPTION 'PG 후보 및 승인 한도 확인 필요'; END IF;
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

CREATE FUNCTION public.nxg_event_mid_capacity(p_event_id uuid)
RETURNS TABLE(slot_id uuid, used_amount bigint, reserved_amount bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.id,
   coalesce(sum(p.amount) FILTER (WHERE p.status='approved' AND p.approved_at>=date_trunc('month',now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'),0)::bigint,
   coalesce(sum(p.amount) FILTER (WHERE p.status IN ('prepared','confirming','review')),0)::bigint
 FROM public.nxg_event_pilot_mids m
 LEFT JOIN public.nxg_event_pilot_payments p ON p.slot_id=m.id
 WHERE m.event_id=p_event_id
 GROUP BY m.id;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_status(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH slots AS (
  SELECT m.id,m.assigned_at,jsonb_build_object('id',m.id,'maskedMid','••••'||right(m.mid,4),'cycle',m.settlement_cycle,'monthlyLimit',m.monthly_limit,
   'usedAmount',u.used_amount,'reservedAmount',u.reserved_amount,'remainingAmount',greatest(0,m.monthly_limit-u.used_amount-u.reserved_amount),
   'available',public.nxg_event_pilot_mid_unused(m.mid) AND NOT EXISTS(SELECT 1 FROM public.korpay_mid_pool pool WHERE pool.mid=m.mid)) AS data
  FROM public.nxg_event_pilot_mids m JOIN public.nxg_event_mid_capacity(p_event_id) u ON u.slot_id=m.id
  WHERE m.event_id=p_event_id
 )
 SELECT jsonb_build_object(
  'slot',(SELECT data FROM slots ORDER BY assigned_at,id LIMIT 1),
  'slots',coalesce((SELECT jsonb_agg(data ORDER BY assigned_at,id) FROM slots),'[]'::jsonb),
  'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('orderId',p.order_id,'status',p.status,'mode',p.mode,'amount',p.amount,'slotId',p.slot_id,'pgOrderNo',p.pg_order_no,'tid',p.tid,'approvalNumber',p.approval_number,'approvedAt',p.approved_at) ORDER BY p.created_at DESC)
   FROM public.nxg_event_pilot_payments p WHERE p.event_id=p_event_id),'[]'::jsonb)
 );
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_prepare_operational(p_event_id uuid,p_order_id uuid,p_pg_order_no text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_o public.nxg_event_test_orders%rowtype;
 v_m public.nxg_event_pilot_mids%rowtype;
 v_total bigint;
BEGIN
 IF p_pg_order_no !~ '^NXGEVT[0-9a-f]{32}$' OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION '테스트 주문 정보 확인 필요'; END IF;
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id AND event_id=p_event_id AND status='payment_pending' AND mode='operational' FOR UPDATE;
 IF NOT FOUND OR v_o.total_amount<100 THEN RAISE EXCEPTION '테스트 승인 금액 확인 필요'; END IF;
 SELECT coalesce(sum(amount),0)::bigint INTO v_total FROM public.nxg_event_test_allocations WHERE order_id=v_o.id;
 IF v_total<>v_o.total_amount THEN RAISE EXCEPTION '주문 분배 금액 불일치'; END IF;
 IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_payments WHERE order_id=v_o.id) THEN RAISE EXCEPTION '이미 결제 진행 중인 주문입니다.'; END IF;
 -- Choose exactly one separately authorized event MID before card authentication.
 -- Event row lock serializes reservations and binding. Existing approvals and
 -- uncertain confirmations consume their actual MID's capacity.
 -- Never re-route a started, rejected, or uncertain payment or split a charge.
 PERFORM public.nxg_event_expire_operational(p_event_id);
 SELECT m.* INTO v_m
 FROM public.nxg_event_pilot_mids m
 JOIN public.nxg_event_mid_capacity(p_event_id) u ON u.slot_id=m.id
 WHERE m.event_id=p_event_id
  AND public.nxg_event_pilot_mid_unused(m.mid)
  AND NOT EXISTS(SELECT 1 FROM public.korpay_mid_pool p WHERE p.mid=m.mid)
  AND v_o.total_amount<=m.monthly_limit-u.used_amount-u.reserved_amount
 ORDER BY m.assigned_at,m.id LIMIT 1 FOR UPDATE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION '행사장 PG 승인 한도 또는 전용 MID 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pilot_payments(event_id,order_id,slot_id,pg_order_no,callback_token_hash,pg_mid,amount,mode)
 VALUES(p_event_id,p_order_id,v_m.id,p_pg_order_no,p_token_hash,v_m.mid,v_o.total_amount,'operational');
 RETURN jsonb_build_object('mid',v_m.mid,'mkey',v_m.mkey,'amount',v_o.total_amount,'pgOrderNo',p_pg_order_no,'eventName',(SELECT name FROM public.nxg_event_groups WHERE id=p_event_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_checkout_operational(p_event_id uuid,p_request_id uuid,p_items jsonb,p_expected_total bigint,p_pg_order_no text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_order jsonb; v_payment jsonb;
BEGIN
 -- Acquire event write lock first to avoid concurrent shared-lock upgrades.
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '운영 행사장 확인 필요'; END IF;
 v_order:=public.nxg_event_create_operational_order(p_event_id,p_request_id,p_items,p_expected_total);
 IF v_order->>'status'<>'payment_pending' THEN RAISE EXCEPTION '이미 처리된 행사 주문'; END IF;
 v_payment:=public.nxg_event_prepare_operational(p_event_id,(v_order->>'orderId')::uuid,p_pg_order_no,p_token_hash);
 RETURN v_payment || jsonb_build_object('orderId',v_order->>'orderId','total',(v_order->>'total')::bigint);
END;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_prepare(p_event_id uuid,p_order_id uuid,p_pg_order_no text,p_token_hash text,p_max_amount bigint)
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
 SELECT * INTO v_m FROM public.nxg_event_pilot_mids WHERE event_id=p_event_id ORDER BY assigned_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR NOT public.nxg_event_pilot_mid_unused(v_m.mid) OR EXISTS(SELECT 1 FROM public.korpay_mid_pool WHERE mid=v_m.mid) THEN RAISE EXCEPTION '전용 MID 확인 필요'; END IF;
 SELECT coalesce(sum(amount),0)::bigint INTO v_total FROM public.nxg_event_test_allocations WHERE order_id=v_o.id;
 IF v_total<>v_o.total_amount THEN RAISE EXCEPTION '주문 분배 금액 불일치'; END IF;
 IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_payments WHERE event_id=p_event_id AND status<>'expired') THEN RAISE EXCEPTION '기존 실승인 테스트 확인 필요'; END IF;
 IF v_o.total_amount>v_m.monthly_limit THEN RAISE EXCEPTION 'MID 한도 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pilot_payments(event_id,order_id,slot_id,pg_order_no,callback_token_hash,pg_mid,amount)
 VALUES(p_event_id,p_order_id,v_m.id,p_pg_order_no,p_token_hash,v_m.mid,v_o.total_amount);
 RETURN jsonb_build_object('mid',v_m.mid,'mkey',v_m.mkey,'amount',v_o.total_amount,'pgOrderNo',p_pg_order_no,'eventName',(SELECT name FROM public.nxg_event_groups WHERE id=p_event_id));
END;
$$;
REVOKE ALL ON FUNCTION public.nxg_event_mid_capacity(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_mid_capacity(uuid) TO service_role;
COMMIT;
SELECT 'NXG EVENT MULTI MID READY' AS result;
