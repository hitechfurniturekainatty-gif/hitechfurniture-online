-- Worker hands over 2 days before the customer's delivery date (not earlier than today).
CREATE OR REPLACE FUNCTION private.set_job_work_due_from_quotation()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
begin
  if new.due_at is null and new.quotation_id is not null then
    select case
      when q.expected_delivery_date is null then null
      else ((greatest((q.expected_delivery_date - 2)::date, (now() at time zone 'Asia/Kolkata')::date) + time '18:00') at time zone 'Asia/Kolkata')
    end
    into new.due_at
    from public.quotations q
    where q.id = new.quotation_id;
  end if;
  return new;
end;
$function$;
