-- PoultryMedix Part 1: Role-Based Auth Schema, Profiles, Disease Chapters, Book Contributions & Prescriptions

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'user_role'
  ) then
    create type public.user_role as enum ('farmer', 'vet_student', 'intern_vet', 'reg_vet');
  end if;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 1 and 120),
  email text not null default '' check (char_length(email) <= 255),
  phone text not null default '' check (char_length(phone) <= 30),
  role public.user_role not null default 'farmer',
  farm_location text not null default '' check (char_length(farm_location) <= 160),
  university_name text not null default '' check (char_length(university_name) <= 160),
  student_id text not null default '' check (char_length(student_id) <= 80),
  intern_id text not null default '' check (char_length(intern_id) <= 80),
  supervisor_id uuid references public.profiles(id) on delete set null,
  bvc_reg_no text not null default '' check (char_length(bvc_reg_no) <= 60),
  clinic_details text not null default '' check (char_length(clinic_details) <= 240),
  is_verified boolean not null default false,
  total_points integer not null default 0 check (total_points >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_vet_student_fields_chk check (
    role <> 'vet_student'
    or (
      nullif(trim(university_name), '') is not null
      and nullif(trim(student_id), '') is not null
    )
  ),
  constraint profiles_intern_vet_fields_chk check (
    role <> 'intern_vet'
    or (
      nullif(trim(university_name), '') is not null
      and nullif(trim(intern_id), '') is not null
      and supervisor_id is not null
    )
  ),
  constraint profiles_reg_vet_fields_chk check (
    role <> 'reg_vet'
    or (
      nullif(trim(bvc_reg_no), '') is not null
      and nullif(trim(clinic_details), '') is not null
    )
  )
);

create index if not exists profiles_role_verified_idx
  on public.profiles (role, is_verified);
create index if not exists profiles_supervisor_idx
  on public.profiles (supervisor_id)
  where supervisor_id is not null;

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

  if tg_op = 'UPDATE' and not is_admin_caller then
    if new.role is distinct from old.role then
      raise exception 'Unauthorized: user role cannot be changed from client session.';
    end if;
    if new.is_verified is distinct from old.is_verified then
      raise exception 'Unauthorized: verification status can only be modified by administrators.';
    end if;
    if new.total_points is distinct from old.total_points then
      raise exception 'Unauthorized: contribution points are awarded server-side only.';
    end if;
    if old.is_verified = true and new.bvc_reg_no is distinct from old.bvc_reg_no then
      raise exception 'Unauthorized: verified BVC registration number cannot be modified directly.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_profile_security on public.profiles;
