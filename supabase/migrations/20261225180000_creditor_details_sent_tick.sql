-- 25 Dec 2026: staff tick "details sent to creditor" for each quotation + creditor, so a job
-- given to a creditor is never left unsent. Who ticked and when is saved. Nothing is deleted;
-- an undo only clears the tick.
alter table public.supplier_orders add column if not exists details_sent_at timestamptz;
alter table public.supplier_orders add column if not exists details_sent_by uuid;

create or replace function public.mark_creditor_details_sent(p_quote uuid, p_supplier text, p_sent boolean default true)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if auth.uid() is null or not (public.has_role(auth.uid(),'admin'::public.app_role) or public.has_role(auth.uid(),'staff'::public.app_role)) then
    raise exception 'Only office staff can mark creditor details as sent';
  end if;
  update public.supplier_orders so
     set details_sent_at = case when p_sent then coalesce(so.details_sent_at, now()) else null end,
         details_sent_by = case when p_sent then coalesce(so.details_sent_by, auth.uid()) else null end,
         updated_at = now()
   where so.quotation_id is not distinct from p_quote
     and lower(btrim(so.supplier_name)) = lower(btrim(p_supplier))
     and so.status in ('ordered','received');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mark_creditor_details_sent(uuid, text, boolean) from public, anon;
grant execute on function public.mark_creditor_details_sent(uuid, text, boolean) to authenticated;

-- Morning reminder to staff (with the due-soon reminders): jobs given to a creditor whose
-- details are not ticked as sent yet. Staff only; nothing goes to the creditor.
create or replace function public.check_creditor_details_unsent()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_n int := 0; r record;
begin
  for r in
    select so.supplier_name, count(distinct so.quotation_id) as quotes, count(*) as items,
           string_agg(distinct coalesce(split_part(q.quotation_id, ' /', 1), 'Stock'), ', ') as list
      from public.supplier_orders so
      left join public.quotations q on q.id = so.quotation_id
     where so.status = 'ordered' and so.details_sent_at is null
     group by so.supplier_name
  loop
    if exists (select 1 from public.pipeline_notifications n
                where n.source_type = 'creditor_details' and n.title like '%' || r.supplier_name
                  and (n.created_at at time zone 'Asia/Kolkata')::date = v_today) then
      continue;
    end if;
    insert into public.pipeline_notifications(quotation_id, stage, target_role, source_type, source_id, title, body)
    values (null, 4, 'staff'::public.app_role, 'creditor_details', null,
            '📤 Creditor-ന് details അയച്ചോ? · ' || r.supplier_name,
            r.items || ' item (' || left(r.list, 200) || ') details അയച്ചതായി tick ചെയ്തിട്ടില്ല. Order PDF / WhatsApp അയച്ച ശേഷം Supplier Orders → By creditor-ൽ "Details അയച്ചു" tick ചെയ്യുക.');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.check_creditor_details_unsent() from public, anon, authenticated;
select cron.schedule('check_creditor_details_unsent', '36 4 * * *', 'select public.check_creditor_details_unsent()');
