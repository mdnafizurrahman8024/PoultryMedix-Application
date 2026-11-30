-- Precise farm / clinic coordinates for outbreak surveillance, spatial research,
-- farm-level weather alerts and nearest vet / ULO distance ranking.
--
-- Privacy model:
--   * Exact latitude / longitude live on public.profiles. Its existing RLS lets only the
--     account owner, an intern's supervisor and admin / dls_officer analysts read the row.
--   * Public outbreak maps must use public.get_public_farm_location_points(), which returns
--     ~5 km grid-aggregated cells unless the owner set precise_location_consent = true.

alter table public.profiles
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists location_source text,
  add column if not exists location_updated_at timestamptz,
  add column if not exists precise_location_consent boolean not null default false;

alter table public.profiles drop constraint if exists profiles_location_source_check;
alter table public.profiles
  add constraint profiles_location_source_check
  check (location_source is null or location_source in ('map_pin', 'gps', 'admin_centroid'));

alter table public.profiles drop constraint if exists profiles_lat_lng_range_check;
alter table public.profiles
  add constraint profiles_lat_lng_range_check
  check (
    (latitude is null and longitude is null)
    or (latitude between -90 and 90 and longitude between -180 and 180)
  );

create index if not exists profiles_lat_lng_idx
  on public.profiles (latitude, longitude)
  where latitude is not null and longitude is not null;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  raw_role text := coalesce(meta ->> 'role', 'farmer');
  parsed_role public.user_role := 'farmer';
  raw_name text := coalesce(nullif(trim(meta ->> 'full_name'), ''), '');
  parsed_email text := case
    when lower(coalesce(new.email, '')) ~ '^phone_[0-9]+@poultrymedix\.app$' then ''
    else coalesce(new.email, '')
  end;
  parsed_backup_email text := lower(trim(coalesce(meta ->> 'backup_email', '')));
  parsed_phone text := coalesce(nullif(trim(coalesce(new.phone, '')), ''), trim(coalesce(meta ->> 'phone', '')));
  parsed_name text := coalesce(
    nullif(raw_name, ''),
    nullif(parsed_phone, ''),
    split_part(coalesce(nullif(parsed_email, ''), 'User'), '@', 1)
  );
  parsed_manual_sup boolean := (lower(coalesce(meta ->> 'manual_supervisor', '')) = 'true');
  raw_sup text := nullif(trim(coalesce(meta ->> 'supervisor_id', '')), '');
  parsed_sup uuid := null;
  parsed_flock integer := null;
  parsed_fee integer := 500;
  parsed_tags jsonb := '[]'::jsonb;
  parsed_lang text := case when lower(coalesce(meta ->> 'preferred_language', '')) = 'bn' then 'bn' else 'en' end;
  parsed_shed text := case when (meta ->> 'shed_type') in ('Open', 'Controlled') then (meta ->> 'shed_type') else '' end;
  parsed_onboarding boolean := (lower(coalesce(meta ->> 'onboarding_completed', '')) = 'true');
  parsed_lat double precision := null;
  parsed_lng double precision := null;
  parsed_loc_source text := null;
  parsed_precise_consent boolean := (lower(coalesce(meta ->> 'precise_location_consent', '')) = 'true');