create trigger trg_enforce_profile_security
  before insert or update on public.profiles
  for each row execute function public.enforce_profile_security();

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
begin
  if raw_role in ('farmer', 'vet_student', 'intern_vet', 'reg_vet') then
    parsed_role := raw_role::public.user_role;
  end if;

  if raw_sup is not null then
    parsed_sup := raw_sup::uuid;
  end if;

  insert into public.profiles (
    id,
    full_name,
    email,
    phone,
    role,
    farm_location,
    university_name,
    student_id,
    intern_id,
    supervisor_id,
    bvc_reg_no,
    clinic_details
  )
  values (
    new.id,
    parsed_name,
    coalesce(new.email, ''),
    coalesce(new.phone, trim(coalesce(meta ->> 'phone', ''))),
    parsed_role,
    trim(coalesce(meta ->> 'farm_location', '')),
    trim(coalesce(meta ->> 'university_name', '')),
    trim(coalesce(meta ->> 'student_id', '')),
    trim(coalesce(meta ->> 'intern_id', '')),
    parsed_sup,
    trim(coalesce(meta ->> 'bvc_reg_no', '')),
    trim(coalesce(meta ->> 'clinic_details', ''))
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

create or replace function public.list_verified_supervisors(search_query text default '')
returns table (
  id uuid,
  full_name text,
  bvc_reg_no text,
  clinic_details text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.full_name, p.bvc_reg_no, p.clinic_details
  from public.profiles p
  where p.role = 'reg_vet'
    and p.is_verified = true
    and (
      nullif(trim(coalesce(search_query, '')), '') is null
      or p.full_name ilike ('%' || trim(search_query) || '%')
      or p.bvc_reg_no ilike ('%' || trim(search_query) || '%')
      or p.clinic_details ilike ('%' || trim(search_query) || '%')
    )
  order by p.full_name asc
  limit 40;
$$;

revoke all on function public.list_verified_supervisors(text) from public;
grant execute on function public.list_verified_supervisors(text) to anon, authenticated;

alter table public.profiles enable row level security;

create policy "Users and supervisors read permitted profiles"
  on public.profiles for select to authenticated
  using (
    auth.uid() = id
    or auth.uid() = supervisor_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
  );

create policy "Users insert their own initial profile"
  on public.profiles for insert to authenticated
  with check (
    auth.uid() = id
    and is_verified = false
    and total_points = 0
  );

create policy "Users update their own non-privileged profile details"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

grant select, insert, update on public.profiles to authenticated;

-- 2. Digital Disease Book Chapters
create table if not exists public.disease_chapters (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('Bacterial', 'Viral', 'Parasitic', 'Fungal', 'Nutritional')),
  title_en text not null check (char_length(trim(title_en)) between 1 and 200),
  title_bn text not null default '',
  overview_en text not null default '',
  overview_bn text not null default '',
  clinical_signs_en text not null default '',
  clinical_signs_bn text not null default '',
  pm_lesions_en text not null default '',
  pm_lesions_bn text not null default '',
  farmer_guidelines_en text not null default '',
  farmer_guidelines_bn text not null default '',
  clinical_protocol_json jsonb not null default '[]'::jsonb check (jsonb_typeof(clinical_protocol_json) = 'array'),
  gallery_images jsonb not null default '[]'::jsonb check (jsonb_typeof(gallery_images) = 'array'),
  created_at timestamptz not null default now()
);

create index if not exists disease_chapters_category_idx
  on public.disease_chapters (category, title_en);

alter table public.disease_chapters enable row level security;

create policy "Anyone can read disease book chapters"
  on public.disease_chapters for select to anon, authenticated
  using (true);

create policy "Admins manage disease book chapters"
  on public.disease_chapters for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer'))
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer'));

grant select on public.disease_chapters to anon, authenticated;
grant insert, update, delete on public.disease_chapters to authenticated;

-- 3. Community / Academic Book Contributions & Moderation Points
create table if not exists public.book_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  disease_id uuid not null references public.disease_chapters(id) on delete cascade,
  contribution_type text not null check (contribution_type in ('correction', 'image')),
  image_category text check (image_category is null or image_category in ('clinical', 'pm')),
  description text not null check (char_length(trim(description)) between 1 and 5000),
  reference_source text not null default '' check (char_length(reference_source) <= 500),
  image_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_feedback text not null default '' check (char_length(admin_feedback) <= 2000),
  points_awarded integer not null default 5 check (points_awarded >= 0),
  created_at timestamptz not null default now(),
  constraint book_contributions_media_chk check (
    (contribution_type = 'correction' and image_category is null)
    or (
      contribution_type = 'image'
      and image_category in ('clinical', 'pm')
      and nullif(trim(coalesce(image_url, '')), '') is not null
    )
  )
);

create index if not exists book_contributions_disease_status_idx
  on public.book_contributions (disease_id, status, created_at desc);
create index if not exists book_contributions_user_idx
  on public.book_contributions (user_id, created_at desc);

create or replace function public.award_points_on_contribution_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'approved' then
    update public.profiles
    set total_points = total_points + new.points_awarded
    where id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_contribution_points on public.book_contributions;
create trigger trg_award_contribution_points
  after update on public.book_contributions
  for each row execute function public.award_points_on_contribution_approval();

alter table public.book_contributions enable row level security;

create policy "Users view own approved or moderated book contributions"
  on public.book_contributions for select to authenticated
  using (
    auth.uid() = user_id
    or status = 'approved'
    or (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
    )
  );

create policy "Authenticated users submit pending book contributions"
  on public.book_contributions for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and points_awarded = 5
  );

