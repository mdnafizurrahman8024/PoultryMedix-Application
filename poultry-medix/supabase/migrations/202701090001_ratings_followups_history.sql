-- After a consultation or a disease check:
--   * the person who booked rates the vet: fixed questions to tick, one rating per booking. Everybody sees
--     totals only, and only from five ratings on; the vet never sees who gave which; an administrator
--     sees each one and can hide a false one
--   * the booked vet looks after the birds for three more days: the person says once a day how they are, the
--     vet sees all their patients in one list, writes to them and may call again without a fee. A disease
--     check is asked about on day 3 and day 7. What the vet did not answer within 12 hours stands on the
--     administrator's list
--   * everybody sees how the birds were afterwards, as totals without names, from ten answers on
--   * people can take records out of their own history. Papers that also belong to somebody else (a
--     prescription, a payment, a booking) leave the history of this person only
-- Fields and rules: docs/RATINGS_AND_FOLLOWUPS.md. Safe to re-run.

-- A free call within the days of care is a booking of its own (no time slot, no payment), so that ringing,
-- answering and prescriptions work as for any other; it points to the consultation it belongs to.
alter table public.consult_bookings add column if not exists followup_of text references public.consult_bookings(booking_ref) on delete cascade;
create index if not exists consult_bookings_followup_idx on public.consult_bookings (followup_of) where followup_of is not null;

-- ---------------------------------------------------------------- ratings

create table if not exists public.consult_ratings (
  booking_ref text primary key references public.consult_bookings(booking_ref) on delete cascade,
  vet_directory_id text not null references public.vet_directory(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  on_time text check (on_time in ('yes', 'late', 'no')),
  listened boolean,
  clear boolean,
  again boolean,
  note text not null default '' check (char_length(note) <= 300), -- for the administrator only
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  hidden boolean not null default false,
  hidden_note text not null default '' check (char_length(hidden_note) <= 300)
);
create index if not exists consult_ratings_vet_idx on public.consult_ratings (vet_directory_id) where not hidden;
alter table public.consult_ratings enable row level security;
revoke all on table public.consult_ratings from public, anon, authenticated;

-- A consultation that really took place: the call was answered or a prescription was sent.
create or replace function public.consult_took_place(b public.consult_bookings)
returns boolean language sql immutable set search_path = ''
as $$ select b.followup_of is null and b.status in ('confirmed', 'completed') and (b.call_answered_at is not null or b.rx_sent_at is not null); $$;
revoke all on function public.consult_took_place(public.consult_bookings) from public, anon, authenticated;

-- The moment the consultation ended, from which the days are counted.
create or replace function public.consult_ended_at(b public.consult_bookings)
returns timestamptz language sql immutable set search_path = ''
as $$ select greatest(b.call_answered_at, b.call_ended_at, b.rx_sent_at); $$;
revoke all on function public.consult_ended_at(public.consult_bookings) from public, anon, authenticated;

create or replace function public.rate_consult(p_ref text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; r public.consult_ratings; v_stars integer; v_note text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref)) and user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if not public.consult_took_place(b) or b.call_state = 'in_call' then return jsonb_build_object('ok', false, 'code', 'not_yet'); end if;
  select * into r from public.consult_ratings where booking_ref = b.booking_ref;
  -- New within 30 days; changed within 7 days after it was given, unless an administrator hid it.
  if r.booking_ref is null and public.consult_ended_at(b) < now() - interval '30 days' then return jsonb_build_object('ok', false, 'code', 'too_late'); end if;
  if r.booking_ref is not null and (r.hidden or r.created_at < now() - interval '7 days') then return jsonb_build_object('ok', false, 'code', 'too_late'); end if;
  if coalesce(p ->> 'stars', '') !~ '^[1-5]$' or coalesce(p ->> 'on_time', 'yes') not in ('yes', 'late', 'no')
     or exists (select 1 from unnest(array['listened', 'clear', 'again']) k where jsonb_typeof(p -> k) not in ('boolean', 'null')) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  v_stars := (p ->> 'stars')::integer;
  v_note := left(btrim(regexp_replace(coalesce(p ->> 'note', ''), '[[:cntrl:]]+', ' ', 'g')), 300);
  insert into public.consult_ratings as x (booking_ref, vet_directory_id, user_id, stars, on_time, listened, clear, again, note)
  values (b.booking_ref, b.vet_directory_id, b.user_id, v_stars, p ->> 'on_time', (p ->> 'listened')::boolean, (p ->> 'clear')::boolean, (p ->> 'again')::boolean, v_note)
  on conflict (booking_ref) do update set stars = excluded.stars, on_time = excluded.on_time, listened = excluded.listened, clear = excluded.clear,
    again = excluded.again, note = excluded.note, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- Yes answers in percent, or null when fewer than five people answered that question.
