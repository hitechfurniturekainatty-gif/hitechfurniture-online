-- A custom item bought from a supplier counts as warehouse-ready once its supplier order is marked Received.
-- Old view text is kept in public.backup_view_defs_20261215.
-- (Applied live through the Supabase MCP; this file mirrors it.)
create or replace view public.warehouse_order_items as
 SELECT i.id, i.quotation_id, i.description, i.quantity, i.fulfillment_route, i.item_image_url, i.catalog_image_url, i.measurement_image_url, i.item_notes, i.dispatched_at, i.delivered_at,
    q.quotation_id AS quotation_number, q.party_name, q.party_place, q.party_phone, q.party_address, q.delivery_place, q.delivery_route_id, q.expected_delivery_date, q.advance_amount, q.total,
    GREATEST(COALESCE(q.total, 0::numeric) - COALESCE(q.advance_amount, 0::numeric), 0::numeric) AS balance_to_collect,
    q.status AS quotation_status, q.pipeline_stage, q.dispatch_vehicle, q.dispatch_vehicle_number, q.dispatch_driver_name, q.dispatch_driver_phone, q.commercial_status,
    (q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5 AS order_confirmed,
    CASE
      WHEN NOT ((q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5) THEN false
      WHEN i.fulfillment_route = 'ready_stock' THEN true
      WHEN EXISTS (SELECT 1 FROM supplier_orders so WHERE so.quotation_item_id = i.id AND so.status = 'received') THEN true
      WHEN i.fulfillment_route = 'custom' THEN (EXISTS (SELECT 1 FROM job_work_orders j WHERE j.quotation_id = i.quotation_id AND j.deleted_at IS NULL AND (i.id = ANY (COALESCE(j.item_ids, ARRAY[]::uuid[]))) AND ((j.warehouse_status = ANY (ARRAY['in_warehouse','ready_to_pack','ready_for_dispatch','dispatched'])) OR (j.status = ANY (ARRAY['ready','delivered'])))))
      ELSE false
    END AS warehouse_ready,
    CASE
      WHEN NOT ((q.status = ANY (ARRAY['finalized','delivered','completed'])) OR (q.commercial_status = ANY (ARRAY['confirmed','delivered','payment_pending','closed'])) OR COALESCE(q.pipeline_stage::integer, 1) >= 5) THEN 'Awaiting Order Confirmation'
      WHEN i.fulfillment_route = 'ready_stock' THEN 'Ready Stock'
      WHEN EXISTS (SELECT 1 FROM supplier_orders so WHERE so.quotation_item_id = i.id AND so.status = 'received') THEN 'Supplier · Received'
      WHEN (EXISTS (SELECT 1 FROM job_work_orders j WHERE j.quotation_id = i.quotation_id AND j.deleted_at IS NULL AND (i.id = ANY (COALESCE(j.item_ids, ARRAY[]::uuid[]))) AND ((j.warehouse_status = ANY (ARRAY['in_warehouse','ready_to_pack','ready_for_dispatch','dispatched'])) OR (j.status = ANY (ARRAY['ready','delivered']))))) THEN 'Custom · Production Complete'
      ELSE 'Custom · In Production'
    END AS readiness_label
   FROM quotation_items i JOIN quotations q ON q.id = i.quotation_id
  WHERE q.deleted_at IS NULL;
