-- Meta lead-form ads can become Sales Leads (not switched on: no workflow calls it yet).
-- Post comments are NOT captured: Harshid wants only chat enquiries as leads (21 Dec).
-- Read-only capture: nothing is sent to customers. Each comment / form lead is handled once.
create table if not exists public.social_capture_seen (
  item_id text primary key,
  channel text not null,
  kind text not null,            -- form
  result text,
  created_at timestamptz not null default now()
);
alter table public.social_capture_seen enable row level security;

create or replace function public.social_form_lead(
  p_lead_id text, p_form_name text, p_fields jsonb, p_ts timestamptz, p_platform text default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  f jsonb := '{}'::jsonb; r jsonb; k text; v text;
  nm text; ph text; place text; extra text := ''; code text;
  src text := case when lower(coalesce(p_platform,'')) like 'ig%' or lower(coalesce(p_platform,'')) = 'instagram' then 'instagram' else 'facebook' end;
begin
  if nullif(trim(coalesce(p_lead_id,'')), '') is null then return null; end if;
  if exists (select 1 from social_capture_seen where item_id = 'meta:f:' || p_lead_id) then return 'seen'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) loop
    k := lower(coalesce(r->>'name','')); v := coalesce(r->'values'->>0, '');
    f := f || jsonb_build_object(k, v);
    if k not in ('full_name','first_name','last_name','phone_number','phone','city','street_address','email') and v <> '' then
      extra := extra || E'\n' || replace(initcap(replace(k,'_',' ')), '?', '') || ': ' || replace(v, '_', ' ');
    end if;
  end loop;
  nm := coalesce(nullif(f->>'full_name',''), nullif(trim(coalesce(f->>'first_name','') || ' ' || coalesce(f->>'last_name','')), ''), 'Ad lead');
  ph := nullif(regexp_replace(coalesce(f->>'phone_number', f->>'phone', ''), '[^0-9+]', '', 'g'), '');
  place := nullif(coalesce(f->>'city', f->>'street_address', ''), '');
  code := next_lead_code();
  insert into sales_leads (lead_code, customer_name, customer_phone, customer_place, requirement, enquiry_type, source, status, ad_source, ad_campaign, follow_up_notes)
  values (code, left(nm, 100), ph, place,
          'Meta lead-form ad: ' || coalesce(p_form_name, 'form') || coalesce(extra, ''),
          'general_inquiry', src, 'pending', 'meta_lead_form', left(p_form_name, 200),
          'Auto-created from a Meta lead-form ad' || coalesce(' (' || to_char(p_ts at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ')', ''));
  insert into social_capture_seen(item_id, channel, kind, result) values ('meta:f:' || p_lead_id, src, 'form', code)
  on conflict (item_id) do nothing;
  return code;
end $$;

revoke all on function public.social_form_lead(text,text,jsonb,timestamptz,text) from public, anon, authenticated;
