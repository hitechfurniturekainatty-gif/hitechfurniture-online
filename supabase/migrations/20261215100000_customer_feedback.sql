-- Customer feedback after delivery (2026-12-15)
--
-- The customer opens /s/f/<share_token> (the same token as their shared quotation),
-- rates the order 1-5 and may add a comment. 4-5 stars get a Google review button.
-- Nothing is sent to anyone automatically: staff share the link themselves, and
-- low ratings show on Admin → Feedback (no notification is forwarded anywhere).
-- New table only; no existing data is changed.

CREATE TABLE IF NOT EXISTS public.customer_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id uuid NOT NULL UNIQUE REFERENCES public.quotations(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  google_clicked_at timestamptz,
  handled_at timestamptz,
  handled_by uuid,
  handled_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.customer_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_feedback_select ON public.customer_feedback;
CREATE POLICY customer_feedback_select ON public.customer_feedback FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'staff'::public.app_role));
DROP POLICY IF EXISTS customer_feedback_update ON public.customer_feedback;
CREATE POLICY customer_feedback_update ON public.customer_feedback FOR UPDATE TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'staff'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::public.app_role) OR public.has_role((SELECT auth.uid()), 'staff'::public.app_role));
REVOKE ALL ON public.customer_feedback FROM anon;
GRANT SELECT, UPDATE ON public.customer_feedback TO authenticated;

-- What the feedback page needs: first name, order number, any earlier answer.
CREATE OR REPLACE FUNCTION public.get_feedback_context(p_token uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.quotations%ROWTYPE; f public.customer_feedback%ROWTYPE;
BEGIN
  SELECT * INTO q FROM public.quotations WHERE share_token = p_token AND deleted_at IS NULL LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO f FROM public.customer_feedback WHERE quotation_id = q.id;
  RETURN jsonb_build_object(
    'first_name', split_part(btrim(coalesce(q.party_name, '')), ' ', 1),
    'order_no', q.quotation_id,
    'rating', f.rating,
    'comment', f.comment);
END $$;

CREATE OR REPLACE FUNCTION public.submit_customer_feedback(p_token uuid, p_rating int, p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_q uuid;
BEGIN
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN RETURN jsonb_build_object('ok', false, 'error', 'rating'); END IF;
  SELECT id INTO v_q FROM public.quotations WHERE share_token = p_token AND deleted_at IS NULL LIMIT 1;
  IF v_q IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  INSERT INTO public.customer_feedback (quotation_id, rating, comment)
  VALUES (v_q, p_rating, nullif(left(btrim(coalesce(p_comment, '')), 1000), ''))
  ON CONFLICT (quotation_id) DO UPDATE
    SET rating = excluded.rating, comment = excluded.comment, updated_at = now(),
        handled_at = CASE WHEN excluded.rating <> customer_feedback.rating THEN NULL ELSE customer_feedback.handled_at END;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION public.mark_feedback_google_click(p_token uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.customer_feedback f SET google_clicked_at = coalesce(f.google_clicked_at, now())
    FROM public.quotations q WHERE q.id = f.quotation_id AND q.share_token = p_token AND q.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.get_feedback_context(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_customer_feedback(uuid, int, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_feedback_google_click(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_feedback_context(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_customer_feedback(uuid, int, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_feedback_google_click(uuid) TO anon, authenticated;
