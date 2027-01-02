-- Reuse existing orders table and merchant-specific call-number counter.
-- One verified event allocation -> one actual merchant order. No PG or payout writes.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.orders ADD COLUMN nxg_event_allocation_id uuid REFERENCES public.nxg_event_test_allocations(id);
CREATE UNIQUE INDEX nxg_event_order_allocation_unique ON public.orders(nxg_event_allocation_id) WHERE nxg_event_allocation_id IS NOT NULL;
-- Protect the event link without affecting existing order status / call / pickup updates.
CREATE FUNCTION public.nxg_event_order_link_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.nxg_event_allocation_id IS NOT NULL AND current_user NOT IN ('postgres','service_role') THEN RAISE EXCEPTION '행사 주문은 서버 등록만 가능합니다.'; END IF;
 ELSE
  IF OLD.nxg_event_allocation_id IS DISTINCT FROM NEW.nxg_event_allocation_id OR
     (OLD.nxg_event_allocation_id IS NOT NULL AND ROW(OLD.merchant_id,OLD.payment_id,OLD.pg_order_id,OLD.total_amount,OLD.items,OLD.order_no,OLD.call_number,OLD.created_at)
        IS DISTINCT FROM ROW(NEW.merchant_id,NEW.payment_id,NEW.pg_order_id,NEW.total_amount,NEW.items,NEW.order_no,NEW.call_number,NEW.created_at)) THEN
   RAISE EXCEPTION '행사장 원본 주문 연결정보는 수정할 수 없습니다.';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER nxg_event_order_link_insert BEFORE INSERT ON public.orders FOR EACH ROW
 WHEN (new.nxg_event_allocation_id IS NOT NULL) EXECUTE FUNCTION public.nxg_event_order_link_guard();
CREATE TRIGGER nxg_event_order_link_update BEFORE UPDATE ON public.orders FOR EACH ROW
 WHEN (old.nxg_event_allocation_id IS NOT NULL OR new.nxg_event_allocation_id IS NOT NULL) EXECUTE FUNCTION public.nxg_event_order_link_guard();

