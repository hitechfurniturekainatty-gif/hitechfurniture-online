-- Keep a reversible local exclusion rather than deleting a creditor or their orders.
CREATE TABLE public.work_creditor_archives (
  name_key text PRIMARY KEY,
  vendor_name text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.work_creditor_archives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_creditor_archives FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_archived_work_creditors()
RETURNS TABLE(vendor_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.vendor_name FROM public.work_creditor_archives a
  WHERE public.has_role(auth.uid(), 'admin'::public.app_role)
     OR public.has_role(auth.uid(), 'staff'::public.app_role)
  ORDER BY lower(a.vendor_name);
$$;

CREATE OR REPLACE FUNCTION public.set_work_creditor_archived(p_name text, p_archived boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  n text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
BEGIN
  IF NOT (coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false)
       OR coalesce(public.has_role(auth.uid(), 'staff'::public.app_role), false)) THEN
    RAISE EXCEPTION 'Office staff only' USING ERRCODE = '42501';
  END IF;
  IF length(n) NOT BETWEEN 2 AND 120 OR p_archived IS NULL THEN RAISE EXCEPTION 'Invalid creditor'; END IF;
  IF p_archived THEN
    INSERT INTO public.work_creditor_archives(name_key, vendor_name) VALUES (lower(n), n)
    ON CONFLICT(name_key) DO NOTHING;
  ELSE
    DELETE FROM public.work_creditor_archives WHERE name_key = lower(n);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.bulk_import_work_creditors(p_names text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  added integer;
  distinct_names integer;
BEGIN
  IF NOT (coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false)
       OR coalesce(public.has_role(auth.uid(), 'staff'::public.app_role), false)) THEN
    RAISE EXCEPTION 'Office staff only' USING ERRCODE = '42501';
  END IF;
  IF p_names IS NULL OR cardinality(p_names) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Use 1–1000 supplier names';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_names) x(n) WHERE length(btrim(regexp_replace(coalesce(n,''), '[[:space:]]+', ' ', 'g'))) NOT BETWEEN 2 AND 120) THEN
    RAISE EXCEPTION 'Each supplier name must have 2–120 characters';
  END IF;
  WITH cleaned AS (
    SELECT btrim(regexp_replace(n, '[[:space:]]+', ' ', 'g')) AS name FROM unnest(p_names) x(n)
  ), names AS (
    SELECT lower(name) AS name_key, min(name) AS name FROM cleaned GROUP BY lower(name)
  ), inserted AS (
    INSERT INTO public.work_creditor_contacts(name_key,vendor_name)
    SELECT n.name_key, n.name FROM names n
    WHERE NOT EXISTS (SELECT 1 FROM public.work_creditor_archives a WHERE a.name_key=n.name_key)
      AND NOT EXISTS (SELECT 1 FROM public.busy_creditors b
        WHERE lower(btrim(regexp_replace(b.vendor_name, '[[:space:]]+', ' ', 'g')))=n.name_key)
    ON CONFLICT(name_key) DO NOTHING RETURNING 1
  )
  SELECT (SELECT count(*) FROM inserted), (SELECT count(*) FROM names) INTO added, distinct_names;
  RETURN jsonb_build_object('added',added,'skipped',distinct_names-added,'unique_names',distinct_names);
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_archived_work_creditor_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.work_creditor_archives a
      WHERE a.name_key=lower(btrim(regexp_replace(new.supplier_name, '[[:space:]]+', ' ', 'g')))) THEN
    RAISE EXCEPTION 'This creditor is removed from new orders. Restore them to assign new work.';
  END IF;
  RETURN new;
END;
$$;
CREATE TRIGGER guard_archived_work_creditor_order
  BEFORE INSERT OR UPDATE OF supplier_name ON public.supplier_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_archived_work_creditor_order();

REVOKE ALL ON FUNCTION public.list_archived_work_creditors() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_work_creditor_archived(text,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bulk_import_work_creditors(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guard_archived_work_creditor_order() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_archived_work_creditors() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_work_creditor_archived(text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_import_work_creditors(text[]) TO authenticated;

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
    WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role))
    AND NOT EXISTS (SELECT 1 FROM public.work_creditor_archives a WHERE a.name_key=d.name_key)
    ORDER BY d.name_key, d.local_contact DESC, d.created_at, d.id
  )
  SELECT d.id, d.vendor_name, d.work_phone FROM deduped d ORDER BY lower(d.vendor_name), d.id;
$$;
