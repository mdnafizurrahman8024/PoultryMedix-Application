-- Trainings, workshops, seminars and courses with registration, shared by the web and Android apps.
--   * a verified registered vet or the PoultryMedix team posts; everyone reads
--   * a signed-in person registers in the app and gets a code; the number of seats has no limit
--   * the join link goes only to people who registered; names and phone numbers only to the organiser
--   * no fee is collected here: fee_bdt is information, the organiser collects it
-- The tables are closed: every read and write goes through the functions below. Safe to re-run.

create table if not exists public.training_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('training', 'workshop', 'seminar', 'course')),
  audience text[] not null check (cardinality(audience) between 1 and 4 and audience <@ array['farmer', 'vet_student', 'intern_vet', 'reg_vet']),
  title_bn text not null check (char_length(btrim(title_bn)) between 3 and 160),
  title_en text not null default '' check (char_length(title_en) <= 160),
  details_bn text not null default '' check (char_length(details_bn) <= 4000),
  details_en text not null default '' check (char_length(details_en) <= 4000),
  organizer text not null check (char_length(btrim(organizer)) between 2 and 120),
  contact_phone text not null default '' check (contact_phone = '' or contact_phone ~ '^01[3-9][0-9]{8}$'),
  mode text not null check (mode in ('online', 'offline')),
  venue text not null default '' check (char_length(venue) <= 200),
  district text not null default '' check (char_length(district) <= 80),
  upazila text not null default '' check (char_length(upazila) <= 80),
  join_url text not null default '' check (join_url = '' or (join_url ~ '^https://[^[:space:]]+$' and char_length(join_url) <= 500)),
  registration_url text not null default '' check (registration_url = '' or (registration_url ~ '^https://[^[:space:]]+$' and char_length(registration_url) <= 500)),
  fee_bdt integer not null default 0 check (fee_bdt between 0 and 100000),
  starts_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes between 15 and 129600),
  register_by timestamptz,
  status text not null default 'published' check (status in ('published', 'cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (mode = 'online' or char_length(btrim(venue)) >= 3),
  check (register_by is null or register_by <= starts_at)
);
create index if not exists training_events_start_idx on public.training_events (starts_at desc);

create table if not exists public.training_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.training_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text not null check (phone ~ '^01[3-9][0-9]{8}$'),
  district text not null default '' check (char_length(district) <= 80),
  upazila text not null default '' check (char_length(upazila) <= 80),
  status text not null check (status in ('confirmed', 'cancelled')),
  code text not null unique,
  registered_at timestamptz not null default clock_timestamp(),
  unique (event_id, user_id)
);
create index if not exists training_registrations_queue_idx on public.training_registrations (event_id, status, registered_at);
create index if not exists training_registrations_user_idx on public.training_registrations (user_id);

alter table public.training_events enable row level security;
alter table public.training_registrations enable row level security;
revoke all on public.training_events, public.training_registrations from public, anon, authenticated;

create or replace function public.can_post_training()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select auth.uid() is not null and (public.is_account_reviewer() or public.is_verified_reg_vet(auth.uid())); $$;

