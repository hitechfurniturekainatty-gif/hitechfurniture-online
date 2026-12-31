-- Harshid 31 Dec 2026: every enquiry goes to Leads first; only a confirmed lead becomes a quotation.
--   * Output Books quotations and quotations made on the website wait behind their lead (held_in_lead)
--     and are hidden from Quotations & Orders until the lead is converted after the customer confirms.
--   * Convert needs "Customer confirm ചെയ്തു" or "Advance കിട്ടി" logged on the lead.
--   * Social chats (Instagram / Facebook / WhatsApp) no longer make a lead just for chatting
--     (route social_chat_lead, off). The website enquiry form and Meta lead forms still make leads.
--   * Measurement can be given from a lead (route lead_measurement); the reply goes back to the lead.
-- Nothing is deleted. Statuses changed here are saved in backup_leads_first_20261231.
-- Applied live in three parts: leads_first_1 (to link_quote_lead), leads_first_2 (to set_quotation_stage), leads_first_3 (rest).

ALTER TABLE public.quotations ADD COLUMN IF NOT EXISTS held_in_lead boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS quotations_held_in_lead_idx ON public.quotations (held_in_lead) WHERE held_in_lead;
ALTER TABLE public.measurement_tasks ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.sales_leads(id);
CREATE INDEX IF NOT EXISTS measurement_tasks_lead_idx ON public.measurement_tasks (lead_id);

ALTER TABLE public.sales_lead_followups DROP CONSTRAINT IF EXISTS sales_lead_followups_outcome_check;
ALTER TABLE public.sales_lead_followups ADD CONSTRAINT sales_lead_followups_outcome_check CHECK (outcome = ANY (ARRAY[
  'note','no_answer','busy','interested','showroom_visit','quotation_requested','not_interested',
  'confirmed','advance_received','measurement_assigned','measurement_done']));

insert into public.pipeline_routes (key, enabled, locked) values
  ('lead_measurement', true, false),
  ('social_chat_lead', false, false)
ON CONFLICT (key) DO NOTHING;

-- Is this quotation still only a lead (not confirmed by the customer)?
CREATE OR REPLACE FUNCTION public.quotation_still_open(q public.quotations)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT q.deleted_at IS NULL AND coalesce(q.status, 'drafted') = 'drafted'
     AND coalesce(q.commercial_status, '') NOT IN ('confirmed', 'payment_pending', 'closed', 'delivered')
     AND coalesce(q.document_type, 'quotation') <> 'po'
$$;