create or replace function public.rating_percent(p_yes bigint, p_all bigint)
returns integer language sql immutable set search_path = ''
as $$ select case when p_all >= 5 then round(100.0 * p_yes / p_all)::integer end; $$;
revoke all on function public.rating_percent(bigint, bigint) from public, anon, authenticated;

create or replace function public.vet_rating_row(p_vet text)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', p_vet, 'count', count(*),
    'stars', case when count(*) >= 5 then round(avg(stars), 1) end,
    'on_time', public.rating_percent(count(*) filter (where on_time = 'yes'), count(on_time)),
    'listened', public.rating_percent(count(*) filter (where listened), count(listened)),
    'clear', public.rating_percent(count(*) filter (where clear), count(clear)),
    'again', public.rating_percent(count(*) filter (where again), count(again)))
  from public.consult_ratings where vet_directory_id = p_vet and not hidden;
$$;
revoke all on function public.vet_rating_row(text) from public, anon, authenticated;

-- For the vet cards of everybody: one row per vet with a rating. The vet sees the same totals.
create or replace function public.list_vet_ratings()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$ select public.vet_rating_row(d.id) from public.vet_directory d where d.is_active and exists (select 1 from public.consult_ratings r where r.vet_directory_id = d.id and not r.hidden) order by d.sort_order; $$;

-- ---------------------------------------------------------------- how are the birds: day 1, 2, 3 and 7

create table if not exists public.care_followups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('consult', 'diagnosis')),
  ref text not null check (ref ~ '^[A-Za-z0-9_.-]{4,80}$'), -- the booking, or the record on the device
  booking_ref text references public.consult_bookings(booking_ref) on delete cascade,
  day smallint not null check (day in (1, 2, 3, 7)),
  state text not null check (state in ('recovered', 'better', 'same', 'worse')),
  deaths text check (deaths in ('none', 'few', 'many')),
  dead_count integer check (dead_count between 1 and 999999), -- how many, when the person wants to say it
  feed text check (feed in ('normal', 'less', 'none')), -- eating and drinking
  checked text check (checked in ('same', 'other', 'no')), -- diagnosis: did a vet or laboratory find the same disease
  disease text check (disease ~ '^[a-z][a-z0-9_]{1,59}$'), -- diagnosis: what the app had named first
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_note text not null default '' check (char_length(handled_note) <= 300),
  check ((source = 'consult') = (booking_ref is not null)),
  check (source = 'consult' or day in (3, 7)),
  unique (user_id, source, ref, day)
);
create index if not exists care_followups_open_idx on public.care_followups (created_at desc) where handled_at is null;
alter table public.care_followups enable row level security;
revoke all on table public.care_followups from public, anon, authenticated;

create or replace function public.followup_needs_help(f public.care_followups)
returns boolean language sql immutable set search_path = ''
as $$ select f.state in ('same', 'worse') or coalesce(f.deaths = 'many', false); $$;
revoke all on function public.followup_needs_help(public.care_followups) from public, anon, authenticated;

-- The answer of the person who booked is also a line in the messages with their vet.
do $$
begin
  alter table public.consult_messages drop constraint if exists consult_messages_kind_check;
  alter table public.consult_messages add constraint consult_messages_kind_check check (kind in ('text', 'moved', 'cancelled', 'followup'));
end $$;

-- Whole days in Bangladesh since the consultation: 0 on the same day, 1 on the next morning.
create or replace function public.consult_care_day(b public.consult_bookings)
returns integer language sql stable set search_path = public, pg_temp
as $$ select public.dhaka_today() - (public.consult_ended_at(b) at time zone 'Asia/Dhaka')::date; $$;
revoke all on function public.consult_care_day(public.consult_bookings) from public, anon, authenticated;

-- The vet looks after the birds until the end of the third day, and three more days after an answer that asks for help.
create or replace function public.consult_care_open(b public.consult_bookings)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.consult_took_place(b) and (public.consult_care_day(b) <= 3
    or exists (select 1 from public.care_followups f where f.booking_ref = b.booking_ref and f.updated_at > now() - interval '3 days' and public.followup_needs_help(f)));
