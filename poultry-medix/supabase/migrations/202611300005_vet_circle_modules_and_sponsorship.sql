-- Part 3: Vet Circle 4 Poultry Modules & 1-at-a-Time Doctor Mentorship Sponsorship

-- 1. Poultry Skill Workshops & Enrollments
create table if not exists public.poultry_workshops (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (char_length(trim(slug)) between 2 and 120),
  host_doctor_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(trim(title)) between 3 and 200),
  description text not null default '' check (char_length(description) <= 4000),
  category text not null default 'Necropsy & Diagnostics',
  access_mode text not null default 'points' check (access_mode in ('free', 'points', 'sponsored')),
  points_cost integer not null default 0 check (points_cost >= 0),
  fee_bdt integer not null default 0 check (fee_bdt >= 0),
  duration_label text not null default '2.5 hrs',
  created_at timestamptz not null default now()
);

create table if not exists public.workshop_enrollments (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.poultry_workshops(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  enrollment_type text not null check (enrollment_type in ('free', 'points_redeemed', 'doctor_sponsored')),
  sponsored_by_doctor_id uuid references public.profiles(id) on delete set null,
  sponsored_by_name text not null default '',
  certificate_code text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workshop_id, user_id)
);

-- 2. Weekly Grand Rounds & Weekly Case Challenge (+5 Points Winner)
create table if not exists public.grand_rounds (
  id uuid primary key default gen_random_uuid(),
  host_doctor_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 240),
  topic text not null check (char_length(trim(topic)) between 3 and 240),
  scheduled_at timestamptz not null,
  meeting_url text not null default '' check (char_length(meeting_url) <= 500),
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'archived')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_case_challenges (
  id uuid primary key default gen_random_uuid(),
  host_doctor_id uuid not null references public.profiles(id) on delete cascade,
  week_label text not null default '',
  title text not null check (char_length(trim(title)) between 3 and 240),
  clinical_signs text not null,
  pm_lesion_urls jsonb not null default '[]'::jsonb check (jsonb_typeof(pm_lesion_urls) = 'array'),
  official_solution text not null default '',
  best_submission_id uuid,
  status text not null default 'open' check (status in ('open', 'solved')),
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_challenge_submissions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.weekly_case_challenges(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  differential_diagnosis text not null check (char_length(trim(differential_diagnosis)) between 3 and 1500),
  treatment_plan text not null check (char_length(trim(treatment_plan)) between 3 and 2000),
  is_winner boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. Field Shadowing Visits & Student Observer Requests
create table if not exists public.field_shadowing_visits (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.profiles(id) on delete cascade,
  district text not null check (char_length(trim(district)) between 2 and 80),
  upazila text not null check (char_length(trim(upazila)) between 2 and 120),
  farm_type text not null check (char_length(trim(farm_type)) between 2 and 120),
  visit_date date not null,
  total_slots integer not null default 2 check (total_slots between 1 and 12),
  remaining_slots integer not null default 2 check (remaining_slots >= 0),
  notes text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.field_shadowing_requests (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.field_shadowing_visits(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (visit_id, student_id)
);

-- 4. "Get Sponsored via Doctor" Mentorship Workflow (Strict 1-at-a-Time Lock)
create table if not exists public.sponsorship_offers (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.profiles(id) on delete cascade,
  total_slots integer not null check (total_slots between 1 and 25),
  remaining_slots integer not null check (remaining_slots >= 0 and remaining_slots <= total_slots),
  points_per_slot integer not null default 100 check (points_per_slot > 0),
  workshop_id uuid references public.poultry_workshops(id) on delete set null,
  doctor_note text not null default '' check (char_length(doctor_note) <= 1000),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.sponsorship_applications (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.sponsorship_offers(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  workshop_id uuid not null references public.poultry_workshops(id) on delete cascade,
  motivation_note text not null default '' check (char_length(motivation_note) <= 1500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- Strict Database Lock: at most ONE pending sponsorship application per student at any time
create unique index if not exists one_pending_application_per_student
  on public.sponsorship_applications (student_id)
  where status = 'pending';

create index if not exists sponsorship_offers_active_slots_idx
  on public.sponsorship_offers (status, remaining_slots)
  where status = 'active' and remaining_slots > 0;

-- Enable RLS across all Vet Circle module tables (restricted strictly to vet_student, intern_vet, reg_vet)
alter table public.poultry_workshops enable row level security;
alter table public.workshop_enrollments enable row level security;
alter table public.grand_rounds enable row level security;
alter table public.weekly_case_challenges enable row level security;
alter table public.weekly_challenge_submissions enable row level security;
alter table public.field_shadowing_visits enable row level security;
alter table public.field_shadowing_requests enable row level security;
alter table public.sponsorship_offers enable row level security;
alter table public.sponsorship_applications enable row level security;

create policy "Academic roles read poultry workshops"
  on public.poultry_workshops for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Users manage own workshop enrollments"
  on public.workshop_enrollments for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Academic roles view grand rounds"
  on public.grand_rounds for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Verified reg_vets host grand rounds"
  on public.grand_rounds for insert to authenticated
  with check (
    auth.uid() = host_doctor_id
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true)
  );

create policy "Academic roles view weekly case challenges"
  on public.weekly_case_challenges for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Academic roles read and submit weekly challenge responses"
  on public.weekly_challenge_submissions for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Academic roles submit challenge entries"
  on public.weekly_challenge_submissions for insert to authenticated
  with check (
    auth.uid() = author_id
    and is_winner = false
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet'))
  );

create policy "Academic roles inspect field shadowing visits"
  on public.field_shadowing_visits for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Verified reg_vets create field shadowing visits"
  on public.field_shadowing_visits for insert to authenticated
  with check (
    auth.uid() = doctor_id
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true)
  );

create policy "Students request and doctors review field shadowing slots"
  on public.field_shadowing_requests for select to authenticated
  using (
    auth.uid() = student_id
    or exists (select 1 from public.field_shadowing_visits v where v.id = visit_id and v.doctor_id = auth.uid())
  );

create policy "Academic roles read active sponsorship offers"
  on public.sponsorship_offers for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')));

create policy "Students and offering doctors view sponsorship applications"
  on public.sponsorship_applications for select to authenticated
  using (
    auth.uid() = student_id
    or exists (select 1 from public.sponsorship_offers o where o.id = offer_id and o.doctor_id = auth.uid())
  );

-- Atomic Doctor Sponsorship Offer RPC (Escrows N * points_per_slot from doctor points)
create or replace function public.create_doctor_sponsorship_offer(
  p_total_slots integer,
  p_points_per_slot integer default 100,
  p_workshop_id uuid default null,
  p_doctor_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  caller_role public.user_role;
  caller_bal integer := 0;
  escrow_cost integer := 0;
  new_offer_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;
  if p_total_slots is null or p_total_slots < 1 or p_total_slots > 25 then
    raise exception 'Slots must be between 1 and 25.';
  end if;

  select role, total_points
    into caller_role, caller_bal
    from public.profiles
   where id = caller_id
   for update;

  if caller_role <> 'reg_vet' then
    raise exception 'Only Registered Veterinarians may offer student sponsorships.';
  end if;

  escrow_cost := p_total_slots * greatest(1, p_points_per_slot);
  if caller_bal < escrow_cost then
    raise exception 'Insufficient points (% available, % required for escrow).', caller_bal, escrow_cost;
  end if;

  update public.profiles
     set total_points = total_points - escrow_cost,
         updated_at = now()
   where id = caller_id;

  insert into public.sponsorship_offers (doctor_id, total_slots, remaining_slots, points_per_slot, workshop_id, doctor_note)
  values (caller_id, p_total_slots, p_total_slots, greatest(1, p_points_per_slot), p_workshop_id, coalesce(p_doctor_note, ''))
  returning id into new_offer_id;

  insert into public.point_transactions (user_id, amount, reason, reference_id)
  values (caller_id, -escrow_cost, 'sponsor_vet_student_escrow', new_offer_id::text);

  return new_offer_id;
end;
$$;

-- Atomic Student Application RPC enforcing 1-Doctor-at-a-Time Lock
create or replace function public.apply_for_doctor_sponsorship(
  p_offer_id uuid,
  p_workshop_id uuid,
  p_motivation_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  caller_role public.user_role;
  offer_rec public.sponsorship_offers%rowtype;
  new_app_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;

  select role into caller_role from public.profiles where id = caller_id;
  if caller_role not in ('vet_student', 'intern_vet') then
    raise exception 'Only Vet Students and Intern Doctors may apply for workshop sponsorships.';
  end if;

  select * into offer_rec
    from public.sponsorship_offers
   where id = p_offer_id
   for update;

  if offer_rec.id is null or offer_rec.status <> 'active' or offer_rec.remaining_slots < 1 then
    raise exception 'Selected doctor sponsorship offer has no remaining slots.';
  end if;

  insert into public.sponsorship_applications (offer_id, student_id, workshop_id, motivation_note, status)
  values (p_offer_id, caller_id, p_workshop_id, coalesce(p_motivation_note, ''), 'pending')
  returning id into new_app_id;

  return new_app_id;
exception
  when unique_violation then
    raise exception 'Active sponsorship request already pending with another doctor. Wait for review before applying again.';
end;
$$;

-- Atomic Doctor Review RPC (Accept -> enroll student, stamp sponsor, bump directory badge; Decline -> release lock)
create or replace function public.resolve_sponsorship_application(
  p_application_id uuid,
  p_decision text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  app_rec public.sponsorship_applications%rowtype;
  offer_rec public.sponsorship_offers%rowtype;
  doc_name text;
  cert_code text;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid decision: must be approved or rejected.';
  end if;

  select * into app_rec
    from public.sponsorship_applications
   where id = p_application_id
   for update;

  if app_rec.id is null or app_rec.status <> 'pending' then
    raise exception 'Pending sponsorship application not found.';
  end if;

  select * into offer_rec
    from public.sponsorship_offers
   where id = app_rec.offer_id
   for update;

  if offer_rec.doctor_id <> caller_id then
    raise exception 'Unauthorized: only the offering Registered Veterinarian can resolve this application.';
  end if;

  if p_decision = 'rejected' then
    update public.sponsorship_applications
       set status = 'rejected',
           resolved_at = now()
     where id = app_rec.id;
    return 'rejected';
  end if;

  if offer_rec.remaining_slots < 1 then
    raise exception 'No remaining sponsorship slots available.';
  end if;

  select full_name into doc_name from public.profiles where id = caller_id;
  cert_code := 'PMX-CERT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  update public.sponsorship_offers
     set remaining_slots = remaining_slots - 1,
         status = case when remaining_slots - 1 <= 0 then 'closed' else 'active' end
   where id = offer_rec.id;

  update public.sponsorship_applications
     set status = 'approved',
         resolved_at = now()
   where id = app_rec.id;

  update public.profiles
     set sponsored_students_count = sponsored_students_count + 1,
         updated_at = now()
   where id = caller_id;

  insert into public.workshop_enrollments (
    workshop_id, user_id, enrollment_type, sponsored_by_doctor_id, sponsored_by_name, certificate_code, completed_at
  )
  values (
    app_rec.workshop_id, app_rec.student_id, 'doctor_sponsored', caller_id,
    'Sponsored by ' || case when coalesce(doc_name, '') ~* '\mDVM\M' then doc_name else coalesce(doc_name, 'Registered Veterinarian') || ', DVM' end,
    cert_code,
    null
  )
  on conflict (workshop_id, user_id) do update
    set enrollment_type = 'doctor_sponsored',
        sponsored_by_doctor_id = excluded.sponsored_by_doctor_id,
        sponsored_by_name = excluded.sponsored_by_name;

  return 'approved';
end;
$$;

-- Host reg_vet marks best Case Challenge response -> awards +5 Points & Case Solver badge
create or replace function public.award_case_challenge_winner(
  p_challenge_id uuid,
  p_submission_id uuid,
  p_official_solution text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  ch_rec public.weekly_case_challenges%rowtype;
  sub_rec public.weekly_challenge_submissions%rowtype;
  inserted_count integer := 0;
begin
  select * into ch_rec from public.weekly_case_challenges where id = p_challenge_id for update;
  if ch_rec.id is null or ch_rec.host_doctor_id <> caller_id then
    raise exception 'Unauthorized: only the hosting Registered Veterinarian can resolve this challenge.';
  end if;

  select * into sub_rec from public.weekly_challenge_submissions where id = p_submission_id and challenge_id = p_challenge_id;
  if sub_rec.id is null then
    raise exception 'Challenge submission not found.';
  end if;

  update public.weekly_challenge_submissions
     set is_winner = true
   where id = p_submission_id;

  update public.weekly_case_challenges
     set status = 'solved',
         best_submission_id = p_submission_id,
         official_solution = coalesce(nullif(trim(p_official_solution), ''), official_solution)
   where id = p_challenge_id;

  insert into public.point_transactions (user_id, amount, reason, reference_id)
  values (sub_rec.author_id, 5, 'case_challenge_completed', p_challenge_id::text)
  on conflict do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count > 0 then
    update public.profiles
       set total_points = total_points + 5,
           verified_contributions_count = verified_contributions_count + 1,
           updated_at = now()
     where id = sub_rec.author_id;
  end if;

  return inserted_count;
end;
$$;

grant execute on function public.create_doctor_sponsorship_offer(integer, integer, uuid, text) to authenticated;
grant execute on function public.apply_for_doctor_sponsorship(uuid, uuid, text) to authenticated;
grant execute on function public.resolve_sponsorship_application(uuid, text) to authenticated;
grant execute on function public.award_case_challenge_winner(uuid, uuid, text) to authenticated;