begin
  if raw_role in ('farmer', 'vet_student', 'intern_vet', 'reg_vet') then
    parsed_role := raw_role::public.user_role;
  end if;

  if not parsed_manual_sup and raw_sup ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    parsed_sup := raw_sup::uuid;
  end if;

  if coalesce(meta ->> 'approx_flock_size', '') ~ '^[0-9]+$' then
    parsed_flock := (meta ->> 'approx_flock_size')::integer;
  end if;

  if coalesce(meta ->> 'consultation_fee_bdt', '') ~ '^[0-9]+$' then
    parsed_fee := greatest(0, (meta ->> 'consultation_fee_bdt')::integer);
  end if;

  if jsonb_typeof(meta -> 'clinical_interest_tags') = 'array' then
    parsed_tags := meta -> 'clinical_interest_tags';
  end if;

  if coalesce(meta ->> 'latitude', '') ~ '^-?[0-9]{1,3}([.][0-9]+)?$'
     and coalesce(meta ->> 'longitude', '') ~ '^-?[0-9]{1,3}([.][0-9]+)?$' then
    parsed_lat := (meta ->> 'latitude')::double precision;
    parsed_lng := (meta ->> 'longitude')::double precision;
    if parsed_lat between -90 and 90 and parsed_lng between -180 and 180 then
      parsed_loc_source := case
        when (meta ->> 'location_source') in ('map_pin', 'gps', 'admin_centroid') then (meta ->> 'location_source')
        else 'map_pin'
      end;
    else
      parsed_lat := null;
      parsed_lng := null;
    end if;
  end if;

  insert into public.profiles (
    id,
    full_name,
    email,
    backup_email,
    phone,
    role,
    preferred_language,
    district,
    upazila,
    union_name,
    latitude,
    longitude,
    location_source,
    location_updated_at,
    precise_location_consent,
    avatar_url,
    research_consent,
    farm_type,
    farm_name,
    approx_flock_size,
    shed_type,
    farm_location,
    university_name,
    student_id,
    academic_year_semester,
    student_id_card_url,
    clinical_interest_tags,
    intern_id,
    supervisor_id,
    manual_supervisor,
    manual_supervisor_name,
    manual_supervisor_designation_org,
    manual_supervisor_bvc_no,
    manual_supervisor_contact,
    intern_placement_location,
    bvc_reg_no,
    academic_degrees,
    designation,
    clinic_details,
    bvc_certificate_url,
    digital_signature_url,
    consultation_fee_bdt,
    consultation_schedule_note,
    verification_status,
    onboarding_completed
  )
  values (
    new.id,
    parsed_name,
    parsed_email,
    parsed_backup_email,
    parsed_phone,
    parsed_role,
    parsed_lang,
    trim(coalesce(meta ->> 'district', '')),
    trim(coalesce(meta ->> 'upazila', '')),
    trim(coalesce(meta ->> 'union_name', '')),
    parsed_lat,
    parsed_lng,
    parsed_loc_source,
    case when parsed_lat is not null then now() else null end,
    parsed_precise_consent,
    trim(coalesce(meta ->> 'avatar_url', '')),
    (lower(coalesce(meta ->> 'research_consent', '')) = 'true'),
    trim(coalesce(meta ->> 'farm_type', '')),
    trim(coalesce(meta ->> 'farm_name', '')),
    parsed_flock,
    parsed_shed,
    trim(coalesce(meta ->> 'farm_location', '')),
    trim(coalesce(meta ->> 'university_name', '')),
    trim(coalesce(meta ->> 'student_id', '')),
    trim(coalesce(meta ->> 'academic_year_semester', '')),
    trim(coalesce(meta ->> 'student_id_card_url', '')),
    parsed_tags,
    trim(coalesce(meta ->> 'intern_id', '')),
    parsed_sup,
    parsed_manual_sup,
    trim(coalesce(meta ->> 'manual_supervisor_name', '')),
    trim(coalesce(meta ->> 'manual_supervisor_designation_org', '')),
    trim(coalesce(meta ->> 'manual_supervisor_bvc_no', '')),
    trim(coalesce(meta ->> 'manual_supervisor_contact', '')),
    trim(coalesce(meta ->> 'intern_placement_location', '')),
    trim(coalesce(meta ->> 'bvc_reg_no', '')),
    trim(coalesce(meta ->> 'academic_degrees', '')),
    trim(coalesce(meta ->> 'designation', '')),
    trim(coalesce(meta ->> 'clinic_details', '')),
    trim(coalesce(meta ->> 'bvc_certificate_url', '')),
    trim(coalesce(meta ->> 'digital_signature_url', '')),
    parsed_fee,
    trim(coalesce(meta ->> 'consultation_schedule_note', '')),
    'pending',
    parsed_onboarding
  )
  on conflict (id) do nothing;

  return new;
end;
$$;


-- Privacy-safe public feed: farmer pins snapped to a 0.05 degree (~5 km) grid and counted,
-- or exact points only where the owner explicitly consented. Returns no ids, names or contacts.
create or replace function public.get_public_farm_location_points()
returns table (
  latitude double precision,
  longitude double precision,
  farm_count integer,
  is_precise boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (case when p.precise_location_consent then p.latitude
          else round((p.latitude / 0.05)::numeric) * 0.05 end)::double precision as latitude,
    (case when p.precise_location_consent then p.longitude
          else round((p.longitude / 0.05)::numeric) * 0.05 end)::double precision as longitude,
    count(*)::integer as farm_count,
    p.precise_location_consent as is_precise
  from public.profiles p
  where p.role = 'farmer'
    and p.latitude is not null
    and p.longitude is not null
    and p.location_source in ('map_pin', 'gps')
  group by 1, 2, p.precise_location_consent;
$$;

revoke all on function public.get_public_farm_location_points() from public;
grant execute on function public.get_public_farm_location_points() to authenticated;
