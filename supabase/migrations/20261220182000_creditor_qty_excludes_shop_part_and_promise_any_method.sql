-- Audit fixes (20 Dec):
-- 1. When a part-stock line (e.g. 8 wanted, 5 from shop) goes to a creditor, the order is only for the
--    part still to make (3), not the whole line.
-- 2. A promise date given at delivery becomes the next follow-up even when the customer paid part of it.
INSERT INTO public.backup_view_defs_20261215(view_name, def, saved_at)
SELECT 'fn:' || p.proname || ' (20 Dec audit)', pg_get_functiondef(p.oid), now()
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname IN ('assign_custom_items_to_creditor', 'delivery_promise_to_followup');

CREATE OR REPLACE FUNCTION public.assign_custom_items_to_creditor(p_quote uuid, p_items uuid[], p_name text, p_phone text DEFAULT NULL::text, p_expected date DEFAULT NULL::date, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  q public.quotations%ROWTYPE;
  i public.quotation_items%ROWTYPE;
  existing public.supplier_orders%ROWTYPE;
  creditor jsonb;
  v_creditor_id uuid;
  creditor_name text;
  creditor_phone text;
  today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  due date;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  valid_count integer;
  processed integer := 0;
  v_qty numeric;
BEGIN
  IF NOT (coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false)
       OR coalesce(public.has_role(auth.uid(), 'staff'::public.app_role), false)) THEN
    RAISE EXCEPTION 'Office staff only' USING ERRCODE = '42501';
  END IF;
  IF p_items IS NULL OR cardinality(p_items) NOT BETWEEN 1 AND 100 OR char_length(coalesce(note, '')) > 500 THEN
    RAISE EXCEPTION 'Choose 1–100 custom items and enter a note of at most 500 characters';
  END IF;
  SELECT * INTO q FROM public.quotations WHERE id = p_quote AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR coalesce(q.document_type, 'quotation') = 'po'
    OR coalesce(q.status, '') IN ('rejected', 'delivered')
    OR (coalesce(q.status, '') NOT IN ('finalized', 'completed') AND coalesce(q.commercial_status, '') NOT IN ('confirmed', 'payment_pending')) THEN
    RAISE EXCEPTION 'Confirm the customer order before assigning custom items to a creditor';
  END IF;
  SELECT count(*) INTO valid_count FROM public.quotation_items qi
  WHERE qi.quotation_id = p_quote AND qi.id = ANY(p_items) AND qi.delivered_at IS NULL
    AND coalesce(qi.quantity, 1) > coalesce(qi.cancelled_qty, 0)
    AND (qi.fulfillment_route = 'custom' OR qi.stock_decision = 'custom'
      OR (qi.product_id IS NULL AND btrim(coalesce(qi.description, '')) ILIKE 'custom%'));
  IF valid_count <> cardinality(p_items) THEN
    RAISE EXCEPTION 'Select only unique, undelivered custom items from this order';
  END IF;
  due := coalesce(p_expected, CASE WHEN q.expected_delivery_date::date - 2 >= today
                                  THEN q.expected_delivery_date::date - 2 ELSE today + 7 END);
  IF due < today THEN RAISE EXCEPTION 'Promised date cannot be before today'; END IF;
  creditor := public.register_work_creditor(p_name, p_phone);
  v_creditor_id := (creditor->>'id')::uuid;
  creditor_name := creditor->>'vendor_name';
  creditor_phone := coalesce(nullif(btrim(p_phone), ''), creditor->>'work_phone');
  FOR i IN SELECT * FROM public.quotation_items WHERE quotation_id = p_quote AND id = ANY(p_items) ORDER BY id FOR UPDATE
  LOOP
    SELECT o.* INTO existing FROM public.supplier_orders o
    WHERE o.quotation_item_id = i.id AND o.status IN ('ordered', 'received')
    ORDER BY o.created_at, o.id LIMIT 1 FOR UPDATE;
    IF FOUND THEN
      IF existing.creditor_id IS DISTINCT FROM v_creditor_id AND
        (existing.creditor_id IS NOT NULL OR lower(btrim(existing.supplier_name)) <> lower(btrim(creditor_name))) THEN
        RAISE EXCEPTION 'One of these items already has a different active creditor order. Check Supplier Orders first.';
      END IF;
    ELSE
      -- Only the part still to make: line qty minus cancelled, minus what the shop gives from stock,
      -- minus what saved workers already have.
      v_qty := coalesce(i.quantity, 1) - coalesce(i.cancelled_qty, 0) - public.qi_shop_qty(i.id)
             - coalesce((SELECT sum(ji.assigned_qty) FROM public.job_work_order_items ji
                           JOIN public.job_work_orders j ON j.id = ji.job_id
                          WHERE ji.quotation_item_id = i.id AND j.deleted_at IS NULL AND coalesce(j.status, '') <> 'cancelled'), 0);
      IF v_qty <= 0 THEN
        RAISE EXCEPTION '% has nothing left to make (shop stock or a worker already covers it)', i.description;
      END IF;
      INSERT INTO public.supplier_orders(quotation_id, quotation_item_id, creditor_id, supplier_name, supplier_phone,
        qty, ordered_on, expected_on, note, next_followup_on)
      VALUES(p_quote, i.id, v_creditor_id, creditor_name, creditor_phone,
        v_qty, today, due, note,
        CASE WHEN due - 2 > today THEN due - 2 ELSE due END);
    END IF;
    processed := processed + 1;
  END LOOP;
  RETURN processed;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delivery_promise_to_followup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_at timestamptz;
BEGIN
  -- Any promise date (nothing paid, or part paid) becomes the next follow-up for the balance.
  IF NEW.promise_date IS NOT NULL THEN
    v_at := (NEW.promise_date::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
    UPDATE public.receivable_followups f SET status = 'cancelled', updated_at = now()
      FROM public.receivables r
     WHERE r.id = f.receivable_id AND r.quotation_id = NEW.quotation_id AND r.closed_at IS NULL
       AND f.status = 'pending' AND f.scheduled_for < v_at + interval '1 day' AND f.note LIKE 'ഓട്ടോ റിമൈൻഡർ%';
    INSERT INTO public.receivable_followups (receivable_id, scheduled_for, status, note)
    SELECT r.id, v_at, 'pending', 'പണം തരാമെന്ന് ഡെലിവറി സമയത്ത് പറഞ്ഞ ദിവസം'
      FROM public.receivables r WHERE r.quotation_id = NEW.quotation_id AND r.closed_at IS NULL;
    UPDATE public.receivables SET next_follow_up_at = v_at, updated_at = now()
     WHERE quotation_id = NEW.quotation_id AND closed_at IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'delivery_promise_to_followup failed: %', SQLERRM;
  RETURN NEW;
END $function$;
