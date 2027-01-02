-- Merchant allocations of one verified event authorization are genuine receivables.
-- Keep the original PG TID/MID/authorization in nxg_event_pilot_payments only.
-- Link each allocation to exactly one ordinary payments row. No bank transfer.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.payments
 ADD COLUMN nxg_event_allocation_id uuid REFERENCES public.nxg_event_test_allocations(id),
 ADD COLUMN nxg_event_approval_id uuid REFERENCES public.nxg_event_pilot_payments(id),
 ADD COLUMN nxg_event_shared_approval_number text,
 ADD COLUMN nxg_event_provider_cycle text,
 ADD COLUMN nxg_event_provider_due_date date,
 ADD COLUMN nxg_event_provider_cost integer,
 ADD CONSTRAINT nxg_event_payment_link_check CHECK (
 (nxg_event_allocation_id IS NULL AND nxg_event_approval_id IS NULL AND nxg_event_shared_approval_number IS NULL AND nxg_event_provider_cycle IS NULL AND nxg_event_provider_due_date IS NULL AND nxg_event_provider_cost IS NULL)
 OR
 (nxg_event_allocation_id IS NOT NULL AND nxg_event_approval_id IS NOT NULL AND nxg_event_shared_approval_number IS NOT NULL
  AND nxg_event_provider_cycle IS NOT NULL AND nxg_event_provider_cycle IN ('1일','3일') AND nxg_event_provider_due_date IS NOT NULL
  AND nxg_event_provider_cost IS NOT NULL AND nxg_event_provider_cost>=0
  AND payment_key IS NULL AND approval_number IS NULL AND pg_order_no IS NULL AND pg_mid IS NULL
  AND pg_company IS NOT DISTINCT FROM '코페이')
 );
CREATE UNIQUE INDEX nxg_event_payment_allocation_unique ON public.payments(nxg_event_allocation_id) WHERE nxg_event_allocation_id IS NOT NULL;
-- Only the server event-posting function may assign linkage. This protects
-- event allocations without changing permissions on ordinary payments.
CREATE FUNCTION public.nxg_event_payment_link_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.nxg_event_allocation_id IS NOT NULL AND current_user NOT IN ('postgres','service_role') THEN RAISE EXCEPTION '행사장 배분은 서버 등록만 가능합니다.'; END IF;
 ELSE
  IF ROW(OLD.nxg_event_allocation_id,OLD.nxg_event_approval_id,OLD.nxg_event_shared_approval_number,OLD.nxg_event_provider_cycle,OLD.nxg_event_provider_due_date,OLD.nxg_event_provider_cost)
     IS DISTINCT FROM ROW(NEW.nxg_event_allocation_id,NEW.nxg_event_approval_id,NEW.nxg_event_shared_approval_number,NEW.nxg_event_provider_cycle,NEW.nxg_event_provider_due_date,NEW.nxg_event_provider_cost)
     OR (OLD.nxg_event_allocation_id IS NOT NULL AND ROW(OLD.merchant_id,OLD.amount,OLD.fee_rate,OLD.order_id,OLD.approved_at,OLD.created_at)
     IS DISTINCT FROM ROW(NEW.merchant_id,NEW.amount,NEW.fee_rate,NEW.order_id,NEW.approved_at,NEW.created_at)) THEN
    RAISE EXCEPTION '행사장 원본 배분정보는 변경할 수 없습니다.';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER nxg_event_payment_link_guard BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW
 WHEN (new.nxg_event_allocation_id IS NOT NULL OR new.nxg_event_approval_id IS NOT NULL)
 EXECUTE FUNCTION public.nxg_event_payment_link_guard();
-- A distinct UPDATE trigger also detects attempts to remove an existing linkage.
CREATE TRIGGER nxg_event_payment_unlink_guard BEFORE UPDATE ON public.payments FOR EACH ROW
 WHEN (old.nxg_event_allocation_id IS NOT NULL AND new.nxg_event_allocation_id IS NULL)
 EXECUTE FUNCTION public.nxg_event_payment_link_guard();

