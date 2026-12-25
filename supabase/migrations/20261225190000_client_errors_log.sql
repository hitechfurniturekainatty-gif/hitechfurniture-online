-- 25 Dec 2026: errors caught by the app's error screen are saved here (admin reads them).
create table if not exists public.client_errors (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  path text,
  message text,
  stack text,
  user_agent text
);
alter table public.client_errors enable row level security;
drop policy if exists "signed-in users log their own errors" on public.client_errors;
create policy "signed-in users log their own errors" on public.client_errors for insert to authenticated with check (user_id is null or user_id = auth.uid());
drop policy if exists "admin reads errors" on public.client_errors;
create policy "admin reads errors" on public.client_errors for select to authenticated using (public.has_role(auth.uid(),'admin'::public.app_role));
grant insert on public.client_errors to authenticated;
grant select on public.client_errors to authenticated;
