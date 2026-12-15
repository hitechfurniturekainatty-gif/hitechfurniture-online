-- Instagram / Facebook DMs become leads inside the database, so a lead is made
-- even when the separate n8n "Save lead" call fails. Safe to call twice for the
-- same message: a per-sender lock stops duplicate leads, and the same text is
-- never appended twice.
create or replace function public.dm_upsert_lead(p_channel text, p_sender text, p_text text, p_name text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  src text := case when p_channel = 'facebook' then 'facebook' else 'instagram' end;
  sid text := nullif(trim(coalesce(p_sender, '')), '');
  txt text := left(nullif(trim(coalesce(p_text, '')), ''), 1000);
  ex record;
  code text;
begin
  if sid is null or txt is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('dm_lead:' || src || ':' || sid));
  select id, lead_code, requirement into ex
    from sales_leads
   where social_sender_id = sid and deleted_at is null
     and created_at > now() - interval '7 days'
   order by created_at desc limit 1;
  if found then
    if coalesce(right(ex.requirement, length(txt)), '') <> txt then
      update sales_leads set requirement = right(coalesce(requirement || E'\n', '') || txt, 2000), updated_at = now()
       where id = ex.id;
    end if;
    return ex.lead_code;
  end if;
  code := next_lead_code();
  insert into sales_leads (lead_code, customer_name, requirement, enquiry_type, source, status, social_sender_id, follow_up_notes)
  values (code,
          left(coalesce(nullif(trim(p_name), ''), initcap(src) || ' user ' || right(sid, 4)), 100),
          txt, 'general_inquiry', src, 'pending', sid,
          'Auto-created from ' || src || ' DM');
  return code;
end $$;

revoke all on function public.dm_upsert_lead(text, text, text, text) from public, anon, authenticated;

create or replace function public.dm_log_and_context(p_channel text, p_sender text, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into dm_messages(channel,sender_id,direction,message_text) values (p_channel,p_sender,'incoming',p_text);
  begin
    if p_channel in ('instagram','facebook') then
      perform public.dm_upsert_lead(p_channel, p_sender, p_text);
    end if;
  exception when others then
    raise warning 'dm_upsert_lead failed for %: %', p_sender, sqlerrm;
  end;
  return public.dm_chat_context(p_channel,p_sender);
end $$;
grant execute on function public.dm_upsert_lead(text, text, text, text) to service_role;