-- Source of truth: prior approved event row + exactly matching paid allocations and captured fee/date.
CREATE FUNCTION public.nxg_event_post_allocations(p_order_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_p public.nxg_event_pilot_payments%rowtype;
 v_o public.nxg_event_test_orders%rowtype;
 v_cycle text;v_provider_due date;v_fee bigint;v_cost bigint;v_cumulative bigint:=0;v_previous_cost bigint:=0;v_part_cost bigint;
 v_count integer;v_total bigint;v_posted integer;v_posted_total bigint;v_payment_id bigint;v_due date;v_saved_cycle text;
 v_approval text; r record;
BEGIN
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments
  WHERE order_id=p_order_id AND mode='operational' AND status='approved' FOR UPDATE;
 IF NOT FOUND OR v_p.tid IS NULL OR v_p.approval_number IS NULL OR v_p.approved_at IS NULL THEN RAISE EXCEPTION '실승인 확인 필요'; END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id AND mode='operational' AND status='paid' AND event_id=v_p.event_id FOR UPDATE;
 IF NOT FOUND OR v_o.total_amount<>v_p.amount THEN RAISE EXCEPTION '행사 주문 확인 필요'; END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO v_count,v_total FROM public.nxg_event_test_allocations
  WHERE order_id=p_order_id AND status='paid' AND finance_captured_at IS NOT NULL;
 IF v_count<1 OR v_total<>v_p.amount OR EXISTS(SELECT 1 FROM public.nxg_event_test_allocations WHERE order_id=p_order_id AND (status<>'paid' OR finance_captured_at IS NULL)) THEN RAISE EXCEPTION '행사장 정산 분배 확인 필요'; END IF;
 IF EXISTS(SELECT 1 FROM public.payments WHERE payment_key=v_p.tid) THEN RAISE EXCEPTION '이미 등록된 PG 승인 확인 필요'; END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO v_posted,v_posted_total FROM public.payments WHERE nxg_event_approval_id=v_p.id;
 IF v_posted=v_count AND v_posted_total=v_total THEN
  IF EXISTS(SELECT 1 FROM public.nxg_event_test_allocations a LEFT JOIN public.payments p ON p.nxg_event_allocation_id=a.id
   WHERE a.order_id=p_order_id AND (p.id IS NULL OR p.nxg_event_approval_id IS DISTINCT FROM v_p.id OR p.merchant_id IS DISTINCT FROM a.merchant_id OR p.amount IS DISTINCT FROM a.amount)) THEN RAISE EXCEPTION '기존 분배 불일치'; END IF;
  RETURN v_posted;
 END IF;
 IF v_posted<>0 THEN RAISE EXCEPTION '일부 기존 분배 확인 필요'; END IF;
 SELECT settlement_cycle INTO v_cycle FROM public.nxg_event_pilot_mids WHERE id=v_p.slot_id AND event_id=v_p.event_id;
 IF v_cycle IS NULL OR v_cycle NOT IN ('1일','3일') THEN RAISE EXCEPTION '행사 MID 정산주기 확인 필요'; END IF;
 v_provider_due:=public.nxg_settlement_business_date((v_p.approved_at AT TIME ZONE 'Asia/Seoul')::date,v_cycle);
 IF v_provider_due IS NULL THEN RAISE EXCEPTION '코페이 입금예정일 확인 필요'; END IF;
 v_fee:=floor(v_p.amount::numeric*(CASE WHEN v_cycle='1일' THEN 75 ELSE 60 END)/10000)::bigint;
 v_cost:=v_fee+floor(v_fee::numeric/10)::bigint;
 -- Provider approval is shared, never copied into standalone approval_number.
 -- Escape by allowing only safe provider approval characters; exact value retained in parent.
 v_approval:=CASE WHEN v_p.approval_number ~ '^[A-Za-z0-9-]{1,100}$' THEN v_p.approval_number ELSE '원거래 확인' END;
 FOR r IN SELECT a.*,m.manager_admin_id,m.manager_admin_name,m.agency_admin_id,m.agency_admin_name,m.branch_admin_id,m.branch_admin_name
 FROM public.nxg_event_test_allocations a JOIN public.merchants m ON m.id=a.merchant_id
 WHERE a.order_id=p_order_id ORDER BY a.merchant_id FOR SHARE OF a,m
 LOOP
  IF r.amount>2147483647 OR r.finance_net_amount>2147483647 THEN RAISE EXCEPTION '배분 금액 범위 확인 필요'; END IF;
  v_cumulative:=v_cumulative+r.amount;
  v_part_cost:=floor(v_cumulative::numeric*v_cost/v_total)::bigint-v_previous_cost;
  v_previous_cost:=v_previous_cost+v_part_cost;
  INSERT INTO public.payments(order_id,merchant_id,merchant_name,manager_admin_id,manager_admin_name,agency_admin_id,agency_admin_name,branch_admin_id,branch_admin_name,
    pg_company,payment_method,amount,status,fee_rate,fee_amount,settlement_amount,created_at,approved_at,settlement_cycle,settlement_due_date,settlement_status,payout_status,payout_hold,payout_hold_reason,payout_hold_at,message,
    nxg_event_allocation_id,nxg_event_approval_id,nxg_event_shared_approval_number,nxg_event_provider_cycle,nxg_event_provider_due_date,nxg_event_provider_cost)
  VALUES('NXGEVTALLOC-'||r.id::text,r.merchant_id,r.merchant_name,r.manager_admin_id,r.manager_admin_name,r.agency_admin_id,r.agency_admin_name,r.branch_admin_id,r.branch_admin_name,
   '코페이','행사장 온라인인증',r.amount,'paid',r.finance_fee_rate,r.finance_fee_amount,r.finance_net_amount,v_p.approved_at,v_p.approved_at AT TIME ZONE 'Asia/Seoul',
   r.finance_cycle,r.finance_due_date,'정산대기','출금보류',true,'행사장 취소 연동 검증 전',clock_timestamp(),'행사장 통합결제 배분',
   r.id,v_p.id,v_approval,v_cycle,v_provider_due,v_part_cost)
  RETURNING id,settlement_cycle,settlement_due_date INTO v_payment_id,v_saved_cycle,v_due;
  IF v_due IS DISTINCT FROM r.finance_due_date OR v_saved_cycle IS DISTINCT FROM r.finance_cycle THEN RAISE EXCEPTION '정산기준이 변경되었습니다.'; END IF;
 END LOOP;
 SELECT count(*),coalesce(sum(amount),0) INTO v_posted,v_posted_total FROM public.payments WHERE nxg_event_approval_id=v_p.id;
 IF v_posted<>v_count OR v_posted_total<>v_total OR v_previous_cost<>v_cost THEN RAISE EXCEPTION '행사장 배분 원장 대조 실패'; END IF;
 RETURN v_posted;
END;
$$;
CREATE FUNCTION public.nxg_event_ledger_on_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN
  PERFORM public.nxg_event_post_allocations(NEW.order_id);
 EXCEPTION WHEN OTHERS THEN
  -- Do not erase an independently confirmed real authorization on internal ledger failure.
  RAISE WARNING '행사장 통합 원장 확인 필요';
 END;
 RETURN NEW;
END;
$$;
-- Executes after nxg_event_finance_on_approval (alphabetical trigger order).
CREATE TRIGGER nxg_event_ledger_on_approval AFTER UPDATE OF status ON public.nxg_event_pilot_payments FOR EACH ROW
 WHEN (new.mode='operational' AND new.status='approved' AND old.status IS DISTINCT FROM new.status)
 EXECUTE FUNCTION public.nxg_event_ledger_on_approval();
REVOKE ALL ON FUNCTION public.nxg_event_post_allocations(uuid),public.nxg_event_ledger_on_approval() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_post_allocations(uuid) TO service_role;
COMMIT;
SELECT 'NXG EVENT UNIFIED LEDGER READY' AS result;
