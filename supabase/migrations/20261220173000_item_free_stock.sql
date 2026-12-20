-- Free shop stock for one quotation line: stock minus pieces held by other confirmed, undelivered orders.
CREATE OR REPLACE FUNCTION public.item_free_stock(p_item_id uuid)
RETURNS TABLE(in_stock numeric, held_by_others numeric, free numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH me AS (SELECT id, product_id FROM public.quotation_items WHERE id = p_item_id AND product_id IS NOT NULL),
  others AS (
    SELECT coalesce(sum(public.qi_shop_qty(qi.id)), 0)::numeric AS held
      FROM public.quotation_items qi JOIN public.quotations q ON q.id = qi.quotation_id
     WHERE qi.product_id = (SELECT product_id FROM me) AND qi.id <> p_item_id AND qi.delivered_at IS NULL
       AND q.deleted_at IS NULL AND coalesce(q.document_type, 'quotation') <> 'po'
       AND q.status NOT IN ('rejected', 'delivered', 'drafted'))
  SELECT greatest(coalesce(p.stock_quantity, 0), 0)::numeric, o.held,
         greatest(coalesce(p.stock_quantity, 0) - o.held, 0)::numeric
    FROM me JOIN public.products p ON p.id = me.product_id CROSS JOIN others o
   WHERE public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'staff')
      OR public.has_role(auth.uid(), 'measurement_staff') OR public.has_role(auth.uid(), 'warehouse')
$$;
GRANT EXECUTE ON FUNCTION public.item_free_stock(uuid) TO authenticated;
