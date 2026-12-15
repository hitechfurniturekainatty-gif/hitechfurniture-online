-- Creditor follow-up for custom pieces (2026-12-15)
--
-- Custom items are made by creditors (outside craftsmen and suppliers). supplier_orders
-- already records who, when and the promised date. This adds what the office needs to
-- chase them and to tell the customer once the piece is in the shop:
--   progress          given → in_work → ready (at the creditor), while status = 'ordered'
--   supplier_phone    the creditor's number, for a quick call
--   last_followup_on / followup_note / next_followup_on   the last chase and the next one
--   planned_delivery_on / customer_told_at / customer_told_by   after the piece arrives,
--                     staff pick a delivery day and tell the customer themselves.
-- Nothing here sends a message to a customer or a creditor.

ALTER TABLE public.supplier_orders
  ADD COLUMN IF NOT EXISTS progress text NOT NULL DEFAULT 'given',
  ADD COLUMN IF NOT EXISTS supplier_phone text,
  ADD COLUMN IF NOT EXISTS last_followup_on date,
  ADD COLUMN IF NOT EXISTS followup_note text,
  ADD COLUMN IF NOT EXISTS next_followup_on date,
  ADD COLUMN IF NOT EXISTS planned_delivery_on date,
  ADD COLUMN IF NOT EXISTS customer_told_at timestamptz,
  ADD COLUMN IF NOT EXISTS customer_told_by uuid;

DO $$ BEGIN
  ALTER TABLE public.supplier_orders ADD CONSTRAINT so_progress CHECK (progress IN ('given', 'in_work', 'ready'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.supplier_orders ADD CONSTRAINT so_phone_len CHECK (supplier_phone IS NULL OR length(supplier_phone) <= 20);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.supplier_orders ADD CONSTRAINT so_followup_len CHECK (followup_note IS NULL OR length(followup_note) <= 300);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS supplier_orders_followup_idx ON public.supplier_orders(next_followup_on) WHERE status = 'ordered';

-- Daily 10 AM check: also one summary of creditor follow-ups due today (staff alert only).
CREATE OR REPLACE FUNCTION public.check_supplier_followups() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_n int; v_list text;
BEGIN
  SELECT count(*), string_agg(DISTINCT supplier_name, ', ')
    INTO v_n, v_list
    FROM public.supplier_orders
   WHERE status = 'ordered' AND next_followup_on IS NOT NULL AND next_followup_on <= v_today;
  IF v_n > 0 AND NOT EXISTS (
       SELECT 1 FROM public.pipeline_notifications
        WHERE source_type = 'supplier_order' AND title LIKE 'Creditor follow-up%'
          AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today) THEN
    INSERT INTO public.pipeline_notifications (quotation_id, stage, target_role, source_type, source_id, title, body)
    VALUES (NULL, 4, 'admin'::public.app_role, 'supplier_order', NULL,
            'Creditor follow-up · ' || v_n || ' item(s) today',
            'Call today: ' || left(v_list, 300) || '. Open Orders & Delivery → Supplier Orders → By creditor.');
    RETURN 1;
  END IF;
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_followups() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_supplier_followups() TO service_role;
DO $$ BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'check_supplier_followups';
  PERFORM cron.schedule('check_supplier_followups', '35 4 * * *', 'select public.check_supplier_followups()');
END $$;
