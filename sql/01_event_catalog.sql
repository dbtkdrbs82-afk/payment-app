-- NXG PICK 행사장 1단계: 신규 테이블만 생성. 기존 결제/정산/신고 파일 미변경.
-- 먼저 개발/테스트 DB에서 실행. 실제 결제 활성화와 무관합니다.
begin;
set local lock_timeout = '3s';
create table public.nxg_event_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  status text not null default 'draft' check (status in ('draft','test','active','closed')),
  created_at timestamptz not null default now()
);
create table public.nxg_event_group_members (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.nxg_event_groups(id) on delete cascade,
  merchant_id bigint not null references public.merchants(id) on delete cascade,
  sort_order integer not null default 0,
  unique(event_id,merchant_id)
);
create index nxg_event_member_merchant_idx on public.nxg_event_group_members(merchant_id);
alter table public.nxg_event_groups enable row level security;
alter table public.nxg_event_group_members enable row level security;
revoke all on public.nxg_event_groups,public.nxg_event_group_members from public,anon,authenticated;
grant select on public.nxg_event_groups,public.nxg_event_group_members to service_role;
commit;