CREATE FUNCTION public.nxg_event_post_merchant_orders(p_order_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_p public.nxg_event_pilot_payments%rowtype;v_o public.nxg_event_test_orders%rowtype;
 v_count integer;v_total bigint;v_posted integer;v_posted_total bigint;v_items jsonb;v_item_total bigint;v_call integer;
 r record;
BEGIN
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments
 WHERE order_id=p_order_id AND mode='operational' AND status='approved' FOR UPDATE;
 IF NOT FOUND OR v_p.tid IS NULL OR v_p.approval_number IS NULL OR v_p.approved_at IS NULL THEN RAISE EXCEPTION '실승인 확인 필요'; END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id AND mode='operational' AND status='paid' AND total_amount=v_p.amount AND event_id=v_p.event_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '행사 주문 확인 필요'; END IF;
 SELECT count(*),coalesce(sum(a.amount),0) INTO v_count,v_total
 FROM public.nxg_event_test_allocations a JOIN public.payments x ON x.nxg_event_allocation_id=a.id
 WHERE a.order_id=p_order_id AND a.status='paid' AND x.nxg_event_approval_id=v_p.id AND x.status='paid'
  AND x.merchant_id=a.merchant_id AND x.amount=a.amount AND x.order_id IS NOT NULL;
 IF v_count<1 OR v_total<>v_p.amount OR (SELECT count(*) FROM public.nxg_event_test_allocations WHERE order_id=p_order_id)<>v_count THEN RAISE EXCEPTION '가맹점 결제 배분 확인 필요'; END IF;
 SELECT count(*),coalesce(sum(o.total_amount),0) INTO v_posted,v_posted_total
 FROM public.orders o JOIN public.nxg_event_test_allocations a ON a.id=o.nxg_event_allocation_id WHERE a.order_id=p_order_id;
 IF v_posted=v_count AND v_posted_total=v_total THEN
  IF EXISTS(SELECT 1 FROM public.nxg_event_test_allocations a JOIN public.payments x ON x.nxg_event_allocation_id=a.id
   LEFT JOIN public.orders o ON o.nxg_event_allocation_id=a.id
   WHERE a.order_id=p_order_id AND (o.id IS NULL OR o.payment_id IS DISTINCT FROM x.id OR o.merchant_id IS DISTINCT FROM a.merchant_id OR o.total_amount IS DISTINCT FROM a.amount OR o.pg_order_id IS DISTINCT FROM x.order_id)) THEN RAISE EXCEPTION '기존 주문 연결 불일치'; END IF;
  RETURN v_posted;
 END IF;
 IF v_posted<>0 THEN RAISE EXCEPTION '일부 주문 연결 확인 필요'; END IF;
 FOR r IN SELECT a.*,x.id AS linked_payment_id,x.order_id AS internal_order_ref
 FROM public.nxg_event_test_allocations a JOIN public.payments x ON x.nxg_event_allocation_id=a.id
 WHERE a.order_id=p_order_id ORDER BY a.merchant_id FOR SHARE OF a,x
 LOOP
  IF EXISTS(SELECT 1 FROM public.orders WHERE payment_id=r.linked_payment_id OR pg_order_id=r.internal_order_ref) THEN RAISE EXCEPTION '이미 존재하는 결제 주문 확인 필요'; END IF;
  IF jsonb_typeof(r.items) IS DISTINCT FROM 'array' OR jsonb_array_length(r.items)<1 THEN RAISE EXCEPTION '행사 상품 확인 필요'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(r.items) AS t(i)
    WHERE jsonb_typeof(i) IS DISTINCT FROM 'object' OR coalesce(i->>'name','')='' OR coalesce(i->>'productId','') !~ '^[1-9][0-9]{0,17}$' OR coalesce(i->>'price','') !~ '^[1-9][0-9]{0,9}$'
     OR coalesce(i->>'quantity','') !~ '^[1-9][0-9]?$' OR coalesce(i->>'amount','') !~ '^[1-9][0-9]{0,11}$') THEN RAISE EXCEPTION '행사 상품 정보 확인 필요'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(r.items) AS t(i) WHERE (i->>'price')::bigint*(i->>'quantity')::bigint<>(i->>'amount')::bigint) THEN RAISE EXCEPTION '행사 상품 금액 확인 필요'; END IF;
  SELECT jsonb_agg(jsonb_build_object('name',i->>'name','price',(i->>'price')::bigint,'quantity',(i->>'quantity')::integer,'product_id',(i->>'productId')::bigint) ORDER BY ord),
   coalesce(sum((i->>'price')::bigint*(i->>'quantity')::bigint),0)
  INTO v_items,v_item_total FROM jsonb_array_elements(r.items) WITH ORDINALITY t(i,ord);
  IF v_item_total<>r.amount OR r.amount>2147483647 THEN RAISE EXCEPTION '가맹점 주문 금액 확인 필요'; END IF;
  v_call:=public.get_next_call_number(r.merchant_id);
  IF v_call IS NULL OR v_call<=0 THEN RAISE EXCEPTION '주문번호 생성 확인 필요'; END IF;
  INSERT INTO public.orders(merchant_id,order_no,call_number,items,total_amount,order_status,payment_status,created_at,cancel_status,payment_id,pg_order_id,customer_name,nxg_event_allocation_id)
  VALUES(r.merchant_id,v_call::text,v_call,v_items,r.amount,'접수','결제완료',v_p.approved_at,'없음',r.linked_payment_id,r.internal_order_ref,'행사장 고객',r.id);
 END LOOP;
 SELECT count(*),coalesce(sum(o.total_amount),0) INTO v_posted,v_posted_total
 FROM public.orders o JOIN public.nxg_event_test_allocations a ON a.id=o.nxg_event_allocation_id WHERE a.order_id=p_order_id;
 IF v_posted<>v_count OR v_posted_total<>v_total THEN RAISE EXCEPTION '가맹점 주문 합계 확인 필요'; END IF;
 RETURN v_posted;
END;
$$;

CREATE FUNCTION public.nxg_event_orders_on_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 BEGIN
  PERFORM public.nxg_event_post_merchant_orders(NEW.order_id);
 EXCEPTION WHEN OTHERS THEN
  -- A failed merchant order projection must never erase the verified PG payment.
  RAISE WARNING '행사장 가맹점 주문 연결 확인 필요';
 END;
 RETURN NEW;
END;
$$;
-- Executes after finance & ordinary payment ledger triggers (alphabetical order).
CREATE TRIGGER nxg_event_orders_on_approval AFTER UPDATE OF status ON public.nxg_event_pilot_payments FOR EACH ROW
 WHEN (new.mode='operational' AND new.status='approved' AND old.status IS DISTINCT FROM new.status)
 EXECUTE FUNCTION public.nxg_event_orders_on_approval();
REVOKE ALL ON FUNCTION public.nxg_event_post_merchant_orders(uuid),public.nxg_event_orders_on_approval() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_post_merchant_orders(uuid) TO service_role;
COMMIT;
SELECT 'NXG EVENT MERCHANT ORDERS READY' AS result;
