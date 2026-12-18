-- Doctor-managed consultation slots and server-side bookings with a pre-consultation intake.
--
-- * vet_slots: each directory doctor creates, edits, deletes and switches their own slots
--   (15 / 20 / 30 minutes) through vet_* functions. Times are stored as timestamptz and
--   entered / shown in Asia/Dhaka time.
-- * consult_bookings: one live booking per slot (partial unique index), the caller's intake
--   (name, flock, location, problem) visible only to the booker and the doctor.
--   A booking starts as 'held' for 30 minutes; a pending payment for it extends the hold
--   (at most 2 hours), a verified payment confirms it, a failed payment releases it.
-- * vet_slot_activity: one row per doctor with the time anything changed. It holds no
--   personal data, anyone may read it, and it is in the supabase_realtime publication so the
--   apps refetch slots the moment a doctor or another user changes them.
-- * list_vet_directory() gains open_slots, next_free_at and my_upcoming_booking so the cards
--   show Free Slot / Slot Booked / Not Available from real slots.
--
-- Tables are closed to clients (RLS on, no policies, privileges revoked); everything goes
-- through the security-definer functions below.

-- ---------------------------------------------------------------- tables

create table if not exists public.vet_slots (
  id uuid primary key default gen_random_uuid(),
  vet_directory_id text not null references public.vet_directory(id) on delete cascade,
  starts_at timestamptz not null,
  duration_mins smallint not null check (duration_mins in (15, 20, 30)),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vet_directory_id, starts_at)
);
create index if not exists vet_slots_vet_time_idx on public.vet_slots (vet_directory_id, starts_at);
alter table public.vet_slots enable row level security;
revoke all on table public.vet_slots from anon, authenticated;

create table if not exists public.consult_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_ref text not null unique check (booking_ref ~ '^PMX-BK-[A-Z0-9]{6}$'),
  slot_id uuid references public.vet_slots(id) on delete set null,
  vet_directory_id text not null references public.vet_directory(id) on delete cascade,
  slot_starts_at timestamptz not null,
  slot_duration_mins smallint not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'held'
    check (status in ('held', 'confirmed', 'cancelled', 'expired', 'completed')),
  held_until timestamptz,
  caller_name text not null check (char_length(btrim(caller_name)) between 2 and 80),
  owner_name text check (owner_name is null or char_length(owner_name) <= 80),
  shed_name text check (shed_name is null or char_length(shed_name) <= 80),
  species text not null check (char_length(btrim(species)) between 2 and 40),
  flock_size integer check (flock_size is null or flock_size between 1 and 1000000),
  flock_age_days integer check (flock_age_days is null or flock_age_days between 0 and 1500),
  avg_weight_g integer check (avg_weight_g is null or avg_weight_g between 1 and 20000),
  division text check (division is null or char_length(division) <= 60),
  district text check (district is null or char_length(district) <= 60),
  upazila text check (upazila is null or char_length(upazila) <= 80),
  union_name text check (union_name is null or char_length(union_name) <= 80),
  latitude double precision check (latitude is null or latitude between 20 and 27),
  longitude double precision check (longitude is null or longitude between 88 and 93),
  location_source text check (location_source is null or location_source in ('gps', 'map_pin', 'manual', 'profile')),
  concern text not null check (char_length(btrim(concern)) between 10 and 2000),
  attachment_count smallint not null default 0 check (attachment_count between 0 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A place is needed: District + Upazila, or a GPS / map point.
  constraint consult_bookings_location_check check (
    (nullif(btrim(district), '') is not null and nullif(btrim(upazila), '') is not null)
    or (latitude is not null and longitude is not null)
  )
);
-- One live booking per slot. 'held' rows past held_until are turned into 'expired' before a
-- new booking takes the slot.
create unique index if not exists consult_bookings_active_slot_uidx
  on public.consult_bookings (slot_id) where status in ('held', 'confirmed', 'completed');
create index if not exists consult_bookings_user_idx on public.consult_bookings (user_id, slot_starts_at desc);
create index if not exists consult_bookings_vet_idx on public.consult_bookings (vet_directory_id, slot_starts_at);
alter table public.consult_bookings enable row level security;
revoke all on table public.consult_bookings from anon, authenticated;

