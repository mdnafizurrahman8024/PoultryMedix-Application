-- Doctor-started consultation calls, the call room / waiting room state, 15- and 5-minute
-- reminders, and directory updates.
--
-- * Calls: only the booked Registered Vet starts a call (vet_open_call_room / vet_call_user).
--   The user can only answer or decline. The call room name is a server-made secret the user
--   gets only while the doctor is calling or has the room open, so a user cannot start a call
--   on their own. Calls are allowed from 10 minutes before the slot until 45 minutes after it
--   ends, and only for a paid (confirmed) booking. A ring lasts 60 seconds, then shows as missed.
-- * consult_call_signals: one small row per booking (state, no intake or room), readable only
--   by the booker and the booked doctor (RLS) and published for realtime, so the user's app
--   rings the moment the doctor calls.
-- * A prescription sent for the booking (by its doctor) ends the call and stamps rx_sent_at; the
--   existing counter (202612240001) then adds the doctor's completed case once and marks the
--   booking completed (202612250001).
-- * Reminders: 15 and 5 minutes before each paid slot, for the user and the linked doctor.
--   list_my_consult_reminders() works them out from the bookings (no scheduler needed);
--   mark_consult_reminder_fired() records each one once per person, so it is never shown twice.
-- * Directory: Dr. Mst. Farjana Aktar (BVC 10035) added, Dr. Raj Kumar Kundu's qualification
--   corrected to "MS in Gynaecology (Fellow)", and a gender column so the apps show a default
--   avatar for a doctor with no photo.

-- ---------------------------------------------------------------- directory

alter table public.vet_directory add column if not exists gender text;
alter table public.vet_directory drop constraint if exists vet_directory_gender_chk;
alter table public.vet_directory add constraint vet_directory_gender_chk
  check (gender is null or gender in ('female', 'male'));

update public.vet_directory
   set qualification = 'MS in Gynaecology (Fellow), DVM (RU)',
       qualification_bn = 'এমএস (গাইনোকোলজি) (ফেলো), ডিভিএম (রাবি)'
 where id = 'dr_raj_kumar_kundu';

update public.vet_directory set gender = 'male'
 where id in ('dr_raj_kumar_kundu', 'dr_md_niamot_ali', 'dr_md_arafat_hossain') and gender is null;

insert into public.vet_directory
  (id, full_name, full_name_bn, bvc_reg_no, qualification, qualification_bn, image_key, sort_order, gender)
values
  ('dr_mst_farjana_aktar', 'Dr. Mst. Farjana Aktar', 'ডা. মোছা. ফারজানা আক্তার', '10035',
   'DVM (RU), MS in Pharmacology (Fellow)', 'ডিভিএম (রাবি), এমএস (ফার্মাকোলজি) (ফেলো)',
   'dr_mst_farjana_aktar', 40, 'female')
on conflict (id) do nothing;

insert into public.vet_slot_activity (vet_directory_id)
  select id from public.vet_directory on conflict do nothing;

-- list_vet_directory() gains gender (last column).
drop function if exists public.list_vet_directory();
create function public.list_vet_directory()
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
  is_me boolean,
  open_slots integer,
  next_free_at timestamptz,
  my_upcoming_booking boolean,
  gender text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.id, d.full_name, d.full_name_bn, d.bvc_reg_no, d.qualification, d.qualification_bn,
         d.field_experience, d.field_experience_bn, d.image_key, d.is_available,
         d.completed_cases_count, d.profile_id is not null,
         (auth.uid() is not null and d.profile_id = auth.uid()),
         coalesce(free.n, 0)::integer,
         free.next_at,
         (auth.uid() is not null and exists (
            select 1 from public.consult_bookings b
            where b.vet_directory_id = d.id and b.user_id = auth.uid()
              and b.slot_starts_at + make_interval(mins => b.slot_duration_mins) > now()
              and public.booking_is_live(b.status, b.held_until))),
         d.gender
  from public.vet_directory d
  left join lateral (
    select count(*) as n, min(s.starts_at) as next_at
    from public.vet_slots s
    where d.is_available
      and s.vet_directory_id = d.id and s.is_available
      and s.starts_at > now() and s.starts_at < now() + interval '14 days'
      and not exists (select 1 from public.consult_bookings b
                      where b.slot_id = s.id and public.booking_is_live(b.status, b.held_until))
  ) free on true
  where d.is_active
  order by d.sort_order, d.full_name;
