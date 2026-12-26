-- Medicine use that may be counted in research (antimicrobial stewardship, phase 1).
--   * a scan or search counts only when the user said it is to treat birds (purpose = 'treatment');
--     lookups made to learn are never saved, and older rows without an answer are not counted
--   * after the check the user can say whether the medicine was given, for how many days and to how many birds
--   * every medicine keeps its kind (antibiotic, anticoccidial, vitamin, …) in medicines[].category
-- Safe to re-run.

alter table public.prescription_analysis_logs
  add column if not exists purpose text,
  add column if not exists use_status text,
  add column if not exists medicine_use jsonb not null default '[]'::jsonb,
  add column if not exists use_recorded_at timestamptz;

alter table public.prescription_analysis_logs drop constraint if exists prescription_analysis_logs_use_check;
alter table public.prescription_analysis_logs add constraint prescription_analysis_logs_use_check check (
  (purpose is null or purpose = 'treatment')
  and (use_status is null or use_status in ('given', 'not_yet', 'not_given'))
  and jsonb_typeof(medicine_use) = 'array'
  and jsonb_array_length(medicine_use) <= 12
);

-- The owner's answer for one of their own treatment records. p_medicines: [{"index": 0, "days": 5}, …]
-- where index is the place of the medicine in that record's own list.
create or replace function public.rx_record_use(p_record uuid, p_status text, p_birds integer default null, p_medicines jsonb default '[]'::jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_use jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_status is null or p_status not in ('given', 'not_yet', 'not_given') then raise exception 'Unknown answer.'; end if;
  if p_birds is not null and (p_birds < 1 or p_birds > 10000000) then raise exception 'Bird count is out of range.'; end if;

  select jsonb_array_length(l.medicines) into v_count
    from public.prescription_analysis_logs l
   where l.id = p_record and l.user_id = auth.uid() and l.purpose = 'treatment'
   for update;
  if not found then return false; end if;

  if p_status = 'given' then
    if jsonb_typeof(p_medicines) is distinct from 'array' or jsonb_array_length(p_medicines) not between 1 and 12 then
      raise exception 'Choose at least one medicine.';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('index', x.i, 'days', x.d) order by x.i), '[]'::jsonb) into v_use
      from (
        select distinct on ((m ->> 'index')::integer) (m ->> 'index')::integer as i, (m ->> 'days')::integer as d
          from jsonb_array_elements(p_medicines) m
         where (m ->> 'index') ~ '^\d{1,2}$'
           and (m ->> 'days' is null or (m ->> 'days') ~ '^\d{1,2}$')
      ) x
     where x.i < v_count and (x.d is null or x.d between 1 and 60);
    if jsonb_array_length(v_use) = 0 then raise exception 'Choose at least one medicine.'; end if;
  end if;

  update public.prescription_analysis_logs
     set use_status = p_status,
         flock_size = case when p_status = 'given' then p_birds else null end,
         medicine_use = v_use,
         use_recorded_at = now()
   where id = p_record and user_id = auth.uid();
  return true;
end;
$$;
revoke all on function public.rx_record_use(uuid, text, integer, jsonb) from public, anon;
grant execute on function public.rx_record_use(uuid, text, integer, jsonb) to authenticated;

-- The export from phase 2 keeps its columns, but now holds treatment records only.
create or replace view public.prescription_analysis_export
with (security_invoker = true)
as
select
  l.id as record_id,
  date_trunc('week', l.created_at)::date as week_start,
  l.request_source,
  l.platform,
  l.app_language,
  l.prescribed_by,
  l.target_disease,
  l.clinical_signs,
  l.species,
  l.production_type,
  l.flock_size,
  l.bird_age_days,
  l.division,
  l.district,
  l.upazila,
  l.union_name,
  l.ulo_name,
  l.location_source,
  round(l.latitude::numeric, 2) as latitude_1km,
  round(l.longitude::numeric, 2) as longitude_1km,
  l.antimicrobial_generics,
  l.antimicrobial_count,
  l.banned_drug_detected,
  l.withdrawal_statuses,
  l.alerts
from public.prescription_analysis_logs l
where l.purpose = 'treatment';

-- De-identified research export: treatment records only, one row per medicine. A name that is not in
-- the medicine database is left out (it is free text) and counted as 'not_in_database'. Week and
-- district only: no user, file, text or coordinates. Reads with the caller's own rights.
create or replace view public.rx_medicine_use_export
with (security_invoker = true)
as
select
  date_trunc('week', l.created_at)::date as week_start,
  l.district,
  l.species,
  l.production_type,
  l.prescribed_by,
  l.request_source,
  l.platform,
  case when m.item ->> 'match' = 'none' and m.item ->> 'status' <> 'banned_bd' then 'not_in_database' else coalesce(m.item ->> 'category', 'other') end as medicine_kind,
  case when m.item ->> 'match' = 'none' and m.item ->> 'status' <> 'banned_bd' then null else m.item -> 'generics' end as generics,
  coalesce((m.item ->> 'antimicrobial')::boolean, false) as is_antimicrobial,
  m.item ->> 'status' = 'banned_bd' as banned,
  case
    when l.use_status is null then 'not_answered'
    when l.use_status <> 'given' then l.use_status
    when u.item is null then 'not_given'
    else 'given'
  end as use_status,
  (u.item ->> 'days')::integer as days_given,
  case when l.use_status = 'given' and u.item is not null then l.flock_size end as birds
from public.prescription_analysis_logs l
cross join lateral jsonb_array_elements(l.medicines) with ordinality as m(item, nth)
left join lateral (
  select x as item from jsonb_array_elements(l.medicine_use) x where (x ->> 'index')::integer = m.nth - 1 limit 1
) u on true
where l.purpose = 'treatment';
revoke all on public.rx_medicine_use_export from public, anon;
grant select on public.rx_medicine_use_export to authenticated;