create table if not exists public.vet_slot_activity (
  vet_directory_id text primary key references public.vet_directory(id) on delete cascade,
  changed_at timestamptz not null default now()
);
alter table public.vet_slot_activity enable row level security;
revoke all on table public.vet_slot_activity from anon, authenticated;
grant select on table public.vet_slot_activity to anon, authenticated;
drop policy if exists "Anyone reads slot activity" on public.vet_slot_activity;
create policy "Anyone reads slot activity"
  on public.vet_slot_activity for select to anon, authenticated using (true);
insert into public.vet_slot_activity (vet_directory_id)
  select id from public.vet_directory on conflict do nothing;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vet_slot_activity') then
    execute 'alter publication supabase_realtime add table public.vet_slot_activity';
  end if;
end $$;

-- ---------------------------------------------------------------- helpers

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_vet_slots_touch on public.vet_slots;
create trigger trg_vet_slots_touch before update on public.vet_slots
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_consult_bookings_touch on public.consult_bookings;
create trigger trg_consult_bookings_touch before update on public.consult_bookings
  for each row execute function public.touch_updated_at();

create or replace function public.bump_vet_slot_activity(p_vet text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.vet_slot_activity (vet_directory_id, changed_at)
  select p_vet, now() where exists (select 1 from public.vet_directory where id = p_vet)
  on conflict (vet_directory_id) do update set changed_at = now();
$$;
revoke all on function public.bump_vet_slot_activity(text) from public, anon, authenticated;

create or replace function public.vet_slot_activity_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    perform public.bump_vet_slot_activity(old.vet_directory_id);
    return old;
  end if;
  if tg_table_name = 'vet_directory' then
    perform public.bump_vet_slot_activity(new.id);
  else
    perform public.bump_vet_slot_activity(new.vet_directory_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_vet_slots_activity on public.vet_slots;
create trigger trg_vet_slots_activity after insert or update or delete on public.vet_slots
  for each row execute function public.vet_slot_activity_trigger();
drop trigger if exists trg_consult_bookings_activity on public.consult_bookings;
create trigger trg_consult_bookings_activity after insert or update on public.consult_bookings
  for each row execute function public.vet_slot_activity_trigger();
drop trigger if exists trg_vet_directory_activity on public.vet_directory;
create trigger trg_vet_directory_activity after update of is_available, is_active on public.vet_directory
  for each row execute function public.vet_slot_activity_trigger();

-- The directory entry of the signed-in, verified Registered Vet (null otherwise).
create or replace function public.my_vet_directory_id()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.id
  from public.vet_directory d
  join public.profiles p on p.id = d.profile_id
  where auth.uid() is not null and d.profile_id = auth.uid()
    and p.role = 'reg_vet' and p.is_verified and d.is_active
  limit 1;
$$;
revoke all on function public.my_vet_directory_id() from public, anon;
grant execute on function public.my_vet_directory_id() to authenticated;

-- A booking that still holds its slot.
create or replace function public.booking_is_live(p_status text, p_held_until timestamptz)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select p_status in ('confirmed', 'completed') or (p_status = 'held' and p_held_until > now());
$$;

create or replace function public.dhaka_today()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone 'Asia/Dhaka')::date;
$$;

-- ---------------------------------------------------------------- directory (adds slot fields)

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
  my_upcoming_booking boolean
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
              and public.booking_is_live(b.status, b.held_until)))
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

-- ---------------------------------------------------------------- public slot list