create policy "Admins or verified reg_vets review non-own contributions"
  on public.book_contributions for update to authenticated
  using (
    auth.uid() <> user_id
    and (
      (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
      )
    )
  )
  with check (
    auth.uid() <> user_id
    and status in ('approved', 'rejected')
  );

grant select, insert, update on public.book_contributions to authenticated;

-- 4. Supervised & Immutable Prescriptions Table
create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  rx_code text not null unique check (char_length(trim(rx_code)) between 4 and 64),
  created_by_id uuid not null references public.profiles(id) on delete restrict,
  creator_role public.user_role not null check (creator_role in ('intern_vet', 'reg_vet')),
  supervisor_id uuid references public.profiles(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved')),
  patient_flock_data jsonb not null default '{}'::jsonb check (jsonb_typeof(patient_flock_data) = 'object'),
  diagnosis text not null default '' check (char_length(diagnosis) <= 2000),
  medications jsonb not null default '[]'::jsonb check (jsonb_typeof(medications) = 'array'),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint prescriptions_intern_requires_supervisor_chk check (
    creator_role <> 'intern_vet'
    or supervisor_id is not null
  )
);

create index if not exists prescriptions_creator_created_idx
  on public.prescriptions (created_by_id, created_at desc);
create index if not exists prescriptions_supervisor_status_idx
  on public.prescriptions (supervisor_id, status, created_at desc)
  where supervisor_id is not null;

create or replace function public.enforce_prescription_workflow()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'approved' then
    raise exception 'Immutable record: approved prescriptions cannot be modified.';
  end if;

  if new.creator_role = 'intern_vet' and tg_op = 'INSERT' and new.status = 'approved' then
    raise exception 'Intern Doctor prescriptions require supervisor approval before finalization.';
  end if;

  if new.status = 'approved' then
    if tg_op = 'UPDATE' and old.creator_role = 'intern_vet' and auth.uid() is distinct from new.supervisor_id then
      raise exception 'Only the assigned Registered Veterinarian supervisor can approve intern prescriptions.';
    end if;
    new.approved_at := coalesce(new.approved_at, now());
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_prescription_workflow on public.prescriptions;
create trigger trg_enforce_prescription_workflow
  before insert or update on public.prescriptions
  for each row execute function public.enforce_prescription_workflow();

alter table public.prescriptions enable row level security;

create policy "Creators supervisors and patients read authorized prescriptions"
  on public.prescriptions for select to authenticated
  using (
    auth.uid() = created_by_id
    or auth.uid() = supervisor_id
    or (status = 'approved' and (patient_flock_data ->> 'farmer_user_id') = auth.uid()::text)
  );

create policy "Interns and verified reg_vets insert prescriptions"
  on public.prescriptions for insert to authenticated
  with check (
    auth.uid() = created_by_id
    and (
      exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = 'reg_vet'
          and p.is_verified = true
          and creator_role = 'reg_vet'
      )
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.role = 'intern_vet'
          and creator_role = 'intern_vet'
          and supervisor_id = p.supervisor_id
          and status in ('draft', 'pending_approval')
      )
    )
  );

create policy "Interns edit drafts and supervisors approve pending prescriptions"
  on public.prescriptions for update to authenticated
  using (
    status <> 'approved'
    and (
      auth.uid() = created_by_id
      or auth.uid() = supervisor_id
    )
  )
  with check (
    (
      auth.uid() = supervisor_id
      and exists (
        select 1 from public.profiles s
        where s.id = auth.uid() and s.role = 'reg_vet' and s.is_verified = true
      )
      and status in ('pending_approval', 'approved', 'draft')
    )
    or (
      auth.uid() = created_by_id
      and (
        (creator_role = 'intern_vet' and status in ('draft', 'pending_approval'))
        or (
          creator_role = 'reg_vet'
          and exists (
            select 1 from public.profiles v
            where v.id = auth.uid() and v.role = 'reg_vet' and v.is_verified = true
          )
        )
      )
    )
  );

grant select, insert, update on public.prescriptions to authenticated;
