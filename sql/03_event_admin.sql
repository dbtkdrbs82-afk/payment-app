-- 행사장 등록/수정 전용 RPC. 기존 테이블, 승인/취소/정산/신고 함수 변경 없음.
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE FUNCTION public.nxg_event_admin_save(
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
    IF p_status IS NULL OR p_status NOT IN ('draft','test','closed') THEN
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
    IF p_event_id IS NULL THEN
        INSERT INTO public.nxg_event_groups(name,status)
        VALUES(btrim(p_name),p_status) RETURNING id INTO v_event_id;
    ELSE
        SELECT id INTO v_event_id FROM public.nxg_event_groups
          WHERE id=p_event_id AND status IN ('draft','test','closed') FOR UPDATE;
        IF v_event_id IS NULL THEN
            RAISE EXCEPTION '수정 가능한 테스트 행사장이 없습니다.';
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
REVOKE ALL ON FUNCTION public.nxg_event_admin_save(uuid,text,text,bigint[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.nxg_event_admin_save(uuid,text,text,bigint[]) TO service_role;
COMMIT;
SELECT 'NXG EVENT ADMIN READY' AS result;
