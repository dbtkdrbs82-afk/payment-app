-- 01 실행 확인 후, 별도 개발/테스트 DB에서 실행.
-- 40, 42, 43은 대표님 확인 테스트 가맹점. 하나라도 없거나 운영 상태가 아니면 전체 취소.
begin;
set local lock_timeout = '3s';
do $$
begin
 if (select count(*) from public.merchants where id in (40,42,43) and status='운영') <> 3 then
   raise exception '지정한 테스트 가맹점 3곳을 확인해 주세요.';
 end if;
end $$;
insert into public.nxg_event_groups(id,name,status)
values ('3d77b815-6539-4d28-993e-b97af1c5c401','NXG 행사장 테스트','test');
insert into public.nxg_event_group_members(event_id,merchant_id,sort_order)
values ('3d77b815-6539-4d28-993e-b97af1c5c401',40,1),
       ('3d77b815-6539-4d28-993e-b97af1c5c401',42,2),
       ('3d77b815-6539-4d28-993e-b97af1c5c401',43,3);
commit;
select g.name, m.merchant_name, count(p.id) filter (where p.status='판매중') as selling_products
from public.nxg_event_groups g join public.nxg_event_group_members em on em.event_id=g.id
join public.merchants m on m.id=em.merchant_id
left join public.products p on p.merchant_id=m.id
where g.id='3d77b815-6539-4d28-993e-b97af1c5c401'
group by g.name,m.merchant_name,em.sort_order order by em.sort_order;
