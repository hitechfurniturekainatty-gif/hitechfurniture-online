-- 25 Dec 2026, Harshid's rule: after a quotation is confirmed, any item that is not shop stock
-- must go to a creditor; Hitech makes nothing itself. The item is billed and delivered only
-- after the creditor brings it to the shop.

-- 1. An item with no catalog product cannot be shop stock, so it is always a creditor item.
--    (Output Books sends "CUSTOM - ..." lines with no product and used to save them as shop stock.)
create or replace function public.quotation_item_no_product_is_custom()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.product_id is null and coalesce(new.fulfillment_route, 'ready_stock') = 'ready_stock' then
    new.fulfillment_route := 'custom';
    new.ready_stock_qty := 0;
  end if;
  return new;
end $$;
drop trigger if exists trg_aa_quotation_item_no_product_is_custom on public.quotation_items;
-- "aa" so it runs before trg_sync_ready_stock_qty_with_route (triggers run in name order).
create trigger trg_aa_quotation_item_no_product_is_custom
  before insert or update of product_id, fulfillment_route on public.quotation_items
  for each row execute function public.quotation_item_no_product_is_custom();

-- 2. Keep the order's stage true: while any item still has to come from a creditor the order sits
--    in Making (stage 4); once every item is in, it moves on to Ready / Billing (stage 5).
create or replace function public.refresh_order_stage(p_quotation_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare q public.quotations%rowtype; waiting boolean;
begin
  select * into q from public.quotations where id = p_quotation_id;
  if not found or q.deleted_at is not null or q.status in ('rejected','delivered','completed')
     or coalesce(q.document_type,'quotation') = 'po'
     or not (q.status = 'finalized' or q.commercial_status in ('confirmed','payment_pending')) then
    return;
  end if;
  select exists (select 1 from public.warehouse_order_items w
                  where w.quotation_id = p_quotation_id and w.delivered_at is null and not coalesce(w.warehouse_ready, false))
    into waiting;
  if waiting and coalesce(q.pipeline_stage,1) in (3,5) and q.billed_at is null then
    update public.quotations set pipeline_stage = 4, updated_at = now() where id = p_quotation_id;
    insert into public.pipeline_notifications(quotation_id, stage, target_role, title, body)
    values (p_quotation_id, 4, 'staff'::public.app_role, 'Creditor-ക്ക് കൊടുക്കാനുള്ള items ഉണ്ട്', coalesce(q.party_name,'') || ' — ' || coalesce(q.party_place,''));
  elsif not waiting and coalesce(q.pipeline_stage,1) in (3,4) then
    perform public.set_quotation_stage(p_quotation_id, 5::smallint, 'warehouse'::public.app_role,
      'എല്ലാ items-ഉം എത്തി · ബിൽ ചെയ്യാം', coalesce(q.party_name,'') || ' — ' || coalesce(q.party_place,''));
  end if;
end $$;
revoke all on function public.refresh_order_stage(uuid) from public, anon, authenticated;

create or replace function public.supplier_orders_refresh_stage()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.refresh_order_stage(coalesce(new.quotation_id, old.quotation_id));
  return null;
end $$;
drop trigger if exists trg_supplier_orders_refresh_stage on public.supplier_orders;
create trigger trg_supplier_orders_refresh_stage
  after insert or update of status, received_on, qty or delete on public.supplier_orders
  for each row execute function public.supplier_orders_refresh_stage();

create or replace function public.quotation_items_refresh_stage()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.refresh_order_stage(coalesce(new.quotation_id, old.quotation_id));
  return null;
end $$;
drop trigger if exists trg_quotation_items_refresh_stage on public.quotation_items;
create trigger trg_quotation_items_refresh_stage
  after update of fulfillment_route, product_id, ready_stock_qty on public.quotation_items
  for each row execute function public.quotation_items_refresh_stage();

-- 3. Billing before the items arrive is its own arrow on the Pipeline map, off by default.
insert into public.pipeline_routes(key, enabled, locked) values ('bill_before_arrival', false, false)
on conflict (key) do nothing;

do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.mark_quotation_billed(uuid,text,boolean)'::regprocedure);
  n := replace(d, '  IF p_undo THEN',
$g$  IF NOT p_undo AND NOT public.pipeline_route_on('bill_before_arrival') AND EXISTS (
       SELECT 1 FROM public.warehouse_order_items w
        WHERE w.quotation_id = p_quotation_id AND w.delivered_at IS NULL AND NOT coalesce(w.warehouse_ready, false)) THEN
    RAISE EXCEPTION 'ഇനിയും എത്താനുള്ള items ഉണ്ട്. Creditor കൊണ്ടുവന്ന് Arrived ആക്കിയ ശേഷം ബിൽ ചെയ്യാം.';
  END IF;
  IF p_undo THEN$g$);
  if n = d then raise exception 'anchor not found: mark_quotation_billed'; end if;
  execute n;

  -- 4. Delivery: an item that has not arrived can never be delivered.
  d := pg_get_functiondef('public.mark_quotation_delivered(uuid,uuid[],date,uuid,text,numeric,text,text,date)'::regprocedure);
  n := replace(d, $a$  IF q.billed_at IS NULL AND NOT public.pipeline_route_on('order_deliver_unbilled') THEN$a$,
$g$  IF EXISTS (SELECT 1 FROM public.warehouse_order_items w
              WHERE w.quotation_id = p_quotation_id AND w.delivered_at IS NULL
                AND (p_item_ids IS NULL OR w.id = ANY (p_item_ids))
                AND NOT coalesce(w.warehouse_ready, false)) THEN
    RAISE EXCEPTION 'ചില items ഇനിയും എത്തിയിട്ടില്ല. Creditor കൊണ്ടുവന്ന് Arrived ആക്കിയ items മാത്രം deliver ചെയ്യാം.';
  END IF;
  IF q.billed_at IS NULL AND NOT public.pipeline_route_on('order_deliver_unbilled') THEN$g$);
  if n = d then raise exception 'anchor not found: mark_quotation_delivered'; end if;
  execute n;
end $mig$;

-- 5. Fix the open quotations whose no-product (CUSTOM) lines were saved as shop stock.
--    Delivered and rejected quotations are left as they are.
update public.quotation_items i set fulfillment_route = 'custom'
  from public.quotations q
 where q.id = i.quotation_id and q.deleted_at is null
   and coalesce(q.status,'') not in ('delivered','completed','rejected')
   and i.delivered_at is null and i.product_id is null and coalesce(i.fulfillment_route,'ready_stock') = 'ready_stock';
