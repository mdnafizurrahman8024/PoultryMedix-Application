-- Phase 7: anonymized community outbreak map, one-tap ULO / DLS 16358 escalation and an anonymized
-- research CSV export, all built on the de-identified smart_diagnosis_logs (Phase 5).
--
-- Privacy rules (enforced here, not in the apps):
--   * Clients never read other people's rows; they only call the aggregate functions below.
--   * Aggregates are by district (never upazila or farm) and week; a cell is returned only when at
--     least 3 different users reported it (k-anonymity), otherwise it is suppressed.
--   * The export has no user ids, free text, photos, exact age or flock size (bands only).

alter table public.smart_diagnosis_logs
  add column if not exists escalated_at timestamptz,
  add column if not exists escalation_channel text check (escalation_channel in ('dls_16358', 'ulo', 'telemedicine'));

create index if not exists smart_diagnosis_logs_district_created_idx on public.smart_diagnosis_logs (district, created_at desc);

-- One-tap escalation: the owner marks their own analysis as reported (once; first channel wins).
create or replace function public.mark_dx_escalated(p_log_id uuid, p_channel text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to record an escalation.';
  end if;
  if p_channel not in ('dls_16358', 'ulo', 'telemedicine') then
    raise exception 'Unknown escalation channel.';
  end if;
  update public.smart_diagnosis_logs
     set escalated_at = now(), escalation_channel = p_channel
   where id = p_log_id and user_id = auth.uid() and escalated_at is null;
  return found;
end;
$$;

revoke all on function public.mark_dx_escalated(uuid, text) from public, anon;
grant execute on function public.mark_dx_escalated(uuid, text) to authenticated;

-- Community outbreak layer: suspected diseases (top differential Likely / Possible) per district.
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
     and coalesce(trim(l.district), '') <> ''
     and l.differentials -> 0 ->> 'level' in ('likely', 'possible')
     and l.differentials -> 0 ->> 'slug' is not null
   group by lower(trim(l.district)), l.differentials -> 0 ->> 'slug'
  having count(distinct l.user_id) >= 3
   order by cases desc;
$$;

revoke all on function public.dx_outbreak_summary(integer) from public;
grant execute on function public.dx_outbreak_summary(integer) to anon, authenticated;

-- Research export (students, interns, Registered Vets, DLS / vet officers): weekly anonymized counts.
create or replace function public.dx_research_export(p_days integer default 90)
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
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
begin
  if auth.uid() is null then
    raise exception 'Sign in to export research data.';
  end if;
  if not (
    app_role in ('admin', 'dls_officer', 'vet_officer')
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet'))
  ) then
    raise exception 'The research export is available to vet students, interns, Registered Vets and DLS officers.';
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
    ) b
   group by b.wk, b.district_key, b.species_key, b.age_band, b.flock_band, b.slug, b.level
  having count(distinct b.user_id) >= 3
   order by b.wk desc, 2, b.slug;
end;
$$;

revoke all on function public.dx_research_export(integer) from public, anon;
grant execute on function public.dx_research_export(integer) to authenticated;

comment on function public.dx_outbreak_summary(integer) is
  'Phase 7 anonymized community outbreak layer: district x suspected disease, suppressed below 3 distinct reporters.';
comment on function public.dx_research_export(integer) is
  'Phase 7 anonymized research export: weekly district counts with age / flock bands, suppressed below 3 distinct reporters. Vet roles and DLS officers only.';
