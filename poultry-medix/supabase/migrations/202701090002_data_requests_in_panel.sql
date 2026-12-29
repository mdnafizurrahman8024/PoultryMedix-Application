-- Research data is given only on request. Until now a request could come from the apps only, and the team answered it with
-- scripts/data_access_requests.mjs. From here on:
--   * anybody can also ask on pranimedix.app/results/ (submit_data_request), without an account;
--   * the administrator reads, answers and closes every request in pranimedix.app/admin (list_admin_data_requests,
--     decide_data_request), and gets the anonymous files of an approved one there (data_request_file);
--   * the owner gets one email per request, through the same one-time token as for payments.
-- The files hold totals only; a group with fewer than 3 different people is left out. The script keeps working.
-- Safe to re-run. Needs 202612190003, 202701010001, 202701050001 and 202701090001.

alter table public.data_access_requests
  add column if not exists source text not null default 'app' check (source in ('app', 'site')),
  add column if not exists contact_name text check (char_length(contact_name) <= 120),
  add column if not exists contact_email text check (char_length(contact_email) <= 160),
  add column if not exists contact_phone text check (char_length(contact_phone) <= 40),
  add column if not exists visitor text not null default '', -- a daily hash of the address, only against floods
  add column if not exists contacted_at timestamptz;

alter table public.data_access_requests drop constraint if exists data_access_requests_requester_role_check;
alter table public.data_access_requests add constraint data_access_requests_requester_role_check
  check (requester_role in ('vet_student', 'intern_vet', 'reg_vet', 'dls_officer', 'admin', 'researcher', 'student', 'vet', 'government', 'company', 'other'));
-- A request from the website belongs to no account and always has an email address; one from the app always has an account.
alter table public.data_access_requests drop constraint if exists data_access_requests_owner_or_local_test;
alter table public.data_access_requests add constraint data_access_requests_owner_or_local_test check (
  case when source = 'site' then user_id is null and not is_local_test and contact_email is not null and contact_name is not null
       else contact_email is null and contact_name is null and contact_phone is null
        and ((user_id is not null and not is_local_test) or (user_id is null and is_local_test and local_test_key is not null)) end);

-- The rules for the apps stay as they are; a row from the website is checked in submit_data_request. A signed-in person cannot
-- write such a row: the policy wants their own user_id and the check above wants none.
drop trigger if exists data_access_requests_prepare on public.data_access_requests;
create trigger data_access_requests_prepare before insert on public.data_access_requests
  for each row when (new.source is distinct from 'site') execute function public.prepare_data_access_request();

-- ---------------------------------------------------------------- one email to the owner

