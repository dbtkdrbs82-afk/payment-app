-- Event-only operational order lifecycle. Existing regular payments, orders,
-- payouts and tax-report formats are unchanged. Install before enabling checkout.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE public.nxg_event_test_orders ADD COLUMN mode text NOT NULL DEFAULT 'pilot' CHECK(mode IN ('pilot','operational'));
ALTER TABLE public.nxg_event_test_orders DROP CONSTRAINT nxg_event_test_orders_status_check;
ALTER TABLE public.nxg_event_test_orders ADD CONSTRAINT nxg_event_test_orders_status_check CHECK((mode='pilot' AND status='test_pending') OR (mode='operational' AND status IN ('payment_pending','paid','review','expired')));
ALTER TABLE public.nxg_event_test_allocations DROP CONSTRAINT nxg_event_test_allocations_status_check;
ALTER TABLE public.nxg_event_test_allocations ADD CONSTRAINT nxg_event_test_allocations_status_check CHECK(status IN ('test_pending','payment_pending','paid','review','expired'));
ALTER TABLE public.nxg_event_pilot_payments ADD COLUMN mode text NOT NULL DEFAULT 'pilot' CHECK(mode IN ('pilot','operational'));
GRANT SELECT(mode) ON public.nxg_event_pilot_payments TO service_role;
CREATE OR REPLACE FUNCTION public.nxg_event_admin_save(
    p_event_id uuid,
    p_name text,
    p_status text,
    p_merchant_ids bigint[]
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    v_event_id uuid;
    v_count integer;
BEGIN
    IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION '행사명을 확인해 주세요.';
    END IF;
    IF p_status IS NULL OR p_status NOT IN ('draft','test','active','closed') THEN
        RAISE EXCEPTION '테스트 행사 상태를 확인해 주세요.';
    END IF;
    IF p_merchant_ids IS NULL OR cardinality(p_merchant_ids) NOT BETWEEN 1 AND 100
       OR array_position(p_merchant_ids,NULL) IS NOT NULL THEN
        RAISE EXCEPTION '참여 가맹점을 확인해 주세요.';
    END IF;
    SELECT count(DISTINCT x) INTO v_count FROM unnest(p_merchant_ids) AS t(x);
    IF v_count <> cardinality(p_merchant_ids) THEN
        RAISE EXCEPTION '중복 가맹점이 있습니다.';
    END IF;
    SELECT count(*) INTO v_count FROM public.merchants
      WHERE id = ANY(p_merchant_ids) AND status = '운영';
    IF v_count <> cardinality(p_merchant_ids) THEN
        RAISE EXCEPTION '운영 중인 참여 가맹점을 확인해 주세요.';
    END IF;
    IF p_status='active' AND p_event_id IS NULL THEN RAISE EXCEPTION '먼저 행사장을 등록하고 전용 PG MID를 배정해 주세요.'; END IF;
    IF p_event_id IS NULL THEN
        INSERT INTO public.nxg_event_groups(name,status)
        VALUES(btrim(p_name),p_status) RETURNING id INTO v_event_id;
    ELSE
        SELECT id INTO v_event_id FROM public.nxg_event_groups
          WHERE id=p_event_id AND status IN ('draft','test','active','closed') FOR UPDATE;
        IF v_event_id IS NULL THEN
            RAISE EXCEPTION '수정 가능한 테스트 행사장이 없습니다.';
        END IF;
        IF p_status='active' THEN
            IF NOT EXISTS(SELECT 1 FROM public.nxg_event_pilot_mids WHERE event_id=v_event_id) THEN
                RAISE EXCEPTION '행사장 전용 PG MID 배정 필요';
            END IF;
            IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_payments WHERE event_id=v_event_id AND status IN ('prepared','confirming','review') AND mode='pilot') THEN
                RAISE EXCEPTION '기존 결제 테스트 확인 필요';
            END IF;
        END IF;
        UPDATE public.nxg_event_groups SET name=btrim(p_name),status=p_status
          WHERE id=v_event_id;
    END IF;

    DELETE FROM public.nxg_event_group_members
      WHERE event_id=v_event_id AND NOT (merchant_id=ANY(p_merchant_ids));

    INSERT INTO public.nxg_event_group_members(event_id,merchant_id,sort_order)
      SELECT v_event_id,x,ordinality::integer
      FROM unnest(p_merchant_ids) WITH ORDINALITY AS t(x,ordinality)
    ON CONFLICT(event_id,merchant_id) DO UPDATE SET sort_order=excluded.sort_order;
    RETURN v_event_id;
