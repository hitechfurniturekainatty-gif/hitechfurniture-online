create table if not exists public.scheme_mrp_prices (
  id uuid primary key default gen_random_uuid(),
  vendor text not null default 'repose',
  product text not null,
  size text not null,
  effective_from date not null,
  price numeric not null check (price >= 0),
  basis text not null check (basis in ('base_72x30','fixed')),
  source text,
  created_at timestamptz not null default now(),
  unique (vendor, product, size, effective_from)
);
alter table public.scheme_mrp_prices enable row level security;
create policy smp_select on public.scheme_mrp_prices for select to authenticated using (has_role((select auth.uid()),'admin'::app_role) or has_role((select auth.uid()),'staff'::app_role));
create policy smp_insert on public.scheme_mrp_prices for insert to authenticated with check (has_role((select auth.uid()),'admin'::app_role) or has_role((select auth.uid()),'staff'::app_role));
create policy smp_update on public.scheme_mrp_prices for update to authenticated using (has_role((select auth.uid()),'admin'::app_role) or has_role((select auth.uid()),'staff'::app_role)) with check (has_role((select auth.uid()),'admin'::app_role) or has_role((select auth.uid()),'staff'::app_role));
create policy smp_delete on public.scheme_mrp_prices for delete to authenticated using (has_role((select auth.uid()),'admin'::app_role));
comment on table public.scheme_mrp_prices is 'Year-wise Repose MRP price lists. basis base_72x30: price of 72x30 (15 sq ft); MRP of other sizes = price/15*sqft. basis fixed: exact price for the size (or standard).';
