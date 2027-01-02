-- Event allocations are merchant receivables, NOT separate card approvals.
-- No inserts/updates to ordinary payments, bank transfers or tax exports.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.nxg_event_test_allocations
 ADD COLUMN finance_fee_rate numeric,
 ADD COLUMN finance_fee_amount bigint,
 ADD COLUMN finance_net_amount bigint,
 ADD COLUMN finance_cycle text,
 ADD COLUMN finance_due_date date,
 ADD COLUMN finance_captured_at timestamptz,
 ADD COLUMN finance_backfill boolean,
 ADD CONSTRAINT nxg_event_finance_amount_check CHECK (
 (finance_captured_at IS NULL AND finance_fee_rate IS NULL AND finance_fee_amount IS NULL AND finance_net_amount IS NULL AND finance_cycle IS NULL AND finance_due_date IS NULL AND finance_backfill IS NULL)
 OR
 (finance_captured_at IS NOT NULL AND finance_fee_rate IS NOT NULL AND finance_fee_rate BETWEEN 0 AND 100 AND finance_fee_amount IS NOT NULL AND finance_fee_amount BETWEEN 0 AND amount AND finance_net_amount IS NOT NULL AND finance_net_amount=amount-finance_fee_amount AND finance_cycle IS NOT NULL AND finance_due_date IS NOT NULL AND finance_backfill IS NOT NULL)
 );
