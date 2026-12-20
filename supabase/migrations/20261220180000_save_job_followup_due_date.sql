-- Worker hand-over date stays editable after assignment (Incoming items follow-up).
DROP FUNCTION IF EXISTS public.save_job_followup(uuid, text, date);
CREATE OR REPLACE FUNCTION public.save_job_followup(p_job_id uuid, p_note text, p_next date, p_due date DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'warehouse')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE public.job_work_orders
     SET followup_note = NULLIF(btrim(coalesce(p_note, '')), ''), next_followup_on = p_next,
         last_followup_on = (now() AT TIME ZONE 'Asia/Kolkata')::date,
         due_at = CASE WHEN p_due IS NULL THEN due_at ELSE ((p_due::timestamp + time '18:00') AT TIME ZONE 'Asia/Kolkata') END
   WHERE id = p_job_id AND deleted_at IS NULL;
END $$;
GRANT EXECUTE ON FUNCTION public.save_job_followup(uuid, text, date, date) TO authenticated;
