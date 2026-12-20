-- A payment day promised at delivery replaces the automatic reminders up to and including that day.
CREATE OR REPLACE FUNCTION public.delivery_promise_to_followup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_at timestamptz;
BEGIN
  IF NEW.method = 'none' AND NEW.promise_date IS NOT NULL THEN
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
END $$;