-- Existing source of settlement cycle / holiday rules; fee rounding matches ordinary Korpay.
CREATE FUNCTION public.nxg_event_finance_capture(p_order_id uuid,p_backfill boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_p public.nxg_event_pilot_payments%rowtype;
 v_o public.nxg_event_test_orders%rowtype;
 v_count integer; v_total bigint; v_captured integer; v_written integer;
 r record; v_cycle text; v_due date; v_rate numeric; v_fee bigint;
BEGIN
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments
 WHERE order_id=p_order_id AND mode='operational' AND status='approved' FOR UPDATE;
 IF NOT FOUND OR v_p.tid IS NULL OR v_p.approval_number IS NULL OR v_p.approved_at IS NULL THEN
  RAISE EXCEPTION '실제 행사장 승인 확인 필요';
 END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id
   AND event_id=v_p.event_id AND mode='operational' AND status='paid' FOR UPDATE;
 IF NOT FOUND OR v_o.total_amount<>v_p.amount THEN RAISE EXCEPTION '행사 주문 금액 확인 필요'; END IF;
 SELECT count(*),coalesce(sum(amount),0),count(finance_captured_at)
 INTO v_count,v_total,v_captured FROM public.nxg_event_test_allocations
 WHERE order_id=p_order_id AND status='paid';
 IF v_count<1 OR v_total<>v_p.amount OR
   EXISTS(SELECT 1 FROM public.nxg_event_test_allocations WHERE order_id=p_order_id AND status<>'paid') THEN
  RAISE EXCEPTION '가맹점 분배 금액 확인 필요';
 END IF;
 IF v_captured=v_count THEN RETURN v_count; END IF;
 IF v_captured<>0 THEN RAISE EXCEPTION '일부 정산 기록 확인 필요'; END IF;
 -- Snapshot fee and business-day cycle once. Backfilled fee is explicitly marked for review.
 FOR r IN SELECT a.id,a.amount,m.id AS mid,m.fee_rate
 FROM public.nxg_event_test_allocations a JOIN public.merchants m ON m.id=a.merchant_id
 WHERE a.order_id=p_order_id ORDER BY a.merchant_id FOR UPDATE OF a FOR SHARE OF m
 LOOP
  v_rate:=coalesce(r.fee_rate,0);
  v_cycle:=public.nxg_settlement_cycle_at(r.mid,v_p.approved_at);
  IF v_rate<0 OR v_rate>100 OR v_cycle IS NULL OR v_cycle NOT IN ('0일','1일','3일','4일','7일') THEN RAISE EXCEPTION '정산 기준 확인 필요'; END IF;
  v_fee:=round(r.amount*v_rate/100)::bigint;
  v_due:=public.nxg_settlement_business_date((v_p.approved_at AT TIME ZONE 'Asia/Seoul')::date,v_cycle);
  IF v_due IS NULL THEN RAISE EXCEPTION '정산예정일 확인 필요'; END IF;
  UPDATE public.nxg_event_test_allocations SET finance_fee_rate=v_rate,finance_fee_amount=v_fee,
    finance_net_amount=r.amount-v_fee,finance_cycle=v_cycle,finance_due_date=v_due,
    finance_captured_at=clock_timestamp(),finance_backfill=p_backfill WHERE id=r.id AND finance_captured_at IS NULL;
 END LOOP;
 SELECT count(finance_captured_at) INTO v_written FROM public.nxg_event_test_allocations WHERE order_id=p_order_id;
 IF v_written<>v_count THEN RAISE EXCEPTION '정산정보 저장 확인 필요'; END IF;
 RETURN v_written;
END;
$$;
CREATE FUNCTION public.nxg_event_finance_on_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 -- A settlement configuration error must NEVER erase or retry an already approved card transaction.
 BEGIN
  PERFORM public.nxg_event_finance_capture(NEW.order_id,false);
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '행사장 정산기준 확인 필요';
 END;
 RETURN NEW;
END;
$$;
CREATE TRIGGER nxg_event_finance_on_approval AFTER UPDATE OF status ON public.nxg_event_pilot_payments
 FOR EACH ROW WHEN (new.mode='operational' AND new.status='approved' AND old.status IS DISTINCT FROM new.status)
 EXECUTE FUNCTION public.nxg_event_finance_on_approval();

CREATE FUNCTION public.nxg_event_finance_list(p_start date,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE out_value jsonb;
BEGIN
 IF p_start IS NULL OR p_end IS NULL OR p_end<p_start OR p_end-p_start>366 THEN RAISE EXCEPTION '조회 기간 확인 필요'; END IF;
 WITH matching AS (
  SELECT p.id,p.order_id,p.approval_number,p.approved_at,p.amount,p.pg_order_no,g.name AS event_name
  FROM public.nxg_event_pilot_payments p JOIN public.nxg_event_groups g ON g.id=p.event_id
  JOIN public.nxg_event_test_orders o ON o.id=p.order_id AND o.mode='operational'
  WHERE p.mode='operational' AND p.status='approved' AND p.tid IS NOT NULL AND p.approval_number IS NOT NULL
   AND p.approved_at >= (p_start::timestamp AT TIME ZONE 'Asia/Seoul')
   AND p.approved_at < ((p_end+1)::timestamp AT TIME ZONE 'Asia/Seoul')
 ), limited AS (
  SELECT * FROM matching ORDER BY approved_at DESC,id DESC LIMIT 200
 )
 SELECT jsonb_build_object('totalCount',(SELECT count(*) FROM matching),
 'payments',coalesce(jsonb_agg(jsonb_build_object('id',p.id,'orderId',p.order_id,'eventName',p.event_name,
 'approvedAt',p.approved_at,'approvalNumber',p.approval_number,'orderNumber',p.pg_order_no,'amount',p.amount,
 'allocations',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'merchantId',a.merchant_id,'merchantName',a.merchant_name,'amount',a.amount,
 'status',a.status,'feeRate',a.finance_fee_rate,'fee',a.finance_fee_amount,'net',a.finance_net_amount,'cycle',a.finance_cycle,
 'dueDate',a.finance_due_date,'backfill',a.finance_backfill,'capturedAt',a.finance_captured_at) ORDER BY a.merchant_id),'[]'::jsonb)
 FROM public.nxg_event_test_allocations a WHERE a.order_id=p.order_id)) ORDER BY p.approved_at DESC,p.id DESC),'[]'::jsonb))
 INTO out_value FROM limited p;
 RETURN out_value;
END;
$$;
REVOKE ALL ON FUNCTION public.nxg_event_finance_capture(uuid,boolean),public.nxg_event_finance_on_approval(),public.nxg_event_finance_list(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_finance_capture(uuid,boolean),public.nxg_event_finance_list(date,date) TO service_role;
COMMIT;
SELECT 'NXG EVENT FINANCE READY' AS result;