create or replace function public.can_manage_training(p_owner uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select auth.uid() is not null and (public.is_account_reviewer() or (p_owner = auth.uid() and public.is_verified_reg_vet(auth.uid()))); $$;

-- Coming events, and those that ended in the last 60 days, with the reader's own registration.
create or replace function public.list_training_events()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with e as (
    select t.*, public.can_manage_training(t.created_by) as can_manage from public.training_events t
    where t.starts_at + make_interval(mins => t.duration_minutes) > now() - interval '60 days'
  )
  select (to_jsonb(e) - 'created_by' - 'join_url' - 'updated_at')
    || jsonb_build_object(
         'join_url', case when e.can_manage or m.status = 'confirmed' then e.join_url else '' end,
         'registered', (select count(*) from public.training_registrations c where c.event_id = e.id and c.status = 'confirmed'),
         'my_status', coalesce(m.status, ''),
         'my_code', case when m.status = 'confirmed' then m.code else '' end)
  from e left join public.training_registrations m on m.event_id = e.id and m.user_id = auth.uid()
  where e.status = 'published' or e.can_manage or m.status = 'confirmed'
  order by e.starts_at
  limit 300;
$$;

create or replace function public.save_training_event(p_id uuid, p_event jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  old public.training_events;
  n public.training_events;
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'sign_in'); end if;
  if not public.can_post_training() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if p_id is not null then
    select * into old from public.training_events where id = p_id for update;
    if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
    if not public.can_manage_training(old.created_by) then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  elsif not public.is_account_reviewer()
    and (select count(*) from public.training_events where created_by = me and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;

  begin
    n := jsonb_populate_record(null::public.training_events, p_event);
    if n.starts_at is null or (n.starts_at <= now() and (p_id is null or n.starts_at is distinct from old.starts_at)) then
      return jsonb_build_object('ok', false, 'code', 'past');
    end if;
    if p_id is null then
      insert into public.training_events (kind, audience, title_bn, title_en, details_bn, details_en, organizer, contact_phone, mode, venue,
        district, upazila, join_url, registration_url, fee_bdt, starts_at, duration_minutes, register_by, created_by)
      values (n.kind, n.audience, btrim(n.title_bn), coalesce(btrim(n.title_en), ''), coalesce(btrim(n.details_bn), ''), coalesce(btrim(n.details_en), ''),
        btrim(n.organizer), coalesce(n.contact_phone, ''), n.mode, coalesce(btrim(n.venue), ''), coalesce(n.district, ''), coalesce(n.upazila, ''),
        coalesce(n.join_url, ''), coalesce(n.registration_url, ''), coalesce(n.fee_bdt, 0), n.starts_at, n.duration_minutes, n.register_by, me)
      returning id into p_id;
    else
      update public.training_events set kind = n.kind, audience = n.audience, title_bn = btrim(n.title_bn), title_en = coalesce(btrim(n.title_en), ''),
        details_bn = coalesce(btrim(n.details_bn), ''), details_en = coalesce(btrim(n.details_en), ''), organizer = btrim(n.organizer),
        contact_phone = coalesce(n.contact_phone, ''), mode = n.mode, venue = coalesce(btrim(n.venue), ''), district = coalesce(n.district, ''),
        upazila = coalesce(n.upazila, ''), join_url = coalesce(n.join_url, ''), registration_url = coalesce(n.registration_url, ''),
        fee_bdt = coalesce(n.fee_bdt, 0), starts_at = n.starts_at, duration_minutes = n.duration_minutes, register_by = n.register_by,
        updated_at = now()
      where id = p_id;
    end if;
  exception when check_violation or not_null_violation or data_exception then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

create or replace function public.set_training_status(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_status is null or p_status not in ('published', 'cancelled') then return jsonb_build_object('ok', false, 'code', 'invalid'); end if;
  update public.training_events set status = p_status, updated_at = now() where id = p_id and public.can_manage_training(created_by);
  return case when found then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'code', 'not_allowed') end;
end;
$$;

create or replace function public.register_training(p_event uuid, p_name text, p_phone text, p_district text default '', p_upazila text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  e public.training_events;
  mine public.training_registrations;
  my_role text;
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'sign_in'); end if;
  if coalesce(char_length(btrim(p_name)), 0) not between 2 and 120 then return jsonb_build_object('ok', false, 'code', 'name'); end if;
  if coalesce(p_phone, '') !~ '^01[3-9][0-9]{8}$' then return jsonb_build_object('ok', false, 'code', 'phone'); end if;
  select * into e from public.training_events where id = p_event for share;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if e.status <> 'published' then return jsonb_build_object('ok', false, 'code', 'cancelled'); end if;
  if now() >= e.starts_at or (e.register_by is not null and now() > e.register_by) then return jsonb_build_object('ok', false, 'code', 'closed'); end if;
  select r.role into my_role from (
    select p.role::text as role, 0 as n from public.profiles p where p.id = me
    union all select a.role::text, 1 from public.account_roles a where a.user_id = me and a.status = 'approved'
  ) r where r.role = any (e.audience) order by r.n limit 1;
  if my_role is null then return jsonb_build_object('ok', false, 'code', 'audience'); end if;

  select * into mine from public.training_registrations where event_id = p_event and user_id = me;
  if mine.status = 'confirmed' then return jsonb_build_object('ok', true, 'status', mine.status, 'code', mine.code); end if;
  insert into public.training_registrations (event_id, user_id, role, name, phone, district, upazila, status, code)
  values (p_event, me, my_role, btrim(p_name), p_phone, left(coalesce(p_district, ''), 80), left(coalesce(p_upazila, ''), 80), 'confirmed',
    'TRN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
  on conflict (event_id, user_id) do update set role = excluded.role, name = excluded.name, phone = excluded.phone, district = excluded.district,
    upazila = excluded.upazila, status = excluded.status, registered_at = clock_timestamp()
  returning * into mine;
  return jsonb_build_object('ok', true, 'status', mine.status, 'code', mine.code);
end;
$$;

create or replace function public.cancel_training_registration(p_event uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.training_registrations set status = 'cancelled' where event_id = p_event and user_id = auth.uid() and status <> 'cancelled';
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

-- Names and phone numbers, for the organiser of the event only.
create or replace function public.training_attendees(p_event uuid)
returns table (name text, phone text, role text, district text, upazila text, status text, code text, registered_at timestamptz)
language sql stable security definer set search_path = public, pg_temp
as $$
  select r.name, r.phone, r.role, r.district, r.upazila, r.status, r.code, r.registered_at
  from public.training_registrations r join public.training_events e on e.id = r.event_id
  where e.id = p_event and public.can_manage_training(e.created_by) and r.status <> 'cancelled'
  order by r.registered_at;
$$;

revoke all on function public.can_post_training(), public.can_manage_training(uuid), public.list_training_events(),
  public.save_training_event(uuid, jsonb), public.set_training_status(uuid, text), public.register_training(uuid, text, text, text, text),
  public.cancel_training_registration(uuid), public.training_attendees(uuid) from public, anon, authenticated;
grant execute on function public.list_training_events() to anon, authenticated;
grant execute on function public.can_post_training(), public.save_training_event(uuid, jsonb), public.set_training_status(uuid, text),
  public.register_training(uuid, text, text, text, text), public.cancel_training_registration(uuid), public.training_attendees(uuid) to authenticated;
