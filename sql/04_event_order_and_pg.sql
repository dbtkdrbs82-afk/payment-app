-- 행사장 테스트 주문 원장 및 PG 등록 후보. 실승인/정산/기존 보관함 변경 없음.
BEGIN;
SET LOCAL lock_timeout='3s';

CREATE TABLE public.nxg_event_test_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.nxg_event_groups(id),
 request_id uuid NOT NULL,
 cart jsonb NOT NULL,
 total_amount bigint NOT NULL CHECK(total_amount>0),
 status text NOT NULL DEFAULT 'test_pending' CHECK(status='test_pending'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(event_id,request_id)
);
CREATE TABLE public.nxg_event_test_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.nxg_event_test_orders(id) ON DELETE CASCADE,
 merchant_id bigint NOT NULL,
 merchant_name text NOT NULL,
 amount bigint NOT NULL CHECK(amount>0),
 items jsonb NOT NULL,
 status text NOT NULL DEFAULT 'test_pending' CHECK(status='test_pending'),
 UNIQUE(order_id,merchant_id)
);
CREATE INDEX nxg_event_test_orders_event_idx ON public.nxg_event_test_orders(event_id,created_at DESC);
CREATE TABLE public.nxg_event_pg_candidates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.nxg_event_groups(id) ON DELETE CASCADE,
 pool_mid_id uuid NOT NULL UNIQUE,
 monthly_limit bigint NOT NULL DEFAULT 30000000 CHECK(monthly_limit>0),
 created_at timestamptz NOT NULL DEFAULT now()
);
-- PG 후보는 실제 배정/예약이 아님. 기존 보관함 레코드 삭제/이동/수정하지 않음.
ALTER TABLE public.nxg_event_test_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nxg_event_test_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nxg_event_pg_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nxg_event_test_orders,public.nxg_event_test_allocations,public.nxg_event_pg_candidates FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.nxg_event_test_orders,public.nxg_event_test_allocations,public.nxg_event_pg_candidates TO service_role;

CREATE FUNCTION public.nxg_event_create_test_order(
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
  RAISE EXCEPTION '테스트 주문 정보 확인 필요';
 END IF;
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status='test' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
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
  IF v_existing.cart<>v_cart OR v_existing.total_amount<>p_expected_total THEN
   RAISE EXCEPTION '동일 주문번호의 내용 변경 금지';
  END IF;
  RETURN jsonb_build_object('orderId',v_existing.id,'total',v_existing.total_amount,'status','test_pending');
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
 INSERT INTO public.nxg_event_test_orders(event_id,request_id,cart,total_amount)
 VALUES(p_event_id,p_request_id,v_cart,v_total)
 ON CONFLICT(event_id,request_id) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  SELECT * INTO v_existing FROM public.nxg_event_test_orders WHERE event_id=p_event_id AND request_id=p_request_id;
  IF NOT FOUND OR v_existing.cart<>v_cart OR v_existing.total_amount<>v_total THEN RAISE EXCEPTION '주문번호 확인 필요'; END IF;
  RETURN jsonb_build_object('orderId',v_existing.id,'total',v_existing.total_amount,'status','test_pending');
 END IF;
 INSERT INTO public.nxg_event_test_allocations(order_id,merchant_id,merchant_name,amount,items)
 SELECT v_id,(x->>'merchantId')::bigint,x->>'merchantName',(x->>'amount')::bigint,x->'items'
 FROM jsonb_array_elements(v_allocations) AS t(x);
 RETURN jsonb_build_object('orderId',v_id,'total',v_total,'status','test_pending');
END;
$$;

CREATE FUNCTION public.nxg_event_pg_candidate_save(p_event_id uuid,p_pool_mid_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM id FROM public.nxg_event_groups WHERE id=p_event_id AND status IN ('draft','test') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '테스트 행사장 확인 필요'; END IF;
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
CREATE FUNCTION public.nxg_event_pg_candidate_remove(p_event_id uuid,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
 DELETE FROM public.nxg_event_pg_candidates WHERE event_id=p_event_id AND id=p_id;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.nxg_event_create_test_order(uuid,uuid,jsonb,bigint),public.nxg_event_pg_candidate_save(uuid,uuid),public.nxg_event_pg_candidate_remove(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_create_test_order(uuid,uuid,jsonb,bigint),public.nxg_event_pg_candidate_save(uuid,uuid),public.nxg_event_pg_candidate_remove(uuid,uuid) TO service_role;
COMMIT;
SELECT 'NXG EVENT TEST ORDER READY' AS result;