$$;
revoke all on function public.list_vet_directory() from public;
grant execute on function public.list_vet_directory() to anon, authenticated;

-- ---------------------------------------------------------------- call state on the booking

alter table public.consult_bookings
  add column if not exists call_state text not null default 'none',
  add column if not exists call_type text,
  add column if not exists call_room text,
  add column if not exists ring_expires_at timestamptz,
  add column if not exists call_answered_at timestamptz,
  add column if not exists call_ended_at timestamptz,
  add column if not exists rx_sent_at timestamptz;

alter table public.consult_bookings drop constraint if exists consult_bookings_call_state_chk;
alter table public.consult_bookings add constraint consult_bookings_call_state_chk
  check (call_state in ('none', 'room_open', 'ringing', 'in_call', 'declined', 'ended'));
alter table public.consult_bookings drop constraint if exists consult_bookings_call_type_chk;
alter table public.consult_bookings add constraint consult_bookings_call_type_chk
  check (call_type is null or call_type in ('audio', 'video'));
alter table public.consult_bookings drop constraint if exists consult_bookings_call_room_chk;
alter table public.consult_bookings add constraint consult_bookings_call_room_chk
  check (call_room is null or call_room ~ '^PoultryMedix-[a-f0-9]{20}$');

-- 'ringing' whose 60 seconds are over reads as 'missed'.
create or replace function public.consult_effective_call_state(p_state text, p_ring_expires_at timestamptz)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case when p_state = 'ringing' and (p_ring_expires_at is null or p_ring_expires_at <= now())
              then 'missed' else p_state end;
$$;

-- What one party may see of a booking's call. The room name only goes to the doctor, and to the
-- user while the doctor is calling, has the room open, or the call is on.
create or replace function public.consult_call_view(b public.consult_bookings, p_as_vet boolean)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'booking_ref', b.booking_ref,
    'role', case when p_as_vet then 'vet' else 'user' end,
    'status', case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
    'starts_at', b.slot_starts_at,
    'duration_mins', b.slot_duration_mins,
    'window_opens_at', b.slot_starts_at - interval '10 minutes',
    'window_closes_at', b.slot_starts_at + make_interval(mins => b.slot_duration_mins) + interval '45 minutes',
    'call_state', public.consult_effective_call_state(b.call_state, b.ring_expires_at),
    'call_type', b.call_type,
    'ring_expires_at', b.ring_expires_at,
    'call_answered_at', b.call_answered_at,
    'call_ended_at', b.call_ended_at,
    'rx_sent_at', b.rx_sent_at,
    'room', case
              when p_as_vet then b.call_room
              when public.consult_effective_call_state(b.call_state, b.ring_expires_at)
                   in ('ringing', 'room_open', 'in_call') then b.call_room
              else null end,
    'vet_directory_id', b.vet_directory_id,
    'doctor_name', d.full_name,
    'doctor_name_bn', d.full_name_bn,
    'caller_name', b.caller_name
  )
  from public.vet_directory d where d.id = b.vet_directory_id;
$$;
revoke all on function public.consult_call_view(public.consult_bookings, boolean) from public, anon, authenticated;

create or replace function public.new_consult_call_room()
returns text
language sql
volatile
set search_path = public, pg_temp
as $$
  select 'PoultryMedix-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
$$;
revoke all on function public.new_consult_call_room() from public, anon, authenticated;

-- ---------------------------------------------------------------- realtime signal (no personal data)

