
-- Additional receipts on this website only; reuse the quotation receivable and payment history.
-- No backfill, no change to the original advance, no external accounting writes.
alter table public.receivable_payments add column if not exists payer_name text;

create or replace function public.record_quotation_payment(
  p_quotation_id uuid, p_amount numeric, p_method text, p_received_on date,
  p_reference text, p_payer text, p_request_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $pay$
declare
  q public.quotations%rowtype;
  r public.receivables%rowtype;
  prior public.receivable_payments%rowtype;
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Kolkata')::date;
  amount_due numeric;
  new_id uuid;
begin
  if uid is null or not (public.has_role(uid,'admin') or public.has_role(uid,'staff')) then
    raise exception 'Office staff only' using errcode = '42501';
  end if;
  if p_request_key is null or p_received_on is null or p_received_on > today
    or p_amount is null or p_amount <= 0 or p_amount > 100000000 or scale(p_amount) > 2
    or p_method is null or p_method not in ('cash','upi','bank')
    or length(coalesce(p_reference,'')) > 100 or length(coalesce(p_payer,'')) > 150 then
    return jsonb_build_object('ok',false,'error','Check the amount, payment method and received date.');
  end if;

  -- Quote lock serializes two new receipts or a concurrent quote change.
  select * into q from public.quotations where id=p_quotation_id and deleted_at is null for update;
  if not found or coalesce(q.document_type,'quotation')='po'
    or coalesce(q.status,'') not in ('finalized','delivered','completed')
    or coalesce(q.commercial_status,'') in ('lost','cancelled') then
    return jsonb_build_object('ok',false,'error','Confirm this customer quotation before recording a payment.');
  end if;
  select * into prior from public.receivable_payments where client_request_key=p_request_key;
  if found then
    if prior.quotation_id is distinct from q.id or prior.amount is distinct from p_amount
      or prior.payment_method is distinct from p_method
      or (prior.received_at at time zone 'Asia/Kolkata')::date is distinct from p_received_on
      or prior.reference_no is distinct from nullif(btrim(p_reference),'')
      or prior.payer_name is distinct from coalesce(nullif(btrim(p_payer),''),q.party_name) then
      return jsonb_build_object('ok',false,'error','This receipt attempt is already used. Refresh the quotation.');
    end if;
    select pending_amount into amount_due from public.receivables where quotation_id=q.id and source='quotation';
    return jsonb_build_object('ok',true,'already_recorded',true,'balance',amount_due);
  end if;
  select * into r from public.receivables where quotation_id=q.id and source='quotation' for update;
  amount_due := greatest(coalesce(r.pending_amount,coalesce(q.total,0)-coalesce(q.advance_amount,0)),0);
  if p_amount > amount_due or q.commercial_status='closed' then
    return jsonb_build_object('ok',false,'error','Amount is above the current balance. Refresh the quotation.','balance',amount_due);
  end if;
  if r.id is null then
    insert into public.receivables(quotation_id,source,bill_no,customer_name,place,phone,pending_amount,original_amount,notes)
    values(q.id,'quotation',q.quotation_id,q.party_name,coalesce(q.delivery_place,q.party_place),q.party_phone,
      amount_due,amount_due,'Linked from website quotation payment')
    returning * into r;
  end if;
  insert into public.receivable_payments(receivable_id,quotation_id,amount,payment_method,reference_no,
    payer_name,received_at,received_by,client_request_key)
  values(r.id,q.id,p_amount,p_method,nullif(btrim(p_reference),''),coalesce(nullif(btrim(p_payer),''),q.party_name),
    case when p_received_on=today then now() else (p_received_on + time '12:00') at time zone 'Asia/Kolkata' end,
    uid,p_request_key)
  returning id into new_id;
  select pending_amount into amount_due from public.receivables where id=r.id;
  return jsonb_build_object('ok',true,'payment_id',new_id,'balance',amount_due);
end
$pay$;
revoke all on function public.record_quotation_payment(uuid,numeric,text,date,text,text,uuid) from public,anon;
grant execute on function public.record_quotation_payment(uuid,numeric,text,date,text,text,uuid) to authenticated;

-- Show collection balance, not receipt details, to existing fulfilment roles.
create or replace function public.quotation_collection_balances(p_ids uuid[])
returns table(quotation_id uuid, pending_amount numeric)
language sql stable security definer set search_path = '' as $balance$
  select q.id,greatest(coalesce(r.pending_amount,coalesce(q.total,0)-coalesce(q.advance_amount,0)),0)
    from public.quotations q
    left join public.receivables r on r.quotation_id=q.id and r.source='quotation'
    cross join (select auth.uid() as uid) u
   where q.id=any(p_ids) and q.deleted_at is null and u.uid is not null
     and (public.has_role(u.uid,'admin') or public.has_role(u.uid,'staff')
       or (public.has_role(u.uid,'warehouse') and q.status in ('finalized','delivered','completed'))
       or (public.has_role(u.uid,'delivery') and (
         (q.pipeline_stage=6 and (q.dispatch_driver_id is null or q.dispatch_driver_id=u.uid))
         or exists (select 1 from public.trip_quotations tq join public.trips t on t.id=tq.trip_id
           where tq.quotation_id=q.id and t.assigned_driver_id=u.uid and t.deleted_at is null))));
$balance$;
revoke all on function public.quotation_collection_balances(uuid[]) from public,anon;
grant execute on function public.quotation_collection_balances(uuid[]) to authenticated;

create or replace function public.quotation_payment_history(p_quotation_id uuid)
returns table(id uuid,amount numeric,payment_method text,reference_no text,payer_name text,received_at timestamptz)
language sql stable security definer set search_path = '' as $history$
  select p.id,p.amount,p.payment_method,p.reference_no,p.payer_name,p.received_at
    from public.receivable_payments p
    join public.receivables r on r.id=p.receivable_id and r.source='quotation'
    join public.quotations q on q.id=r.quotation_id
   where q.id=p_quotation_id and q.deleted_at is null and auth.uid() is not null
     and (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'staff'))
   order by p.received_at desc, p.id desc
   limit 100;
