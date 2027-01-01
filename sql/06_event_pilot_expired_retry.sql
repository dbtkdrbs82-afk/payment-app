-- Preserve expired, never-approved event pilot attempts. No PG calls or regular payment writes.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.nxg_event_pilot_payments DROP CONSTRAINT nxg_event_pilot_payments_status_check;
ALTER TABLE public.nxg_event_pilot_payments ADD CONSTRAINT nxg_event_pilot_payments_status_check
 CHECK(status IN ('prepared','confirming','approved','review','expired') AND
 (status<>'expired' OR (tid IS NULL AND approval_number IS NULL AND approved_at IS NULL)));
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
 SELECT * INTO v_m FROM public.nxg_event_pilot_mids WHERE event_id=p_event_id FOR UPDATE;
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


REVOKE ALL ON FUNCTION public.nxg_event_pilot_prepare(uuid,uuid,text,text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_pilot_prepare(uuid,uuid,text,text,bigint) TO service_role;
COMMIT;
SELECT 'NXG EVENT EXPIRED RETRY READY' AS result;
