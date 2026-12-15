-- Staff review reminder at 11 AM IST the day after delivery (Sunday moves to Monday).
-- Staff get a one-tap WhatsApp link with the wording Harshid approved on 15 Dec 2026.
-- Nothing is sent to customers automatically.

-- 1. Backup of what this replaces
create table if not exists public.backup_review_fns_20261215 as
select now() as backed_up_at,
       pg_get_functiondef('public.quotations_delivery_review_notify'::regproc) as delivery_review_notify_def,
       pg_get_functiondef('public.crm_review_requests'::regproc) as crm_review_requests_def,
       (select schedule from cron.job where jobname = 'crm-review-requests') as old_schedule;
revoke all on public.backup_review_fns_20261215 from anon, authenticated;

-- 2. Percent-encode text for a URL (UTF-8 safe)
create or replace function public.url_encode_text(t text)
returns text language sql immutable set search_path to 'public' as $$
  select coalesce(string_agg(
           case when b between 48 and 57 or b between 65 and 90 or b between 97 and 122 or b in (45,46,95,126)
                then chr(b) else '%' || upper(lpad(to_hex(b), 2, '0')) end, '' order by i), '')
    from (select i, get_byte(convert_to(coalesce(t,''), 'UTF8'), i) as b
            from generate_series(0, octet_length(convert_to(coalesce(t,''), 'UTF8')) - 1) as i) s
$$;

-- 3. Indian mobile number for wa.me (10 digits -> 91 prefix)
create or replace function public.wa_phone(p text)
returns text language sql immutable set search_path to 'public' as $$
  select case
           when d = '' then null
           when length(d) = 10 then '91' || d
           when length(d) = 11 and left(d,1) = '0' then '91' || substr(d,2)
           else d end
    from (select regexp_replace(coalesce(p,''), '\D', '', 'g') as d) x
$$;

-- 4. Approved customer message (staff send it themselves)
create or replace function public.review_request_text(p_name text)
returns text language sql immutable set search_path to 'public' as $$
  select 'നമസ്കാരം' || case when nullif(trim(coalesce(p_name,'')),'') is null then '' else ' ' || trim(p_name) end
         || ' 😊 നിങ്ങളുടെ furniture എത്തിയല്ലോ, എല്ലാം ഇഷ്ടമായോ?' || E'\n'
         || 'ഒരു മിനിറ്റ് ഉണ്ടെങ്കിൽ Google-ൽ ഒരു review ഇടാമോ: https://search.google.com/local/writereview?placeid=ChIJh4fFy6kMpjsR9mGrdWARwXo' || E'\n'
         || 'എന്തെങ്കിലും പ്രശ്നമുണ്ടെങ്കിൽ ഇതിന് മറുപടി അയച്ചാൽ മതി, ഞങ്ങൾ ശരിയാക്കിത്തരാം.' || E'\n'
         || 'Hitech Furniture, Kalpetta'
$$;

-- 5. The instant "Request Google review" notice (with the wrong link) is replaced by the 11 AM one
create or replace function public.quotations_delivery_review_notify()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  -- Replaced on 15 Dec 2026 by crm_review_requests(), which runs at 11 AM IST the day after delivery.
  return new;
end; $$;

-- 6. 11 AM job: deliveries before today (IST), within the last 3 days, not yet reminded or rated
create or replace function public.crm_review_requests()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  insert into pipeline_notifications(target_role, title, body, source_type, source_id, quotation_id)
  select 'staff',
         '⭐ Google review ചോദിക്കുക: ' || coalesce(q.party_name, ''),
         concat_ws(' · ', nullif(q.party_name,''), nullif(q.party_phone,''), q.quotation_id) || E'\n'
         || case when public.wa_phone(q.party_phone) is null
                 then 'Phone നമ്പർ ഇല്ല. Customer Feedback പേജിൽ നോക്കുക.'
                 else E'ഈ link തൊട്ടാൽ WhatsApp-ൽ review message തയ്യാറായി തുറക്കും, നിങ്ങൾ send ചെയ്യുക:\n'
                      || 'https://wa.me/' || public.wa_phone(q.party_phone) || '?text='
                      || public.url_encode_text(public.review_request_text(q.party_name))
            end,
         'review_request', q.id, q.id
    from quotations q
   where q.deleted_at is null
     and q.delivered_at is not null
     and (q.delivered_at at time zone 'Asia/Kolkata')::date <  (now() at time zone 'Asia/Kolkata')::date
     and (q.delivered_at at time zone 'Asia/Kolkata')::date >= (now() at time zone 'Asia/Kolkata')::date - 3
     and not exists (select 1 from pipeline_notifications p
                      where p.source_type in ('review_request','delivery_review') and p.source_id = q.id)
     and not exists (select 1 from customer_feedback f where f.quotation_id = q.id);
  get diagnostics n = row_count;
  return n;
end $$;

-- 7. 11:00 IST, Monday to Saturday (Sunday deliveries come up on Monday)
select cron.schedule('crm-review-requests', '30 5 * * 1-6', 'select public.crm_review_requests()');
