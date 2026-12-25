-- New arrows drawn on the Pipeline map that the app can't do yet: saved with their purpose so Claude can build them.
create table if not exists public.pipeline_route_requests (
  id uuid primary key default gen_random_uuid(),
  from_node text not null,
  to_node text not null,
  purpose text not null check (length(trim(purpose)) > 0),
  status text not null default 'new' check (status in ('new','built','dropped')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.pipeline_route_requests enable row level security;
drop policy if exists prr_select on public.pipeline_route_requests;
create policy prr_select on public.pipeline_route_requests for select to authenticated
  using (public.has_role(auth.uid(),'admin'::public.app_role) or public.has_role(auth.uid(),'staff'::public.app_role));
drop policy if exists prr_insert on public.pipeline_route_requests;
create policy prr_insert on public.pipeline_route_requests for insert to authenticated
  with check (public.has_role(auth.uid(),'admin'::public.app_role) and created_by = auth.uid());
drop policy if exists prr_update on public.pipeline_route_requests;
create policy prr_update on public.pipeline_route_requests for update to authenticated
  using (public.has_role(auth.uid(),'admin'::public.app_role)) with check (public.has_role(auth.uid(),'admin'::public.app_role));
grant select, insert, update on public.pipeline_route_requests to authenticated;