$$;
revoke all on function public.consult_care_open(public.consult_bookings) from public, anon, authenticated;

-- As before, and as long as the vet looks after the birds. A free call has no messages of its own.
create or replace function public.consult_chat_open(b public.consult_bookings)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select b.followup_of is null and ((b.slot_starts_at > now() - interval '3 days' and (b.status in ('confirmed', 'completed')
      or (b.status = 'held' and exists (select 1 from public.telemedicine_payments p where p.purpose = 'telemedicine' and p.booking_id = b.booking_ref and p.user_id = b.user_id and p.status = 'pending'))))
    or public.consult_care_open(b));
$$;
revoke all on function public.consult_chat_open(public.consult_bookings) from public, anon, authenticated;

-- When the vet wrote or called after a moment, or null.
create or replace function public.vet_replied_at(p_ref text, p_since timestamptz)
returns timestamptz language sql stable security definer set search_path = public, pg_temp
as $$
  select min(x.at) from (
    select m.created_at as at from public.consult_messages m where m.booking_ref = p_ref and m.from_vet and m.kind = 'text' and m.created_at > p_since
    union all select c.created_at from public.consult_bookings c where c.followup_of = p_ref and c.created_at > p_since) x;
$$;
revoke all on function public.vet_replied_at(text, timestamptz) from public, anon, authenticated;

-- Consultations of the last 30 days that took place: the rating, and the answer of each day.
create or replace function public.my_care_followups()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('ref', b.booking_ref, 'name', d.full_name, 'name_bn', d.full_name_bn, 'vet_id', d.id, 'ended_at', public.consult_ended_at(b),
    'rating', (select jsonb_build_object('stars', r.stars, 'on_time', r.on_time, 'listened', r.listened, 'clear', r.clear, 'again', r.again, 'note', r.note, 'at', r.created_at, 'hidden', r.hidden) from public.consult_ratings r where r.booking_ref = b.booking_ref),
    'answers', coalesce((select jsonb_object_agg(f.day, jsonb_build_object('state', f.state, 'deaths', f.deaths, 'dead', f.dead_count, 'feed', f.feed, 'at', f.updated_at)) from public.care_followups f where f.booking_ref = b.booking_ref), '{}'::jsonb))
  from public.consult_bookings b join public.vet_directory d on d.id = b.vet_directory_id
  where auth.uid() is not null and b.user_id = auth.uid() and public.consult_took_place(b) and b.call_state <> 'in_call'
    and public.consult_ended_at(b) > now() - interval '30 days'
  order by public.consult_ended_at(b) desc limit 30;
$$;

