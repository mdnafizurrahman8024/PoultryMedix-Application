-- Request-based research data access (replaces the open CSV download of Phase 7).
--
--   * Eligible users (vet students, interns, Registered Vets, DLS officers) submit a request with
--     their organization / DLS office and purpose (research, surveillance, reporting).
--   * The PoultryMedix team reviews it and delivers the anonymized CSV through its own workflow
--     (scripts/data_access_requests.mjs, service role). Users can no longer export directly.
--   * The export stays aggregated (district x week, age / flock bands, k >= 3 reporters) and the
--     team script keeps spreadsheet-formula neutralization (src/lib/outbreakReport.js toCsv).
--
-- This project grants table privileges per role explicitly, so server-side scripts that use the
-- service role key need explicit grants too (the reference ingest was failing with 42501).

grant select, insert, delete on public.documents to service_role;
grant select on public.evidence_sources to service_role;

create table if not exists public.data_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  requester_role text not null check (requester_role in ('vet_student', 'intern_vet', 'reg_vet', 'dls_officer', 'admin')),
  organization text not null check (char_length(trim(organization)) between 2 and 160),
  purpose text not null check (purpose in ('research', 'surveillance', 'reporting')),
  purpose_details text not null check (char_length(trim(purpose_details)) between 20 and 2000),
  period_days integer not null default 90 check (period_days in (30, 90, 180, 365)),
  districts text[] not null default '{}' check (cardinality(districts) <= 64),
  citation_acknowledged boolean not null check (citation_acknowledged),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'fulfilled', 'withdrawn')),
  team_note text check (char_length(team_note) <= 1000),
  reviewed_at timestamptz,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists data_access_requests_user_idx on public.data_access_requests (user_id, created_at desc);
create index if not exists data_access_requests_status_idx on public.data_access_requests (status, created_at);

alter table public.data_access_requests enable row level security;

-- New requests: role comes from the server (profile / app_metadata), never from the client; team
-- fields are cleared; at most 3 open requests per user.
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
    raise exception 'Sign in to request data access.';
  end if;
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

drop trigger if exists data_access_requests_prepare on public.data_access_requests;
create trigger data_access_requests_prepare
  before insert on public.data_access_requests
  for each row execute function public.prepare_data_access_request();

drop policy if exists "Requesters read their own data access requests" on public.data_access_requests;
create policy "Requesters read their own data access requests"
  on public.data_access_requests for select to authenticated
  using (user_id = auth.uid() or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');

drop policy if exists "Requesters create their own data access requests" on public.data_access_requests;
create policy "Requesters create their own data access requests"
  on public.data_access_requests for insert to authenticated
  with check (user_id = auth.uid());

revoke all on public.data_access_requests from anon, authenticated;
grant select, insert on public.data_access_requests to authenticated;
grant select, update on public.data_access_requests to service_role;

-- Requesters may only withdraw their own pending request.
create or replace function public.withdraw_data_access_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage your requests.';
  end if;
  update public.data_access_requests
     set status = 'withdrawn', updated_at = now()
   where id = p_request_id and user_id = auth.uid() and status = 'pending';
  return found;
end;
$$;

revoke all on function public.withdraw_data_access_request(uuid) from public, anon;
grant execute on function public.withdraw_data_access_request(uuid) to authenticated;

-- The export is now team-only (service role or an admin account) and follows the request's period
-- and optional district list. Same aggregation and k-anonymity as Phase 7.
drop function if exists public.dx_research_export(integer);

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
         and coalesce(trim(l.district), '') <> ''
         and l.differentials -> 0 ->> 'slug' is not null
         and (wanted is null or lower(trim(l.district)) = any (wanted))
    ) b
   group by b.wk, b.district_key, b.species_key, b.age_band, b.flock_band, b.slug, b.level
  having count(distinct b.user_id) >= 3
   order by b.wk desc, 2, b.slug;
end;
$$;

revoke all on function public.dx_research_export(integer, text[]) from public, anon, authenticated;
grant execute on function public.dx_research_export(integer, text[]) to service_role;

comment on table public.data_access_requests is
  'Research data access requests. Requesters insert / read their own and may withdraw pending ones; the PoultryMedix team reviews and fulfils them with the service role (scripts/data_access_requests.mjs).';
comment on function public.dx_research_export(integer, text[]) is
  'Anonymized research export (k >= 3), team-only: service role or admin. Delivered through approved data access requests.';
