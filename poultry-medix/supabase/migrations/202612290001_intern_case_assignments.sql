-- Intern Doctors work on a booked consultation under the booked Registered Vet.
--
-- * Interns still take no bookings and no payments. The booked doctor gives a paid booking to one of
--   their own interns (vet_assign_intern) and decides whether the intern may join the call.
-- * The intern sees only the cases given to them, without the exact map point (intern_list_my_cases),
--   writes the history (intern_save_case_notes), joins a call the doctor has opened
--   (intern_join_call) and drafts the prescription with the booking id.
-- * The doctor co-signs the draft as before, or sends it back with a note (vet_return_intern_rx).
--   The farmer still sees a prescription only after the doctor approves it, and the existing triggers
--   (202612240001, 202612260001, 202612280003) then finish the booking under the doctor's name.
-- * An intern can use a booking id only for a case given to them, and only towards that doctor.
-- * Access ends when the doctor takes the case back, when the intern changes supervisor, or 30 days
--   after the consultation.
--
-- The table is closed to clients (RLS on, no policies, privileges revoked); everything goes through
-- the security-definer functions below. Safe to re-run.

-- ---------------------------------------------------------------- tables

create table if not exists public.consult_case_assignments (
  booking_ref text primary key references public.consult_bookings(booking_ref) on delete cascade,
  -- null after the doctor takes the case back: the notes stay for the doctor.
  intern_id uuid references public.profiles(id) on delete set null,
  can_join_call boolean not null default false,
  intern_notes text not null default '' check (char_length(intern_notes) <= 4000),
  notes_at timestamptz,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists consult_case_assignments_intern_idx
  on public.consult_case_assignments (intern_id) where intern_id is not null;
alter table public.consult_case_assignments enable row level security;
revoke all on table public.consult_case_assignments from anon, authenticated;

drop trigger if exists trg_consult_case_assignments_touch on public.consult_case_assignments;
create trigger trg_consult_case_assignments_touch before update on public.consult_case_assignments
  for each row execute function public.touch_updated_at();

-- Why the supervising doctor sent a draft back.
alter table public.prescriptions add column if not exists review_note text;
alter table public.prescriptions add column if not exists returned_at timestamptz;
alter table public.prescriptions drop constraint if exists prescriptions_review_note_chk;
alter table public.prescriptions add constraint prescriptions_review_note_chk
  check (review_note is null or char_length(review_note) <= 1000);

-- ---------------------------------------------------------------- who may work on a case

-- The case is given to this intern, and the booked doctor is still their supervisor.
create or replace function public.is_case_intern(p_ref text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user is not null and exists (
    select 1
    from public.consult_case_assignments a
    join public.consult_bookings b on b.booking_ref = a.booking_ref
    join public.vet_directory d on d.id = b.vet_directory_id
    join public.profiles p on p.id = a.intern_id
    where a.booking_ref = p_ref
      and a.intern_id = p_user
      and p.role = 'intern_vet'
      and d.profile_id is not null
      and p.supervisor_id = d.profile_id
      and b.status in ('confirmed', 'completed')
      and b.slot_starts_at > now() - interval '30 days'
  );
$$;
revoke all on function public.is_case_intern(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- doctor

-- The Intern Doctors who named the signed-in doctor as their supervisor.
create or replace function public.vet_list_my_interns()
returns table (intern_id uuid, full_name text, university_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.full_name, p.university_name
  from public.profiles p
  where p.role = 'intern_vet'
    and p.supervisor_id = auth.uid()
    and public.is_verified_reg_vet(auth.uid())
  order by p.full_name, p.id;
$$;
revoke all on function public.vet_list_my_interns() from public, anon;
grant execute on function public.vet_list_my_interns() to authenticated;

-- Gives a paid booking to an intern, or changes the intern or the call permission.
-- p_intern null takes the case back. Returns jsonb {ok, code}; codes: assigned, taken_back,
-- not_linked_vet, not_found, completed, not_paid, not_my_intern.
create or replace function public.vet_assign_intern(p_ref text, p_intern uuid, p_can_join boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  me text := public.my_vet_directory_id();
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_linked_vet'); end if;
  select * into b from public.consult_bookings
   where booking_ref = upper(trim(p_ref)) and vet_directory_id = me
   for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if b.status = 'completed' or b.rx_sent_at is not null then
    return jsonb_build_object('ok', false, 'code', 'completed');
  end if;

  if p_intern is null then
    update public.consult_case_assignments set intern_id = null, can_join_call = false
     where booking_ref = b.booking_ref;
    return jsonb_build_object('ok', true, 'code', 'taken_back');
  end if;

  if b.status <> 'confirmed' then return jsonb_build_object('ok', false, 'code', 'not_paid'); end if;
  if not exists (select 1 from public.profiles p
                 where p.id = p_intern and p.role = 'intern_vet' and p.supervisor_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'code', 'not_my_intern');
  end if;

  insert into public.consult_case_assignments as a (booking_ref, intern_id, can_join_call)
  values (b.booking_ref, p_intern, coalesce(p_can_join, false))
  on conflict (booking_ref) do update
     set assigned_at = case when a.intern_id is distinct from excluded.intern_id then now() else a.assigned_at end,
         intern_id = excluded.intern_id,
         can_join_call = excluded.can_join_call;
  return jsonb_build_object('ok', true, 'code', 'assigned');
end;
$$;
revoke all on function public.vet_assign_intern(text, uuid, boolean) from public, anon;
grant execute on function public.vet_assign_intern(text, uuid, boolean) to authenticated;

-- The doctor's bookings that were given to an intern, with the intern's notes and draft.
create or replace function public.vet_list_case_assignments()
returns table (
  booking_ref text,
  intern_id uuid,
  intern_name text,
  can_join_call boolean,
  intern_notes text,
  notes_at timestamptz,
  assigned_at timestamptz,
  rx_code text,
  rx_status text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.booking_ref, a.intern_id, p.full_name, a.can_join_call, a.intern_notes, a.notes_at, a.assigned_at,
         rx.rx_code, rx.status
  from public.consult_case_assignments a
  join public.consult_bookings b on b.booking_ref = a.booking_ref
  left join public.profiles p on p.id = a.intern_id
  left join lateral (
    select r.rx_code, r.status from public.prescriptions r
    where r.booking_id = a.booking_ref and r.creator_role = 'intern_vet' and r.supervisor_id = auth.uid()
    order by r.created_at desc limit 1
  ) rx on true
  where b.vet_directory_id = public.my_vet_directory_id()
    and b.slot_starts_at > now() - interval '30 days'
  order by b.slot_starts_at;
$$;
revoke all on function public.vet_list_case_assignments() from public, anon;
grant execute on function public.vet_list_case_assignments() to authenticated;

-- Sends an intern's draft back with a note. The intern corrects the same prescription and sends it
-- again. Codes: returned, not_signed_in, note_required, not_found.
create or replace function public.vet_return_intern_rx(p_rx_code text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  note text := left(btrim(coalesce(p_note, '')), 1000);
  n integer;
begin
  if not coalesce(public.is_verified_reg_vet(auth.uid()), false) then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  if char_length(note) < 3 then return jsonb_build_object('ok', false, 'code', 'note_required'); end if;
  update public.prescriptions
     set status = 'draft', review_note = note, returned_at = now()
   where rx_code = btrim(p_rx_code)
     and supervisor_id = auth.uid()
     and creator_role = 'intern_vet'
     and status = 'pending_approval';
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'code', 'returned');
end;
$$;
revoke all on function public.vet_return_intern_rx(text, text) from public, anon;
grant execute on function public.vet_return_intern_rx(text, text) to authenticated;

-- ---------------------------------------------------------------- intern

-- The intern's own cases. The farmer's exact map point is left out: the area is enough here.
create or replace function public.intern_list_my_cases()
returns table (
  booking_ref text,
  starts_at timestamptz,
  duration_mins integer,
  status text,
  call_state text,
  call_type text,
  rx_sent_at timestamptz,
  can_join_call boolean,
  caller_name text,
  owner_name text,
  shed_name text,
  species text,
  flock_size integer,
  flock_age_days integer,
  avg_weight_g integer,
  division text,
  district text,
  upazila text,
  union_name text,
  concern text,
  attachment_count integer,
  doctor_name text,
  doctor_name_bn text,
  intern_notes text,
  notes_at timestamptz,
  assigned_at timestamptz,
  rx_code text,
  rx_status text,
  review_note text,
  returned_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_ref, b.slot_starts_at, b.slot_duration_mins::integer, b.status,
         public.consult_effective_call_state(b.call_state, b.ring_expires_at), b.call_type, b.rx_sent_at,
         a.can_join_call, b.caller_name, b.owner_name, b.shed_name, b.species, b.flock_size,
         b.flock_age_days, b.avg_weight_g, b.division, b.district, b.upazila, b.union_name, b.concern,
         b.attachment_count::integer, d.full_name, d.full_name_bn, a.intern_notes, a.notes_at, a.assigned_at,
         rx.rx_code, rx.status, rx.review_note, rx.returned_at
  from public.consult_case_assignments a
  join public.consult_bookings b on b.booking_ref = a.booking_ref
  join public.vet_directory d on d.id = b.vet_directory_id
  left join lateral (
    select r.rx_code, r.status, r.review_note, r.returned_at from public.prescriptions r
    where r.booking_id = a.booking_ref and r.created_by_id = auth.uid()
    order by r.created_at desc limit 1
  ) rx on true
  where a.intern_id = auth.uid()
    and public.is_case_intern(a.booking_ref, auth.uid())
  order by b.slot_starts_at;
$$;
revoke all on function public.intern_list_my_cases() from public, anon;
grant execute on function public.intern_list_my_cases() to authenticated;

-- The history the intern collected. Codes: saved, not_found, completed, too_long.
create or replace function public.intern_save_case_notes(p_ref text, p_notes text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ref text := upper(trim(p_ref));
  notes text := btrim(coalesce(p_notes, ''));
begin
  if not public.is_case_intern(ref, auth.uid()) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if exists (select 1 from public.consult_bookings
             where booking_ref = ref and (status = 'completed' or rx_sent_at is not null)) then
    return jsonb_build_object('ok', false, 'code', 'completed');
  end if;
  if char_length(notes) > 4000 then return jsonb_build_object('ok', false, 'code', 'too_long'); end if;
  update public.consult_case_assignments set intern_notes = notes, notes_at = now() where booking_ref = ref;
  return jsonb_build_object('ok', true, 'code', 'saved');
end;
$$;
revoke all on function public.intern_save_case_notes(text, text) from public, anon;
grant execute on function public.intern_save_case_notes(text, text) to authenticated;

-- ---------------------------------------------------------------- call: the intern may listen in

-- What the intern may see of the call. The room name only while the doctor has it open, and only
-- when the doctor allowed the intern to join.
create or replace function public.intern_call_view(b public.consult_bookings)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.consult_call_view(b, false)
         || jsonb_build_object('role', 'intern', 'can_join_call', a.can_join_call)
         || case when a.can_join_call then '{}'::jsonb else jsonb_build_object('room', null) end
  from public.consult_case_assignments a where a.booking_ref = b.booking_ref;
$$;
revoke all on function public.intern_call_view(public.consult_bookings) from public, anon, authenticated;

-- get_consult_call() gains the intern of the case (last branch); the rest is unchanged.
create or replace function public.get_consult_call(p_ref text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  me text := public.my_vet_directory_id();
begin
  if auth.uid() is null then return jsonb_build_object('code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings where booking_ref = upper(trim(p_ref));
  if not found then return jsonb_build_object('code', 'not_found'); end if;
  if me is not null and b.vet_directory_id = me then
    return public.consult_call_view(b, true) || jsonb_build_object('code', 'ok');
  elsif b.user_id = auth.uid() then
    return public.consult_call_view(b, false) || jsonb_build_object('code', 'ok');
  elsif public.is_case_intern(b.booking_ref, auth.uid()) then
    return public.intern_call_view(b) || jsonb_build_object('code', 'ok');
  end if;
  return jsonb_build_object('code', 'not_found');
end;
$$;
revoke all on function public.get_consult_call(text) from public, anon;
grant execute on function public.get_consult_call(text) to authenticated;

-- The intern joins a call the doctor has opened. Changes nothing on the booking: the intern cannot
-- answer, start or end the call. Codes: joined, not_found, not_allowed, not_calling.
create or replace function public.intern_join_call(p_ref text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  v jsonb;
begin
  if not public.is_case_intern(upper(trim(p_ref)), auth.uid()) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into b from public.consult_bookings where booking_ref = upper(trim(p_ref));
  v := public.intern_call_view(b);
  if not (v ->> 'can_join_call')::boolean then
    return v || jsonb_build_object('ok', false, 'code', 'not_allowed');
  end if;
  if b.status <> 'confirmed' or v ->> 'room' is null then
    return v || jsonb_build_object('ok', false, 'code', 'not_calling');
  end if;
  return v || jsonb_build_object('ok', true, 'code', 'joined');
end;
$$;
revoke all on function public.intern_join_call(text) from public, anon;
grant execute on function public.intern_join_call(text) to authenticated;

-- ---------------------------------------------------------------- reminders for an intern who may join

-- Unchanged for the user and the doctor; the third part adds the intern who may join the call
-- (role 'vet': other_name is the farmer, as the doctor sees it).
create or replace function public.list_my_consult_reminders()
returns table (
  booking_ref text,
  role text,
  minutes_before integer,
  fire_at timestamptz,
  starts_at timestamptz,
  other_name text,
  other_name_bn text,
  fired_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with mine as (
    select b.*, 'user'::text as as_role, d.full_name as o_name, d.full_name_bn as o_name_bn
    from public.consult_bookings b join public.vet_directory d on d.id = b.vet_directory_id
    where auth.uid() is not null and b.user_id = auth.uid()
    union all
    select b.*, 'vet'::text, b.caller_name, b.caller_name
    from public.consult_bookings b
    where b.vet_directory_id = public.my_vet_directory_id()
    union all
    select b.*, 'vet'::text, b.caller_name, b.caller_name
    from public.consult_case_assignments a join public.consult_bookings b on b.booking_ref = a.booking_ref
    where a.intern_id = auth.uid() and a.can_join_call and b.user_id <> auth.uid()
      and public.is_case_intern(a.booking_ref, auth.uid())
  )
  select m.booking_ref, m.as_role, x.mins, m.slot_starts_at - make_interval(mins => x.mins), m.slot_starts_at,
         m.o_name, m.o_name_bn, r.fired_at
  from mine m
  cross join (values (15), (5)) as x(mins)
  left join public.consult_reminder_receipts r
    on r.booking_ref = m.booking_ref and r.recipient = auth.uid() and r.minutes_before = x.mins
  where m.status in ('confirmed', 'completed')
    and m.slot_starts_at > now() - interval '1 day'
    and m.slot_starts_at < now() + interval '14 days'
  order by 4, 1;
$$;
revoke all on function public.list_my_consult_reminders() from public, anon;
grant execute on function public.list_my_consult_reminders() to authenticated;

create or replace function public.mark_consult_reminder_fired(p_ref text, p_minutes integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  n integer;
begin
  if auth.uid() is null or p_minutes not in (15, 5) then return false; end if;
  select * into b from public.consult_bookings where booking_ref = upper(trim(p_ref));
  if not found then return false; end if;
  if b.user_id <> auth.uid() and b.vet_directory_id is distinct from public.my_vet_directory_id()
     and not public.is_case_intern(b.booking_ref, auth.uid()) then
    return false;
  end if;
  insert into public.consult_reminder_receipts (booking_ref, recipient, minutes_before)
  values (b.booking_ref, auth.uid(), p_minutes)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end;
$$;
revoke all on function public.mark_consult_reminder_fired(text, integer) from public, anon;
grant execute on function public.mark_consult_reminder_fired(text, integer) to authenticated;

-- ---------------------------------------------------------------- prescriptions of a case

-- When an intern writes: the booking must be a case given to them, the draft goes to that booking's
-- doctor, and only the doctor writes the review note (sending the draft again clears it).
create or replace function public.prescriptions_guard_intern_case()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  booked_vet uuid;
begin
  if new.creator_role <> 'intern_vet' or auth.uid() is distinct from new.created_by_id then
    return new;
  end if;

  if new.booking_id is not null then
    select d.profile_id into booked_vet
    from public.consult_bookings b join public.vet_directory d on d.id = b.vet_directory_id
    where b.booking_ref = new.booking_id;
    -- Older booking ids (no consult_bookings row) keep the previous rule.
    if found and (not public.is_case_intern(new.booking_id, auth.uid())
                  or new.supervisor_id is distinct from booked_vet) then
      raise exception 'case_not_assigned' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.review_note := null;
    new.returned_at := null;
  elsif new.status = 'pending_approval' and old.status = 'draft' then
    new.review_note := null;
    new.returned_at := null;
  else
    new.review_note := old.review_note;
    new.returned_at := old.returned_at;
  end if;
  return new;
end;
$$;
revoke all on function public.prescriptions_guard_intern_case() from public, anon, authenticated;

drop trigger if exists trg_prescriptions_guard_intern_case on public.prescriptions;
create trigger trg_prescriptions_guard_intern_case
  before insert or update on public.prescriptions
  for each row execute function public.prescriptions_guard_intern_case();