create table if not exists public.consult_call_signals (
  booking_ref text primary key references public.consult_bookings(booking_ref) on delete cascade,
  user_id uuid not null,
  vet_profile_id uuid,
  booking_status text not null,
  call_state text not null,
  call_type text,
  ring_expires_at timestamptz,
  rx_sent_at timestamptz,
  changed_at timestamptz not null default now()
);
create index if not exists consult_call_signals_user_idx on public.consult_call_signals (user_id);
create index if not exists consult_call_signals_vet_idx on public.consult_call_signals (vet_profile_id);

alter table public.consult_call_signals enable row level security;
revoke all on table public.consult_call_signals from anon, authenticated;
grant select on table public.consult_call_signals to authenticated;
drop policy if exists "Parties read their call signal" on public.consult_call_signals;
create policy "Parties read their call signal"
  on public.consult_call_signals for select to authenticated
  using (auth.uid() = user_id or auth.uid() = vet_profile_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'consult_call_signals') then
    execute 'alter publication supabase_realtime add table public.consult_call_signals';
  end if;
end $$;

create or replace function public.sync_consult_call_signal()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.consult_call_signals as s
    (booking_ref, user_id, vet_profile_id, booking_status, call_state, call_type, ring_expires_at, rx_sent_at, changed_at)
  values
    (new.booking_ref, new.user_id,
     (select d.profile_id from public.vet_directory d where d.id = new.vet_directory_id),
     new.status, new.call_state, new.call_type, new.ring_expires_at, new.rx_sent_at, now())
  on conflict (booking_ref) do update
     set vet_profile_id = excluded.vet_profile_id,
         booking_status = excluded.booking_status,
         call_state = excluded.call_state,
         call_type = excluded.call_type,
         ring_expires_at = excluded.ring_expires_at,
         rx_sent_at = excluded.rx_sent_at,
         changed_at = now();
  return null;
exception when others then
  raise warning 'call signal for % not updated: %', new.booking_ref, sqlerrm;
  return null;
end;
$$;
revoke all on function public.sync_consult_call_signal() from public, anon, authenticated;

drop trigger if exists trg_consult_bookings_call_signal on public.consult_bookings;
create trigger trg_consult_bookings_call_signal
  after insert or update on public.consult_bookings
  for each row execute function public.sync_consult_call_signal();

-- A doctor who links their account later starts receiving the signals of their bookings.
create or replace function public.vet_link_moves_call_signals()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.consult_call_signals s
     set vet_profile_id = new.profile_id, changed_at = now()
   where s.booking_ref in (select b.booking_ref from public.consult_bookings b where b.vet_directory_id = new.id);
  return null;
exception when others then
  raise warning 'call signals of % not relinked: %', new.id, sqlerrm;
  return null;
end;
$$;
revoke all on function public.vet_link_moves_call_signals() from public, anon, authenticated;

drop trigger if exists trg_vet_link_moves_call_signals on public.vet_directory;
create trigger trg_vet_link_moves_call_signals
  after update of profile_id on public.vet_directory
  for each row when (old.profile_id is distinct from new.profile_id)
  execute function public.vet_link_moves_call_signals();

insert into public.consult_call_signals
  (booking_ref, user_id, vet_profile_id, booking_status, call_state, call_type, ring_expires_at, rx_sent_at)
select b.booking_ref, b.user_id, d.profile_id, b.status, b.call_state, b.call_type, b.ring_expires_at, b.rx_sent_at
from public.consult_bookings b join public.vet_directory d on d.id = b.vet_directory_id
on conflict (booking_ref) do nothing;

-- ---------------------------------------------------------------- call functions

-- Either party reads the call of one booking. {code:'not_found'} for anyone else.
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
  end if;
  return jsonb_build_object('code', 'not_found');
end;
$$;
revoke all on function public.get_consult_call(text) from public, anon;
grant execute on function public.get_consult_call(text) to authenticated;

