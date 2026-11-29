-- Part 2: App-Driven Point Economy (+5 Points), Ledger & Role-Synced Redemption

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check (amount <> 0),
  reason text not null check (char_length(trim(reason)) between 3 and 160),
  reference_id text not null default '' check (char_length(reference_id) <= 160),
  created_at timestamptz not null default now()
);

create index if not exists point_transactions_user_created_idx
  on public.point_transactions (user_id, created_at desc);

create unique index if not exists point_transactions_dedup_credit_idx
  on public.point_transactions (user_id, reason, reference_id)
  where amount > 0 and reference_id <> '';

create table if not exists public.vet_sponsorships (
  id uuid primary key default gen_random_uuid(),
  sponsor_vet_id uuid not null references public.profiles(id) on delete cascade,
  student_profile_id uuid references public.profiles(id) on delete set null,
  workshop_title text not null check (char_length(trim(workshop_title)) between 3 and 180),
  points_spent integer not null default 100 check (points_spent > 0),
  created_at timestamptz not null default now()
);

create index if not exists vet_sponsorships_sponsor_idx
  on public.vet_sponsorships (sponsor_vet_id, created_at desc);

alter table public.profiles
  add column if not exists verified_contributions_count integer not null default 0 check (verified_contributions_count >= 0),
  add column if not exists sponsored_students_count integer not null default 0 check (sponsored_students_count >= 0);

alter table public.point_transactions enable row level security;
alter table public.vet_sponsorships enable row level security;