$history$;
revoke all on function public.quotation_payment_history(uuid) from public,anon;
grant execute on function public.quotation_payment_history(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.apply_receivable_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _current numeric;
  _remaining numeric;
  _qid uuid;
  _q_status text;
  _q_commercial text;
begin
  if new.amount is null or new.amount <= 0 then
    raise exception 'Payment amount must be greater than zero';
  end if;

  select coalesce(pending_amount,0), quotation_id
    into _current, _qid
  from public.receivables
  where id=new.receivable_id
  for update;

  if not found then
    raise exception 'Receivable not found';
  end if;

  if new.amount > _current then
    raise exception 'Payment amount (%) exceeds pending balance (%)', new.amount, _current;
  end if;

  _remaining := greatest(_current-new.amount,0);

  update public.receivables
     set pending_amount=_remaining,
         closed_at=case when _remaining<=0 then coalesce(closed_at,now()) else null end
   where id=new.receivable_id;

  if _qid is not null then
    select status, commercial_status into _q_status, _q_commercial
      from public.quotations where id=_qid;

    if _remaining<=0 then
      if _q_status in ('delivered','completed') then
        update public.quotations
           set commercial_status='closed'
         where id=_qid and commercial_status <> 'lost';
      end if;
    elsif _q_status in ('delivered','completed') then
      update public.quotations
         set commercial_status='payment_pending'
       where id=_qid and commercial_status <> 'lost';
    end if;
  end if;

  return new;
end
$function$;
CREATE OR REPLACE FUNCTION public.sync_quotation_receivable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _order_balance numeric;
  _paid numeric;
  _remaining numeric;
  _delivered boolean;
begin
  _order_balance := greatest(coalesce(new.total,0) - coalesce(new.advance_amount,0), 0);
  _delivered := new.status in ('delivered','completed');

  select coalesce(sum(rp.amount),0)
    into _paid
  from public.receivable_payments rp
  join public.receivables r on r.id=rp.receivable_id
  where r.quotation_id=new.id and r.source='quotation';

  _remaining := greatest(_order_balance - _paid, 0);

  if (_delivered and _order_balance > 0) or (not _delivered and exists (select 1 from public.receivables r where r.quotation_id=new.id and r.source='quotation')) then
    insert into public.receivables(
      quotation_id, source, bill_no, customer_name, place, phone,
      pending_amount, original_amount, notes, closed_at, closed_by
    ) values (
      new.id, 'quotation', new.quotation_id, new.party_name,
      coalesce(new.delivery_place,new.party_place), new.party_phone,
      _remaining, _order_balance, 'Auto-linked from delivered quotation',
      case when _remaining<=0 then now() else null end, null
    )
    on conflict (quotation_id) where source='quotation'
    do update set
      bill_no=excluded.bill_no,
      customer_name=excluded.customer_name,
      place=excluded.place,
      phone=excluded.phone,
      pending_amount=_remaining,
      original_amount=greatest(coalesce(public.receivables.original_amount,0), _order_balance),
      closed_at=case when _remaining<=0 then coalesce(public.receivables.closed_at,now()) else null end,
      closed_by=case when _remaining<=0 then public.receivables.closed_by else null end;

    if not _delivered then return new; end if;
    if _remaining<=0 then
      if new.commercial_status not in ('closed','lost') then
        update public.quotations set commercial_status='closed' where id=new.id;
      end if;
    elsif new.commercial_status not in ('payment_pending','lost') then
      update public.quotations set commercial_status='payment_pending' where id=new.id;
    end if;
  elsif _delivered and _order_balance <= 0 then
    update public.receivables
       set pending_amount=0,
           closed_at=coalesce(closed_at,now())
     where quotation_id=new.id and source='quotation'
       and (pending_amount is distinct from 0 or closed_at is null);

    if new.commercial_status not in ('closed','lost') then
      update public.quotations set commercial_status='closed' where id=new.id;
    end if;
  end if;

  return new;
end;
$function$;


CREATE OR REPLACE FUNCTION public.verify_delivery_collection(p_id uuid, p_accept boolean, p_note text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE c public.delivery_collections%ROWTYPE; rid uuid; pid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin'::public.app_role) OR public.has_role(auth.uid(),'staff'::public.app_role)) THEN
    RAISE EXCEPTION 'Office staff only';
  END IF;
  SELECT * INTO c FROM public.delivery_collections WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','Entry not found'); END IF;
  IF c.status <> 'pending' THEN RETURN jsonb_build_object('ok',false,'error','Already '||c.status); END IF;

  IF NOT p_accept THEN
    UPDATE public.delivery_collections SET status='rejected', verified_by=auth.uid(), verified_at=now(), verify_note=NULLIF(btrim(p_note),'') WHERE id=p_id;
    RETURN jsonb_build_object('ok',true,'status','rejected');
  END IF;

  -- A pre-delivery office receipt must not unlock the driver's Verify step early.
  IF c.amount > 0 AND NOT EXISTS (SELECT 1 FROM public.quotations q WHERE q.id=c.quotation_id AND q.status IN ('delivered','completed')) THEN
    RETURN jsonb_build_object('ok',false,'error','Complete delivery before verifying collection');
  END IF;

  SELECT id INTO rid FROM public.receivables WHERE quotation_id = c.quotation_id AND source = 'quotation' ORDER BY created_at DESC LIMIT 1;

  IF c.amount > 0 THEN
    IF rid IS NULL THEN
      RETURN jsonb_build_object('ok',false,'error','No balance record yet: mark the delivered items in My Trips first');
    END IF;
    INSERT INTO public.receivable_payments(receivable_id, quotation_id, amount, payment_method, reference_no, note, received_at, received_by)
    VALUES (rid, c.quotation_id, c.amount, c.method, c.reference_no,
            concat_ws(' · ', 'Collected on delivery', NULLIF(btrim(c.note),''), NULLIF(btrim(p_note),'')), c.collected_at, c.collected_by)
    RETURNING id INTO pid;
  END IF;

  -- Promise date for the rest goes onto the receivable follow-up.
  IF rid IS NOT NULL AND c.promise_date IS NOT NULL THEN
    UPDATE public.receivables SET next_follow_up_at = (c.promise_date::timestamp + time '10:30') AT TIME ZONE 'Asia/Kolkata',
           notes = concat_ws(E'\n', notes, to_char(now() AT TIME ZONE 'Asia/Kolkata','DD Mon')||' delivery: '||coalesce(NULLIF(btrim(c.note),''),'balance promised')||' (promise '||to_char(c.promise_date,'DD Mon')||')')
     WHERE id = rid;
  END IF;

  UPDATE public.delivery_collections SET status='verified', verified_by=auth.uid(), verified_at=now(),
         verify_note=NULLIF(btrim(p_note),''), receivable_payment_id=pid WHERE id=p_id;
  RETURN jsonb_build_object('ok',true,'status','verified','payment_id',pid);
END $$;

-- Use physical creditor receipt, not the legacy Ready Stock label, for custom work.
create or replace view public.warehouse_order_items as
 SELECT i.id, i.quotation_id, i.description, i.quantity, i.fulfillment_route, i.item_image_url, i.catalog_image_url, i.measurement_image_url, i.item_notes, i.dispatched_at, i.delivered_at,
    q.quotation_id AS quotation_number, q.party_name, q.party_place, q.party_phone, q.party_address, q.delivery_place, q.delivery_route_id, q.expected_delivery_date, q.advance_amount, q.total,
    COALESCE((SELECT b.pending_amount FROM public.quotation_collection_balances(ARRAY[q.id]) b), GREATEST(COALESCE(q.total, 0::numeric) - COALESCE(q.advance_amount, 0::numeric), 0::numeric)) AS balance_to_collect,
    q.status AS quotation_status, q.pipeline_stage, q.dispatch_vehicle, q.dispatch_vehicle_number, q.dispatch_driver_name, q.dispatch_driver_phone, q.commercial_status,
    (q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5 AS order_confirmed,
    CASE
      WHEN NOT ((q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5) THEN false
      WHEN COALESCE((SELECT sum(so.qty) FROM public.supplier_orders so WHERE so.quotation_item_id = i.id AND so.status = 'received'), 0) >= coalesce(i.quantity, 1) - coalesce(i.cancelled_qty, 0) THEN true
      WHEN EXISTS (SELECT 1 FROM supplier_orders so WHERE so.quotation_item_id = i.id AND so.status IN ('ordered', 'received')) THEN false
      WHEN i.fulfillment_route = 'ready_stock' AND NOT coalesce((i.fulfillment_route = 'custom' OR i.stock_decision = 'custom' OR
        (i.product_id IS NULL AND btrim(coalesce(i.description, '')) ILIKE 'custom%')), false) THEN true
      WHEN (i.fulfillment_route = 'custom' OR i.stock_decision = 'custom' OR
        (i.product_id IS NULL AND btrim(coalesce(i.description, '')) ILIKE 'custom%')) THEN (EXISTS (SELECT 1 FROM job_work_orders j WHERE j.quotation_id = i.quotation_id AND j.deleted_at IS NULL AND (i.id = ANY (COALESCE(j.item_ids, ARRAY[]::uuid[]))) AND ((j.warehouse_status = ANY (ARRAY['in_warehouse','ready_to_pack','ready_for_dispatch','dispatched'])) OR (j.status = ANY (ARRAY['ready','delivered'])))))
      ELSE false
    END AS warehouse_ready,
    CASE
      WHEN NOT ((q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5) THEN 'Awaiting Order Confirmation'
      WHEN COALESCE((SELECT sum(so.qty) FROM public.supplier_orders so WHERE so.quotation_item_id = i.id AND so.status = 'received'), 0) >= coalesce(i.quantity, 1) - coalesce(i.cancelled_qty, 0) THEN 'Supplier · Received'
      WHEN EXISTS (SELECT 1 FROM supplier_orders so WHERE so.quotation_item_id = i.id AND so.status IN ('ordered', 'received')) THEN 'Supplier - Awaiting receipt'
      WHEN i.fulfillment_route = 'ready_stock' AND NOT coalesce((i.fulfillment_route = 'custom' OR i.stock_decision = 'custom' OR
        (i.product_id IS NULL AND btrim(coalesce(i.description, '')) ILIKE 'custom%')), false) THEN 'Ready Stock'
      WHEN (EXISTS (SELECT 1 FROM job_work_orders j WHERE j.quotation_id = i.quotation_id AND j.deleted_at IS NULL AND (i.id = ANY (COALESCE(j.item_ids, ARRAY[]::uuid[]))) AND ((j.warehouse_status = ANY (ARRAY['in_warehouse','ready_to_pack','ready_for_dispatch','dispatched'])) OR (j.status = ANY (ARRAY['ready','delivered']))))) THEN 'Custom · Production Complete'
      ELSE 'Custom · In Production'
    END AS readiness_label
   FROM quotation_items i JOIN quotations q ON q.id = i.quotation_id
  WHERE q.deleted_at IS NULL
    AND coalesce(q.document_type, 'quotation') <> 'po'
    AND coalesce(q.status, '') NOT IN ('rejected', 'cancelled')
    AND coalesce(i.quantity, 1) > coalesce(i.cancelled_qty, 0);



-- A pre-delivery receipt is not a signal to start debt reminders.
create or replace function public.receivable_autoschedule()
returns trigger language plpgsql set search_path = 'public' as $reminder$
begin
  if new.source='quotation' and not exists (
    select 1 from public.quotations q where q.id=new.quotation_id and q.status in ('delivered','completed')
  ) then
    return null;
  end if;
  if new.account_key is null and new.closed_at is null and coalesce(new.pending_amount,0)>0
      and not exists (select 1 from public.receivable_followups f where f.receivable_id=new.id and f.status='pending') then
    insert into public.receivable_followups(receivable_id,scheduled_for,status,note)
    select new.id,public.next_ist_slot(d),'pending','ഓട്ടോ റിമൈൻഡർ (+'||d||' ദിവസം)'
    from unnest(array[1,3,7,15]) d;
  end if;
  return null;
end
$reminder$;
