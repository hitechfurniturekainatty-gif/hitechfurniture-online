-- Stock to buy: ready-stock products that confirmed customer orders need, where the
-- Output Books stock plus what is already ordered from suppliers is not enough.
-- Read-only helper for Supplier Orders > Not ordered yet. Changes no data.
CREATE OR REPLACE FUNCTION public.stock_items_to_buy()
RETURNS TABLE(product_id uuid, product_name text, product_code text, image_url text,
              needed numeric, in_stock numeric, on_order numeric, short numeric,
              orders jsonb, first_delivery date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  WITH lines AS (
    SELECT qi.product_id, q.id AS qid, q.quotation_id AS code, q.party_name,
           greatest(coalesce(qi.quantity, 1) - coalesce(qi.cancelled_qty, 0), 0)::numeric AS qty,
           q.expected_delivery_date::date AS due
      FROM public.quotation_items qi
      JOIN public.quotations q ON q.id = qi.quotation_id
     WHERE q.deleted_at IS NULL
       AND coalesce(q.document_type, 'quotation') <> 'po'
       AND coalesce(q.status, '') NOT IN ('rejected', 'delivered')
       AND (coalesce(q.status, '') IN ('finalized', 'completed')
            OR coalesce(q.commercial_status, '') IN ('confirmed', 'payment_pending'))
       AND qi.product_id IS NOT NULL
       AND coalesce(qi.fulfillment_route, 'ready_stock') = 'ready_stock'
       AND coalesce(qi.stock_decision, '') <> 'custom'
       AND qi.delivered_at IS NULL),
  need AS (
    SELECT product_id, sum(qty) AS needed, min(due) AS first_delivery,
           jsonb_agg(jsonb_build_object('quotation_id', qid, 'code', code, 'party', party_name, 'qty', qty, 'due', due)
                     ORDER BY due NULLS LAST) AS orders
      FROM lines WHERE qty > 0 GROUP BY product_id),
  ordered AS (
    SELECT so.product_id, sum(so.qty)::numeric AS on_order
      FROM public.supplier_orders so
     WHERE so.status = 'ordered' AND so.product_id IS NOT NULL
     GROUP BY so.product_id)
  SELECT n.product_id, p.product_name, p.product_code, p.primary_image_url,
         n.needed, greatest(coalesce(p.stock_quantity, 0), 0)::numeric, coalesce(o.on_order, 0),
         n.needed - greatest(coalesce(p.stock_quantity, 0), 0) - coalesce(o.on_order, 0),
         n.orders, n.first_delivery
    FROM need n
    JOIN public.products p ON p.id = n.product_id
    LEFT JOIN ordered o ON o.product_id = n.product_id
   WHERE (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)
          OR public.has_role(auth.uid(), 'warehouse'::public.app_role))
     AND n.needed > greatest(coalesce(p.stock_quantity, 0), 0) + coalesce(o.on_order, 0)
   ORDER BY n.first_delivery NULLS LAST, p.product_name;
$$;
REVOKE ALL ON FUNCTION public.stock_items_to_buy() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stock_items_to_buy() TO authenticated, service_role;