create policy "Users inspect own point_transactions or admins inspect all"
  on public.point_transactions for select to authenticated
  using (
    auth.uid() = user_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "Authenticated users inspect vet mentorship sponsorships"
  on public.vet_sponsorships for select to authenticated
  using (true);

grant select on public.point_transactions to authenticated;
grant select on public.vet_sponsorships to authenticated;

-- Sync handbook contribution +5 approval trigger with point_transactions ledger & contributor count
create or replace function public.award_points_on_contribution_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer := 0;
begin
  if new.status = 'approved' and coalesce(old.status, '') <> 'approved' then
    insert into public.point_transactions (user_id, amount, reason, reference_id)
    values (new.user_id, 5, 'handbook_contribution_approved', new.id::text)
    on conflict do nothing;

    get diagnostics inserted_count = row_count;
    if inserted_count > 0 then
      update public.profiles
         set total_points = total_points + 5,
             verified_contributions_count = verified_contributions_count + 1,
             updated_at = now()
       where id = new.user_id;
    end if;

    if auth.uid() is not null and auth.uid() <> new.user_id then
      insert into public.point_transactions (user_id, amount, reason, reference_id)
      values (auth.uid(), 5, 'handbook_review_approved', new.id::text)
      on conflict do nothing;

      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        update public.profiles
           set total_points = total_points + 5,
               verified_contributions_count = verified_contributions_count + 1,
               updated_at = now()
         where id = auth.uid();
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Server trigger: award +5 Points when an intern Rx is co-signed or a reg_vet Rx is finalized
create or replace function public.award_points_on_prescription_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer := 0;
begin
  if new.status = 'approved' and coalesce(old.status, '') <> 'approved' then
    if new.creator_role = 'intern_vet' and new.supervisor_id is not null then
      insert into public.point_transactions (user_id, amount, reason, reference_id)
      values (new.created_by_id, 5, 'intern_rx_cosigned', new.rx_code)
      on conflict do nothing;

      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        update public.profiles
           set total_points = total_points + 5,
               verified_contributions_count = verified_contributions_count + 1,
               updated_at = now()
         where id = new.created_by_id;
      end if;

      insert into public.point_transactions (user_id, amount, reason, reference_id)
      values (new.supervisor_id, 5, 'reg_vet_rx_cosign', new.rx_code)
      on conflict do nothing;

      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        update public.profiles
           set total_points = total_points + 5,
               verified_contributions_count = verified_contributions_count + 1,
               updated_at = now()
         where id = new.supervisor_id;
      end if;
    elsif new.creator_role = 'reg_vet' then
      insert into public.point_transactions (user_id, amount, reason, reference_id)
      values (new.created_by_id, 5, 'telemedicine_consultation_completed', new.rx_code)
      on conflict do nothing;

      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        update public.profiles
           set total_points = total_points + 5,
               verified_contributions_count = verified_contributions_count + 1,
               updated_at = now()
         where id = new.created_by_id;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_points_on_prescription_approval on public.prescriptions;
create trigger trg_award_points_on_prescription_approval
  after insert or update on public.prescriptions
  for each row execute function public.award_points_on_prescription_approval();

-- Atomic RPC for server-verified +5 Point clinical/academic event rewards (rejects Vet Circle forum triggers)
create or replace function public.record_clinical_point_reward(
  p_reason text,
  p_reference_id text default ''
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  caller_role public.user_role;
  clean_reason text := lower(trim(coalesce(p_reason, '')));
  clean_ref text := trim(coalesce(p_reference_id, ''));
  inserted_count integer := 0;
  new_total integer := 0;
begin
  if caller_id is null then
    raise exception 'Authentication required to record clinical points.';
  end if;

  if clean_reason like 'vet_circle%' then
    raise exception 'Vet Circle forum posts and comments are strictly point-free.';
  end if;

  select role into caller_role from public.profiles where id = caller_id;
  if caller_role is null then
    raise exception 'User profile not found.';
  end if;

  if not (
    (caller_role = 'farmer' and clean_reason in ('verified_outbreak_report', 'weekly_clinical_log'))
    or (caller_role = 'vet_student' and clean_reason in ('handbook_contribution_approved', 'case_challenge_completed'))
    or (caller_role = 'intern_vet' and clean_reason in ('intern_rx_cosigned', 'case_challenge_completed', 'handbook_contribution_approved'))
    or (caller_role = 'reg_vet' and clean_reason in ('telemedicine_consultation_completed', 'reg_vet_rx_cosign', 'handbook_review_approved', 'grand_round_session'))
  ) then
    raise exception 'Reward reason % is not eligible for role %.', clean_reason, caller_role;
  end if;

  insert into public.point_transactions (user_id, amount, reason, reference_id)
  values (caller_id, 5, clean_reason, clean_ref)
  on conflict do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count > 0 then
    update public.profiles
       set total_points = total_points + 5,
           verified_contributions_count = verified_contributions_count + 1,
           updated_at = now()
     where id = caller_id
     returning total_points into new_total;
  else
    select total_points into new_total from public.profiles where id = caller_id;
  end if;

  return coalesce(new_total, 0);
end;
$$;

grant execute on function public.record_clinical_point_reward(text, text) to authenticated;

-- Atomic RPC for role-synced point redemption (Telemedicine discounts, Workshops/Certificates, Conferences, Sponsor Student)
create or replace function public.redeem_user_points(
  p_amount integer,
  p_reason text,
  p_reference_id text default '',
  p_target_profile_id uuid default null,
  p_note text default ''
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  caller_role public.user_role;
  current_bal integer := 0;
  new_total integer := 0;
  clean_reason text := lower(trim(coalesce(p_reason, '')));
begin
  if caller_id is null then
    raise exception 'Authentication required to redeem points.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Redemption amount must be positive.';
  end if;

  select role, total_points
    into caller_role, current_bal
    from public.profiles
   where id = caller_id
   for update;

  if caller_role is null then
    raise exception 'User profile not found.';
  end if;

  if not (
    (caller_role = 'farmer' and clean_reason = 'telemedicine_fee_discount')
    or (caller_role in ('vet_student', 'intern_vet') and clean_reason in ('workshop_pass', 'digital_certificate'))
    or (caller_role = 'reg_vet' and clean_reason in ('conference_pass', 'clinical_resource', 'sponsor_vet_student'))
  ) then
    raise exception 'Redemption action % is not permitted for role %.', clean_reason, caller_role;
  end if;

  if current_bal < p_amount then
    raise exception 'Insufficient point balance (available: %, required: %).', current_bal, p_amount;
  end if;

  insert into public.point_transactions (user_id, amount, reason, reference_id)
  values (caller_id, -p_amount, clean_reason, trim(coalesce(p_reference_id, '')));

  update public.profiles
     set total_points = total_points - p_amount,
         sponsored_students_count = case
           when clean_reason = 'sponsor_vet_student' then sponsored_students_count + 1
           else sponsored_students_count
         end,
         updated_at = now()
   where id = caller_id
   returning total_points into new_total;

  if clean_reason = 'sponsor_vet_student' then
    insert into public.vet_sponsorships (sponsor_vet_id, student_profile_id, workshop_title, points_spent)
    values (caller_id, p_target_profile_id, coalesce(nullif(trim(p_note), ''), 'Sponsored Poultry Skill Workshop'), p_amount);
  end if;

  return new_total;
end;
$$;

grant execute on function public.redeem_user_points(integer, text, text, uuid, text) to authenticated;

-- Public directory reputation view (no paid boosting; strictly verified contributions & mentorships)
create or replace function public.list_vet_directory_reputation()
returns table (
  doctor_id uuid,
  verified_contributions_count integer,
  sponsored_students_count integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id as doctor_id,
    p.verified_contributions_count,
    p.sponsored_students_count
  from public.profiles p
  where p.role = 'reg_vet' and p.is_verified = true;
$$;

grant execute on function public.list_vet_directory_reputation() to anon, authenticated;
