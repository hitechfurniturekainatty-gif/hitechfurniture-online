-- My Diary as a calendar: each note gets a type (task, meeting, payment, call), and the
-- connected-task view also brings in debtor payment follow-ups, creditor call dates and lead
-- follow-ups, so every dated job shows on its day. Nothing is deleted.
INSERT INTO public.backup_view_defs_20261215(view_name, def, saved_at)
VALUES ('view:staff_diary_tasks (21 Dec calendar)', pg_get_viewdef('public.staff_diary_tasks'::regclass, true), now());

ALTER TABLE public.staff_diary_notes ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'task';
DO $$ BEGIN
  ALTER TABLE public.staff_diary_notes ADD CONSTRAINT staff_diary_notes_category_check
    CHECK (category IN ('task', 'meeting', 'payment', 'call', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE VIEW public.staff_diary_tasks WITH (security_invoker = true) AS
 SELECT m.id, 'measurement'::text AS source, 'Measurement · '::text || m.customer_name AS title, m.requirement AS body,
        m.visit_date AS due_date, m.status = 'completed'::text AS completed, '/admin/measurement-tasks?task='::text || m.id AS href
   FROM public.measurement_tasks m
  WHERE m.assigned_to = auth.uid() AND m.deleted_at IS NULL
UNION ALL
 SELECT f.id, 'followup'::text, 'Follow-up · '::text || COALESCE(q.party_name, 'Customer'::text), f.note,
        (f.scheduled_for AT TIME ZONE 'Asia/Kolkata'::text)::date, f.status = 'completed'::text, '/admin/quotations/'::text || f.quotation_id
   FROM public.quotation_followups f JOIN public.quotations q ON q.id = f.quotation_id
  WHERE f.assigned_to = auth.uid() AND f.status <> 'cancelled'::text AND q.deleted_at IS NULL
UNION ALL
 SELECT j.id, CASE WHEN j.job_type = ANY (ARRAY['complaint'::text, 'service'::text, 'installation'::text]) THEN j.job_type ELSE 'production'::text END,
        (initcap(COALESCE(j.job_type, 'production'::text)) || ' · '::text) || "left"(COALESCE(j.notes, 'Assigned work'::text), 90), j.notes,
        (j.due_at AT TIME ZONE 'Asia/Kolkata'::text)::date, j.status = ANY (ARRAY['ready'::text, 'delivered'::text]), '/worker/job/'::text || j.id
   FROM public.job_work_orders j JOIN public.workers w ON w.id = j.worker_id
  WHERE w.user_id = auth.uid() AND j.deleted_at IS NULL
UNION ALL
 SELECT t.id, 'delivery'::text, 'Delivery trip'::text, t.notes, t.trip_date, t.status = 'delivered'::text, '/admin/my-trips'::text
   FROM public.trips t
  WHERE t.assigned_driver_id = auth.uid() AND t.deleted_at IS NULL AND t.status <> 'cancelled'::text
UNION ALL
 -- Money to collect: the date a customer promised, or the next reminder (salesman's own, or all for admin).
 SELECT f.id, 'payment'::text, 'Payment · '::text || COALESCE(r.customer_name, 'Customer'::text) || ' · ₹' || to_char(r.pending_amount, 'FM99,99,99,990'),
        f.note, (f.scheduled_for AT TIME ZONE 'Asia/Kolkata'::text)::date, f.status = 'completed'::text, '/admin/balance-followup'::text
   FROM public.receivable_followups f JOIN public.receivables r ON r.id = f.receivable_id
  WHERE f.status IN ('pending', 'completed') AND r.closed_at IS NULL
    AND (r.salesman_user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
UNION ALL
 -- Creditor call dates for items still to arrive (office staff).
 SELECT o.id, 'creditor'::text, 'Creditor call · '::text || COALESCE(o.supplier_name, 'Creditor'::text) || ' · ' || COALESCE(split_part(q.quotation_id, ' / ', 1), 'Shop stock'),
        concat_ws(E'\n', COALESCE(qi.description, o.item_text) || ' × ' || trim_scale(o.qty), 'Due at shop ' || to_char(o.expected_on, 'DD Mon'), o.followup_note),
        COALESCE(o.next_followup_on, o.expected_on), false, '/admin/incoming'::text
   FROM public.supplier_orders o LEFT JOIN public.quotations q ON q.id = o.quotation_id LEFT JOIN public.quotation_items qi ON qi.id = o.quotation_item_id
  WHERE o.status = 'ordered' AND COALESCE(o.next_followup_on, o.expected_on) IS NOT NULL
    AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role))
UNION ALL
 -- Lead follow-ups (own leads; admin also sees unassigned ones).
 SELECT l.id, 'lead'::text, 'Lead · '::text || l.customer_name, l.requirement,
        (l.next_follow_up_at AT TIME ZONE 'Asia/Kolkata'::text)::date, false, '/admin/leads'::text
   FROM public.sales_leads l
  WHERE l.deleted_at IS NULL AND l.status IN ('pending', 'contacted') AND l.next_follow_up_at IS NOT NULL
    AND (l.assigned_to = auth.uid() OR (l.assigned_to IS NULL AND public.has_role(auth.uid(), 'admin'::public.app_role)));

GRANT SELECT ON public.staff_diary_tasks TO authenticated;