-- Output Books quotation -> an OPEN lead with the quotation held behind it.
CREATE OR REPLACE FUNCTION public.link_ob_quote_lead(p_quotation_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  q public.quotations%ROWTYPE;
  v_norm text; v_lead uuid; v_status text; v_summary text; v_photo text;
BEGIN
  SELECT * INTO q FROM public.quotations WHERE id = p_quotation_id;
  IF NOT FOUND OR q.ob_trans_id IS NULL THEN RETURN NULL; END IF;
  SELECT string_agg(i.description || ' ×' || trim(to_char(i.quantity, 'FM999990.##')), ', ' ORDER BY i.display_order),
         (array_agg(coalesce(nullif(i.item_image_url, ''), i.catalog_image_url) ORDER BY i.display_order)
            FILTER (WHERE coalesce(nullif(i.item_image_url, ''), i.catalog_image_url) IS NOT NULL))[1]
    INTO v_summary, v_photo
    FROM public.quotation_items i WHERE i.quotation_id = q.id AND NOT i.ob_removed;
  v_summary := left('Output Books ' || coalesce(q.ob_quote_no, '') || ' · ' || coalesce(v_summary, '')
                    || ' · ₹' || to_char(q.total, 'FM99,99,99,999'), 500);

  SELECT id, status INTO v_lead, v_status FROM public.sales_leads WHERE converted_quotation_id = q.id LIMIT 1;
  IF v_lead IS NOT NULL THEN
    UPDATE public.sales_leads
       SET requirement = v_summary, item_image_url = coalesce(v_photo, item_image_url), updated_at = now()
     WHERE id = v_lead AND status IN ('pending', 'contacted', 'converted');
    -- A lead that is still open keeps its quotation out of Quotations & Orders.
    IF v_status IN ('pending', 'contacted') AND public.quotation_still_open(q) AND NOT q.held_in_lead THEN
      UPDATE public.quotations SET held_in_lead = true WHERE id = q.id;
    END IF;
    RETURN v_lead;
  END IF;

  IF NOT public.quotation_still_open(q) THEN
    -- Already confirmed in the website: record it as a converted lead, as before.
    INSERT INTO public.sales_leads (lead_code, customer_name, customer_phone, customer_place, requirement,
                                    item_image_url, source, status, converted_quotation_id, converted_at)
    VALUES (public.next_lead_code(), q.party_name, nullif(q.party_phone, ''),
            nullif(nullif(q.party_place, '-'), 'NA'), v_summary, v_photo, 'walkin', 'converted', q.id, now())
    RETURNING id INTO v_lead;
    RETURN v_lead;
  END IF;

  UPDATE public.quotations SET held_in_lead = true WHERE id = q.id;
  v_norm := right(regexp_replace(coalesce(q.party_phone, ''), '\D', '', 'g'), 10);
  IF length(v_norm) = 10 THEN
    SELECT id INTO v_lead FROM public.sales_leads
     WHERE converted_quotation_id IS NULL AND deleted_at IS NULL AND status IN ('pending', 'contacted') AND phone_norm = v_norm
     ORDER BY created_at DESC LIMIT 1;
    IF v_lead IS NOT NULL THEN
      UPDATE public.sales_leads
         SET status = 'contacted', stage = 'quotation', converted_quotation_id = q.id,
             requirement = v_summary, item_image_url = coalesce(v_photo, item_image_url),
             next_follow_up_at = CASE WHEN next_follow_up_at IS NULL OR next_follow_up_at < now()
                                      THEN public.next_ist_slot(2) ELSE next_follow_up_at END,
             updated_at = now()
       WHERE id = v_lead;
      RETURN v_lead;
    END IF;
  END IF;
  INSERT INTO public.sales_leads (lead_code, customer_name, customer_phone, customer_place, requirement,
                                  item_image_url, source, status, stage, converted_quotation_id, next_follow_up_at)
  VALUES (public.next_lead_code(), q.party_name, nullif(q.party_phone, ''),
          nullif(nullif(q.party_place, '-'), 'NA'), v_summary, v_photo,
          'walkin', 'contacted', 'quotation', q.id, public.next_ist_slot(2))
  RETURNING id INTO v_lead;
  RETURN v_lead;
END $$;
REVOKE ALL ON FUNCTION public.link_ob_quote_lead(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_ob_quote_lead(uuid) TO service_role;

-- A quotation typed on the website (Quotations page, bulk create, measurement) -> open lead, quotation held.
CREATE OR REPLACE FUNCTION public.link_quote_lead(p_quotation_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.quotations%ROWTYPE; v_lead uuid; v_norm text; v_open boolean;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff') OR public.has_role(auth.uid(), 'measurement_staff')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  SELECT * INTO q FROM public.quotations WHERE id = p_quotation_id AND deleted_at IS NULL;
  IF NOT FOUND OR coalesce(q.document_type, 'quotation') = 'po' THEN RETURN NULL; END IF;
  SELECT id INTO v_lead FROM public.sales_leads WHERE converted_quotation_id = q.id LIMIT 1;
  IF v_lead IS NOT NULL THEN RETURN v_lead; END IF;
  v_open := public.quotation_still_open(q);
  IF v_open THEN UPDATE public.quotations SET held_in_lead = true WHERE id = q.id; END IF;
  v_norm := right(regexp_replace(coalesce(q.party_phone, ''), '\D', '', 'g'), 10);
  IF length(v_norm) = 10 THEN
    SELECT id INTO v_lead FROM public.sales_leads
     WHERE converted_quotation_id IS NULL AND deleted_at IS NULL AND status IN ('pending', 'contacted') AND phone_norm = v_norm
     ORDER BY created_at DESC LIMIT 1;
    IF v_lead IS NOT NULL THEN
      UPDATE public.sales_leads
         SET status = CASE WHEN v_open THEN 'contacted' ELSE 'converted' END,
             stage = CASE WHEN v_open THEN 'quotation' ELSE stage END,
             converted_quotation_id = q.id,
             converted_at = CASE WHEN v_open THEN NULL ELSE now() END, updated_at = now()
       WHERE id = v_lead;
      RETURN v_lead;
    END IF;
  END IF;
  INSERT INTO public.sales_leads (lead_code, customer_name, customer_phone, customer_place, requirement, source, status, stage,
                                  converted_quotation_id, converted_at, next_follow_up_at, assigned_to, created_by)
  VALUES (public.next_lead_code(), q.party_name, nullif(q.party_phone, ''), nullif(nullif(q.party_place, '-'), 'NA'),
          coalesce(nullif(q.notes, ''), 'Quotation ' || coalesce(q.quotation_id, '')), 'walkin',
          CASE WHEN v_open THEN 'contacted' ELSE 'converted' END, CASE WHEN v_open THEN 'quotation' ELSE NULL END,
          q.id, CASE WHEN v_open THEN NULL ELSE now() END, CASE WHEN v_open THEN public.next_ist_slot(1) ELSE NULL END,
          CASE WHEN v_open THEN auth.uid() ELSE NULL END, auth.uid())
  RETURNING id INTO v_lead;
  RETURN v_lead;
END $$;
REVOKE ALL ON FUNCTION public.link_quote_lead(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_quote_lead(uuid) TO authenticated;

-- Lead -> Quotation only once the customer has confirmed (or paid an advance).
CREATE OR REPLACE FUNCTION public.convert_sales_lead_to_quotation(p_lead_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE l public.sales_leads%ROWTYPE; qid text; q uuid; salesman text; held public.quotations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin'::public.app_role) OR public.has_role(auth.uid(),'staff'::public.app_role)) THEN
    RAISE EXCEPTION 'Not authorized to convert leads';
  END IF;
  SELECT * INTO l FROM public.sales_leads WHERE id=p_lead_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','lead_not_found'); END IF;
  IF l.converted_quotation_id IS NOT NULL THEN
    SELECT * INTO held FROM public.quotations WHERE id = l.converted_quotation_id;
    IF NOT FOUND OR NOT held.held_in_lead OR l.status NOT IN ('pending','contacted') THEN
      RETURN jsonb_build_object('ok',true,'quotation_id',l.converted_quotation_id,'already_converted',true);
    END IF;
  ELSIF l.status NOT IN ('pending','contacted') THEN
    RETURN jsonb_build_object('ok',false,'error','Reopen this lead before creating a quotation');
  END IF;
  IF NOT public.pipeline_route_on('lead_direct_quote') AND NOT EXISTS (
       SELECT 1 FROM public.sales_lead_followups f WHERE f.lead_id = p_lead_id
        AND f.outcome IN ('confirmed','advance_received')) THEN
    RETURN jsonb_build_object('ok',false,'error','confirm_needed');
  END IF;
  IF l.converted_quotation_id IS NOT NULL THEN
    UPDATE public.quotations SET held_in_lead = false, updated_at = now() WHERE id = l.converted_quotation_id;
    UPDATE public.sales_leads SET status='converted', converted_at=now(), updated_at=now() WHERE id=p_lead_id;
    RETURN jsonb_build_object('ok',true,'quotation_id',l.converted_quotation_id,'quotation_code',held.quotation_id,'already_converted',false,'released',true);
  END IF;
  SELECT display_name INTO salesman FROM public.profiles WHERE user_id=l.assigned_to;
  qid := public.next_quotation_id(l.customer_name,l.customer_place);
  INSERT INTO public.quotations(quotation_id,party_name,party_place,party_phone,notes,salesperson_name,created_by,lead_type,enquiry_type,status,pipeline_stage,commercial_status)
  VALUES(qid,l.customer_name,COALESCE(l.customer_place,''),l.customer_phone,l.requirement,salesman,auth.uid(),'lead',l.enquiry_type,'drafted',2,'quote_preparation') RETURNING id INTO q;
  IF COALESCE(l.requirement,'') <> '' OR l.item_image_url IS NOT NULL THEN
    INSERT INTO public.quotation_items(quotation_id,display_order,description,item_image_url,quantity,unit_price,amount,fulfillment_route)
    VALUES(q,1,COALESCE(NULLIF(l.requirement,''),'Customer requirement'),l.item_image_url,1,COALESCE(l.suggested_amount,0),COALESCE(l.suggested_amount,0),'custom');
  END IF;
  UPDATE public.sales_leads SET status='converted',converted_quotation_id=q,converted_at=now(),updated_at=now() WHERE id=p_lead_id;
  RETURN jsonb_build_object('ok',true,'quotation_id',q,'quotation_code',qid,'already_converted',false);
END $$;

-- A quotation draft for a lead that is not confirmed yet (to price it, share it, or send for measurement).
CREATE OR REPLACE FUNCTION public.lead_quotation_draft(p_lead_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.sales_leads%ROWTYPE; qid text; q uuid; salesman text;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'admin'::public.app_role) OR public.has_role(auth.uid(),'staff'::public.app_role)) THEN
    RAISE EXCEPTION 'Office access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO l FROM public.sales_leads WHERE id=p_lead_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found'; END IF;
  IF l.converted_quotation_id IS NOT NULL THEN RETURN l.converted_quotation_id; END IF;
  IF l.status NOT IN ('pending','contacted') THEN RAISE EXCEPTION 'Reopen this lead first'; END IF;
  SELECT display_name INTO salesman FROM public.profiles WHERE user_id=l.assigned_to;
  qid := public.next_quotation_id(l.customer_name, coalesce(l.customer_place,''));
  INSERT INTO public.quotations(quotation_id,party_name,party_place,party_phone,notes,salesperson_name,created_by,lead_type,enquiry_type,status,pipeline_stage,commercial_status,held_in_lead)
  VALUES(qid,l.customer_name,COALESCE(l.customer_place,''),l.customer_phone,l.requirement,salesman,auth.uid(),'lead',l.enquiry_type,'drafted',2,'quote_preparation',true) RETURNING id INTO q;
  INSERT INTO public.quotation_items(quotation_id,display_order,description,item_image_url,quantity,unit_price,amount,fulfillment_route)
  VALUES(q,1,COALESCE(NULLIF(l.requirement,''),'Customer requirement'),l.item_image_url,1,COALESCE(l.suggested_amount,0),COALESCE(l.suggested_amount,0),'custom');
  UPDATE public.sales_leads SET status='contacted', stage='quotation', converted_quotation_id=q, updated_at=now() WHERE id=p_lead_id;
  RETURN q;
END $$;
REVOKE ALL ON FUNCTION public.lead_quotation_draft(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lead_quotation_draft(uuid) TO authenticated;

-- Measurement from a lead: every item of its (held) quotation goes to the measurement staff.
CREATE OR REPLACE FUNCTION public.assign_lead_measurement(p_lead_id uuid, staff_id uuid, route_id uuid, visit_on date)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q uuid; ids uuid[]; task uuid;
BEGIN
  IF NOT public.pipeline_route_on('lead_measurement') THEN
    RAISE EXCEPTION 'ഈ വഴി Pipeline map-ൽ off ആണ് (Lead → Measurement)';
  END IF;
  q := public.lead_quotation_draft(p_lead_id);
  SELECT array_agg(id ORDER BY display_order) INTO ids FROM public.quotation_items
   WHERE quotation_id = q AND NOT coalesce(ob_removed, false);
  IF ids IS NULL THEN RAISE EXCEPTION 'Quotation has no items to measure'; END IF;
  task := private.assign_item_measurement(q, staff_id, ids, route_id, visit_on);
  UPDATE public.measurement_tasks SET lead_id = p_lead_id WHERE id = task;
  INSERT INTO public.sales_lead_followups(lead_id, outcome, note, created_by)
  VALUES (p_lead_id, 'measurement_assigned',
          'Measurement-ന് കൊടുത്തു: ' || coalesce((SELECT display_name FROM public.profiles WHERE user_id = staff_id), 'staff')
          || coalesce(' · ' || to_char(visit_on, 'DD Mon'), ''), auth.uid());
  RETURN task;
END $$;
REVOKE ALL ON FUNCTION public.assign_lead_measurement(uuid, uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_lead_measurement(uuid, uuid, uuid, date) TO authenticated;

-- Measurement done -> the lead (or the quotation's lead) hears about it and is due for a call now.
CREATE OR REPLACE FUNCTION public.measurement_done_tells_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_lead uuid;
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    v_lead := NEW.lead_id;
    IF v_lead IS NULL AND NEW.draft_quotation_id IS NOT NULL THEN
      SELECT id INTO v_lead FROM public.sales_leads WHERE converted_quotation_id = NEW.draft_quotation_id
         AND status IN ('pending','contacted') AND deleted_at IS NULL LIMIT 1;
    END IF;
    IF v_lead IS NOT NULL THEN
      INSERT INTO public.sales_lead_followups(lead_id, outcome, note, created_by)
      VALUES (v_lead, 'measurement_done', left('അളവ് കിട്ടി' || coalesce(': ' || nullif(NEW.completion_note, ''), ''), 2000), NEW.assigned_to);
      UPDATE public.sales_leads SET next_follow_up_at = now(), updated_at = now() WHERE id = v_lead AND status IN ('pending','contacted');
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_measurement_done_tells_lead ON public.measurement_tasks;
CREATE TRIGGER trg_measurement_done_tells_lead AFTER UPDATE OF status ON public.measurement_tasks
  FOR EACH ROW EXECUTE FUNCTION public.measurement_done_tells_lead();
REVOKE ALL ON FUNCTION public.measurement_done_tells_lead() FROM PUBLIC, anon, authenticated;

-- Quotation follow-ups only for real quotations; a held one is followed up from its lead.
CREATE OR REPLACE FUNCTION public.quotation_auto_followup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.commercial_status = 'quote_sent' AND NOT NEW.held_in_lead
     AND (TG_OP = 'INSERT' OR OLD.commercial_status IS DISTINCT FROM 'quote_sent')
     AND NEW.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.quotation_followups f WHERE f.quotation_id = NEW.id AND f.status = 'pending') THEN
    INSERT INTO public.quotation_followups (quotation_id, scheduled_for, status, note, created_by)
    VALUES (NEW.id,
            ((date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '2 days 10 hours 30 minutes') AT TIME ZONE 'Asia/Kolkata'),
            'pending', 'Auto: quotation sent — call the customer', auth.uid());
  END IF;
  RETURN NEW;
END $$;

-- Confirm Order on a held quotation = the customer confirmed: the lead is won and the quotation moves to Quotations.
-- A held quotation is never "confirmed" just because its stage moved (measurement done / priced).
CREATE OR REPLACE FUNCTION public.quotation_confirm_converts_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE now_conf boolean; was_conf boolean;
BEGIN
  IF NEW.held_in_lead THEN
    now_conf := coalesce(NEW.status, '') IN ('completed', 'delivered')
             OR coalesce(NEW.commercial_status, '') IN ('confirmed', 'payment_pending', 'closed', 'delivered');
    was_conf := coalesce(OLD.status, '') IN ('completed', 'delivered')
             OR coalesce(OLD.commercial_status, '') IN ('confirmed', 'payment_pending', 'closed', 'delivered');
  ELSE
    now_conf := coalesce(NEW.status, '') IN ('finalized', 'completed', 'delivered')
             OR coalesce(NEW.commercial_status, '') IN ('confirmed', 'payment_pending', 'closed', 'delivered');
    was_conf := coalesce(OLD.status, '') IN ('finalized', 'completed', 'delivered')
             OR coalesce(OLD.commercial_status, '') IN ('confirmed', 'payment_pending', 'closed', 'delivered');
  END IF;
  IF now_conf AND NOT was_conf THEN
    UPDATE public.sales_leads SET status = 'converted', converted_at = coalesce(converted_at, now()), updated_at = now()
     WHERE converted_quotation_id = NEW.id AND status IN ('pending', 'contacted');
    IF NEW.held_in_lead THEN
      UPDATE public.quotations SET held_in_lead = false WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- While a quotation waits behind its lead, a stage move (measurement done, priced) keeps it a draft.
CREATE OR REPLACE FUNCTION public.quotations_sync_status_from_stage()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status = 'rejected' THEN RETURN NEW; END IF;
  IF NEW.pipeline_stage IS DISTINCT FROM OLD.pipeline_stage THEN
    IF NEW.pipeline_stage >= 7 AND NEW.status IS DISTINCT FROM 'delivered' THEN
      NEW.status := 'delivered';
    ELSIF NEW.pipeline_stage >= 3 AND NEW.status = 'drafted' AND NOT NEW.held_in_lead THEN
      NEW.status := 'finalized';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.set_quotation_stage(uuid,smallint,app_role,text,text)'::regprocedure);
  IF position('held_in_lead' in d) = 0 THEN
    IF position('SELECT pipeline_stage, status INTO _current, _status' in d) = 0
       OR position('ELSIF _stage >= 3 AND _status = ''drafted'' THEN' in d) = 0 THEN
      RAISE EXCEPTION 'set_quotation_stage anchor not found';
    END IF;
    d := replace(d, 'ELSIF _stage >= 3 AND _status = ''drafted'' THEN',
      'ELSIF _stage >= 3 AND _status = ''drafted'' AND NOT coalesce((SELECT held_in_lead FROM public.quotations WHERE id = _quotation_id), false) THEN');
    EXECUTE d;
  END IF;
END $$;

-- New Output Books quotations are held behind their lead from the start.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.sync_ob_quotations(jsonb)'::regprocedure);
  IF position('held_in_lead' in d) = 0 THEN
    IF position('gst_percent, ob_trans_id, ob_quote_no, ob_updated_on, ob_synced_at)' in d) = 0
       OR position('oq->>''updated_on'', now())' in d) = 0 THEN
      RAISE EXCEPTION 'sync_ob_quotations anchor not found';
    END IF;
    d := replace(d, 'gst_percent, ob_trans_id, ob_quote_no, ob_updated_on, ob_synced_at)',
                    'gst_percent, ob_trans_id, ob_quote_no, ob_updated_on, ob_synced_at, held_in_lead)');
    d := replace(d, 'oq->>''updated_on'', now())', 'oq->>''updated_on'', now(), true)');
    EXECUTE d;
  END IF;
END $$;

-- Social chats: no lead just for chatting (route social_chat_lead, off). Messages are still logged for the inbox.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.dm_upsert_lead(text,text,text,text)'::regprocedure);
  IF position('social_chat_lead' in d) = 0 THEN
    IF position('if sid is null or txt is null then return null; end if;' in d) = 0 THEN RAISE EXCEPTION 'dm_upsert_lead anchor'; END IF;
    d := replace(d, 'if sid is null or txt is null then return null; end if;',
      'if sid is null or txt is null then return null; end if;' || E'\n' ||
      '  if not public.pipeline_route_on(''social_chat_lead'') then return null; end if;');
    EXECUTE d;
  END IF;
  d := pg_get_functiondef('public.whatsapp_message_auto_lead()'::regprocedure);
  IF position('social_chat_lead' in d) = 0 THEN
    IF position('IF public.phone_is_known_contact(NEW.phone) THEN RETURN NEW; END IF;' in d) = 0 THEN RAISE EXCEPTION 'whatsapp anchor'; END IF;
    d := replace(d, 'IF public.phone_is_known_contact(NEW.phone) THEN RETURN NEW; END IF;',
      'IF public.phone_is_known_contact(NEW.phone) THEN RETURN NEW; END IF;' || E'\n' ||
      '    IF NOT public.pipeline_route_on(''social_chat_lead'') THEN RETURN NEW; END IF;');
    EXECUTE d;
  END IF;
END $$;

-- Open quotations (drafts nobody confirmed) go back behind their lead. Saved first so it can be undone.
CREATE TABLE IF NOT EXISTS public.backup_leads_first_20261231 AS
  SELECT l.id AS lead_id, l.status, l.stage, l.converted_at, l.next_follow_up_at, q.id AS quotation_id, q.held_in_lead, now() AS saved_at
    FROM public.sales_leads l JOIN public.quotations q ON q.id = l.converted_quotation_id
   WHERE l.deleted_at IS NULL AND l.status = 'converted' AND public.quotation_still_open(q);
ALTER TABLE public.backup_leads_first_20261231 ENABLE ROW LEVEL SECURITY;
UPDATE public.quotations q SET held_in_lead = true
  FROM public.backup_leads_first_20261231 b WHERE q.id = b.quotation_id;
UPDATE public.sales_leads l
   SET status = 'contacted', stage = 'quotation', converted_at = NULL,
       next_follow_up_at = coalesce(l.next_follow_up_at, public.next_ist_slot(1)), updated_at = now()
  FROM public.backup_leads_first_20261231 b WHERE l.id = b.lead_id;
