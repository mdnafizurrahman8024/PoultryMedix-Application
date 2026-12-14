-- TEMPORARY LOCAL-TEST BYPASS (pre-release only). See docs/LOCAL_TEST_BYPASS.md.
-- Lets the local development gateway (NODE_ENV=development, loopback / LAN callers, service role on the
-- server only) record test diagnoses, mark them as reported and file / withdraw data access requests
-- without signing in. Every such row is flagged is_local_test = true, has no account (user_id null),
-- is invisible to app users (owner-only policies never match a null user_id) and is excluded from
-- the community outbreak map and the research export. Purge with:
--   node scripts/data_access_requests.mjs purge-tests
-- Before app store release: turn the bypass off and apply the strict migration described in the doc.

alter table public.smart_diagnosis_logs
  add column if not exists is_local_test boolean not null default false,
  add column if not exists local_test_key text check (char_length(local_test_key) <= 120);
alter table public.smart_diagnosis_logs alter column user_id drop not null;
alter table public.smart_diagnosis_logs drop constraint if exists smart_diagnosis_logs_owner_or_local_test;
alter table public.smart_diagnosis_logs add constraint smart_diagnosis_logs_owner_or_local_test
  check ((user_id is not null and not is_local_test) or (user_id is null and is_local_test and local_test_key is not null));
create index if not exists smart_diagnosis_logs_local_test_idx on public.smart_diagnosis_logs (local_test_key) where is_local_test;

alter table public.data_access_requests
  add column if not exists is_local_test boolean not null default false,
  add column if not exists local_test_key text check (char_length(local_test_key) <= 120);
alter table public.data_access_requests alter column user_id drop not null;
alter table public.data_access_requests drop constraint if exists data_access_requests_owner_or_local_test;
alter table public.data_access_requests add constraint data_access_requests_owner_or_local_test
  check ((user_id is not null and not is_local_test) or (user_id is null and is_local_test and local_test_key is not null));
create index if not exists data_access_requests_local_test_idx on public.data_access_requests (local_test_key, created_at desc) where is_local_test;

-- Signed-in inserts can never set the test flag.
create or replace function public.prepare_data_access_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  profile_role text;
begin
  if auth.uid() is null then
    -- TEMPORARY LOCAL-TEST BYPASS (see docs/LOCAL_TEST_BYPASS.md): only the server's service role,
    -- only rows flagged is_local_test, never tied to an account. Signed-in users never reach here.
    if coalesce(auth.jwt() ->> 'role', '') = 'service_role' and new.is_local_test
       and coalesce(new.local_test_key, '') <> '' then
      new.user_id := null;
      if new.requester_role is null or new.requester_role not in ('vet_student', 'intern_vet', 'reg_vet', 'dls_officer') then
        raise exception 'Data access is available to vet students, interns, Registered Vets and DLS officers.';
      end if;
      if (select count(*) from public.data_access_requests r
           where r.is_local_test and r.local_test_key = new.local_test_key and r.status in ('pending', 'approved')) >= 3 then
        raise exception 'You already have 3 open requests. Please wait for the team to reply.';
      end if;
      new.organization := trim(new.organization);
      new.purpose_details := trim(new.purpose_details);
      new.districts := coalesce((select array_agg(distinct trim(d)) from unnest(new.districts) d where trim(d) <> ''), '{}');
      new.status := 'pending';
      new.team_note := null;
      new.reviewed_at := null;
      new.fulfilled_at := null;
      new.created_at := now();
      new.updated_at := now();
      return new;
    end if;
    raise exception 'Sign in to request data access.';
  end if;
  new.is_local_test := false;
  new.local_test_key := null;
  select p.role into profile_role from public.profiles p where p.id = auth.uid();
  new.user_id := auth.uid();
  new.requester_role := case
    when app_role in ('dls_officer', 'admin') then app_role
    when profile_role in ('vet_student', 'intern_vet', 'reg_vet') then profile_role
    else null
  end;
  if new.requester_role is null then
    raise exception 'Data access is available to vet students, interns, Registered Vets and DLS officers.';
  end if;
  if (select count(*) from public.data_access_requests r where r.user_id = auth.uid() and r.status in ('pending', 'approved')) >= 3 then
    raise exception 'You already have 3 open requests. Please wait for the team to reply.';
  end if;
  new.organization := trim(new.organization);
  new.purpose_details := trim(new.purpose_details);
  new.districts := coalesce((select array_agg(distinct trim(d)) from unnest(new.districts) d where trim(d) <> ''), '{}');
  new.status := 'pending';
  new.team_note := null;
  new.reviewed_at := null;
  new.fulfilled_at := null;
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

