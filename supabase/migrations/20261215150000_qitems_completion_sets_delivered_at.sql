-- When every item of a quotation is delivered (e.g. from the delivery team's My Trips),
-- also stamp quotations.delivered_at so the Order Board moves it to "Completed".
CREATE OR REPLACE FUNCTION public.quotation_items_check_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _qid UUID;
  _total INT;
  _delivered INT;
  _last timestamptz;
  _status TEXT;
  _dat timestamptz;
BEGIN
  _qid := COALESCE(NEW.quotation_id, OLD.quotation_id);
  IF _qid IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE delivered_at IS NOT NULL), max(delivered_at)
    INTO _total, _delivered, _last
  FROM public.quotation_items
  WHERE quotation_id = _qid;

  SELECT status, delivered_at INTO _status, _dat FROM public.quotations WHERE id = _qid;

  IF _total > 0 AND _delivered = _total AND (_status IS DISTINCT FROM 'delivered' OR _dat IS NULL) THEN
    UPDATE public.quotations
       SET status = 'delivered',
           delivered_at = coalesce(delivered_at, _last, now()),
           pipeline_stage = GREATEST(coalesce(pipeline_stage, 1), 6)::smallint,
           updated_at = now()
     WHERE id = _qid;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;
