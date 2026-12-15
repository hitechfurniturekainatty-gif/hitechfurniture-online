-- Shared quotation link shows the quotation as an A4 page.
-- Adds the header and totals fields the A4 page needs (date, delivery date,
-- address, subtotal, discount, GST, terms, seal) and each item's notes.
-- Additive only: every key returned before is still returned, unchanged.
-- No cost price or internal field is exposed.
CREATE OR REPLACE FUNCTION public.get_shared_quotation(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  q_row public.quotations%ROWTYPE;
  items jsonb;
BEGIN
  SELECT * INTO q_row FROM public.quotations WHERE share_token = p_token AND deleted_at IS NULL LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', i.id, 'description', i.description, 'quantity', i.quantity,
           'measurement', i.measurement, 'item_image_url', i.item_image_url,
           'measurement_image_url', i.measurement_image_url, 'catalog_text', i.catalog_text,
           'catalog_image_url', i.catalog_image_url, 'sketch_url', i.sketch_url,
           'site_photos', i.site_photos, 'unit_price', i.unit_price, 'total_price', i.amount,
           'fulfillment_route', i.fulfillment_route,
           'item_notes', i.item_notes)
         ORDER BY i.display_order NULLS LAST, i.created_at), '[]'::jsonb)
    INTO items
    FROM public.quotation_items i WHERE i.quotation_id = q_row.id;

  RETURN jsonb_build_object(
    'quotation', jsonb_build_object(
      'id', q_row.id, 'quotation_id', q_row.quotation_id, 'party_name', q_row.party_name,
      'party_phone', q_row.party_phone, 'party_place', q_row.party_place, 'status', q_row.status,
      'total_amount', q_row.total, 'advance_amount', q_row.advance_amount, 'notes', q_row.notes,
      'updated_at', q_row.updated_at,
      'commercial_status', q_row.commercial_status,
      'customer_approved_at', q_row.customer_approved_at,
      'quotation_date', q_row.quotation_date,
      'expected_delivery_date', q_row.expected_delivery_date,
      'party_address', q_row.party_address,
      'subtotal', q_row.subtotal,
      'discount_amount', q_row.discount_amount,
      'gst_percent', q_row.gst_percent,
      'gst_amount', q_row.gst_amount,
      'terms', q_row.terms,
      'show_seal_sign', q_row.show_seal_sign),
    'items', items);
END;
$function$;
