-- Pipeline map (25 Dec 2026): every arrow on the admin "Pipeline map" page is a row here.
-- Turning an arrow off (admin only) switches that route off in the app and in the database
-- functions below. Nothing is deleted: a removed arrow is only enabled = false, and every
-- change is logged in pipeline_route_events.

create table if not exists public.pipeline_routes (
  key text primary key,
  enabled boolean not null default true,
  locked boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.pipeline_routes enable row level security;
drop policy if exists "staff read pipeline routes" on public.pipeline_routes;
create policy "staff read pipeline routes" on public.pipeline_routes for select to authenticated using (true);

create table if not exists public.pipeline_route_events (
  id uuid primary key default gen_random_uuid(),
  route_key text not null,
  enabled boolean not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table public.pipeline_route_events enable row level security;
drop policy if exists "staff read pipeline route events" on public.pipeline_route_events;
create policy "staff read pipeline route events" on public.pipeline_route_events for select to authenticated
  using (public.has_role(auth.uid(),'admin'::public.app_role) or public.has_role(auth.uid(),'staff'::public.app_role));

insert into public.pipeline_routes(key, enabled, locked) values
  ('sources_lead',            true,  true),
  ('lead_check',              true,  true),
  ('check_quote',             true,  true),
  ('lead_direct_quote',       false, false),
  ('lead_lost',               true,  true),
  ('quote_measurement',       true,  false),
  ('measurement_quote',       true,  true),
  ('quote_reject',            true,  false),
  ('quote_order_advance',     true,  false),
  ('quote_order_no_advance',  true,  false),
  ('order_shop_stock',        true,  true),
  ('order_creditor',          true,  false),
  ('shop_billing',            true,  true),
  ('creditor_billing',        true,  true),
  ('order_jump',              true,  false),
  ('billing_delivery',        true,  true),
  ('order_deliver_unbilled',  true,  false),
  ('delivery_done',           true,  true),
  ('done_balance',            true,  true),
  ('done_review',             true,  false)
on conflict (key) do nothing;

create or replace function public.pipeline_route_on(p_key text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select enabled from public.pipeline_routes where key = p_key), true);
$$;

create or replace function public.set_pipeline_route(p_key text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.pipeline_routes%rowtype;
begin
  if auth.uid() is null or not public.has_role(auth.uid(),'admin'::public.app_role) then
    raise exception 'Only admin can change the pipeline map';
  end if;
  select * into r from public.pipeline_routes where key = p_key for update;
  if not found then return jsonb_build_object('ok',false,'error','unknown_route'); end if;
  if r.locked and not p_enabled then
    return jsonb_build_object('ok',false,'error','locked');
  end if;
  if not p_enabled and p_key in ('quote_order_advance','quote_order_no_advance')
     and not public.pipeline_route_on(case when p_key='quote_order_advance' then 'quote_order_no_advance' else 'quote_order_advance' end) then
    return jsonb_build_object('ok',false,'error','need_one_order_route');
  end if;
  if r.enabled = p_enabled then return jsonb_build_object('ok',true,'unchanged',true); end if;
  update public.pipeline_routes set enabled = p_enabled, updated_by = auth.uid(), updated_at = now() where key = p_key;
  insert into public.pipeline_route_events(route_key, enabled, changed_by) values (p_key, p_enabled, auth.uid());
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.set_pipeline_route(text, boolean) from public, anon;
grant execute on function public.set_pipeline_route(text, boolean) to authenticated;

-- Guards inside the existing functions. Each insert keeps the rest of the function as it was.
do $mig$
declare d text; n text;
begin
  -- Lead -> Quotation: without the direct arrow, the lead must pass the check round first
  -- (a logged call where the customer showed interest or asked for a quotation).
  d := pg_get_functiondef('public.convert_sales_lead_to_quotation(uuid)'::regprocedure);
  n := replace(d, '  SELECT display_name INTO salesman FROM public.profiles WHERE user_id=l.assigned_to;',
$g$  IF NOT public.pipeline_route_on('lead_direct_quote') AND NOT EXISTS (
       SELECT 1 FROM public.sales_lead_followups f WHERE f.lead_id = p_lead_id
        AND f.outcome IN ('interested','showroom_visit','quotation_requested')) THEN
    RETURN jsonb_build_object('ok',false,'error','check_round_needed');
  END IF;
  SELECT display_name INTO salesman FROM public.profiles WHERE user_id=l.assigned_to;$g$);
  if n = d then raise exception 'anchor not found: convert_sales_lead_to_quotation'; end if;
  execute n;

  -- Quotation -> Order: with or without advance, each its own arrow.
  d := pg_get_functiondef('public.confirm_quotation_to_order(uuid)'::regprocedure);
  n := replace(d, '  SELECT count(*) INTO _orderable_count',
$g$  IF COALESCE(_q.advance_amount,0) > 0 AND NOT public.pipeline_route_on('quote_order_advance') THEN
    RETURN jsonb_build_object('ok',false,'error','route_off_advance');
  END IF;
  IF COALESCE(_q.advance_amount,0) <= 0 AND NOT public.pipeline_route_on('quote_order_no_advance') THEN
    RETURN jsonb_build_object('ok',false,'error','advance_required');
  END IF;

  SELECT count(*) INTO _orderable_count$g$);
  if n = d then raise exception 'anchor not found: confirm_quotation_to_order'; end if;
  execute n;

  -- Order -> jump ahead (Move order to Production / Warehouse / Logistics).
  d := pg_get_functiondef('public.override_advance_quotation(uuid,smallint)'::regprocedure);
  n := replace(d, '  IF _target_stage NOT IN (4, 5, 6) THEN',
$g$  IF NOT public.pipeline_route_on('order_jump') THEN
    RAISE EXCEPTION 'ഈ വഴി Pipeline map-ൽ off ആണ് (Move order to)';
  END IF;
  IF _target_stage NOT IN (4, 5, 6) THEN$g$);
  if n = d then raise exception 'anchor not found: override_advance_quotation'; end if;
  execute n;

  -- Order -> Creditor.
  d := pg_get_functiondef('public.assign_custom_items_to_creditor(uuid,uuid[],text,text,date,text)'::regprocedure);
  n := regexp_replace(d, '\nBEGIN\n', E'\nBEGIN\n  IF NOT public.pipeline_route_on(''order_creditor'') THEN\n    RAISE EXCEPTION ''ഈ വഴി Pipeline map-ൽ off ആണ് (Creditor-ക്ക് പണി കൊടുക്കൽ)'';\n  END IF;\n');
  if n = d then raise exception 'anchor not found: assign_custom_items_to_creditor'; end if;
  execute n;

  -- Delivery before billing.
  d := pg_get_functiondef('public.mark_quotation_delivered(uuid,uuid[],date,uuid,text,numeric,text,text,date)'::regprocedure);
  n := replace(d, $a$  IF NOT (coalesce(q.status, '') IN ('finalized', 'delivered', 'completed')$a$,
$g$  IF q.billed_at IS NULL AND NOT public.pipeline_route_on('order_deliver_unbilled') THEN
    RAISE EXCEPTION 'ആദ്യം ബിൽ ചെയ്യണം: Billing-ൽ Billed അമർത്തിയ ശേഷം delivery ചെയ്യാം';
  END IF;
  IF NOT (coalesce(q.status, '') IN ('finalized', 'delivered', 'completed')$g$);
  if n = d then raise exception 'anchor not found: mark_quotation_delivered'; end if;
  execute n;

  -- Delivered -> review request reminder to staff.
  d := pg_get_functiondef('public.crm_review_requests()'::regprocedure);
  n := replace(d, '  insert into pipeline_notifications(target_role, title, body, source_type, source_id, quotation_id)',
$g$  if not public.pipeline_route_on('done_review') then return 0; end if;
  insert into pipeline_notifications(target_role, title, body, source_type, source_id, quotation_id)$g$);
  if n = d then raise exception 'anchor not found: crm_review_requests'; end if;
  execute n;
end $mig$;

-- Quotation -> Rejected.
CREATE OR REPLACE FUNCTION public.reject_quotation(_quotation_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role)
          OR public.has_role(auth.uid(), 'staff'::app_role)) THEN
    RAISE EXCEPTION 'Only admin or office staff can reject a quotation';
  END IF;
  IF NOT public.pipeline_route_on('quote_reject') THEN
    RAISE EXCEPTION 'ഈ വഴി Pipeline map-ൽ off ആണ് (Reject quotation)';
  END IF;
  UPDATE public.quotations SET status = 'rejected', updated_at = now() WHERE id = _quotation_id;
END;
$function$;

-- Quotation -> Measurement.
CREATE OR REPLACE FUNCTION public.assign_item_measurement(q_id uuid, staff_id uuid, selected_ids uuid[], route_id uuid, visit_on date)
 RETURNS uuid LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.pipeline_route_on('quote_measurement') THEN
    RAISE EXCEPTION 'ഈ വഴി Pipeline map-ൽ off ആണ് (Measurement)';
  END IF;
  RETURN private.assign_item_measurement(q_id,staff_id,selected_ids,route_id,visit_on);
END;
$function$;

grant select on public.pipeline_routes to authenticated;
grant select on public.pipeline_route_events to authenticated;
grant execute on function public.pipeline_route_on(text) to authenticated;
