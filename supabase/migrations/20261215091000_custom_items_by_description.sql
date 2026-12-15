-- Custom items typed as "CUSTOM ..." (2026-12-15)
--
-- Staff mark a made-to-order piece by starting its description with CUSTOM and leave the
-- route on ready stock, so 'Not ordered yet' and the 10 AM alert missed them. A line with
-- no catalog product whose description starts with 'custom' now counts as custom too.

CREATE OR REPLACE FUNCTION public.custom_items_not_ordered()
RETURNS TABLE (item_id uuid, quotation_id uuid, quotation_code text, party_name text, party_place text,
               description text, quantity numeric, image_url text, expected_delivery_date date, confirmed_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT qi.id, q.id, q.quotation_id, q.party_name, q.party_place,
         qi.description, qi.quantity,
         coalesce(nullif(qi.item_image_url, ''), nullif(qi.sketch_url, ''), nullif(qi.measurement_image_url, ''), nullif(qi.catalog_image_url, '')),
         q.expected_delivery_date::date, q.confirmed_at
    FROM public.quotation_items qi
    JOIN public.quotations q ON q.id = qi.quotation_id
   WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)
          OR public.has_role(auth.uid(), 'warehouse'::public.app_role))
     AND q.deleted_at IS NULL
     AND coalesce(q.document_type, 'quotation') <> 'po'
     AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
     AND (coalesce(q.status, '') IN ('finalized', 'completed')
          OR coalesce(q.commercial_status, '') IN ('confirmed', 'payment_pending'))
     AND (qi.fulfillment_route = 'custom' OR qi.stock_decision = 'custom'
          OR (qi.product_id IS NULL AND btrim(coalesce(qi.description, '')) ILIKE 'custom%'))
     AND qi.delivered_at IS NULL
     AND coalesce(qi.cancelled_qty, 0) < coalesce(qi.quantity, 1)
     AND NOT EXISTS (SELECT 1 FROM public.supplier_orders so
                      WHERE so.quotation_item_id = qi.id AND so.status IN ('ordered', 'received'))
   ORDER BY q.expected_delivery_date NULLS LAST, q.confirmed_at NULLS LAST;
$$;
REVOKE ALL ON FUNCTION public.custom_items_not_ordered() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.custom_items_not_ordered() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.check_supplier_orders() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_n int := 0;
  r record;
  v_missing int;
  v_list text;
BEGIN
  FOR r IN
    SELECT so.id, so.quotation_id, so.supplier_name, so.expected_on,
           coalesce(nullif(so.item_text, ''), qi.description, p.product_name, 'Item') AS what,
           q.quotation_id AS code, q.party_name
      FROM public.supplier_orders so
      LEFT JOIN public.quotation_items qi ON qi.id = so.quotation_item_id
      LEFT JOIN public.products p ON p.id = so.product_id
      LEFT JOIN public.quotations q ON q.id = so.quotation_id
     WHERE so.status = 'ordered' AND so.expected_on < v_today
       AND (so.alerted_on IS NULL OR so.alerted_on <= v_today - 2)
  LOOP
    INSERT INTO public.pipeline_notifications (quotation_id, stage, target_role, source_type, source_id, title, body)
    VALUES (r.quotation_id, 4, 'admin'::public.app_role, 'supplier_order', r.id,
            'Supplier late · ' || r.supplier_name,
            left(r.what, 80) || ' — promised ' || to_char(r.expected_on, 'DD Mon') || ' (' || (v_today - r.expected_on) || ' days late)'
              || CASE WHEN r.party_name IS NOT NULL THEN ' · for ' || r.party_name || coalesce(' · ' || r.code, '') ELSE ' · stock purchase' END
              || '. Call the supplier and update the date.');
    UPDATE public.supplier_orders SET alerted_on = v_today WHERE id = r.id;
    v_n := v_n + 1;
  END LOOP;

  SELECT count(*), string_agg(DISTINCT coalesce(q.party_name, 'Customer'), ', ')
    INTO v_missing, v_list
    FROM public.quotation_items qi
    JOIN public.quotations q ON q.id = qi.quotation_id
   WHERE q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
     AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
     AND (coalesce(q.status, '') IN ('finalized', 'completed') OR coalesce(q.commercial_status, '') IN ('confirmed', 'payment_pending'))
     AND (qi.fulfillment_route = 'custom' OR qi.stock_decision = 'custom'
          OR (qi.product_id IS NULL AND btrim(coalesce(qi.description, '')) ILIKE 'custom%'))
     AND qi.delivered_at IS NULL AND coalesce(qi.cancelled_qty, 0) < coalesce(qi.quantity, 1)
     AND coalesce(q.confirmed_at, q.updated_at) < now() - interval '1 day'
     AND NOT EXISTS (SELECT 1 FROM public.supplier_orders so WHERE so.quotation_item_id = qi.id AND so.status IN ('ordered', 'received'));
  IF v_missing > 0 AND NOT EXISTS (
       SELECT 1 FROM public.pipeline_notifications
        WHERE source_type = 'supplier_order' AND title LIKE 'Not ordered yet%'
          AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today) THEN
    INSERT INTO public.pipeline_notifications (quotation_id, stage, target_role, source_type, source_id, title, body)
    VALUES (NULL, 4, 'admin'::public.app_role, 'supplier_order', NULL,
            'Not ordered yet · ' || v_missing || ' custom item(s)',
            'Confirmed orders with custom items not yet ordered from a supplier: ' || left(v_list, 300)
              || '. Open Orders & Delivery → Supplier Orders → Not ordered yet.');
    v_n := v_n + 1;
  END IF;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_supplier_orders() TO service_role;
