-- What the apps brought, for everybody (pranimedix.app/results/): people by mode, consultations, prescriptions,
-- checks, diseases, medicines and the birds afterwards, for all time or one month.
--   * totals only; a group by district, disease or medicine shows from three people on, as before
--   * the demo vet and test rows are never counted
--   * one question brings everything, and the answer is kept for ten minutes: a thousand visitors at the same
--     moment cost the database one calculation
-- Safe to re-run.

-- The two summaries of the apps also answer for one month ('YYYY-MM', Dhaka time); calls without it stay as they were.
drop function if exists public.rx_use_summary(integer, text, text);
drop function if exists public.rx_use_summary(integer, text, text, text);
create function public.rx_use_summary(p_days integer default 90, p_district text default null, p_source text default 'all', p_month text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with area as (select case when trim(coalesce(p_district, '')) = '' then null else array[p_district] end as districts),
  used as materialized (select r.* from area, public.rx_use_rows(case when p_month is null then p_days else 730 end, area.districts, p_source) r
    where (p_month is null or to_char(r.used_month, 'YYYY-MM') = p_month)
      and r.user_id not in (select d.profile_id from public.vet_directory d where d.id = 'demo_vet' and d.profile_id is not null)),
  facts as (
    select 'antibiotic' as section, g as key, r.record_id, r.user_id from used r cross join lateral unnest(r.generics) g where r.is_antibiotic
    union all select 'banned', g, r.record_id, r.user_id from used r cross join lateral unnest(r.generics) g where r.banned
    union all select 'district', r.district, r.record_id, r.user_id from used r where r.is_antibiotic and r.district is not null
    union all select 'month', to_char(r.used_month, 'YYYY-MM'), r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'disease', coalesce(r.disease, 'not_said'), r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'sign', g, r.record_id, r.user_id from used r cross join lateral unnest(r.signs) g where r.is_antibiotic
    union all select 'prescriber', r.prescribed_by, r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'bird', r.production_type, r.record_id, r.user_id from used r where r.is_antibiotic and r.production_type is not null
    union all select 'source', r.source, r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'kind', r.medicine_kind, r.record_id, r.user_id from used r
    union all select 'total', 'antibiotic', r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'total', 'all', r.record_id, r.user_id from used r
    union all
    select 'answer', coalesce(l.use_status, 'not_answered'), l.id, l.user_id
      from area, public.prescription_analysis_logs l
      join public.profiles p on p.id = l.user_id and p.research_consent
     where l.purpose = 'treatment'
       and coalesce(p_source, 'all') in ('all', 'app')
       and l.created_at >= now() - make_interval(days => case when p_month is null then least(greatest(coalesce(p_days, 90), 1), 730) else 730 end)
       and (p_month is null or to_char(l.created_at at time zone 'Asia/Dhaka', 'YYYY-MM') = p_month)
       and (area.districts is null or lower(trim(l.district)) = lower(trim(area.districts[1])))
  ),
  cells as (
    select f.section, f.key, count(distinct f.record_id)::integer as n
      from facts f
     group by f.section, f.key
    having count(distinct f.user_id) >= 3
  )
  select coalesce(jsonb_object_agg(s.section, s.items), '{}'::jsonb)
    from (
      select c.section, jsonb_agg(jsonb_build_object('key', c.key, 'count', c.n) order by c.n desc, c.key) as items
        from cells c group by c.section
    ) s;
$$;
revoke all on function public.rx_use_summary(integer, text, text, text) from public;
grant execute on function public.rx_use_summary(integer, text, text, text) to anon, authenticated;

drop function if exists public.dx_outbreak_summary(integer, text);
drop function if exists public.dx_outbreak_summary(integer, text, text);
create function public.dx_outbreak_summary(p_days integer default 30, p_source text default 'all', p_month text default null)
returns table (
  district text,
  disease_slug text,
  cases integer,
  reporters integer,
  escalated integer,
  likely integer,
  last_report date
)
language sql
stable
security definer
set search_path = ''
as $$
  select min(c.district),
         c.disease_slug,
         count(*)::integer as cases,
         count(distinct c.user_id)::integer,
         count(*) filter (where c.escalated)::integer,
         count(*) filter (where c.match_level in ('likely', 'vet_diagnosis'))::integer,
         max(c.at)::date
    from public.dx_case_rows(case when p_month is null then coalesce(p_days, 30) else 730 end, p_source) c
   where c.district is not null
     and (p_month is null or to_char(c.at at time zone 'Asia/Dhaka', 'YYYY-MM') = p_month)
     and c.user_id not in (select d.profile_id from public.vet_directory d where d.id = 'demo_vet' and d.profile_id is not null)
     and c.match_level in ('likely', 'possible', 'vet_diagnosis', 'reported')
   group by lower(c.district), c.disease_slug
  having count(distinct c.user_id) >= 3
   order by cases desc;
$$;
revoke all on function public.dx_outbreak_summary(integer, text, text) from public;
grant execute on function public.dx_outbreak_summary(integer, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- the numbers

create or replace function public.build_public_results(p_month text, p_source text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with demo as (select profile_id as id from public.vet_directory where id = 'demo_vet' and profile_id is not null),
  events as materialized (
    select 'users' as what, p.role::text as part, to_char(p.created_at at time zone 'Asia/Dhaka', 'YYYY-MM') as m
      from public.profiles p where p.onboarding_completed and p.id not in (select id from demo)
    union all
    select 'consults', coalesce(b.call_type, 'other'), to_char(b.slot_starts_at at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.consult_bookings b where b.vet_directory_id <> 'demo_vet' and public.consult_took_place(b)
    union all
    select 'free_calls', '', to_char(b.slot_starts_at at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.consult_bookings b where b.vet_directory_id <> 'demo_vet' and b.followup_of is not null and b.call_answered_at is not null
    union all
    select 'consult_rx', '', to_char(b.rx_sent_at at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.consult_bookings b where b.vet_directory_id <> 'demo_vet' and b.rx_sent_at is not null
    union all
    select 'rx_written', r.creator_role::text, to_char(coalesce(r.approved_at, r.created_at) at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.prescriptions r where r.status = 'approved' and r.created_by_id not in (select id from demo)
    union all
    select 'rx_checked', '', to_char(l.created_at at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.prescription_analysis_logs l where l.user_id not in (select id from demo)
    union all
    select 'checks', '', to_char(l.created_at at time zone 'Asia/Dhaka', 'YYYY-MM')
      from public.smart_diagnosis_logs l where not l.is_local_test and l.guardrail_status not like 'rejected%' and l.user_id not in (select id from demo)
  ),
  counted as (select what, part, count(*)::integer as n from events where p_month is null or m = p_month group by what, part),
  sick as (
    select to_char(c.at at time zone 'Asia/Dhaka', 'YYYY-MM') as m, count(*)::integer as n
      from public.dx_case_rows(730, p_source) c
     where c.district is not null and c.match_level in ('likely', 'possible', 'vet_diagnosis', 'reported')
       and c.user_id not in (select id from demo)
     group by 1 having count(distinct c.user_id) >= 3
  )
  select jsonb_build_object(
    'month', p_month, 'source', p_source, 'made_at', now(),
    'first', (select min(m) from events),
    'totals', (select coalesce(jsonb_object_agg(t.what, t.n), '{}'::jsonb) from (select what, sum(n)::integer as n from counted group by what) t),
    'parts', (select coalesce(jsonb_object_agg(t.what, t.items), '{}'::jsonb) from (
      select what, jsonb_agg(jsonb_build_object('key', part, 'count', n) order by n desc, part) as items from counted where part <> '' group by what) t),
    'months', (select coalesce(jsonb_object_agg(t.what, t.items), '{}'::jsonb) from (
      select what, jsonb_agg(jsonb_build_object('key', m, 'count', n) order by m) as items from (
        select what, m, count(*)::integer as n from events group by what, m union all select 'disease', m, n from sick) x group by what) t),
    'disease', (select coalesce(jsonb_agg(to_jsonb(d) - 'last_report'), '[]'::jsonb) from public.dx_outbreak_summary(730, p_source, p_month) d),
    'medicine', public.rx_use_summary(730, null, p_source, p_month),
    'care', public.care_results());
$$;
revoke all on function public.build_public_results(text, text) from public, anon, authenticated;

create table if not exists public.public_results_cache (
  key text primary key,
  body jsonb not null,
  made_at timestamptz not null default now()
);
alter table public.public_results_cache enable row level security;
revoke all on table public.public_results_cache from public, anon, authenticated;

create or replace function public.public_results(p_month text default null, p_source text default 'all')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_month text := nullif(btrim(coalesce(p_month, '')), '');
  v_source text := coalesce(p_source, 'all');
  v_key text; c public.public_results_cache%rowtype;
begin
  if v_source not in ('all', 'app', 'vet', 'contribute')
     or (v_month is not null and (v_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
       or v_month > to_char(now() at time zone 'Asia/Dhaka', 'YYYY-MM') or v_month < to_char(now() - interval '24 months', 'YYYY-MM'))) then
    return jsonb_build_object('ok', false, 'code', 'invalid'); -- so only a few answers are ever kept
  end if;
  v_key := coalesce(v_month, 'all') || '|' || v_source;
  select * into c from public.public_results_cache where key = v_key;
  if found and c.made_at > now() - interval '10 minutes' then return c.body; end if;
  -- One visitor calculates; the others take the last answer meanwhile, or wait for the first one ever.
  if c.key is not null then
    if not pg_try_advisory_xact_lock(hashtext('results|' || v_key)) then return c.body; end if;
  else
    perform pg_advisory_xact_lock(hashtext('results|' || v_key));
    select * into c from public.public_results_cache where key = v_key;
    if found and c.made_at > now() - interval '10 minutes' then return c.body; end if;
  end if;
  c.body := public.build_public_results(v_month, v_source) || '{"ok": true}'::jsonb;
  insert into public.public_results_cache (key, body, made_at) values (v_key, c.body, now())
    on conflict (key) do update set body = excluded.body, made_at = excluded.made_at;
  return c.body;
end;
$$;
revoke all on function public.public_results(text, text) from public;
grant execute on function public.public_results(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- requests for data stay with PraniMedix

-- The owner answers them in the admin panel; the academy's mail server is not asked any more.
drop trigger if exists data_access_requests_alert on public.data_access_requests;

notify pgrst, 'reload schema';
