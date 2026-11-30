-- Auth Landing Mode Selector & Role-Specific Registration Fields
-- Extends public.profiles with district/upazila, role verification documents, consultation fee/schedule, and post-login onboarding state

alter table public.profiles
  add column if not exists verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected')),
  add column if not exists district text not null default '',
  add column if not exists upazila text not null default '',
  add column if not exists avatar_url text not null default '',
  add column if not exists research_consent boolean not null default false,
  add column if not exists farm_type text not null default '',
  add column if not exists farm_name text not null default '',
  add column if not exists approx_flock_size integer,
  add column if not exists academic_year_semester text not null default '',
  add column if not exists student_id_card_url text not null default '',
  add column if not exists clinical_interest_tags jsonb not null default '[]'::jsonb
    check (jsonb_typeof(clinical_interest_tags) = 'array'),
  add column if not exists intern_placement_location text not null default '',
  add column if not exists academic_degrees text not null default '',
  add column if not exists designation text not null default '',
  add column if not exists bvc_certificate_url text not null default '',
  add column if not exists digital_signature_url text not null default '',
  add column if not exists consultation_fee_bdt integer not null default 500,
  add column if not exists consultation_schedule_note text not null default '',
  add column if not exists onboarding_completed boolean not null default false;

-- Synchronize legacy accounts created before this migration
update public.profiles
set
  verification_status = case when is_verified then 'verified' else 'pending' end,
  onboarding_completed = true
where onboarding_completed = false
  and char_length(trim(coalesce(full_name, ''))) > 0;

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
  parsed_name text := coalesce(nullif(trim(meta ->> 'full_name'), ''), split_part(coalesce(new.email, 'User'), '@', 1));
  raw_sup text := nullif(trim(coalesce(meta ->> 'supervisor_id', '')), '');
  parsed_sup uuid := null;
  parsed_flock integer := null;
  parsed_fee integer := 500;
  parsed_tags jsonb := '[]'::jsonb;
  parsed_onboarding boolean := (lower(coalesce(meta ->> 'onboarding_completed', '')) = 'true');
begin
  if raw_role in ('farmer', 'vet_student', 'intern_vet', 'reg_vet') then
    parsed_role := raw_role::public.user_role;
  end if;

  if raw_sup ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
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
    district,
    upazila,
    avatar_url,
    research_consent,
    farm_type,
    farm_name,
    approx_flock_size,
    farm_location,
    university_name,
    student_id,
    academic_year_semester,
    student_id_card_url,
    clinical_interest_tags,
    intern_id,
    supervisor_id,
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
    coalesce(new.email, ''),
    coalesce(new.phone, trim(coalesce(meta ->> 'phone', ''))),
    parsed_role,
    trim(coalesce(meta ->> 'district', '')),
    trim(coalesce(meta ->> 'upazila', '')),
    trim(coalesce(meta ->> 'avatar_url', '')),
    (lower(coalesce(meta ->> 'research_consent', '')) = 'true'),
    trim(coalesce(meta ->> 'farm_type', '')),
    trim(coalesce(meta ->> 'farm_name', '')),
    parsed_flock,
    trim(coalesce(meta ->> 'farm_location', '')),
    trim(coalesce(meta ->> 'university_name', '')),
    trim(coalesce(meta ->> 'student_id', '')),
    trim(coalesce(meta ->> 'academic_year_semester', '')),
    trim(coalesce(meta ->> 'student_id_card_url', '')),
    parsed_tags,
    trim(coalesce(meta ->> 'intern_id', '')),
    parsed_sup,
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

insert into storage.buckets (id, name, public)
values ('profile-verification-media', 'profile-verification-media', false)
on conflict (id) do nothing;

drop policy if exists "Users upload their own profile verification media" on storage.objects;
create policy "Users upload their own profile verification media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-verification-media'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users read their own or admin verification media" on storage.objects;
create policy "Users read their own or admin verification media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-verification-media'
    and (
      auth.uid()::text = (storage.foldername(name))[1]
      or (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
    )
  );
