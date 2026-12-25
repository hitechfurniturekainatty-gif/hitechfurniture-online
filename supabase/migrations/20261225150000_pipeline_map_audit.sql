-- Pipeline map self-check (25 Dec 2026): lists route switches that database functions use
-- but the map does not know, and map switches that no function uses any more. The map page
-- shows a warning when either list is not empty, so the map never silently drifts from the app.
create or replace function public.pipeline_map_audit()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare used text[];
begin
  if auth.uid() is null or not (public.has_role(auth.uid(),'admin'::public.app_role) or public.has_role(auth.uid(),'staff'::public.app_role)) then
    raise exception 'Only office staff can read the pipeline map check';
  end if;
  select coalesce(array_agg(distinct m[1]), '{}') into used
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         lateral regexp_matches(pg_get_functiondef(p.oid), 'pipeline_route_on\(''([a-z_]+)''\)', 'g') m
   where n.nspname in ('public','private') and p.prokind = 'f' and p.proname not in ('pipeline_route_on','pipeline_map_audit','set_pipeline_route');
  return jsonb_build_object(
    'unknown_keys', (select coalesce(jsonb_agg(k), '[]'::jsonb) from unnest(used) k where not exists (select 1 from pipeline_routes r where r.key = k)),
    'unused_switches', (select coalesce(jsonb_agg(r.key), '[]'::jsonb) from pipeline_routes r where not r.locked and not (r.key = any(used))),
    'checked_at', now());
end $$;
revoke all on function public.pipeline_map_audit() from public, anon;
grant execute on function public.pipeline_map_audit() to authenticated;
