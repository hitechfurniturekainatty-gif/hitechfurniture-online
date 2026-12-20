-- Harshid 20 Dec: a lead that became a quotation lives only in Quotations, not in the Leads list.
-- Old statuses saved in public.backup_sales_leads_status_20261220. link_ob_quote_lead now marks the lead converted.
-- (Applied live as migration leads_linked_to_quote_are_converted; see that migration for the full function body.)
CREATE TABLE IF NOT EXISTS public.backup_sales_leads_status_20261220 AS
  SELECT id, status, converted_at, next_follow_up_at, stage, now() AS saved_at FROM public.sales_leads
   WHERE converted_quotation_id IS NOT NULL AND status IN ('pending','contacted');
ALTER TABLE public.backup_sales_leads_status_20261220 ENABLE ROW LEVEL SECURITY;
UPDATE public.sales_leads SET status = 'converted', converted_at = coalesce(converted_at, updated_at, now()), updated_at = now()
 WHERE converted_quotation_id IS NOT NULL AND status IN ('pending','contacted') AND deleted_at IS NULL;