END;
$$;
CREATE OR REPLACE FUNCTION public.nxg_event_pilot_bind(p_event_id uuid,p_candidate_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_c public.nxg_event_pg_candidates%rowtype;
 v_p public.korpay_mid_pool%rowtype;
 v_slot uuid;
BEGIN
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status IN ('draft','test') FOR UPDATE;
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

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_status(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'slot',(SELECT jsonb_build_object('id',m.id,'maskedMid','••••'||right(m.mid,4),'cycle',m.settlement_cycle,'monthlyLimit',m.monthly_limit)
          FROM public.nxg_event_pilot_mids m WHERE m.event_id=p_event_id),
 'payments',coalesce((SELECT jsonb_agg(jsonb_build_object('orderId',p.order_id,'status',p.status,'mode',p.mode,'amount',p.amount,'pgOrderNo',p.pg_order_no,'tid',p.tid,'approvalNumber',p.approval_number,'approvedAt',p.approved_at) ORDER BY p.created_at DESC)
 FROM public.nxg_event_pilot_payments p WHERE p.event_id=p_event_id),'[]'::jsonb)
 );
$$;

CREATE FUNCTION public.nxg_event_create_operational_order(
 p_event_id uuid, p_request_id uuid, p_items jsonb, p_expected_total bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE
 v_id uuid;
 v_cart jsonb;
 v_count integer;
 v_distinct integer;
 v_matched integer;
 v_total bigint;
 v_allocations jsonb;
 v_existing public.nxg_event_test_orders%rowtype;
BEGIN
 IF p_event_id IS NULL OR p_request_id IS NULL OR p_expected_total IS NULL OR p_expected_total<=0 THEN
  RAISE EXCEPTION '행사 주문 정보 확인 필요';
 END IF;
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '운영 행사장 확인 필요'; END IF;
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION '장바구니 확인 필요'; END IF;
 v_count:=jsonb_array_length(p_items);
 IF v_count NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '상품 개수 확인 필요'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) AS x(item)
  WHERE jsonb_typeof(item)<>'object'
   OR NOT (item ? 'productId' AND item ? 'quantity')
   OR coalesce(item->>'productId','') !~ '^[1-9][0-9]{0,17}$'
   OR coalesce(item->>'quantity','') !~ '^[1-9][0-9]?$') THEN
  RAISE EXCEPTION '상품 또는 수량 확인 필요';
 END IF;
 SELECT count(DISTINCT item->>'productId'),
   jsonb_agg(jsonb_build_object('productId',item->>'productId','quantity',(item->>'quantity')::integer) ORDER BY (item->>'productId')::bigint)
 INTO v_distinct,v_cart FROM jsonb_array_elements(p_items) t(item);
 IF v_distinct<>v_count THEN RAISE EXCEPTION '중복 상품'; END IF;
 SELECT * INTO v_existing FROM public.nxg_event_test_orders WHERE event_id=p_event_id AND request_id=p_request_id;
 IF FOUND THEN
  IF v_existing.mode<>'operational' OR v_existing.cart<>v_cart OR v_existing.total_amount<>p_expected_total THEN
   RAISE EXCEPTION '동일 주문번호의 내용 변경 금지';
  END IF;
  RETURN jsonb_build_object('orderId',v_existing.id,'total',v_existing.total_amount,'status',v_existing.status);
 END IF;
 WITH requested AS (
  SELECT (item->>'productId')::bigint AS product_id,(item->>'quantity')::integer AS qty FROM jsonb_array_elements(v_cart) t(item)
 ), matched AS (
  SELECT p.id,p.merchant_id,p.product_name,p.price,r.qty,p.price::bigint*r.qty AS amount,m.merchant_name
  FROM requested r JOIN public.products p ON p.id=r.product_id
  JOIN public.nxg_event_group_members em ON em.event_id=p_event_id AND em.merchant_id=p.merchant_id
  JOIN public.merchants m ON m.id=p.merchant_id AND m.status='운영'
  WHERE p.status='판매중' AND p.price>0
 ), grouped AS (
  SELECT merchant_id,coalesce(merchant_name,'') AS merchant_name,sum(amount)::bigint AS amount,count(*)::integer AS item_count,
   jsonb_agg(jsonb_build_object('productId',id::text,'name',product_name,'price',price,'quantity',qty,'amount',amount) ORDER BY id) AS items
  FROM matched GROUP BY merchant_id,merchant_name
 )
 SELECT coalesce(sum(item_count),0)::integer,coalesce(sum(amount),0)::bigint,
  coalesce(jsonb_agg(jsonb_build_object('merchantId',merchant_id,'merchantName',merchant_name,'amount',amount,'items',items) ORDER BY merchant_id),'[]'::jsonb)
 INTO v_matched,v_total,v_allocations FROM grouped;
 IF v_matched<>v_count OR v_total<>p_expected_total THEN RAISE EXCEPTION '상품 또는 금액 변경. 다시 확인해 주세요.'; END IF;
 INSERT INTO public.nxg_event_test_orders(event_id,request_id,cart,total_amount,mode,status)
 VALUES(p_event_id,p_request_id,v_cart,v_total,'operational','payment_pending')
 ON CONFLICT(event_id,request_id) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  SELECT * INTO v_existing FROM public.nxg_event_test_orders WHERE event_id=p_event_id AND request_id=p_request_id;
  IF NOT FOUND OR v_existing.mode<>'operational' OR v_existing.cart<>v_cart OR v_existing.total_amount<>v_total THEN RAISE EXCEPTION '주문번호 확인 필요'; END IF;
  RETURN jsonb_build_object('orderId',v_existing.id,'total',v_existing.total_amount,'status',v_existing.status);
 END IF;
 INSERT INTO public.nxg_event_test_allocations(order_id,merchant_id,merchant_name,amount,items,status)
 SELECT v_id,(x->>'merchantId')::bigint,x->>'merchantName',(x->>'amount')::bigint,x->'items','payment_pending'
 FROM jsonb_array_elements(v_allocations) AS t(x);
 RETURN jsonb_build_object('orderId',v_id,'total',v_total,'status','payment_pending');
