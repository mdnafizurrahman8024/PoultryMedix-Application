-- Hybrid Intern Supervisor (App Vet + Manual), Farmer Shed Type, Preferred Language & Clean Phone-Alias Handling

alter table public.profiles
  add column if not exists preferred_language text not null default 'en'
    check (preferred_language in ('en', 'bn')),
  add column if not exists shed_type text not null default ''
    check (shed_type in ('', 'Open', 'Controlled')),
  add column if not exists manual_supervisor boolean not null default false,
  add column if not exists manual_supervisor_name text not null default '',
  add column if not exists manual_supervisor_designation_org text not null default '',
  add column if not exists manual_supervisor_bvc_no text not null default '',
  add column if not exists manual_supervisor_contact text not null default '';

create or replace function public.enforce_profile_security()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  is_admin_caller boolean := (jwt_role = 'service_role' or app_role in ('admin', 'dls_officer'));
  is_initial_onboarding boolean := (
    tg_op = 'UPDATE'
    and coalesce(old.onboarding_completed, false) = false
    and coalesce(new.onboarding_completed, false) = true
  );
begin
  new.updated_at := now();

  if new.role = 'intern_vet' then
    if coalesce(new.manual_supervisor, false) = true then
      new.supervisor_id := null;
      if char_length(trim(coalesce(new.manual_supervisor_name, ''))) = 0
         or char_length(trim(coalesce(new.manual_supervisor_designation_org, ''))) = 0 then
        raise exception 'Manual supervisor requires both supervisor name and designation / organization.';
      end if;
    else
      if not exists (
        select 1
        from public.profiles sup
        where sup.id = new.supervisor_id
          and sup.role = 'reg_vet'
          and sup.is_verified = true
      ) then
        raise exception 'Intern Doctor supervisor_id must reference a verified Registered Veterinarian (reg_vet).';
      end if;
    end if;
  end if;

  if not is_admin_caller then
    if tg_op = 'INSERT' then
      new.is_verified := false;
      new.verification_status := 'pending';
      new.total_points := 0;
    end if;

    if tg_op = 'UPDATE' then
      if new.role is distinct from old.role and not is_initial_onboarding then
        raise exception 'Unauthorized: user role cannot be changed from client session.';
      end if;
      if new.is_verified is distinct from old.is_verified then
        raise exception 'Unauthorized: verification status can only be modified by administrators.';
      end if;
      if new.verification_status is distinct from old.verification_status then
        if is_initial_onboarding and new.verification_status = 'pending' then
          new.verification_status := 'pending';
        else
          raise exception 'Unauthorized: verification status can only be modified by administrators.';
        end if;
      end if;
      if new.total_points is distinct from old.total_points then
        raise exception 'Unauthorized: contribution points are awarded server-side only.';
      end if;
      if old.is_verified = true and new.bvc_reg_no is distinct from old.bvc_reg_no then
        raise exception 'Unauthorized: verified BVC registration number cannot be modified directly.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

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

  insert into public.profiles (
    id,
    full_name,
    email,
    phone,
    role,
    preferred_language,
    district,
    upazila,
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
    parsed_phone,
    parsed_role,
    parsed_lang,
    trim(coalesce(meta ->> 'district', '')),
    trim(coalesce(meta ->> 'upazila', '')),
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
