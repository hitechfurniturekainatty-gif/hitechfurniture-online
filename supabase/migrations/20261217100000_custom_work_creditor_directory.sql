-- Use the existing creditor directory on screen. Busy remains the imported master;
-- locally created creditor contacts live separately so an import cannot erase them.
-- Office roles use narrow RPCs, not direct access to either directory table.
CREATE TABLE IF NOT EXISTS public.work_creditor_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_key text NOT NULL UNIQUE,
  vendor_name text NOT NULL CHECK (length(vendor_name) BETWEEN 2 AND 120),
  work_phone text CHECK (work_phone IS NULL OR length(work_phone) <= 20),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.work_creditor_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_creditor_contacts FROM PUBLIC, anon, authenticated;
ALTER TABLE public.supplier_orders ADD COLUMN IF NOT EXISTS creditor_id uuid REFERENCES public.work_creditor_contacts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS supplier_orders_creditor_idx ON public.supplier_orders(creditor_id) WHERE creditor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS busy_creditor_normalized_name_idx ON public.busy_creditors((lower(btrim(regexp_replace(vendor_name, '[[:space:]]+', ' ', 'g')))));

CREATE OR REPLACE FUNCTION public.list_work_creditors()
RETURNS TABLE(id uuid, vendor_name text, work_phone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH directory AS (
    SELECT c.id, c.name_key, c.vendor_name, c.work_phone, true AS local_contact, c.created_at
    FROM public.work_creditor_contacts c
    UNION ALL
    SELECT b.id, lower(btrim(regexp_replace(b.vendor_name, '[[:space:]]+', ' ', 'g'))), b.vendor_name,
           NULL::text, false, b.created_at
    FROM public.busy_creditors b WHERE btrim(b.vendor_name) <> ''
  ), deduped AS (
    SELECT DISTINCT ON (d.name_key) d.id, d.vendor_name, d.work_phone
    FROM directory d
    WHERE public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)
    ORDER BY d.name_key, d.local_contact DESC, d.created_at, d.id
  )
  SELECT d.id, d.vendor_name, d.work_phone FROM deduped d ORDER BY lower(d.vendor_name), d.id;
$$;

CREATE OR REPLACE FUNCTION public.register_work_creditor(p_name text, p_phone text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  n text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  phone text := nullif(btrim(coalesce(p_phone, '')), '');
  c public.work_creditor_contacts%ROWTYPE;
  busy_name text;
BEGIN
  IF NOT (coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false)
       OR coalesce(public.has_role(auth.uid(), 'staff'::public.app_role), false)) THEN
    RAISE EXCEPTION 'Office staff only' USING ERRCODE = '42501';
  END IF;
  IF char_length(n) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter a creditor name (2–120 characters)'; END IF;
  IF phone IS NOT NULL AND (char_length(phone) > 20 OR phone !~ '^\+?[0-9() .-]+$' OR
      char_length(regexp_replace(phone, '[^0-9]', '', 'g')) NOT BETWEEN 7 AND 15) THEN
    RAISE EXCEPTION 'Enter a valid creditor phone or leave it blank';
  END IF;
  SELECT btrim(regexp_replace(b.vendor_name, '[[:space:]]+', ' ', 'g')) INTO busy_name
  FROM public.busy_creditors b
  WHERE lower(btrim(regexp_replace(b.vendor_name, '[[:space:]]+', ' ', 'g'))) = lower(n)
  ORDER BY b.created_at, b.id LIMIT 1;
  INSERT INTO public.work_creditor_contacts AS contacts(name_key, vendor_name, work_phone)
  VALUES (lower(n), coalesce(busy_name, n), phone)
  ON CONFLICT (name_key) DO UPDATE
    SET work_phone = coalesce(contacts.work_phone, EXCLUDED.work_phone)
  RETURNING * INTO c;
  RETURN jsonb_build_object('id', c.id, 'vendor_name', c.vendor_name, 'work_phone', c.work_phone);
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_custom_items_to_creditor(
  p_quote uuid, p_items uuid[], p_name text, p_phone text DEFAULT NULL,
  p_expected date DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
      -- Retrying an export does not recreate or reset an existing supplier order.
    ELSE
      INSERT INTO public.supplier_orders(quotation_id, quotation_item_id, creditor_id, supplier_name, supplier_phone,
        qty, ordered_on, expected_on, note, next_followup_on)
      VALUES(p_quote, i.id, v_creditor_id, creditor_name, creditor_phone,
        coalesce(i.quantity, 1) - coalesce(i.cancelled_qty, 0), today, due, note,
        CASE WHEN due - 2 > today THEN due - 2 ELSE due END);
    END IF;
    processed := processed + 1;
  END LOOP;
  RETURN processed;
END;
$$;

REVOKE ALL ON FUNCTION public.list_work_creditors() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_work_creditor(text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_custom_items_to_creditor(uuid,uuid[],text,text,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_work_creditors() TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_work_creditor(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_custom_items_to_creditor(uuid,uuid[],text,text,date,text) TO authenticated;
