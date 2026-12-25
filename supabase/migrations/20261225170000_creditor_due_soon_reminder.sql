-- 25 Dec 2026: remind staff to call a creditor before the promised date, not only after it
-- has passed. Once a day, per creditor: items due in 2 days, and items due today.
-- (Items already late keep their own "Supplier late" alert from check_supplier_orders.)
-- Staff only; nothing is sent to the creditor. Staff send the WhatsApp reminder themselves
-- from Supplier Orders → By creditor.
create or replace function public.check_supplier_due_soon()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_n int := 0; r record;
begin
  for r in
    select so.supplier_name,
           case when so.expected_on = v_today then 'today' else 'soon' end as kind,
           count(*) as n,
           string_agg(left(coalesce(nullif(so.item_text,''), qi.description, p.product_name, 'Item'), 40)
                      || coalesce(' (' || split_part(q.quotation_id, ' /', 1) || ')', ''), ', ' order by so.expected_on) as list
      from public.supplier_orders so
      left join public.quotation_items qi on qi.id = so.quotation_item_id
      left join public.products p on p.id = so.product_id
      left join public.quotations q on q.id = so.quotation_id
     where so.status = 'ordered' and so.expected_on in (v_today, v_today + 2)
     group by so.supplier_name, case when so.expected_on = v_today then 'today' else 'soon' end
  loop
    if exists (select 1 from public.pipeline_notifications n
                where n.source_type = 'supplier_due' and n.title like '%' || r.supplier_name
                  and (n.created_at at time zone 'Asia/Kolkata')::date = v_today
                  and n.body like case when r.kind = 'today' then 'ഇന്ന്%' else '2 ദിവസത്തിനകം%' end) then
      continue;
    end if;
    insert into public.pipeline_notifications(quotation_id, stage, target_role, source_type, source_id, title, body)
    values (null, 4, 'staff'::public.app_role, 'supplier_due', null,
            case when r.kind = 'today' then '⏰ Creditor-നെ വിളിക്കുക · ' else '📞 Creditor-നെ ഓർമ്മിപ്പിക്കുക · ' end || r.supplier_name,
            case when r.kind = 'today' then 'ഇന്ന് എത്തേണ്ടത് ' else '2 ദിവസത്തിനകം എത്തേണ്ടത് ' end
              || r.n || ' item: ' || left(r.list, 300)
              || '. Supplier Orders → By creditor-ൽ WhatsApp reminder അയക്കുക.');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.check_supplier_due_soon() from public, anon, authenticated;

select cron.schedule('check_supplier_due_soon', '33 4 * * *', 'select public.check_supplier_due_soon()');
