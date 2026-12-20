-- 20 Dec 2026 order-flow check (Harshid): close 7 gaps.
-- Old function bodies saved in public.backup_view_defs_20261215 ("fn:… (20 Dec order-flow)").

-- 1. How many pieces of a line come from shop stock (not made by a worker / supplier).
--    Ready lines: whole qty. Part-stock lines (route custom, ready_stock_qty > 0): only that part.
--    Pieces a worker already handed in are added to ready_stock_qty by a trigger, so take them out again.
CREATE OR REPLACE FUNCTION public.qi_shop_qty(p_item_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT greatest(0,
           least(CASE WHEN coalesce(qi.fulfillment_route, 'ready_stock') = 'ready_stock'
                      THEN coalesce(qi.quantity, 0) ELSE coalesce(qi.ready_stock_qty, 0) END,
                 coalesce(qi.quantity, 0) - coalesce(qi.cancelled_qty, 0))
           - coalesce((SELECT sum(ji.received_qty) FROM public.job_work_order_items ji
                         JOIN public.job_work_orders j ON j.id = ji.job_id
                        WHERE ji.quotation_item_id = qi.id AND j.deleted_at IS NULL), 0))::numeric
    FROM public.quotation_items qi WHERE qi.id = p_item_id
$$;

-- 2. Stock held by confirmed, not-delivered orders (part-stock lines included). Open to every staff role
--    so Staff Catalog and the quotation catalog picker can show free stock.
CREATE OR REPLACE FUNCTION public.get_reserved_stock()
RETURNS TABLE(product_id uuid, reserved numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT qi.product_id, sum(public.qi_shop_qty(qi.id))::numeric
    FROM public.quotation_items qi JOIN public.quotations q ON q.id = qi.quotation_id
   WHERE (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')
          OR public.has_role(auth.uid(), 'warehouse') OR public.has_role(auth.uid(), 'measurement_staff')
          OR public.has_role(auth.uid(), 'delivery'))
     AND qi.product_id IS NOT NULL AND qi.delivered_at IS NULL
     AND q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
     AND q.status NOT IN ('rejected', 'delivered', 'drafted')
   GROUP BY qi.product_id
  HAVING sum(public.qi_shop_qty(qi.id)) > 0
$$;

CREATE OR REPLACE FUNCTION public.quotation_stock_shortages(p_quotation_id uuid)
RETURNS TABLE(product_id uuid, product_name text, needed numeric, in_stock numeric, held_by_others numeric, available numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH mine AS (
    SELECT qi.product_id, sum(public.qi_shop_qty(qi.id))::numeric AS needed
      FROM public.quotation_items qi
     WHERE qi.quotation_id = p_quotation_id AND qi.product_id IS NOT NULL AND qi.delivered_at IS NULL
     GROUP BY qi.product_id HAVING sum(public.qi_shop_qty(qi.id)) > 0),
  others AS (
    SELECT qi.product_id, sum(public.qi_shop_qty(qi.id))::numeric AS held
      FROM public.quotation_items qi JOIN public.quotations q ON q.id = qi.quotation_id
     WHERE qi.quotation_id <> p_quotation_id AND qi.product_id IN (SELECT product_id FROM mine)
       AND qi.delivered_at IS NULL AND q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
       AND q.status NOT IN ('rejected', 'delivered', 'drafted')
     GROUP BY qi.product_id)
  SELECT m.product_id, p.product_name, m.needed, coalesce(p.stock_quantity, 0)::numeric,
         coalesce(o.held, 0), greatest(coalesce(p.stock_quantity, 0) - coalesce(o.held, 0), 0)
    FROM mine m JOIN public.products p ON p.id = m.product_id
    LEFT JOIN others o ON o.product_id = m.product_id
   WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role))
     AND m.needed > greatest(coalesce(p.stock_quantity, 0) - coalesce(o.held, 0), 0)
$$;

CREATE OR REPLACE FUNCTION public.stock_items_to_buy()
RETURNS TABLE(product_id uuid, product_name text, product_code text, image_url text, needed numeric, in_stock numeric, on_order numeric, short numeric, orders jsonb, first_delivery date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH lines AS (
    SELECT qi.product_id, q.id AS qid, q.quotation_id AS code, q.party_name,
           public.qi_shop_qty(qi.id) AS qty, q.expected_delivery_date::date AS due
      FROM public.quotation_items qi JOIN public.quotations q ON q.id = qi.quotation_id
     WHERE q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
       AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
       AND (coalesce(q.status, '') IN ('finalized', 'completed') OR coalesce(q.commercial_status, '') IN ('confirmed', 'payment_pending'))
       AND qi.product_id IS NOT NULL AND qi.delivered_at IS NULL),
  need AS (
    SELECT product_id, sum(qty) AS needed, min(due) AS first_delivery,
           jsonb_agg(jsonb_build_object('quotation_id', qid, 'code', code, 'party', party_name, 'qty', qty, 'due', due) ORDER BY due NULLS LAST) AS orders
      FROM lines WHERE qty > 0 GROUP BY product_id),
  ordered AS (
    SELECT so.product_id, sum(so.qty)::numeric AS on_order FROM public.supplier_orders so
     WHERE so.status = 'ordered' AND so.product_id IS NOT NULL GROUP BY so.product_id)
  SELECT n.product_id, p.product_name, p.product_code, p.primary_image_url,
         n.needed, greatest(coalesce(p.stock_quantity, 0), 0)::numeric, coalesce(o.on_order, 0),
         n.needed - greatest(coalesce(p.stock_quantity, 0), 0) - coalesce(o.on_order, 0), n.orders, n.first_delivery
    FROM need n JOIN public.products p ON p.id = n.product_id LEFT JOIN ordered o ON o.product_id = n.product_id
   WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)
          OR public.has_role(auth.uid(), 'warehouse'::public.app_role))
     AND n.needed > greatest(coalesce(p.stock_quantity, 0), 0) + coalesce(o.on_order, 0)
   ORDER BY n.first_delivery NULLS LAST, p.product_name
