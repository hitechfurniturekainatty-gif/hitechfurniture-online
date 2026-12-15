-- Balance follow-up for the sales team, salesman-wise (owner's request 2026-12-15).
-- Each salesman on the team sees and works only the balances of his own customers.
-- Admins keep full access; the admin-only policies stay as they were. Nobody on the team can delete.
-- Office staff who are not on the team get nothing new.

create table if not exists public.backup_receivables_policies_20261215 as
  select now() as backed_up_at, schemaname, tablename, policyname, cmd, roles::text as roles, qual, with_check
  from pg_policies where tablename in ('receivables','receivable_followups','receivable_payments');
alter table public.backup_receivables_policies_20261215 enable row level security;

create table if not exists public.receivables_team (
  user_id uuid primary key references auth.users(id) on delete cascade,
  salesman_name text not null,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now()
);
alter table public.receivables_team enable row level security;
drop policy if exists receivables_team_admin_all on public.receivables_team;
create policy receivables_team_admin_all on public.receivables_team for all to authenticated
  using (public.has_role((select auth.uid()),'admin'::app_role))
  with check (public.has_role((select auth.uid()),'admin'::app_role));
drop policy if exists receivables_team_read_own on public.receivables_team;
create policy receivables_team_read_own on public.receivables_team for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.receivables add column if not exists salesman_user_id uuid references auth.users(id) on delete set null;
create index if not exists receivables_salesman_user_id_idx on public.receivables(salesman_user_id);

create or replace function public.is_receivables_salesman(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.receivables_team t where t.user_id=_uid)
$$;
revoke all on function public.is_receivables_salesman(uuid) from public, anon;
grant execute on function public.is_receivables_salesman(uuid) to authenticated;

-- Fills the salesman on a balance: from the quotation (who made it, or its salesperson name),
-- then from the salesman name on the row, then the salesman who is adding it.
create or replace function public.receivables_fill_salesman()
returns trigger language plpgsql security definer set search_path = public as $$
declare _created uuid; _sp text; _uid uuid;
begin
  if new.salesman_user_id is null then
    if new.quotation_id is not null then
      select created_by, salesperson_name into _created, _sp from public.quotations where id=new.quotation_id;
      select t.user_id into _uid from public.receivables_team t where t.user_id=_created;
      if _uid is null and _sp is not null then
        select t.user_id into _uid from public.receivables_team t
         where lower(replace(t.salesman_name,' ',''))=lower(replace(_sp,' ','')) limit 1;
      end if;
    end if;
    if _uid is null and nullif(trim(new.salesman),'') is not null then
      select t.user_id into _uid from public.receivables_team t
       where lower(replace(t.salesman_name,' ',''))=lower(replace(new.salesman,' ','')) limit 1;
    end if;
    if _uid is null and public.is_receivables_salesman(auth.uid()) and not public.has_role(auth.uid(),'admin'::app_role) then
      _uid := auth.uid();
    end if;
    new.salesman_user_id := _uid;
  end if;
  if new.salesman_user_id is not null and (tg_op='INSERT' or new.salesman_user_id is distinct from old.salesman_user_id) then
    select t.salesman_name into new.salesman from public.receivables_team t where t.user_id=new.salesman_user_id;
  end if;
  return new;
end $$;
drop trigger if exists receivables_fill_salesman on public.receivables;
create trigger receivables_fill_salesman before insert or update of salesman_user_id, salesman, quotation_id on public.receivables
  for each row execute function public.receivables_fill_salesman();

drop policy if exists receivables_salesman_select on public.receivables;
create policy receivables_salesman_select on public.receivables for select to authenticated
  using (public.is_receivables_salesman((select auth.uid())) and salesman_user_id = (select auth.uid()));
drop policy if exists receivables_salesman_insert on public.receivables;
create policy receivables_salesman_insert on public.receivables for insert to authenticated
  with check (public.is_receivables_salesman((select auth.uid())) and salesman_user_id = (select auth.uid()));
drop policy if exists receivables_salesman_update on public.receivables;
create policy receivables_salesman_update on public.receivables for update to authenticated
  using (public.is_receivables_salesman((select auth.uid())) and salesman_user_id = (select auth.uid()))
  with check (public.is_receivables_salesman((select auth.uid())) and salesman_user_id = (select auth.uid()));

drop policy if exists receivable_followups_salesman_select on public.receivable_followups;
create policy receivable_followups_salesman_select on public.receivable_followups for select to authenticated
  using (exists (select 1 from public.receivables r where r.id=receivable_id and r.salesman_user_id=(select auth.uid()))
         and public.is_receivables_salesman((select auth.uid())));
drop policy if exists receivable_followups_salesman_insert on public.receivable_followups;
create policy receivable_followups_salesman_insert on public.receivable_followups for insert to authenticated
  with check (exists (select 1 from public.receivables r where r.id=receivable_id and r.salesman_user_id=(select auth.uid()))
              and public.is_receivables_salesman((select auth.uid())));
drop policy if exists receivable_followups_salesman_update on public.receivable_followups;
create policy receivable_followups_salesman_update on public.receivable_followups for update to authenticated
  using (exists (select 1 from public.receivables r where r.id=receivable_id and r.salesman_user_id=(select auth.uid()))
         and public.is_receivables_salesman((select auth.uid())))
  with check (exists (select 1 from public.receivables r where r.id=receivable_id and r.salesman_user_id=(select auth.uid()))
              and public.is_receivables_salesman((select auth.uid())));

-- First team: the two salesmen with their own logins. Admins (Abdul Raheem included) already see everything.
insert into public.receivables_team(user_id, salesman_name)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'display_name')
from auth.users u
where coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'display_name') in ('Ayoob AM','Thahir KK')
  and public.has_role(u.id,'staff'::app_role)
on conflict (user_id) do nothing;