create table if not exists public.data_request_alerts (
  token uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.data_access_requests(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
alter table public.data_request_alerts enable row level security;
revoke all on table public.data_request_alerts from public, anon, authenticated;

create or replace function public.send_data_request_alert()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_token uuid;
begin
  if new.is_local_test or (select count(*) from public.data_request_alerts where created_at > now() - interval '1 day') >= 30 then return null; end if;
  insert into public.data_request_alerts (request_id) values (new.id) returning token into v_token;
  perform net.http_post(
    url := 'https://www.zunsynthesisacademy.me/api/review-alert',
    body := jsonb_build_object('site', 'pranimedix-data', 'token', v_token),
    headers := '{"content-type": "application/json"}'::jsonb,
    timeout_milliseconds := 25000);
  return null;
exception when others then
  raise warning 'data request alert not sent: %', sqlerrm; -- a request is never lost because of an email
  return null;
end;
$$;
revoke all on function public.send_data_request_alert() from public, anon, authenticated;
drop trigger if exists data_access_requests_alert on public.data_access_requests;
create trigger data_access_requests_alert after insert on public.data_access_requests for each row execute function public.send_data_request_alert();

create or replace function public.read_data_request_alert(p_token uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  update public.data_request_alerts set read_at = now() where token = p_token and read_at is null and created_at > now() - interval '1 day' returning request_id into v_id;
  if v_id is null then return null; end if;
  return (select jsonb_build_object('kind', 'data', 'id', r.id, 'name', coalesce(r.contact_name, p.full_name), 'email', coalesce(r.contact_email, u.email), 'role', r.requester_role,
      'organization', r.organization, 'purpose', r.purpose, 'details', r.purpose_details)
    from public.data_access_requests r left join public.profiles p on p.id = r.user_id left join auth.users u on u.id = r.user_id where r.id = v_id);
end;
$$;
revoke all on function public.read_data_request_alert(uuid) from public;
grant execute on function public.read_data_request_alert(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- the form on the website

create or replace function public.submit_data_request(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_line constant text := '[[:cntrl:][:space:]]+';
  v_name text := left(btrim(regexp_replace(coalesce(p ->> 'name', ''), v_line, ' ', 'g')), 120);
  v_email text := lower(btrim(coalesce(p ->> 'email', '')));
  v_phone text := btrim(regexp_replace(coalesce(p ->> 'phone', ''), v_line, ' ', 'g'));
  v_org text := left(btrim(regexp_replace(coalesce(p ->> 'organization', ''), v_line, ' ', 'g')), 160);
  v_details text := btrim(coalesce(p ->> 'details', ''));
  v_ethics text := nullif(left(btrim(regexp_replace(coalesce(p ->> 'ethics', ''), v_line, ' ', 'g')), 160), '');
  v_days text := coalesce(p ->> 'days', '90');
  v_head json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_ip text := coalesce(nullif(v_head ->> 'cf-connecting-ip', ''), nullif(split_part(v_head ->> 'x-forwarded-for', ',', 1), ''), 'unknown');
  v_visitor text; v_field text;
begin
  if coalesce(p ->> 'website', '') <> '' then return jsonb_build_object('ok', true); end if; -- a field people cannot see: only robots fill it
  v_field := case
    when char_length(v_name) < 2 then 'name'
    when char_length(v_email) > 160 or v_email !~ '^[^@[:space:]<>,;"]+@[^@[:space:]<>,;"]+\.[a-z]{2,}$' then 'email'
    when v_phone <> '' and v_phone !~ '^[+0-9০-৯ ()-]{6,40}$' then 'phone'
    when coalesce(p ->> 'role', '') not in ('researcher', 'student', 'vet', 'government', 'company', 'other') then 'role'
    when char_length(v_org) < 2 then 'organization'
    when coalesce(p ->> 'purpose', '') not in ('research', 'surveillance', 'reporting') then 'purpose'
    when char_length(v_details) not between 20 and 2000 then 'details'
    when char_length(coalesce(v_ethics, '')) < 3 then 'ethics' -- the number, or why none is needed
    when v_days not in ('30', '90', '180', '365') then 'days'
    when p -> 'agreed' is distinct from 'true'::jsonb then 'agreed' end;
  if v_field is not null then return jsonb_build_object('ok', false, 'code', 'invalid', 'field', v_field); end if;

  select encode(sha256(convert_to(salt || current_date::text || v_ip, 'UTF8')), 'hex') into v_visitor from public.review_salt;
  perform pg_advisory_xact_lock(hashtext('data' || v_visitor));
  update public.data_access_requests set visitor = '' where visitor <> '' and created_at < now() - interval '2 days';
  if (select count(*) from public.data_access_requests where visitor = v_visitor) >= 3
     or (select count(*) from public.data_access_requests where source = 'site' and contact_email = v_email and status in ('pending', 'approved')) >= 3
     or (select count(*) from public.data_access_requests where source = 'site' and created_at > now() - interval '1 day') >= 50 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  insert into public.data_access_requests (user_id, source, requester_role, organization, purpose, purpose_details, period_days, citation_acknowledged, ethics_approval, contact_name, contact_email, contact_phone, visitor)
  values (null, 'site', p ->> 'role', v_org, p ->> 'purpose', v_details, v_days::integer, true, v_ethics, v_name, v_email, nullif(v_phone, ''), v_visitor);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.submit_data_request(jsonb) from public;
grant execute on function public.submit_data_request(jsonb) to anon, authenticated;

-- ---------------------------------------------------------------- the administrator

create or replace function public.list_admin_data_requests()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', r.id, 'at', r.created_at, 'source', r.source, 'name', coalesce(r.contact_name, p.full_name), 'email', coalesce(r.contact_email, u.email), 'phone', coalesce(r.contact_phone, p.phone),
    'role', r.requester_role, 'organization', r.organization, 'purpose', r.purpose, 'details', r.purpose_details, 'ethics', r.ethics_approval, 'days', r.period_days, 'districts', r.districts,
    'status', r.status, 'note', r.team_note, 'contacted_at', r.contacted_at, 'reviewed_at', r.reviewed_at, 'sent_at', r.fulfilled_at)
  from public.data_access_requests r left join public.profiles p on p.id = r.user_id left join auth.users u on u.id = r.user_id
  where public.is_account_reviewer() and not r.is_local_test
  order by case r.status when 'pending' then 0 when 'approved' then 1 else 2 end, r.created_at desc limit 500;
$$;

-- contacted: wrote or called, still open. approve / reject: the note is shown to the person in the app. sent: the files were given.
create or replace function public.decide_data_request(p_id uuid, p_action text, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.data_access_requests; o public.data_access_requests; v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]+', ' ', 'g')), 600);
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if coalesce(p_action, '') not in ('contacted', 'approve', 'reject', 'sent') then return jsonb_build_object('ok', false, 'code', 'invalid'); end if;
  if p_action = 'reject' and v_note = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
  select * into o from public.data_access_requests where id = p_id and not is_local_test for update;
  if not found or not (case p_action when 'sent' then o.status = 'approved' when 'contacted' then o.status in ('pending', 'approved') when 'reject' then o.status in ('pending', 'approved') else o.status = 'pending' end) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update public.data_access_requests set
    status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' when 'sent' then 'fulfilled' else status end,
    contacted_at = case when p_action = 'contacted' then now() else contacted_at end,
    reviewed_at = case when p_action in ('approve', 'reject') then now() else reviewed_at end,
    fulfilled_at = case when p_action = 'sent' then now() else fulfilled_at end,
    team_note = coalesce(nullif(v_note, ''), team_note), updated_at = now()
  where id = p_id returning * into r;
  perform public.log_admin('data_access_requests', r.id::text, r.organization, jsonb_build_object('status', o.status, 'contacted', o.contacted_at is not null), jsonb_build_object('status', r.status, 'contacted', r.contacted_at is not null, 'note', v_note));
  return jsonb_build_object('ok', true);
end;
$$;

-- How the birds were after a consultation or a disease check, as totals per month: like the other two research files.
create or replace function public.care_research_rows(p_days integer, p_districts text[])
returns table (month_start date, district text, source text, day integer, disease text, state text, answers integer, people integer)
language sql stable security definer set search_path = public, pg_temp
as $$
  select date_trunc('month', f.created_at at time zone 'Asia/Dhaka')::date, coalesce(b.district, p.district, 'not_said'), f.source, f.day::integer, coalesce(f.disease, 'not_said'), f.state, count(*)::integer, count(distinct f.user_id)::integer
  from public.care_followups f join public.profiles p on p.id = f.user_id and p.research_consent left join public.consult_bookings b on b.booking_ref = f.booking_ref
  where b.vet_directory_id is distinct from 'demo_vet' and f.created_at > now() - make_interval(days => p_days)
    and (coalesce(cardinality(p_districts), 0) = 0 or lower(coalesce(b.district, p.district)) in (select lower(btrim(d)) from unnest(p_districts) d))
  group by 1, 2, 3, 4, 5, 6 having count(distinct f.user_id) >= 3 order by 1 desc, 2, 3, 4;
$$;
revoke all on function public.care_research_rows(integer, text[]) from public, anon, authenticated;

-- The two export functions also answer the owner of the panel. They still cannot be called from outside.
do $$
declare f text; v text;
begin
  foreach f in array array['public.dx_research_export(integer, text[])', 'public.rx_use_export(integer, text[])'] loop
    v := pg_get_functiondef(f::regprocedure);
    if v not like '%is_account_reviewer%' then
      execute replace(v, '''role'', '''') = ''admin'') then', '''role'', '''') = ''admin'' or public.is_account_reviewer()) then');
    end if;
    if pg_get_functiondef(f::regprocedure) not like '%is_account_reviewer%' then raise exception '% was not extended', f; end if;
  end loop;
end $$;

-- One file of an approved request. It follows its period and districts, and every download is written down.
create or replace function public.data_request_file(p_id uuid, p_file text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.data_access_requests; v jsonb;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into r from public.data_access_requests where id = p_id and not is_local_test and status in ('approved', 'fulfilled');
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if p_file = 'disease' then select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v from public.dx_research_export(r.period_days, r.districts) x;
  elsif p_file = 'medicine' then select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v from public.rx_use_export(r.period_days, nullif(r.districts, '{}')) x;
  elsif p_file = 'care' then select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v from public.care_research_rows(r.period_days, r.districts) x;
  else return jsonb_build_object('ok', false, 'code', 'invalid'); end if;
  perform public.log_admin('data_access_requests', r.id::text, r.organization, null, jsonb_build_object('file', p_file, 'rows', jsonb_array_length(v)));
  return jsonb_build_object('ok', true, 'rows', v);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['list_admin_data_requests()', 'decide_data_request(uuid, text, text)', 'data_request_file(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