-- The booked doctor's checks before opening the room or calling. Returns the locked row, or
-- raises a short code (caught by the callers below).
create or replace function public.vet_call_target(p_ref text)
returns public.consult_bookings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  me text := public.my_vet_directory_id();
begin
  if me is null then raise exception 'not_linked_vet'; end if;
  select * into b from public.consult_bookings
   where booking_ref = upper(trim(p_ref)) and vet_directory_id = me
   for update;
  if not found then raise exception 'not_found'; end if;
  if b.status = 'completed' or b.rx_sent_at is not null then raise exception 'completed'; end if;
  if b.status <> 'confirmed' then raise exception 'not_paid'; end if;
  if now() < b.slot_starts_at - interval '10 minutes' then raise exception 'too_early'; end if;
  if now() > b.slot_starts_at + make_interval(mins => b.slot_duration_mins) + interval '45 minutes' then
    raise exception 'too_late';
  end if;
  return b;
end;
$$;
revoke all on function public.vet_call_target(text) from public, anon, authenticated;

-- Doctor opens the call room: the user's waiting room shows "Join".
create or replace function public.vet_open_call_room(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
begin
  begin
    b := public.vet_call_target(p_ref);
  exception when others then
    return jsonb_build_object('ok', false, 'code', sqlerrm);
  end;
  update public.consult_bookings
     set call_room = coalesce(call_room, public.new_consult_call_room()),
         call_state = case when public.consult_effective_call_state(call_state, ring_expires_at) in ('ringing', 'in_call')
                           then call_state else 'room_open' end,
         call_ended_at = null
   where id = b.id
  returning * into b;
  return public.consult_call_view(b, true) || jsonb_build_object('ok', true, 'code', 'room_open');
end;
$$;
revoke all on function public.vet_open_call_room(text) from public, anon;
grant execute on function public.vet_open_call_room(text) to authenticated;

-- Doctor calls the user: the user's app rings for 60 seconds.
create or replace function public.vet_call_user(p_ref text, p_call_type text default 'video')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
begin
  if coalesce(p_call_type, 'video') not in ('audio', 'video') then
    return jsonb_build_object('ok', false, 'code', 'invalid_call_type');
  end if;
  begin
    b := public.vet_call_target(p_ref);
  exception when others then
    return jsonb_build_object('ok', false, 'code', sqlerrm);
  end;
  if b.call_state = 'in_call' then
    return public.consult_call_view(b, true) || jsonb_build_object('ok', true, 'code', 'in_call');
  end if;
  update public.consult_bookings
     set call_room = coalesce(call_room, public.new_consult_call_room()),
         call_state = 'ringing',
         call_type = coalesce(p_call_type, 'video'),
         ring_expires_at = now() + interval '60 seconds',
         call_ended_at = null
   where id = b.id
  returning * into b;
  return public.consult_call_view(b, true) || jsonb_build_object('ok', true, 'code', 'ringing');
end;
$$;
revoke all on function public.vet_call_user(text, text) from public, anon;
grant execute on function public.vet_call_user(text, text) to authenticated;

-- User answers a ringing call (or joins an open room). Only then is the room name returned.
create or replace function public.user_answer_call(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  eff text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings
   where booking_ref = upper(trim(p_ref)) and user_id = auth.uid()
   for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  eff := public.consult_effective_call_state(b.call_state, b.ring_expires_at);
  if eff = 'in_call' then
    return public.consult_call_view(b, false) || jsonb_build_object('ok', true, 'code', 'in_call');
  end if;
  if eff not in ('ringing', 'room_open') or b.status <> 'confirmed' then
    return public.consult_call_view(b, false) || jsonb_build_object('ok', false, 'code', 'not_calling');
  end if;
  update public.consult_bookings
     set call_state = 'in_call', call_answered_at = now(), ring_expires_at = null
   where id = b.id
  returning * into b;
  return public.consult_call_view(b, false) || jsonb_build_object('ok', true, 'code', 'in_call');
end;
$$;
revoke all on function public.user_answer_call(text) from public, anon;
grant execute on function public.user_answer_call(text) to authenticated;

create or replace function public.user_decline_call(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings
   where booking_ref = upper(trim(p_ref)) and user_id = auth.uid()
   for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if public.consult_effective_call_state(b.call_state, b.ring_expires_at) <> 'ringing' then
    return public.consult_call_view(b, false) || jsonb_build_object('ok', false, 'code', 'not_calling');
  end if;
  update public.consult_bookings set call_state = 'declined', ring_expires_at = null
   where id = b.id
  returning * into b;
  return public.consult_call_view(b, false) || jsonb_build_object('ok', true, 'code', 'declined');
end;
$$;
revoke all on function public.user_decline_call(text) from public, anon;
grant execute on function public.user_decline_call(text) to authenticated;

-- Either party hangs up.
create or replace function public.end_consult_call(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
  me text := public.my_vet_directory_id();
  as_vet boolean;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings where booking_ref = upper(trim(p_ref)) for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  as_vet := me is not null and b.vet_directory_id = me;
  if not as_vet and b.user_id <> auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if b.call_state in ('room_open', 'ringing', 'in_call') then
    update public.consult_bookings set call_state = 'ended', call_ended_at = now(), ring_expires_at = null
     where id = b.id
    returning * into b;
  end if;
  return public.consult_call_view(b, as_vet) || jsonb_build_object('ok', true, 'code', 'ended');
end;
$$;
revoke all on function public.end_consult_call(text) from public, anon;
grant execute on function public.end_consult_call(text) to authenticated;

-- The doctor's paid consultations (Patient Queue): yesterday onward, p_days days (1..62).
create or replace function public.vet_list_my_consults(p_from date default null, p_days integer default 14)
returns table (
  booking_ref text,
  starts_at timestamptz,
  duration_mins integer,
  status text,
  call_state text,
  call_type text,
  rx_sent_at timestamptz,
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
  latitude double precision,
  longitude double precision,
  concern text,
  attachment_count integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
  lo timestamptz := coalesce(p_from, public.dhaka_today() - 1)::timestamp at time zone 'Asia/Dhaka';
  hi timestamptz := (coalesce(p_from, public.dhaka_today() - 1) + least(greatest(coalesce(p_days, 14), 1), 62))::timestamp
                      at time zone 'Asia/Dhaka';
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  return query
    select b.booking_ref, b.slot_starts_at, b.slot_duration_mins::integer, b.status,
           public.consult_effective_call_state(b.call_state, b.ring_expires_at), b.call_type, b.rx_sent_at,
           b.caller_name, b.owner_name, b.shed_name, b.species, b.flock_size, b.flock_age_days,
           b.avg_weight_g, b.division, b.district, b.upazila, b.union_name, b.latitude, b.longitude,
           b.concern, b.attachment_count::integer
    from public.consult_bookings b
    where b.vet_directory_id = me and b.status in ('confirmed', 'completed')
      and b.slot_starts_at >= lo and b.slot_starts_at < hi
    order by b.slot_starts_at;
end;
$$;
revoke all on function public.vet_list_my_consults(date, integer) from public, anon;
grant execute on function public.vet_list_my_consults(date, integer) to authenticated;

-- list_my_bookings() gains the call fields (last columns).
drop function if exists public.list_my_bookings();
create function public.list_my_bookings()
returns table (
  booking_ref text,
  vet_directory_id text,
  starts_at timestamptz,
  duration_mins integer,
  status text,
  held_until timestamptz,
  created_at timestamptz,
  call_state text,
  call_type text,
  rx_sent_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_ref, b.vet_directory_id, b.slot_starts_at, b.slot_duration_mins::integer,
         case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
         b.held_until, b.created_at,
         public.consult_effective_call_state(b.call_state, b.ring_expires_at), b.call_type, b.rx_sent_at
  from public.consult_bookings b
  where auth.uid() is not null and b.user_id = auth.uid()
  order by b.slot_starts_at desc
  limit 50;
$$;
revoke all on function public.list_my_bookings() from public, anon;
grant execute on function public.list_my_bookings() to authenticated;

-- ---------------------------------------------------------------- prescription sent

-- An approved prescription from the booked doctor (author or supervising doctor) for the booking ends the
-- call and stamps rx_sent_at. Case counting stays with the 202612240001 trigger.
create or replace function public.prescriptions_mark_consult_rx()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.booking_id is null or new.status is distinct from 'approved' then return null; end if;
  update public.consult_bookings b
     set rx_sent_at = coalesce(b.rx_sent_at, now()),
         call_state = case when b.call_state in ('room_open', 'ringing', 'in_call') then 'ended' else b.call_state end,
         call_ended_at = case when b.call_state in ('room_open', 'ringing', 'in_call') then now() else b.call_ended_at end,
         ring_expires_at = null
    from public.vet_directory d
   where b.booking_ref = new.booking_id
     and d.id = b.vet_directory_id
     and d.profile_id is not null
     and d.profile_id in (new.created_by_id, new.supervisor_id)
     and b.status in ('confirmed', 'completed');
  return null;
exception when others then
  raise warning 'booking % not marked prescription-sent: %', new.booking_id, sqlerrm;
  return null;
end;
$$;
revoke all on function public.prescriptions_mark_consult_rx() from public, anon, authenticated;

drop trigger if exists trg_prescriptions_mark_consult_rx on public.prescriptions;
create trigger trg_prescriptions_mark_consult_rx
  after insert or update of status, booking_id on public.prescriptions
  for each row execute function public.prescriptions_mark_consult_rx();

-- ---------------------------------------------------------------- reminders (15 and 5 minutes)

create table if not exists public.consult_reminder_receipts (
  booking_ref text not null references public.consult_bookings(booking_ref) on delete cascade,
  recipient uuid not null,
  minutes_before smallint not null check (minutes_before in (15, 5)),
  fired_at timestamptz not null default now(),
  primary key (booking_ref, recipient, minutes_before)
);
alter table public.consult_reminder_receipts enable row level security;
revoke all on table public.consult_reminder_receipts from anon, authenticated;

-- The caller's reminders for paid consultations from a day ago to 14 days ahead: as the user
-- (other_name = the doctor) and as the linked doctor (other_name = the caller). fire_at is
-- 15 / 5 minutes before the slot; fired_at is set once the reminder was shown.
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

-- Record that a reminder was shown. true only the first time (per person, booking and interval).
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
  if b.user_id <> auth.uid() and b.vet_directory_id is distinct from public.my_vet_directory_id() then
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

-- ---------------------------------------------------------------- counter: only the booked doctor

-- 202612240001 counted the first approved prescription for a booking id, whoever wrote it. Now
-- that bookings live on the server, a booking made through consult_bookings counts only for its
-- booked doctor (author, or supervisor of an intern's prescription); another doctor's
-- prescription on it counts for nobody. Older booking ids (no consult_bookings row) keep the
-- previous rule.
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
  booked_dir text;
  booked_vet uuid;
  inserted integer;
begin
  if coalesce(trim(p_booking), '') = '' then
    return false;
  end if;

  if exists (select 1 from public.vet_completed_cases c where c.booking_id = p_booking) then
    return false;
  end if;

  select b.vet_directory_id, d.profile_id into booked_dir, booked_vet
  from public.consult_bookings b join public.vet_directory d on d.id = b.vet_directory_id
  where b.booking_ref = p_booking;

  if booked_dir is not null then
    if booked_vet is null then
      return false;
    end if;
    select p.id, p.creator_role, p.created_by_id, p.supervisor_id
      into rx
    from public.prescriptions p
    where p.booking_id = p_booking and p.status = 'approved'
      and booked_vet = case when p.creator_role = 'reg_vet' then p.created_by_id else p.supervisor_id end
    order by p.approved_at nulls last, p.created_at
    limit 1;
  else
    select p.id, p.creator_role, p.created_by_id, p.supervisor_id
      into rx
    from public.prescriptions p
    where p.booking_id = p_booking and p.status = 'approved'
    order by p.approved_at nulls last, p.created_at
    limit 1;
  end if;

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

  if dir_id is null or (booked_dir is not null and dir_id <> booked_dir) then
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