-- Upcoming slots of one doctor: state free / booked / unavailable, is_mine for the caller's own
-- live booking. No other user's data.
create or replace function public.list_vet_slots(p_vet text, p_from date default null, p_days integer default 7)
returns table (
  slot_id uuid,
  starts_at timestamptz,
  duration_mins integer,
  state text,
  is_mine boolean,
  booking_ref text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with range as (
    select (coalesce(p_from, public.dhaka_today())::timestamp at time zone 'Asia/Dhaka') as lo,
           ((coalesce(p_from, public.dhaka_today()) + least(greatest(coalesce(p_days, 7), 1), 31))::timestamp
              at time zone 'Asia/Dhaka') as hi
  )
  select s.id, s.starts_at, s.duration_mins::integer,
         case when live.user_id is not null then 'booked'
              when not s.is_available or not d.is_available then 'unavailable'
              else 'free' end,
         (live.user_id is not null and live.user_id = auth.uid()),
         case when live.user_id = auth.uid() then live.booking_ref end
  from public.vet_slots s
  join public.vet_directory d on d.id = s.vet_directory_id and d.is_active
  cross join range r
  left join lateral (
    select b.user_id, b.booking_ref from public.consult_bookings b
    where b.slot_id = s.id and public.booking_is_live(b.status, b.held_until)
    limit 1
  ) live on true
  where s.vet_directory_id = p_vet
    and s.starts_at > now()
    and s.starts_at >= r.lo and s.starts_at < r.hi
  order by s.starts_at;
$$;
revoke all on function public.list_vet_slots(text, date, integer) from public;
grant execute on function public.list_vet_slots(text, date, integer) to anon, authenticated;

-- ---------------------------------------------------------------- doctor: manage own slots

create or replace function public.vet_add_slots(p_dates date[], p_start time, p_end time, p_duration integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
  d date;
  m integer;
  end_m integer;
  st timestamptz;
  created integer := 0;
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  if p_duration not in (15, 20, 30) then raise exception 'invalid_duration' using errcode = '22023'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'invalid_window' using errcode = '22023'; end if;
  if p_dates is null or cardinality(p_dates) < 1 or cardinality(p_dates) > 62 then
    raise exception 'invalid_dates' using errcode = '22023';
  end if;
  foreach d in array (select array_agg(distinct x order by x) from unnest(p_dates) x) loop
    if d < public.dhaka_today() or d > public.dhaka_today() + 60 then
      raise exception 'date_out_of_range' using errcode = '22023';
    end if;
    -- Whole minutes from midnight, so a window ending near midnight never wraps.
    m := extract(hour from p_start)::integer * 60 + extract(minute from p_start)::integer;
    end_m := extract(hour from p_end)::integer * 60 + extract(minute from p_end)::integer;
    while m + p_duration <= end_m loop
      st := (d::timestamp + make_interval(mins => m)) at time zone 'Asia/Dhaka';
      if st > now() and not exists (
           select 1 from public.vet_slots x
           where x.vet_directory_id = me
             and x.starts_at < st + make_interval(mins => p_duration)
             and x.starts_at + make_interval(mins => x.duration_mins) > st) then
        insert into public.vet_slots (vet_directory_id, starts_at, duration_mins) values (me, st, p_duration);
        created := created + 1;
        if created >= 400 then return created; end if;
      end if;
      m := m + p_duration;
    end loop;
  end loop;
  return created;
end;
$$;
revoke all on function public.vet_add_slots(date[], time, time, integer) from public, anon;
grant execute on function public.vet_add_slots(date[], time, time, integer) to authenticated;

create or replace function public.vet_slot_has_live_booking(p_slot uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.consult_bookings b
                 where b.slot_id = p_slot and public.booking_is_live(b.status, b.held_until));
$$;
revoke all on function public.vet_slot_has_live_booking(uuid) from public, anon, authenticated;

create or replace function public.vet_update_slot(p_slot uuid, p_starts_at timestamptz, p_duration integer)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  perform 1 from public.vet_slots where id = p_slot and vet_directory_id = me for update;
  if not found then raise exception 'slot_not_found' using errcode = 'P0002'; end if;
  if public.vet_slot_has_live_booking(p_slot) then raise exception 'slot_booked' using errcode = '55000'; end if;
  if p_duration not in (15, 20, 30) then raise exception 'invalid_duration' using errcode = '22023'; end if;
  if p_starts_at is null or p_starts_at <= now()
     or (p_starts_at at time zone 'Asia/Dhaka')::date > public.dhaka_today() + 60 then
    raise exception 'date_out_of_range' using errcode = '22023';
  end if;
  if exists (select 1 from public.vet_slots x
             where x.vet_directory_id = me and x.id <> p_slot
               and x.starts_at < p_starts_at + make_interval(mins => p_duration)
               and x.starts_at + make_interval(mins => x.duration_mins) > p_starts_at) then
    raise exception 'slot_overlap' using errcode = '23P01';
  end if;
  update public.vet_slots set starts_at = p_starts_at, duration_mins = p_duration where id = p_slot;
end;
$$;
revoke all on function public.vet_update_slot(uuid, timestamptz, integer) from public, anon;
grant execute on function public.vet_update_slot(uuid, timestamptz, integer) to authenticated;

create or replace function public.vet_set_slot_available(p_slot uuid, p_available boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  perform 1 from public.vet_slots where id = p_slot and vet_directory_id = me for update;
  if not found then raise exception 'slot_not_found' using errcode = 'P0002'; end if;
  if not coalesce(p_available, false) and public.vet_slot_has_live_booking(p_slot) then
    raise exception 'slot_booked' using errcode = '55000';
  end if;
  update public.vet_slots set is_available = coalesce(p_available, false) where id = p_slot;
end;
$$;
revoke all on function public.vet_set_slot_available(uuid, boolean) from public, anon;
grant execute on function public.vet_set_slot_available(uuid, boolean) to authenticated;

-- Switch every upcoming slot of one Dhaka day. Booked slots are left as they are.
create or replace function public.vet_set_day_available(p_date date, p_available boolean)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
  n integer;
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  update public.vet_slots s
     set is_available = coalesce(p_available, false)
   where s.vet_directory_id = me
     and (s.starts_at at time zone 'Asia/Dhaka')::date = p_date
     and s.starts_at > now()
     and s.is_available is distinct from coalesce(p_available, false)
     and not public.vet_slot_has_live_booking(s.id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.vet_set_day_available(date, boolean) from public, anon;
grant execute on function public.vet_set_day_available(date, boolean) to authenticated;

create or replace function public.vet_delete_slot(p_slot uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  perform 1 from public.vet_slots where id = p_slot and vet_directory_id = me for update;
  if not found then raise exception 'slot_not_found' using errcode = 'P0002'; end if;
  if public.vet_slot_has_live_booking(p_slot) then raise exception 'slot_booked' using errcode = '55000'; end if;
  delete from public.vet_slots where id = p_slot;
end;
$$;
revoke all on function public.vet_delete_slot(uuid) from public, anon;
grant execute on function public.vet_delete_slot(uuid) to authenticated;

-- The doctor's own slots (past ones in the range too) with the live booking's intake.
create or replace function public.vet_list_my_slots(p_from date default null, p_days integer default 14)
returns table (
  slot_id uuid,
  starts_at timestamptz,
  duration_mins integer,
  is_available boolean,
  booking_ref text,
  booking_status text,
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
  lo timestamptz := coalesce(p_from, public.dhaka_today())::timestamp at time zone 'Asia/Dhaka';
  hi timestamptz := (coalesce(p_from, public.dhaka_today()) + least(greatest(coalesce(p_days, 14), 1), 62))::timestamp
                      at time zone 'Asia/Dhaka';
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  return query
    select s.id, s.starts_at, s.duration_mins::integer, s.is_available,
           b.booking_ref, b.status, b.caller_name, b.owner_name, b.shed_name, b.species,
           b.flock_size, b.flock_age_days, b.avg_weight_g, b.division, b.district, b.upazila,
           b.union_name, b.latitude, b.longitude, b.concern, b.attachment_count::integer
    from public.vet_slots s
    left join lateral (
      select * from public.consult_bookings x
      where x.slot_id = s.id and public.booking_is_live(x.status, x.held_until)
      limit 1
    ) b on true
    where s.vet_directory_id = me and s.starts_at >= lo and s.starts_at < hi
    order by s.starts_at;
end;
$$;
revoke all on function public.vet_list_my_slots(date, integer) from public, anon;
grant execute on function public.vet_list_my_slots(date, integer) to authenticated;

-- ---------------------------------------------------------------- user: book / cancel / list

-- Hold a free slot with the intake. Returns jsonb {status, code, booking_ref, held_until, starts_at}.
-- status 'held' (new or the caller's own live booking on this slot) or 'error' with a code:
-- not_signed_in, slot_not_found, slot_past, slot_unavailable, slot_taken, own_slot,
-- too_many_holds, invalid_intake.
create or replace function public.book_vet_slot(p_slot uuid, p_intake jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  s public.vet_slots%rowtype;
  d public.vet_directory%rowtype;
  existing public.consult_bookings%rowtype;
  ref text;
  hold timestamptz;
  i jsonb := coalesce(p_intake, '{}'::jsonb);
  tries integer := 0;
begin
  if me is null then return jsonb_build_object('status', 'error', 'code', 'not_signed_in'); end if;
  select * into s from public.vet_slots where id = p_slot for update;
  if not found then return jsonb_build_object('status', 'error', 'code', 'slot_not_found'); end if;
  select * into d from public.vet_directory where id = s.vet_directory_id;
  if s.starts_at <= now() then return jsonb_build_object('status', 'error', 'code', 'slot_past'); end if;
  if d.profile_id = me then return jsonb_build_object('status', 'error', 'code', 'own_slot'); end if;

  update public.consult_bookings set status = 'expired'
   where slot_id = p_slot and status = 'held' and held_until <= now();

  select * into existing from public.consult_bookings
   where slot_id = p_slot and public.booking_is_live(status, held_until) limit 1;
  if found then
    if existing.user_id = me then
      return jsonb_build_object('status', 'held', 'code', 'already_mine', 'booking_ref', existing.booking_ref,
                                'held_until', existing.held_until, 'starts_at', existing.slot_starts_at,
                                'booking_status', existing.status);
    end if;
    return jsonb_build_object('status', 'error', 'code', 'slot_taken');
  end if;
  if not s.is_available or not d.is_available or not d.is_active then
    return jsonb_build_object('status', 'error', 'code', 'slot_unavailable');
  end if;
  if (select count(*) from public.consult_bookings
       where user_id = me and status = 'held' and held_until > now()) >= 3 then
    return jsonb_build_object('status', 'error', 'code', 'too_many_holds');
  end if;

  hold := least(now() + interval '30 minutes', s.starts_at);
  loop
    tries := tries + 1;
    ref := 'PMX-BK-' || upper(substr(md5(random()::text || clock_timestamp()::text || me::text), 1, 6));
    begin
      insert into public.consult_bookings (
        booking_ref, slot_id, vet_directory_id, slot_starts_at, slot_duration_mins, user_id, status, held_until,
        caller_name, owner_name, shed_name, species, flock_size, flock_age_days, avg_weight_g,
        division, district, upazila, union_name, latitude, longitude, location_source, concern, attachment_count)
      values (
        ref, s.id, s.vet_directory_id, s.starts_at, s.duration_mins, me, 'held', hold,
        btrim(coalesce(i->>'caller_name', '')),
        nullif(btrim(coalesce(i->>'owner_name', '')), ''),
        nullif(btrim(coalesce(i->>'shed_name', '')), ''),
        btrim(coalesce(i->>'species', '')),
        nullif(i->>'flock_size', '')::integer,
        nullif(i->>'flock_age_days', '')::integer,
        nullif(i->>'avg_weight_g', '')::integer,
        nullif(btrim(coalesce(i->>'division', '')), ''),
        nullif(btrim(coalesce(i->>'district', '')), ''),
        nullif(btrim(coalesce(i->>'upazila', '')), ''),
        nullif(btrim(coalesce(i->>'union_name', '')), ''),
        nullif(i->>'latitude', '')::double precision,
        nullif(i->>'longitude', '')::double precision,
        nullif(btrim(coalesce(i->>'location_source', '')), ''),
        btrim(coalesce(i->>'concern', '')),
        coalesce(nullif(i->>'attachment_count', '')::smallint, 0));
      exit;
    exception
      when unique_violation then
        if exists (select 1 from public.consult_bookings
                   where slot_id = p_slot and public.booking_is_live(status, held_until)) then
          return jsonb_build_object('status', 'error', 'code', 'slot_taken');
        end if;
        if tries >= 5 then raise; end if; -- booking_ref collision: try another
      when check_violation or not_null_violation or invalid_text_representation
           or numeric_value_out_of_range then
        return jsonb_build_object('status', 'error', 'code', 'invalid_intake', 'detail', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('status', 'held', 'code', 'held', 'booking_ref', ref, 'held_until', hold,
                            'starts_at', s.starts_at, 'booking_status', 'held');
end;
$$;
revoke all on function public.book_vet_slot(uuid, jsonb) from public, anon;
grant execute on function public.book_vet_slot(uuid, jsonb) to authenticated;

create or replace function public.cancel_my_booking(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('status', 'error', 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings where booking_ref = p_ref and user_id = auth.uid() for update;
  if not found then return jsonb_build_object('status', 'error', 'code', 'not_found'); end if;
  if b.status not in ('held', 'confirmed') then
    return jsonb_build_object('status', 'error', 'code', 'not_cancellable', 'booking_status', b.status);
  end if;
  if b.slot_starts_at <= now() then return jsonb_build_object('status', 'error', 'code', 'slot_started'); end if;
  update public.consult_bookings set status = 'cancelled', held_until = null where id = b.id;
  return jsonb_build_object('status', 'cancelled', 'code', 'cancelled', 'booking_ref', b.booking_ref);
end;
$$;
revoke all on function public.cancel_my_booking(text) from public, anon;
grant execute on function public.cancel_my_booking(text) to authenticated;

create or replace function public.list_my_bookings()
returns table (
  booking_ref text,
  vet_directory_id text,
  starts_at timestamptz,
  duration_mins integer,
  status text,
  held_until timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_ref, b.vet_directory_id, b.slot_starts_at, b.slot_duration_mins::integer,
         case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
         b.held_until, b.created_at
  from public.consult_bookings b
  where auth.uid() is not null and b.user_id = auth.uid()
  order by b.slot_starts_at desc
  limit 50;
$$;
revoke all on function public.list_my_bookings() from public, anon;
grant execute on function public.list_my_bookings() to authenticated;

-- ---------------------------------------------------------------- payments drive the booking

-- pending  -> keep holding the slot while the SMS is checked (at most 2 hours, never past the start)
-- verified -> confirmed (an expired hold is revived only if nobody else took the slot)
-- failed   -> the hold ends now
-- Errors only raise a warning: a payment write is never blocked by this.
create or replace function public.payments_drive_consult_booking()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b public.consult_bookings%rowtype;
begin
  if new.purpose <> 'telemedicine' then return new; end if;
  select * into b from public.consult_bookings
   where booking_ref = new.booking_id and user_id = new.user_id for update;
  if not found then return new; end if;
  begin
    if new.status = 'verified' and b.status in ('held', 'expired') then
      update public.consult_bookings set status = 'confirmed', held_until = null where id = b.id;
    elsif new.status = 'pending' and b.status = 'held' and b.held_until > now() then
      update public.consult_bookings
         set held_until = greatest(b.held_until, least(now() + interval '2 hours', b.slot_starts_at))
       where id = b.id;
    elsif new.status = 'failed' and b.status = 'held' then
      update public.consult_bookings set held_until = now() where id = b.id;
    end if;
  exception when others then
    raise warning 'consult booking % not updated from payment %: %', b.booking_ref, new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.payments_drive_consult_booking() from public, anon, authenticated;

drop trigger if exists trg_payments_drive_consult_booking on public.telemedicine_payments;
create trigger trg_payments_drive_consult_booking
  after insert or update of status on public.telemedicine_payments
  for each row execute function public.payments_drive_consult_booking();

-- A counted case marks its booking completed.
create or replace function public.completed_case_marks_booking()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.consult_bookings set status = 'completed', held_until = null
   where booking_ref = new.booking_id and status in ('held', 'confirmed', 'expired');
  return new;
exception when others then
  raise warning 'booking % not marked completed: %', new.booking_id, sqlerrm;
  return new;
end;
$$;
revoke all on function public.completed_case_marks_booking() from public, anon, authenticated;

drop trigger if exists trg_completed_case_marks_booking on public.vet_completed_cases;
create trigger trg_completed_case_marks_booking
  after insert on public.vet_completed_cases
  for each row execute function public.completed_case_marks_booking();