create or replace function public.save_care_followup(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid(); b public.consult_bookings; f public.care_followups;
  v_source text := p ->> 'source'; v_ref text := btrim(coalesce(p ->> 'ref', '')); v_day text := p ->> 'day'; v_state text := p ->> 'state';
  v_deaths text := p ->> 'deaths'; v_checked text := p ->> 'checked'; v_disease text := p ->> 'disease';
  v_dead text := p ->> 'dead'; v_feed text := p ->> 'feed';
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  if coalesce(v_source, '') not in ('consult', 'diagnosis') or v_ref !~ '^[A-Za-z0-9_.-]{4,80}$' or coalesce(v_day, '') not in ('1', '2', '3', '7')
     or coalesce(v_state, '') not in ('recovered', 'better', 'same', 'worse') or coalesce(v_deaths, 'none') not in ('none', 'few', 'many')
     or coalesce(v_checked, 'no') not in ('same', 'other', 'no') or coalesce(v_dead, '1') !~ '^[0-9]{1,6}$' or coalesce(v_feed, 'normal') not in ('normal', 'less', 'none') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  -- A number only stands beside "a few" or "many".
  v_dead := case when v_deaths in ('few', 'many') and v_dead::integer > 0 then v_dead end;
  if v_source = 'consult' then
    select * into b from public.consult_bookings where booking_ref = upper(v_ref) and user_id = me for update;
    if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
    v_ref := b.booking_ref; v_checked := null; v_disease := null;
    if not public.consult_took_place(b) or public.consult_care_day(b) < v_day::integer then return jsonb_build_object('ok', false, 'code', 'not_yet'); end if;
    if public.consult_ended_at(b) < now() - interval '30 days' then return jsonb_build_object('ok', false, 'code', 'too_late'); end if;
  else
    if v_day not in ('3', '7') then return jsonb_build_object('ok', false, 'code', 'invalid'); end if;
    if v_disease !~ '^[a-z][a-z0-9_]{1,59}$' then v_disease := null; end if;
    if (select count(*) from public.care_followups where user_id = me and created_at > now() - interval '1 day') >= 40 then return jsonb_build_object('ok', false, 'code', 'too_many'); end if;
  end if;
  insert into public.care_followups (user_id, source, ref, booking_ref, day, state, deaths, dead_count, feed, checked, disease)
  values (me, v_source, v_ref, b.booking_ref, v_day::smallint, v_state, v_deaths, v_dead::integer, v_feed, v_checked, v_disease)
  -- A different answer has to be looked at again.
  on conflict (user_id, source, ref, day) do update set handled_at = case when (care_followups.state, care_followups.deaths, care_followups.dead_count, care_followups.feed) is distinct from (excluded.state, excluded.deaths, excluded.dead_count, excluded.feed) then null else care_followups.handled_at end,
    state = excluded.state, deaths = excluded.deaths, dead_count = excluded.dead_count, feed = excluded.feed, checked = excluded.checked, disease = coalesce(excluded.disease, care_followups.disease), updated_at = now()
  returning * into f;
  -- The vet is only disturbed when help is needed; good news stands in the list of patients.
  if v_source = 'consult' and public.followup_needs_help(f) and not exists (select 1 from public.consult_messages m where m.booking_ref = b.booking_ref and m.kind = 'followup' and m.body = v_day || ':' || v_state || ':' || coalesce(v_deaths, '')) then
    insert into public.consult_messages (booking_ref, from_vet, kind, body) values (b.booking_ref, false, 'followup', v_day || ':' || v_state || ':' || coalesce(v_deaths, ''));
  end if;
  return jsonb_build_object('ok', true, 'help', public.followup_needs_help(f));
end;
$$;

-- Unread messages: an answer on day 7 is also seen when the vet looks a few days later.
create or replace function public.my_unread_consult_messages()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with mine as (
    select b.*, coalesce(b.vet_directory_id = public.my_vet_directory_id(), false) as as_vet from public.consult_bookings b
    where auth.uid() is not null and (b.user_id = auth.uid() or b.vet_directory_id = public.my_vet_directory_id()) and b.slot_starts_at > now() - interval '40 days'
  )
  select jsonb_build_object('ref', m.booking_ref, 'role', case when m.as_vet then 'vet' else 'user' end, 'count', x.n, 'kind', x.kind, 'body', x.body, 'at', x.at,
    'name', case when m.as_vet then m.caller_name else d.full_name end, 'name_bn', case when m.as_vet then m.caller_name else d.full_name_bn end)
  from mine m join public.vet_directory d on d.id = m.vet_directory_id
  cross join lateral (select count(*) as n, (array_agg(c.kind order by c.id desc))[1] as kind, (array_agg(c.body order by c.id desc))[1] as body, max(c.created_at) as at
    from public.consult_messages c where c.booking_ref = m.booking_ref and c.read_at is null and c.from_vet <> m.as_vet and c.created_at > now() - interval '10 days') x
  where x.n > 0 order by x.at desc limit 50;
$$;

-- ---------------------------------------------------------------- the vet's patients, and the free call

-- Everybody the signed-in vet looks after now: who asked for help and waits first, then the worst birds.
create or replace function public.my_care_patients()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with mine as (
    select b as bk, b.*, public.consult_care_day(b) as care_day from public.consult_bookings b
    where b.vet_directory_id = public.my_vet_directory_id() and b.slot_starts_at > now() - interval '40 days' and b.call_state <> 'in_call' and public.consult_care_open(b)
  ), told as (
    select m.*, (select f from public.care_followups f where f.booking_ref = m.booking_ref order by f.day desc limit 1) as last,
      (select max(f.updated_at) from public.care_followups f where f.booking_ref = m.booking_ref and public.followup_needs_help(f)) as help_at
    from mine m
  ), seen as (select t.*, public.vet_replied_at(t.booking_ref, t.help_at) as replied_at from told t)
  select jsonb_build_object('ref', s.booking_ref, 'name', s.caller_name, 'species', s.species, 'birds', s.flock_size, 'district', s.district, 'upazila', s.upazila,
    'ended_at', public.consult_ended_at(s.bk), 'day', s.care_day,
    'answers', coalesce((select jsonb_object_agg(f.day, jsonb_build_object('state', f.state, 'deaths', f.deaths, 'dead', f.dead_count, 'feed', f.feed, 'at', f.updated_at)) from public.care_followups f where f.booking_ref = s.booking_ref), '{}'::jsonb),
    'help_at', s.help_at, 'replied_at', s.replied_at,
    'unread', (select count(*) from public.consult_messages c where c.booking_ref = s.booking_ref and not c.from_vet and c.read_at is null))
  from seen s
  order by (s.help_at is not null and s.replied_at is null and public.followup_needs_help(s.last)) desc,
    case (s.last).state when 'worse' then 0 when 'same' then 1 when 'better' then 3 when 'recovered' then 4 else 2 end, public.consult_ended_at(s.bk) desc
  limit 100;
$$;

-- The vet calls again without a fee, as often as needed while they look after the birds. While the paid time is
-- still open and no prescription was sent it is simply that call; otherwise a free one, used again within its hour.
create or replace function public.vet_followup_call(p_ref text, p_call_type text default 'video')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; c public.consult_bookings; tries integer := 0; v_me text := public.my_vet_directory_id();
begin
  if v_me is null then return jsonb_build_object('ok', false, 'code', 'not_linked_vet'); end if;
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref)) and vet_directory_id = v_me;
  if b.followup_of is not null then select * into b from public.consult_bookings where booking_ref = b.followup_of and vet_directory_id = v_me; end if;
  if b.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform 1 from public.consult_bookings where id = b.id for update; -- two taps make one call
  if not public.consult_care_open(b) then return jsonb_build_object('ok', false, 'code', 'too_late'); end if;
  if b.status = 'confirmed' and b.rx_sent_at is null and now() <= b.slot_starts_at + make_interval(mins => b.slot_duration_mins) + interval '45 minutes' then
    return public.vet_call_user(b.booking_ref, p_call_type);
  end if;
  select * into c from public.consult_bookings x where x.followup_of = b.booking_ref and x.status = 'confirmed' and x.rx_sent_at is null
    and now() <= x.slot_starts_at + make_interval(mins => x.slot_duration_mins) + interval '45 minutes' order by x.created_at desc limit 1;
  if c.id is null then
    if (select count(*) from public.consult_bookings x where x.followup_of = b.booking_ref) >= 20 then return jsonb_build_object('ok', false, 'code', 'too_late'); end if;
    loop
      tries := tries + 1;
      begin
        insert into public.consult_bookings (booking_ref, followup_of, vet_directory_id, slot_starts_at, slot_duration_mins, user_id, status, caller_name, owner_name, shed_name, species,
          flock_size, flock_age_days, avg_weight_g, division, district, upazila, union_name, latitude, longitude, location_source, concern)
        values ('PMX-BK-' || upper(substr(md5(random()::text || clock_timestamp()::text || b.id::text), 1, 6)), b.booking_ref, b.vet_directory_id, now(), 15, b.user_id, 'confirmed', b.caller_name, b.owner_name, b.shed_name, b.species,
          b.flock_size, b.flock_age_days, b.avg_weight_g, b.division, b.district, b.upazila, b.union_name, b.latitude, b.longitude, b.location_source, b.concern)
        returning * into c;
        exit;
      exception when unique_violation then
        if tries >= 5 then raise; end if;
      end;
    end loop;
  end if;
  return public.vet_call_user(c.booking_ref, p_call_type);