-- Server-side (service role) access for the local-test endpoints and the team script's purge-tests.
grant select, insert, update, delete on public.smart_diagnosis_logs to service_role;
grant insert, delete on public.data_access_requests to service_role;

-- Test rows never reach the community map or research data.
create or replace function public.dx_outbreak_summary(p_days integer default 30)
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
set search_path = public, pg_temp
as $$
  select min(trim(l.district)) as district,
         l.differentials -> 0 ->> 'slug' as disease_slug,
         count(*)::integer as cases,
         count(distinct l.user_id)::integer as reporters,
         count(l.escalated_at)::integer as escalated,
         count(*) filter (where l.differentials -> 0 ->> 'level' = 'likely')::integer as likely,
         max(l.created_at)::date as last_report
    from public.smart_diagnosis_logs l
   where l.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 180))
     and not l.is_local_test
     and coalesce(trim(l.district), '') <> ''
     and l.differentials -> 0 ->> 'level' in ('likely', 'possible')
     and l.differentials -> 0 ->> 'slug' is not null
   group by lower(trim(l.district)), l.differentials -> 0 ->> 'slug'
  having count(distinct l.user_id) >= 3
   order by cases desc;
$$;

create or replace function public.dx_research_export(p_days integer default 90, p_districts text[] default null)
returns table (
  week_start date,
  district text,
  species text,
  age_band text,
  flock_band text,
  disease_slug text,
  match_level text,
  cases integer,
  reporters integer,
  with_photo integer,
  ai_used integer,
  notifiable_alerts integer,
  escalated integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  wanted text[] := (select array_agg(lower(trim(d))) from unnest(coalesce(p_districts, '{}')) d where trim(d) <> '');
begin
  if not (jwt_role = 'service_role' or app_role = 'admin') then
    raise exception 'Research data is delivered by the PoultryMedix team. Please submit a data access request.';
  end if;
  return query
  select b.wk, min(b.district_name), b.species_key, b.age_band, b.flock_band, b.slug, b.level,
         count(*)::integer,
         count(distinct b.user_id)::integer,
         count(*) filter (where b.has_image)::integer,
         count(*) filter (where b.ai_used)::integer,
         count(*) filter (where b.notifiable)::integer,
         count(b.escalated_at)::integer
    from (
      select date_trunc('week', l.created_at)::date as wk,
             lower(trim(l.district)) as district_key,
             trim(l.district) as district_name,
             coalesce(l.species, 'unknown') as species_key,
             case when l.age_days is null then 'unknown'
                  when l.age_days < 8 then '0-7 d'
                  when l.age_days < 22 then '8-21 d'
                  when l.age_days < 43 then '22-42 d'
                  when l.age_days < 140 then '43-139 d'
                  else '140+ d' end as age_band,
             case when l.flock_size is null then 'unknown'
                  when l.flock_size < 100 then '<100'
                  when l.flock_size < 1000 then '100-999'
                  when l.flock_size < 5000 then '1000-4999'
                  else '5000+' end as flock_band,
             l.differentials -> 0 ->> 'slug' as slug,
             l.differentials -> 0 ->> 'level' as level,
             l.user_id, l.has_image, l.ai_used, l.escalated_at,
             ('notifiable_suspected' = any (l.alerts)) as notifiable
        from public.smart_diagnosis_logs l
       where l.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 730))
         and not l.is_local_test
         and coalesce(trim(l.district), '') <> ''
         and l.differentials -> 0 ->> 'slug' is not null
         and (wanted is null or lower(trim(l.district)) = any (wanted))
    ) b
   group by b.wk, b.district_key, b.species_key, b.age_band, b.flock_band, b.slug, b.level
  having count(distinct b.user_id) >= 3
   order by b.wk desc, 2, b.slug;
end;
$$;
