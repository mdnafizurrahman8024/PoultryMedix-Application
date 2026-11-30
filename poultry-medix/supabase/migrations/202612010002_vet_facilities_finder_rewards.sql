-- Nearest vet hospital / clinic finder: community-submitted facilities with admin review,
-- automatic +5 point reward on approval, and an opt-in partner clinic listing for verified vets.

-- 1. Profile counters + vet opt-in for showing a clinic phone number in the finder
alter table public.profiles
  add column if not exists contribution_points integer not null default 0 check (contribution_points >= 0),
  add column if not exists clinic_phone_public boolean not null default false;

-- Recreate the profile guard so clients cannot self-award contribution_points either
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
      new.contribution_points := 0;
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
      if new.contribution_points is distinct from old.contribution_points then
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

-- Signup trigger: also store the vet clinic phone opt-in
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
    clinic_phone_public,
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
    (parsed_role = 'reg_vet' and lower(coalesce(meta ->> 'clinic_phone_public', '')) = 'true'),
    'pending',
    parsed_onboarding
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 2. Community-submitted facilities
create table if not exists public.vet_facilities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 3 and 160),
  bn_name text not null default '' check (char_length(bn_name) <= 160),
  facility_type text not null check (facility_type in ('govt_ulo', 'university_vth', 'private_clinic', 'diagnostic_lab')),
  district text not null check (char_length(trim(district)) between 2 and 80),
  upazila text not null default '' check (char_length(upazila) <= 80),
  union_name text not null default '' check (char_length(union_name) <= 80),
  latitude double precision not null check (latitude between 20.3 and 26.85),
  longitude double precision not null check (longitude between 87.9 and 92.9),
  phone text not null default '' check (char_length(phone) <= 32),
  services text not null default '' check (char_length(services) <= 400),
  emergency_24x7 boolean not null default false,
  photo_url text not null default '' check (char_length(photo_url) <= 300),
  submitted_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reward_credited boolean not null default false,
  review_note text not null default '' check (char_length(review_note) <= 300),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists vet_facilities_status_idx on public.vet_facilities (status, created_at desc);
create index if not exists vet_facilities_submitter_idx on public.vet_facilities (submitted_by, created_at desc);
create index if not exists vet_facilities_lat_lng_idx on public.vet_facilities (latitude, longitude) where status = 'approved';

create or replace function public.is_facility_reviewer()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'dls_officer');
$$;

-- Guard inserts / updates and credit +5 points exactly once on approval
create or replace function public.handle_vet_facility_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer := 0;
begin
  if tg_op = 'INSERT' then
    if not public.is_facility_reviewer() then
      new.submitted_by := auth.uid();
      new.status := 'pending';
      new.reward_credited := false;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.review_note := '';
    end if;
    return new;
  end if;

  if not public.is_facility_reviewer() then
    raise exception 'Unauthorized: only admins can review vet facility submissions.';
  end if;

  new.submitted_by := old.submitted_by;
  new.created_at := old.created_at;

  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    -- service_role / SQL editor reviews have no profile row to reference
    new.reviewed_by := (select p.id from public.profiles p where p.id = auth.uid());
    new.reviewed_at := now();
  end if;

  if new.status = 'approved' and not old.reward_credited then
    insert into public.point_transactions (user_id, amount, reason, reference_id)
    values (new.submitted_by, 5, 'vet_facility_approved', new.id::text)
    on conflict do nothing;

    get diagnostics inserted_count = row_count;
    if inserted_count > 0 then
      update public.profiles
         set total_points = total_points + 5,
             contribution_points = contribution_points + 5,
             verified_contributions_count = verified_contributions_count + 1
       where id = new.submitted_by;
    end if;
    new.reward_credited := true;
  else
    new.reward_credited := old.reward_credited;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_handle_vet_facility_review on public.vet_facilities;
create trigger trg_handle_vet_facility_review
  before insert or update on public.vet_facilities
  for each row execute function public.handle_vet_facility_review();

alter table public.vet_facilities enable row level security;

drop policy if exists "Read approved, own or all-for-reviewers vet facilities" on public.vet_facilities;
create policy "Read approved, own or all-for-reviewers vet facilities"
  on public.vet_facilities for select to authenticated
  using (status = 'approved' or submitted_by = auth.uid() or public.is_facility_reviewer());

drop policy if exists "Authenticated users submit pending vet facilities" on public.vet_facilities;
create policy "Authenticated users submit pending vet facilities"
  on public.vet_facilities for insert to authenticated
  with check (submitted_by = auth.uid() and status = 'pending' and reward_credited = false);

drop policy if exists "Reviewers update vet facilities" on public.vet_facilities;
create policy "Reviewers update vet facilities"
  on public.vet_facilities for update to authenticated
  using (public.is_facility_reviewer())
  with check (public.is_facility_reviewer());

grant select, insert, update on public.vet_facilities to authenticated;

-- 3. Private bucket for optional signboard / proof photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vet-facility-proofs', 'vet-facility-proofs', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users upload vet facility proofs under own folder" on storage.objects;
create policy "Users upload vet facility proofs under own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'vet-facility-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Submitters and reviewers read vet facility proofs" on storage.objects;
create policy "Submitters and reviewers read vet facility proofs"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'vet-facility-proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_facility_reviewer())
  );

-- 4. Verified reg_vet clinics for the finder. Profiles RLS hides other users' rows, so this
--    security-definer function exposes only professional listing fields. The phone number is
--    returned only when the vet opted in (clinic_phone_public).
create or replace function public.list_partner_vet_clinics()
returns table (
  id uuid,
  full_name text,
  designation text,
  clinic_details text,
  phone text,
  district text,
  upazila text,
  union_name text,
  latitude double precision,
  longitude double precision,
  location_source text,
  consultation_fee_bdt integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id,
    p.full_name,
    p.designation,
    p.clinic_details,
    case when p.clinic_phone_public then p.phone else '' end,
    p.district,
    p.upazila,
    p.union_name,
    p.latitude,
    p.longitude,
    p.location_source,
    p.consultation_fee_bdt
  from public.profiles p
  where p.role = 'reg_vet'
    and p.is_verified = true
    and char_length(trim(coalesce(p.clinic_details, ''))) > 0
    and char_length(trim(coalesce(p.district, ''))) > 0
  order by p.full_name
  limit 500;
$$;

revoke all on function public.list_partner_vet_clinics() from public;
grant execute on function public.list_partner_vet_clinics() to authenticated;
