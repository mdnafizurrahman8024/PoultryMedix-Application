-- PoultryMedix real veterinarian directory and auto-counted completed cases.
--
-- 1. vet_directory: the doctors farmers can book. Only real, named veterinarians; no demo rows.
--    Seeded with the three PoultryMedix veterinarians (cases start at 0). Clients read it through
--    list_vet_directory() so the linked account id never leaves the server.
--    A doctor's account is linked by an administrator (profile_id) or automatically the first time
--    a verified reg_vet whose BVC registration number matches finalises a prescription.
-- 2. prescriptions.booking_id: the telemedicine booking a prescription belongs to.
-- 3. vet_completed_cases: one row per booking (primary key), so a booking is counted once even if
--    the prescription is resent or replaced. vet_directory.completed_cases_count is +1 only when a
--    new booking row is inserted.

create table if not exists public.vet_directory (
  id text primary key check (id ~ '^[a-z0-9_]{3,60}$'),
  full_name text not null check (char_length(trim(full_name)) between 3 and 120),
  full_name_bn text not null default '' check (char_length(full_name_bn) <= 120),
  bvc_reg_no text not null unique check (bvc_reg_no ~ '^[0-9A-Z-]{3,20}$'),
  qualification text not null default '' check (char_length(qualification) <= 200),
  qualification_bn text not null default '' check (char_length(qualification_bn) <= 200),
  field_experience text not null default '' check (char_length(field_experience) <= 200),
  field_experience_bn text not null default '' check (char_length(field_experience_bn) <= 200),
  image_key text not null check (image_key ~ '^[a-z0-9_]{3,60}$'),
  profile_id uuid unique references public.profiles(id) on delete set null,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  completed_cases_count integer not null default 0 check (completed_cases_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vet_directory enable row level security;
-- No client policies: read through list_vet_directory(); changes by administrators (service role).
revoke all on table public.vet_directory from anon, authenticated;

insert into public.vet_directory (id, full_name, full_name_bn, bvc_reg_no, qualification, qualification_bn, image_key, sort_order)
values
  ('dr_raj_kumar_kundu', 'Dr. Raj Kumar Kundu', 'ডা. রাজ কুমার কুণ্ডু', '10809',
   'MS in Gynaecology, DVM (RU)', 'এমএস (গাইনোকোলজি), ডিভিএম (রাবি)', 'dr_raj_kumar_kundu', 10),
  ('dr_md_niamot_ali', 'Dr. Md. Niamot Ali', 'ডা. মো. নিয়ামত আলী', '10033',
   'DVM (RU), MS in Surgery (Fellow)', 'ডিভিএম (রাবি), এমএস (সার্জারি) (ফেলো)', 'dr_md_niamot_ali', 20),
  ('dr_md_arafat_hossain', 'Dr. Md. Arafat Hossain', 'ডা. মো. আরাফাত হোসেন', '10036',
   'DVM (RU), MS in Surgery (Fellow)', 'ডিভিএম (রাবি), এমএস (সার্জারি) (ফেলো)', 'dr_md_arafat_hossain', 30)
on conflict (id) do nothing;

-- Doctors switch themselves off for bookings (e.g. on leave). Default: available.
alter table public.vet_directory add column if not exists is_available boolean not null default true;

create or replace function public.vet_directory_touch()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_vet_directory_touch on public.vet_directory;
create trigger trg_vet_directory_touch
  before update on public.vet_directory
  for each row execute function public.vet_directory_touch();

-- Digits only, so "BVC-10809", "bvc 10809" and "10809" all match.
create or replace function public.bvc_digits(p text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
$$;

create unique index if not exists vet_directory_bvc_digits_uidx
  on public.vet_directory (public.bvc_digits(bvc_reg_no));

-- Directory for every client. Never returns the linked account id; is_me tells a signed-in
-- doctor which card is theirs, linked says the doctor has a PoultryMedix account.
create or replace function public.list_vet_directory()
returns table (
  id text,
  full_name text,
  full_name_bn text,
  bvc_reg_no text,
  qualification text,
  qualification_bn text,
  field_experience text,
  field_experience_bn text,
  image_key text,
  is_available boolean,
  completed_cases_count integer,
  linked boolean,
  is_me boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.id, d.full_name, d.full_name_bn, d.bvc_reg_no, d.qualification, d.qualification_bn,
         d.field_experience, d.field_experience_bn, d.image_key, d.is_available,
         d.completed_cases_count, d.profile_id is not null,
         (auth.uid() is not null and d.profile_id = auth.uid())
  from public.vet_directory d
  where d.is_active
  order by d.sort_order, d.full_name;
$$;

revoke all on function public.list_vet_directory() from public;
grant execute on function public.list_vet_directory() to anon, authenticated;

-- A verified reg_vet whose BVC number matches an unlinked directory entry links it to their
-- account. Returns the directory id or null.
create or replace function public.claim_vet_directory_entry()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  my_bvc text;
  found_id text;
begin
  if me is null then
    return null;
  end if;

  select d.id into found_id from public.vet_directory d where d.profile_id = me;
  if found_id is not null then
    return found_id;
  end if;

  select public.bvc_digits(p.bvc_reg_no) into my_bvc
  from public.profiles p
  where p.id = me and p.role = 'reg_vet' and p.is_verified = true;

  if coalesce(my_bvc, '') = '' then
    return null;
  end if;

  update public.vet_directory d
     set profile_id = me
   where d.profile_id is null
     and d.is_active
     and public.bvc_digits(d.bvc_reg_no) = my_bvc
  returning d.id into found_id;

  return found_id;
end;
$$;

revoke all on function public.claim_vet_directory_entry() from public;
grant execute on function public.claim_vet_directory_entry() to authenticated;

-- A linked doctor turns their own booking availability on or off.
create or replace function public.set_my_vet_availability(p_available boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  changed integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  update public.vet_directory set is_available = coalesce(p_available, true)
   where profile_id = auth.uid();
  get diagnostics changed = row_count;
  return changed > 0;
end;
$$;

revoke all on function public.set_my_vet_availability(boolean) from public;
grant execute on function public.set_my_vet_availability(boolean) to authenticated;

-- Which telemedicine booking a prescription finalises.
alter table public.prescriptions
  add column if not exists booking_id text
  check (booking_id is null or booking_id ~ '^[A-Za-z0-9-]{4,80}$');

create index if not exists prescriptions_booking_id_idx
  on public.prescriptions (booking_id) where booking_id is not null;

create table if not exists public.vet_completed_cases (
  booking_id text primary key check (char_length(trim(booking_id)) between 4 and 80),
  vet_directory_id text not null references public.vet_directory(id) on delete cascade,
  vet_profile_id uuid references public.profiles(id) on delete set null,
  prescription_id uuid references public.prescriptions(id) on delete set null,
  completed_at timestamptz not null default now()
);

alter table public.vet_completed_cases enable row level security;
revoke all on table public.vet_completed_cases from anon, authenticated;

-- Counts a booking once. Needs: an approved prescription carrying the booking id, written or
-- co-signed by a verified reg_vet who is (or becomes, by BVC number) a directory doctor, and a
-- verified telemedicine payment for the same booking from a different user. Called from both
-- sides (prescription finalised, payment verified) so the order does not matter.
create or replace function public.record_vet_completed_case(p_booking text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  rx record;
  vet uuid;
  dir_id text;
  inserted integer;
begin
  if coalesce(trim(p_booking), '') = '' then
    return false;
  end if;

  if exists (select 1 from public.vet_completed_cases c where c.booking_id = p_booking) then
    return false;
  end if;

  select p.id, p.creator_role, p.created_by_id, p.supervisor_id
    into rx
  from public.prescriptions p
  where p.booking_id = p_booking and p.status = 'approved'
  order by p.approved_at nulls last, p.created_at
  limit 1;

  if not found then
    return false;
  end if;

  vet := case when rx.creator_role = 'reg_vet' then rx.created_by_id else rx.supervisor_id end;
  if vet is null or not public.is_verified_reg_vet(vet) then
    return false;
  end if;

  if not exists (
    select 1 from public.telemedicine_payments t
    where t.booking_id = p_booking
      and t.purpose = 'telemedicine'
      and t.status = 'verified'
      and t.user_id <> vet
  ) then
    return false;
  end if;

  select d.id into dir_id from public.vet_directory d where d.profile_id = vet;
  if dir_id is null then
    update public.vet_directory d
       set profile_id = vet
     where d.profile_id is null
       and d.is_active
       and public.bvc_digits(d.bvc_reg_no) <> ''
       and public.bvc_digits(d.bvc_reg_no) = (
         select public.bvc_digits(p.bvc_reg_no) from public.profiles p where p.id = vet
       )
    returning d.id into dir_id;
  end if;

  if dir_id is null then
    return false;
  end if;

  insert into public.vet_completed_cases (booking_id, vet_directory_id, vet_profile_id, prescription_id)
  values (p_booking, dir_id, vet, rx.id)
  on conflict (booking_id) do nothing;
  get diagnostics inserted = row_count;

  if inserted = 1 then
    update public.vet_directory
       set completed_cases_count = completed_cases_count + 1
     where id = dir_id;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.record_vet_completed_case(text) from public, anon, authenticated;

create or replace function public.prescriptions_count_completed_case()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'approved' and new.booking_id is not null
     and (tg_op = 'INSERT' or old.status is distinct from 'approved' or old.booking_id is distinct from new.booking_id) then
    begin
      perform public.record_vet_completed_case(new.booking_id);
    exception when others then
      raise warning 'vet case count skipped for booking %: %', new.booking_id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_prescriptions_count_completed_case on public.prescriptions;
create trigger trg_prescriptions_count_completed_case
  after insert or update of status, booking_id on public.prescriptions
  for each row execute function public.prescriptions_count_completed_case();

create or replace function public.payments_count_completed_case()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.purpose = 'telemedicine' and new.status = 'verified'
     and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    begin
      perform public.record_vet_completed_case(new.booking_id);
    exception when others then
      raise warning 'vet case count skipped for booking %: %', new.booking_id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_payments_count_completed_case on public.telemedicine_payments;
create trigger trg_payments_count_completed_case
  after insert or update of status on public.telemedicine_payments
  for each row execute function public.payments_count_completed_case();