end;
$$;

-- What both sides read about a call also says which consultation a free call belongs to.
do $$
declare v text := pg_get_functiondef('public.consult_call_view(public.consult_bookings, boolean)'::regprocedure);
begin
  if v not like '%followup_of%' then
    execute replace(v, '''caller_name'', b.caller_name', '''caller_name'', b.caller_name, ''followup_of'', b.followup_of');
  end if;
  if pg_get_functiondef('public.consult_call_view(public.consult_bookings, boolean)'::regprocedure) not like '%followup_of%' then raise exception 'consult_call_view was not extended'; end if;
  -- The 15- and 5-minute reminders are for times that were booked.
  v := pg_get_functiondef('public.list_my_consult_reminders()'::regprocedure);
  if v not like '%followup_of%' then execute replace(v, 'where m.status in', 'where m.followup_of is null and m.status in'); end if;
  if pg_get_functiondef('public.list_my_consult_reminders()'::regprocedure) not like '%followup_of%' then raise exception 'list_my_consult_reminders was not extended'; end if;
end $$;

drop function if exists public.list_my_bookings();
create function public.list_my_bookings()
returns table (booking_ref text, vet_directory_id text, starts_at timestamptz, duration_mins integer, status text, held_until timestamptz, created_at timestamptz,
  call_state text, call_type text, rx_sent_at timestamptz, followup_of text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select b.booking_ref, b.vet_directory_id, b.slot_starts_at, b.slot_duration_mins::integer,
         case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
         b.held_until, b.created_at,
         public.consult_effective_call_state(b.call_state, b.ring_expires_at), b.call_type, b.rx_sent_at, b.followup_of
  from public.consult_bookings b
  where auth.uid() is not null and b.user_id = auth.uid()
    and (b.followup_of is null or b.slot_starts_at > now() - interval '2 hours') -- a free call only while it is on
  order by b.slot_starts_at desc
  limit 50;
$$;
revoke all on function public.list_my_bookings() from public, anon;
grant execute on function public.list_my_bookings() to authenticated;

drop function if exists public.vet_list_my_consults(date, integer);
create function public.vet_list_my_consults(p_from date default null, p_days integer default 14)
returns table (booking_ref text, starts_at timestamptz, duration_mins integer, status text, call_state text, call_type text, rx_sent_at timestamptz,
  caller_name text, owner_name text, shed_name text, species text, flock_size integer, flock_age_days integer, avg_weight_g integer,
  division text, district text, upazila text, union_name text, latitude double precision, longitude double precision, concern text, attachment_count integer, followup_of text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  me text := public.my_vet_directory_id();
  lo timestamptz := coalesce(p_from, public.dhaka_today() - 1)::timestamp at time zone 'Asia/Dhaka';
  hi timestamptz := (coalesce(p_from, public.dhaka_today() - 1) + least(greatest(coalesce(p_days, 14), 1), 62))::timestamp at time zone 'Asia/Dhaka';
begin
  if me is null then raise exception 'not_linked_vet' using errcode = '42501'; end if;
  return query
    select b.booking_ref, b.slot_starts_at, b.slot_duration_mins::integer, b.status,
           public.consult_effective_call_state(b.call_state, b.ring_expires_at), b.call_type, b.rx_sent_at,
           b.caller_name, b.owner_name, b.shed_name, b.species, b.flock_size, b.flock_age_days,
           b.avg_weight_g, b.division, b.district, b.upazila, b.union_name, b.latitude, b.longitude,
           b.concern, b.attachment_count::integer, b.followup_of
    from public.consult_bookings b
    where b.vet_directory_id = me and b.status in ('confirmed', 'completed')
      and b.slot_starts_at >= lo and b.slot_starts_at < hi
      and (b.followup_of is null or b.slot_starts_at > now() - interval '2 hours')
    order by b.slot_starts_at;
end;
$$;
revoke all on function public.vet_list_my_consults(date, integer) from public, anon;
grant execute on function public.vet_list_my_consults(date, integer) to authenticated;

-- ---------------------------------------------------------------- what it brought, for everybody

-- Percent, or null below ten.
create or replace function public.share_of_ten(p_yes bigint, p_all bigint)
returns integer language sql immutable set search_path = ''
as $$ select case when p_all >= 10 then round(100.0 * p_yes / p_all)::integer end; $$;
revoke all on function public.share_of_ten(bigint, bigint) from public, anon, authenticated;

-- Totals of the last 12 months without names or places, also for visitors. The demo vet does not count.
-- "good" is the last answer that was given: better or recovered.
create or replace function public.care_results()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with talks as (
    select b.booking_ref, public.consult_care_day(b) as care_day, (select f from public.care_followups f where f.booking_ref = b.booking_ref order by f.day desc limit 1) as last
    from public.consult_bookings b where b.vet_directory_id <> 'demo_vet' and b.slot_starts_at > now() - interval '365 days' and public.consult_took_place(b)
  ), checks as (
    select distinct on (user_id, ref) state from public.care_followups where source = 'diagnosis' and created_at > now() - interval '365 days' order by user_id, ref, day desc
  ), found as (
    select distinct on (user_id, ref) checked from public.care_followups where source = 'diagnosis' and checked in ('same', 'other') and created_at > now() - interval '365 days' order by user_id, ref, day desc
  ), calls_for_help as (
    select f.updated_at, public.vet_replied_at(f.booking_ref, f.updated_at) as replied_at from public.care_followups f join talks t on t.booking_ref = f.booking_ref where public.followup_needs_help(f)
  ), waited as (select *, coalesce(replied_at <= updated_at + interval '12 hours', false) as in_time from calls_for_help where replied_at is not null or updated_at < now() - interval '12 hours')
  select jsonb_build_object(
    'consults', (select count(*) from talks), 'asked', (select count(*) from talks where care_day >= 1),
    'answered', (select count(*) from talks where (last).id is not null), 'good', (select public.share_of_ten(count(*) filter (where (last).state in ('better', 'recovered')), count(*)) from talks where (last).id is not null),
    'checks_answered', (select count(*) from checks), 'checks_good', (select public.share_of_ten(count(*) filter (where state in ('better', 'recovered')), count(*)) from checks),
    'examined', (select count(*) from found), 'same_disease', (select public.share_of_ten(count(*) filter (where checked = 'same'), count(*)) from found),
    'help', (select count(*) from waited), 'replied_12h', (select public.share_of_ten(count(*) filter (where in_time), count(*)) from waited),
    'free_calls', (select count(*) from public.consult_bookings c join talks t on t.booking_ref = c.followup_of where c.call_answered_at is not null),
    'ratings', (select count(*) from public.consult_ratings r where not r.hidden and r.vet_directory_id <> 'demo_vet'),
    'stars', (select case when count(*) >= 5 then round(avg(r.stars), 1) end from public.consult_ratings r where not r.hidden and r.vet_directory_id <> 'demo_vet'),
    'from', 10);
$$;
revoke all on function public.care_results() from public;
grant execute on function public.care_results() to anon, authenticated;

-- ---------------------------------------------------------------- history

-- Gone for good for this person on all their devices; nothing is taken from anybody else.
create table if not exists public.history_hidden (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  item_key text not null check (item_key ~ '^(sub|book|pts|rx|bk|pay):[A-Za-z0-9_.-]{1,80}$'),
  hidden_at timestamptz not null default now(),
  primary key (user_id, item_key)
);
alter table public.history_hidden enable row level security;
revoke all on table public.history_hidden from public, anon, authenticated;
grant select, insert on table public.history_hidden to authenticated;
drop policy if exists "Own hidden history" on public.history_hidden;
create policy "Own hidden history" on public.history_hidden for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A disease check the person deletes on the device also leaves the research table, unless it was already
-- reported to the livestock office.
create or replace function public.forget_my_check(p_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  delete from public.smart_diagnosis_logs where id = p_id and user_id = auth.uid() and escalated_at is null;
  return found;
end;
$$;

-- ---------------------------------------------------------------- the administrator

create or replace function public.list_admin_ratings()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('ref', r.booking_ref, 'at', r.created_at, 'stars', r.stars, 'on_time', r.on_time, 'listened', r.listened, 'clear', r.clear, 'again', r.again, 'note', r.note,
    'hidden', r.hidden, 'hidden_note', r.hidden_note, 'caller', b.caller_name, 'doctor', d.full_name, 'doctor_bn', d.full_name_bn, 'vet_id', d.id, 'slot', b.slot_starts_at)
  from public.consult_ratings r join public.consult_bookings b on b.booking_ref = r.booking_ref join public.vet_directory d on d.id = r.vet_directory_id
  where public.is_account_reviewer() order by r.created_at desc limit 500;
$$;

create or replace function public.hide_consult_rating(p_ref text, p_hide boolean, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.consult_ratings; v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]+', ' ', 'g')), 300);
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if coalesce(p_hide, true) and v_note = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
  update public.consult_ratings set hidden = coalesce(p_hide, true), hidden_note = case when coalesce(p_hide, true) then v_note else '' end where booking_ref = upper(btrim(p_ref)) and hidden is distinct from coalesce(p_hide, true) returning * into r;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.log_admin('consult_ratings', r.booking_ref, r.booking_ref || ' · ' || r.stars || '★', jsonb_build_object('hidden', not r.hidden), jsonb_build_object('hidden', r.hidden, 'note', v_note));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.list_admin_followups()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', f.id, 'at', f.updated_at, 'source', f.source, 'ref', f.ref, 'day', f.day, 'state', f.state, 'deaths', f.deaths, 'dead', f.dead_count, 'feed', f.feed, 'checked', f.checked, 'disease', f.disease,
    'disease_bn', (select x.name_bn from public.diseases x where x.slug = f.disease), 'disease_en', (select x.name_en from public.diseases x where x.slug = f.disease),
    'help', public.followup_needs_help(f), 'handled_at', f.handled_at, 'handled_note', f.handled_note,
    'replied_at', x.replied_at, 'late', x.late,
    'name', coalesce(b.caller_name, p.full_name), 'phone', p.phone, 'email', u.email, 'district', coalesce(b.district, p.district), 'upazila', coalesce(b.upazila, p.upazila), 'doctor', d.full_name, 'doctor_bn', d.full_name_bn, 'vet_id', d.id)
  from public.care_followups f join public.profiles p on p.id = f.user_id left join auth.users u on u.id = f.user_id
  left join public.consult_bookings b on b.booking_ref = f.booking_ref left join public.vet_directory d on d.id = b.vet_directory_id
  cross join lateral (select public.vet_replied_at(f.booking_ref, f.updated_at) as replied_at) r
  -- Late: the vet neither wrote nor called within 12 hours. A disease check has no vet, so it is for the administrator at once.
  cross join lateral (select r.replied_at, public.followup_needs_help(f) and f.handled_at is null and r.replied_at is null and (f.source = 'diagnosis' or f.updated_at < now() - interval '12 hours') as late) x
  where public.is_account_reviewer()
  order by x.late desc, (public.followup_needs_help(f) and f.handled_at is null and x.replied_at is null) desc, f.updated_at desc limit 500;
$$;

-- The bookings, with a mark on the free calls.
do $$
declare v text := pg_get_functiondef('public.list_admin_bookings()'::regprocedure);
begin
  if v not like '%followup_of%' then execute replace(v, '''concern'', b.concern', '''followup_of'', b.followup_of, ''concern'', b.concern'); end if;
  if pg_get_functiondef('public.list_admin_bookings()'::regprocedure) not like '%followup_of%' then raise exception 'list_admin_bookings was not extended'; end if;
end $$;

-- For research: one line per answer, without name, phone or booking number, and only of people who agreed to
-- share data for research (profiles.research_consent, read now). The demo vet is left out.
create or replace function public.export_care_outcomes()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('date', (f.created_at at time zone 'Asia/Dhaka')::date, 'source', f.source, 'day', f.day, 'state', f.state, 'deaths', f.deaths, 'dead', f.dead_count, 'feed', f.feed, 'checked', f.checked, 'disease', f.disease,
    'species', b.species, 'birds', b.flock_size, 'age_days', b.flock_age_days, 'district', coalesce(b.district, p.district),
    'vet_reply_hours', case when public.followup_needs_help(f) then round((extract(epoch from public.vet_replied_at(f.booking_ref, f.updated_at) - f.updated_at) / 3600)::numeric, 1) end,
    'free_calls', (select count(*) from public.consult_bookings c where c.followup_of = f.booking_ref and c.call_answered_at is not null))
  from public.care_followups f join public.profiles p on p.id = f.user_id and p.research_consent left join public.consult_bookings b on b.booking_ref = f.booking_ref
  where public.is_account_reviewer() and b.vet_directory_id is distinct from 'demo_vet' order by f.created_at limit 5000;
$$;

create or replace function public.handle_followup(p_id uuid, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  update public.care_followups set handled_at = now(), handled_note = left(btrim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]+', ' ', 'g')), 300) where id = p_id and handled_at is null;
  return jsonb_build_object('ok', found, 'code', case when found then 'ok' else 'not_found' end);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['rate_consult(text, jsonb)', 'my_care_followups()', 'save_care_followup(jsonb)', 'forget_my_check(uuid)', 'my_unread_consult_messages()', 'list_admin_ratings()', 'hide_consult_rating(text, boolean, text)', 'list_admin_followups()', 'handle_followup(uuid, text)', 'my_care_patients()', 'vet_followup_call(text, text)', 'export_care_outcomes()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.list_vet_ratings() from public;
grant execute on function public.list_vet_ratings() to anon, authenticated;