END;
$$;

CREATE FUNCTION public.nxg_event_expire_operational(p_event_id uuid,p_order_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record; n integer:=0;
BEGIN
 FOR r IN
   UPDATE public.nxg_event_pilot_payments SET status='expired'
     WHERE event_id=p_event_id AND mode='operational' AND status='prepared'
       AND expires_at<=clock_timestamp() AND tid IS NULL AND approval_number IS NULL AND approved_at IS NULL
       AND (p_order_id IS NULL OR order_id=p_order_id)
     RETURNING order_id
 LOOP
   UPDATE public.nxg_event_test_orders SET status='expired' WHERE id=r.order_id AND mode='operational' AND status='payment_pending';
   UPDATE public.nxg_event_test_allocations SET status='expired' WHERE order_id=r.order_id AND status='payment_pending';
   n:=n+1;
 END LOOP;
 RETURN n;
END;
$$;

CREATE FUNCTION public.nxg_event_prepare_operational(p_event_id uuid,p_order_id uuid,p_pg_order_no text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_o public.nxg_event_test_orders%rowtype;
 v_m public.nxg_event_pilot_mids%rowtype;
 v_total bigint;
 v_used bigint;
 v_month_start timestamptz;
BEGIN
 IF p_pg_order_no !~ '^NXGEVT[0-9a-f]{32}$' OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION '테스트 주문 정보 확인 필요'; END IF;
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
 SELECT * INTO v_o FROM public.nxg_event_test_orders WHERE id=p_order_id AND event_id=p_event_id AND status='payment_pending' AND mode='operational' FOR UPDATE;
 IF NOT FOUND OR v_o.total_amount<100 THEN RAISE EXCEPTION '테스트 승인 금액 확인 필요'; END IF;
 SELECT * INTO v_m FROM public.nxg_event_pilot_mids WHERE event_id=p_event_id FOR UPDATE;
 IF NOT FOUND OR NOT public.nxg_event_pilot_mid_unused(v_m.mid) OR EXISTS(SELECT 1 FROM public.korpay_mid_pool WHERE mid=v_m.mid) THEN RAISE EXCEPTION '전용 MID 확인 필요'; END IF;
 SELECT coalesce(sum(amount),0)::bigint INTO v_total FROM public.nxg_event_test_allocations WHERE order_id=v_o.id;
 IF v_total<>v_o.total_amount THEN RAISE EXCEPTION '주문 분배 금액 불일치'; END IF;
 IF EXISTS(SELECT 1 FROM public.nxg_event_pilot_payments WHERE order_id=v_o.id) THEN RAISE EXCEPTION '이미 결제 진행 중인 주문입니다.'; END IF;
 -- Reserve the requested amount under the dedicated MID's existing monthly cap.
 -- Never move an uncertain approval to another MID or split a card charge.
 PERFORM public.nxg_event_expire_operational(p_event_id);
 v_month_start:=date_trunc('month',clock_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul';
 SELECT coalesce(sum(amount),0)::bigint INTO v_used
 FROM public.nxg_event_pilot_payments
 WHERE slot_id=v_m.id AND (
   (status='approved' AND approved_at>=v_month_start)
   OR status IN ('prepared','confirming','review')
 );
 IF v_o.total_amount>v_m.monthly_limit-v_used THEN RAISE EXCEPTION '행사장 PG 월 한도 확인 필요'; END IF;
 INSERT INTO public.nxg_event_pilot_payments(event_id,order_id,slot_id,pg_order_no,callback_token_hash,pg_mid,amount,mode)
 VALUES(p_event_id,p_order_id,v_m.id,p_pg_order_no,p_token_hash,v_m.mid,v_o.total_amount,'operational');
 RETURN jsonb_build_object('mid',v_m.mid,'mkey',v_m.mkey,'amount',v_o.total_amount,'pgOrderNo',p_pg_order_no,'eventName',(SELECT name FROM public.nxg_event_groups WHERE id=p_event_id));
END;
$$;


CREATE FUNCTION public.nxg_event_checkout_operational(p_event_id uuid,p_request_id uuid,p_items jsonb,p_expected_total bigint,p_pg_order_no text,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_order jsonb; v_payment jsonb;
BEGIN
 v_order:=public.nxg_event_create_operational_order(p_event_id,p_request_id,p_items,p_expected_total);
 IF v_order->>'status'<>'payment_pending' THEN RAISE EXCEPTION '이미 처리된 행사 주문'; END IF;
 v_payment:=public.nxg_event_prepare_operational(p_event_id,(v_order->>'orderId')::uuid,p_pg_order_no,p_token_hash);
 RETURN v_payment || jsonb_build_object('orderId',v_order->>'orderId','total',(v_order->>'total')::bigint);
END;
$$;

CREATE FUNCTION public.nxg_event_customer_status(p_event_id uuid,p_request_id uuid,p_order_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_order public.nxg_event_test_orders%rowtype;
BEGIN
 SELECT * INTO v_order FROM public.nxg_event_test_orders WHERE event_id=p_event_id AND request_id=p_request_id
   AND mode='operational' AND (p_order_id IS NULL OR id=p_order_id);
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM public.nxg_event_expire_operational(p_event_id,v_order.id);
 SELECT * INTO v_order FROM public.nxg_event_test_orders WHERE id=v_order.id;
 RETURN jsonb_build_object('orderId',v_order.id,'status',v_order.status,'total',v_order.total_amount);
END;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_lock(p_pg_order_no text,p_mid text,p_amount bigint,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_p public.nxg_event_pilot_payments%rowtype;
BEGIN
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments
 WHERE pg_order_no=p_pg_order_no AND pg_mid=p_mid AND amount=p_amount AND callback_token_hash=p_token_hash FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '주문·인증 정보 불일치'; END IF;
 IF v_p.status='approved' THEN RETURN jsonb_build_object('status','approved'); END IF;
 IF v_p.status<>'prepared' OR v_p.expires_at<=clock_timestamp() OR NOT public.nxg_event_pilot_mid_unused(v_p.pg_mid) OR EXISTS(SELECT 1 FROM public.korpay_mid_pool WHERE mid=v_p.pg_mid) THEN RETURN jsonb_build_object('status','review'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.nxg_event_groups WHERE id=v_p.event_id AND ((v_p.mode='pilot' AND status='test') OR (v_p.mode='operational' AND status IN ('active','closed')))) THEN RETURN jsonb_build_object('status','review'); END IF;
 UPDATE public.nxg_event_pilot_payments SET status='confirming' WHERE id=v_p.id;
 RETURN jsonb_build_object('status','confirming','id',v_p.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.nxg_event_pilot_finish(p_id uuid,p_status text,p_tid text,p_approval text,p_approved_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_p public.nxg_event_pilot_payments%rowtype; v_count integer; v_total bigint;
BEGIN
 IF p_status NOT IN ('approved','review') OR (p_status='approved' AND (coalesce(length(btrim(p_tid)),0)=0 OR coalesce(length(btrim(p_approval)),0)=0 OR p_approved_at IS NULL)) THEN RAISE EXCEPTION '실승인 내역 확인 필요'; END IF;
 SELECT * INTO v_p FROM public.nxg_event_pilot_payments WHERE id=p_id AND status='confirming' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF v_p.mode='operational' THEN
   PERFORM id FROM public.nxg_event_test_orders WHERE id=v_p.order_id AND mode='operational' AND status='payment_pending' AND total_amount=v_p.amount FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION '행사 주문 확인 필요'; END IF;
   SELECT count(*),coalesce(sum(amount),0)::bigint INTO v_count,v_total FROM public.nxg_event_test_allocations
     WHERE order_id=v_p.order_id AND status='payment_pending';
   IF v_count<1 OR v_total<>v_p.amount THEN RAISE EXCEPTION '행사 주문 분배금액 확인 필요'; END IF;
   UPDATE public.nxg_event_test_orders SET status=CASE WHEN p_status='approved' THEN 'paid' ELSE 'review' END WHERE id=v_p.order_id;
   UPDATE public.nxg_event_test_allocations SET status=CASE WHEN p_status='approved' THEN 'paid' ELSE 'review' END WHERE order_id=v_p.order_id;
 END IF;
 UPDATE public.nxg_event_pilot_payments SET status=p_status,tid=CASE WHEN p_status='approved' THEN p_tid END,
 approval_number=CASE WHEN p_status='approved' THEN p_approval END,approved_at=CASE WHEN p_status='approved' THEN p_approved_at END
 WHERE id=p_id AND status='confirming';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.nxg_event_create_operational_order(uuid,uuid,jsonb,bigint),public.nxg_event_prepare_operational(uuid,uuid,text,text),public.nxg_event_expire_operational(uuid,uuid),public.nxg_event_checkout_operational(uuid,uuid,jsonb,bigint,text,text),public.nxg_event_customer_status(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_checkout_operational(uuid,uuid,jsonb,bigint,text,text),public.nxg_event_customer_status(uuid,uuid,uuid),public.nxg_event_expire_operational(uuid,uuid) TO service_role;
COMMIT;
SELECT 'NXG EVENT OPERATION READY' AS result;