$$;

-- 3. "Not ordered yet": only the pieces still to make (8 wanted, 6 in shop -> 2),
--    minus pieces already given to a worker as job work.
CREATE OR REPLACE FUNCTION public.custom_items_not_ordered()
RETURNS TABLE(item_id uuid, quotation_id uuid, quotation_code text, party_name text, party_place text, description text, quantity numeric, image_url text, expected_delivery_date date, confirmed_at timestamp with time zone)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH base AS (
    SELECT qi.*, q.quotation_id AS qcode, q.party_name AS qparty, q.party_place AS qplace,
           q.expected_delivery_date AS qdue, q.confirmed_at AS qconf,
           (coalesce(qi.quantity, 1) - coalesce(qi.cancelled_qty, 0) - public.qi_shop_qty(qi.id)
            - coalesce((SELECT sum(ji.assigned_qty) FROM public.job_work_order_items ji
                          JOIN public.job_work_orders j ON j.id = ji.job_id
                         WHERE ji.quotation_item_id = qi.id AND j.deleted_at IS NULL), 0))::numeric AS to_make
      FROM public.quotation_items qi JOIN public.quotations q ON q.id = qi.quotation_id
     WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)
            OR public.has_role(auth.uid(), 'warehouse'::public.app_role))
       AND q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
       AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
       AND (coalesce(q.status, '') IN ('finalized', 'completed') OR coalesce(q.commercial_status, '') IN ('confirmed', 'payment_pending'))
       AND (qi.fulfillment_route = 'custom' OR qi.stock_decision = 'custom'
            OR (qi.product_id IS NULL AND btrim(coalesce(qi.description, '')) ILIKE 'custom%'))
       AND qi.delivered_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.supplier_orders so WHERE so.quotation_item_id = qi.id AND so.status IN ('ordered', 'received')))
  SELECT b.id, b.quotation_id, b.qcode, b.qparty, b.qplace, b.description, b.to_make,
         coalesce(nullif(b.item_image_url, ''), nullif(b.sketch_url, ''), nullif(b.measurement_image_url, ''), nullif(b.catalog_image_url, '')),
         b.qdue::date, b.qconf
    FROM base b WHERE b.to_make > 0
   ORDER BY b.qdue NULLS LAST, b.qconf NULLS LAST
$$;

-- 4. Follow-up fields for worker jobs (supplier orders already have them).
ALTER TABLE public.job_work_orders
  ADD COLUMN IF NOT EXISTS next_followup_on date,
  ADD COLUMN IF NOT EXISTS last_followup_on date,
  ADD COLUMN IF NOT EXISTS followup_note text;

-- 5. One list of everything still to arrive: worker jobs + supplier orders, one row per item.
CREATE OR REPLACE FUNCTION public.items_to_arrive()
RETURNS TABLE(kind text, ref_id uuid, job_id uuid, quotation_id uuid, quotation_code text, party_name text, party_phone text,
              party_place text, item_text text, qty numeric, done_qty numeric, maker_name text, maker_phone text,
              ordered_on date, due_on date, next_followup_on date, last_followup_on date, followup_note text,
              image_url text, expected_delivery_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT 'worker', ji.id, j.id, q.id, q.quotation_id, q.party_name, q.party_phone, q.party_place,
         coalesce(qi.description, 'Item'), (ji.assigned_qty - coalesce(ji.received_qty, 0))::numeric, coalesce(ji.completed_qty, 0)::numeric,
         w.name, coalesce(w.whatsapp_number, w.phone), (j.created_at AT TIME ZONE 'Asia/Kolkata')::date,
         (j.due_at AT TIME ZONE 'Asia/Kolkata')::date, j.next_followup_on, j.last_followup_on,
         coalesce(j.followup_note, j.worker_update_note),
         coalesce(nullif(qi.item_image_url, ''), nullif(qi.sketch_url, ''), nullif(qi.catalog_image_url, '')),
         q.expected_delivery_date::date
    FROM public.job_work_order_items ji
    JOIN public.job_work_orders j ON j.id = ji.job_id AND j.deleted_at IS NULL
    JOIN public.quotation_items qi ON qi.id = ji.quotation_item_id
    JOIN public.quotations q ON q.id = qi.quotation_id AND q.deleted_at IS NULL AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
    LEFT JOIN public.workers w ON w.id = j.worker_id
   WHERE (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'warehouse'))
     AND ji.assigned_qty - coalesce(ji.received_qty, 0) > 0
  UNION ALL
  SELECT 'supplier', so.id, NULL, q.id, q.quotation_id, q.party_name, q.party_phone, q.party_place,
         coalesce(qi.description, so.item_text, 'Item'), so.qty::numeric, NULL, so.supplier_name, so.supplier_phone,
         so.ordered_on, so.expected_on, so.next_followup_on, so.last_followup_on, so.followup_note,
         coalesce(nullif(qi.item_image_url, ''), nullif(qi.sketch_url, ''), nullif(qi.catalog_image_url, '')),
         q.expected_delivery_date::date
    FROM public.supplier_orders so
    LEFT JOIN public.quotations q ON q.id = so.quotation_id
    LEFT JOIN public.quotation_items qi ON qi.id = so.quotation_item_id
   WHERE (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'warehouse'))
     AND so.status = 'ordered' AND (q.id IS NULL OR (q.deleted_at IS NULL AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')))
$$;

CREATE OR REPLACE FUNCTION public.save_job_followup(p_job_id uuid, p_note text, p_next date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'warehouse')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE public.job_work_orders
     SET followup_note = NULLIF(btrim(coalesce(p_note, '')), ''), next_followup_on = p_next,
         last_followup_on = (now() AT TIME ZONE 'Asia/Kolkata')::date
   WHERE id = p_job_id AND deleted_at IS NULL;
END $$;

-- Arrived at the godown: worker piece counted as made and received in one step.
CREATE OR REPLACE FUNCTION public.mark_job_item_arrived(p_job_item_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'warehouse')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE public.job_work_order_items SET completed_qty = assigned_qty WHERE id = p_job_item_id AND completed_qty < assigned_qty;
  UPDATE public.job_work_order_items SET received_qty = assigned_qty WHERE id = p_job_item_id AND received_qty < assigned_qty;
END $$;

-- 6. Billing step between "arrived / ready" and delivery.
ALTER TABLE public.quotations
  ADD COLUMN IF NOT EXISTS billed_at timestamptz,
  ADD COLUMN IF NOT EXISTS billed_by uuid,
  ADD COLUMN IF NOT EXISTS bill_no text;

CREATE OR REPLACE FUNCTION public.mark_quotation_billed(p_quotation_id uuid, p_bill_no text, p_undo boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')) THEN
    RAISE EXCEPTION 'Only office staff or admin can mark billing';
  END IF;
  IF p_undo THEN
    UPDATE public.quotations SET billed_at = NULL, billed_by = NULL, bill_no = NULL WHERE id = p_quotation_id;
  ELSE
    UPDATE public.quotations
       SET billed_at = coalesce(billed_at, now()), billed_by = coalesce(billed_by, auth.uid()),
           bill_no = coalesce(NULLIF(btrim(coalesce(p_bill_no, '')), ''), bill_no)
     WHERE id = p_quotation_id AND deleted_at IS NULL;
  END IF;
END $$;

-- 7. A payment date promised at delivery becomes the balance's next follow-up (staff reminder on that day).
CREATE OR REPLACE FUNCTION public.delivery_promise_to_followup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_at timestamptz;
BEGIN
  IF NEW.method = 'none' AND NEW.promise_date IS NOT NULL THEN
    v_at := (NEW.promise_date::timestamp + time '10:00') AT TIME ZONE 'Asia/Kolkata';
    UPDATE public.receivables SET next_follow_up_at = v_at, updated_at = now()
     WHERE quotation_id = NEW.quotation_id AND closed_at IS NULL;
    INSERT INTO public.receivable_followups (receivable_id, scheduled_for, status, note)
    SELECT r.id, v_at, 'pending', 'പണം തരാമെന്ന് ഡെലിവറി സമയത്ത് പറഞ്ഞ ദിവസം'
      FROM public.receivables r WHERE r.quotation_id = NEW.quotation_id AND r.closed_at IS NULL;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'delivery_promise_to_followup failed: %', SQLERRM;  -- never block the driver's entry
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_delivery_promise_to_followup ON public.delivery_collections;
CREATE TRIGGER trg_delivery_promise_to_followup AFTER INSERT ON public.delivery_collections
  FOR EACH ROW EXECUTE FUNCTION public.delivery_promise_to_followup();

-- 8. Every quotation has a lead: quotations made straight on the Quotations page get a converted lead.
CREATE OR REPLACE FUNCTION public.link_quote_lead(p_quotation_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.quotations%ROWTYPE; v_lead uuid; v_norm text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'measurement_staff')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT * INTO q FROM public.quotations WHERE id = p_quotation_id AND deleted_at IS NULL;
  IF NOT FOUND OR coalesce(q.document_type, 'quotation') = 'po' THEN RETURN NULL; END IF;
  SELECT id INTO v_lead FROM public.sales_leads WHERE converted_quotation_id = q.id LIMIT 1;
  IF v_lead IS NOT NULL THEN RETURN v_lead; END IF;
  v_norm := right(regexp_replace(coalesce(q.party_phone, ''), '\D', '', 'g'), 10);
  IF length(v_norm) = 10 THEN
    SELECT id INTO v_lead FROM public.sales_leads
     WHERE converted_quotation_id IS NULL AND deleted_at IS NULL AND status IN ('pending', 'contacted') AND phone_norm = v_norm
     ORDER BY created_at DESC LIMIT 1;
    IF v_lead IS NOT NULL THEN
      UPDATE public.sales_leads SET status = 'converted', converted_quotation_id = q.id, converted_at = now(), updated_at = now()
       WHERE id = v_lead;
      RETURN v_lead;
    END IF;
  END IF;
  INSERT INTO public.sales_leads (lead_code, customer_name, customer_phone, customer_place, requirement, source, status,
                                  converted_quotation_id, converted_at)
  VALUES (public.next_lead_code(), q.party_name, nullif(q.party_phone, ''), nullif(nullif(q.party_place, '-'), 'NA'),
          'Quotation ' || coalesce(q.quotation_id, ''), 'walkin', 'converted', q.id, now())
  RETURNING id INTO v_lead;
  RETURN v_lead;
END $$;

GRANT EXECUTE ON FUNCTION public.qi_shop_qty(uuid), public.items_to_arrive(), public.save_job_followup(uuid, text, date),
  public.mark_job_item_arrived(uuid), public.mark_quotation_billed(uuid, text, boolean), public.link_quote_lead(uuid) TO authenticated;
