-- News for a phone whose app Android has closed: a ringing call, a message, a decided payment, and the
-- times of the reminders. The database gives a one-time token to the Edge Function "push"
-- (supabase/functions/push), which reads the news with it and hands it to Firebase Cloud Messaging.
-- Firebase only carries it: nothing is kept there, and it never sees what a message says, the form or the
-- room of a call. A phone without the app's Firebase settings has no row here, and then nothing is sent.
-- Safe to re-run. Needs 202701070001.

create table if not exists public.push_devices (
  token text primary key check (char_length(token) between 20 and 4096),
  user_id uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id, updated_at desc);
alter table public.push_devices enable row level security;
revoke all on table public.push_devices from public, anon, authenticated;

create table if not exists public.push_jobs (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  urgent boolean not null,
  ttl_seconds integer not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists push_jobs_created_idx on public.push_jobs (created_at);
alter table public.push_jobs enable row level security;
revoke all on table public.push_jobs from public, anon, authenticated;

-- One row: the public key the database shows the push function.
create table if not exists public.push_settings (
  only_row boolean primary key default true check (only_row),
  app_key text not null
);
alter table public.push_settings enable row level security;
revoke all on table public.push_settings from public, anon, authenticated;

-- This phone belongs to the signed-in person now (five phones each at most).
create or replace function public.save_push_device(p_token text)
returns boolean language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or char_length(coalesce(p_token, '')) not between 20 and 4096 then return false; end if;
  insert into public.push_devices (token, user_id) values (p_token, auth.uid())
  on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
  delete from public.push_devices where user_id = auth.uid()
    and token not in (select d.token from public.push_devices d where d.user_id = auth.uid() order by d.updated_at desc limit 5);
  return true;
end;
$$;
revoke all on function public.save_push_device(text) from public, anon;
grant execute on function public.save_push_device(text) to authenticated;

-- Signing out: the next person on this phone must not see my calls.
create or replace function public.drop_push_device(p_token text)
returns void language sql security definer set search_path = public, pg_temp
as $$ delete from public.push_devices where token = p_token and user_id = auth.uid(); $$;
revoke all on function public.drop_push_device(text) from public, anon;
grant execute on function public.drop_push_device(text) to authenticated;

create or replace function public.send_push(p_user uuid, p_data jsonb, p_urgent boolean, p_ttl integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_token uuid; v_headers jsonb;
begin
  if p_user is null or not exists (select 1 from public.push_devices where user_id = p_user) then return; end if;
  delete from public.push_jobs where created_at < now() - interval '1 day';
  insert into public.push_jobs (user_id, data, urgent, ttl_seconds) values (p_user, jsonb_strip_nulls(p_data), p_urgent, p_ttl) returning token into v_token;
  -- The function checks a key first (Verify JWT stays on). It is the app's public key; it is kept in the
  -- database, not in this file: insert into public.push_settings (app_key) values ('...').
  select jsonb_strip_nulls(jsonb_build_object('content-type', 'application/json', 'apikey', k, 'authorization', 'Bearer ' || k))
    into v_headers from (select (select app_key from public.push_settings) k) x;
  perform net.http_post(
    url := 'https://gilwajqvcbtzfzrcweug.supabase.co/functions/v1/push',
    body := jsonb_build_object('token', v_token),
    headers := v_headers,
    timeout_milliseconds := 15000);
exception when others then
  raise warning 'push not sent: %', sqlerrm; -- a call or a booking never fails because of it
end;
$$;
revoke all on function public.send_push(uuid, jsonb, boolean, integer) from public, anon, authenticated;

-- For the Edge Function only: works once, for five minutes.
create or replace function public.read_push_job(p_token uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare j public.push_jobs;
begin
  update public.push_jobs set read_at = now() where token = p_token and read_at is null and created_at > now() - interval '5 minutes' returning * into j;
  if j.token is null then return null; end if;
  return jsonb_build_object('data', j.data, 'urgent', j.urgent, 'ttl', j.ttl_seconds,
    'tokens', coalesce((select jsonb_agg(d.token) from public.push_devices d where d.user_id = j.user_id), '[]'::jsonb));
end;
$$;
revoke all on function public.read_push_job(uuid) from public, anon, authenticated;
grant execute on function public.read_push_job(uuid) to service_role;

-- Phones that no longer have the app.
create or replace function public.forget_push_tokens(p_tokens text[])
returns void language sql security definer set search_path = ''
as $$ delete from public.push_devices where token = any(p_tokens); $$;
revoke all on function public.forget_push_tokens(text[]) from public, anon, authenticated;
grant execute on function public.forget_push_tokens(text[]) to service_role;

-- ---------------------------------------------------------------- what is sent

-- Only the vet can start a call (202612260001); the phone of the person who booked rings.
create or replace function public.push_call_signal()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare was_ringing boolean := tg_op = 'UPDATE' and old.call_state = 'ringing'; d public.vet_directory;
begin
  if new.call_state = 'ringing' and (not was_ringing or new.ring_expires_at is distinct from old.ring_expires_at) then
    select v.* into d from public.consult_bookings b join public.vet_directory v on v.id = b.vet_directory_id where b.booking_ref = new.booking_ref;
    perform public.send_push(new.user_id, jsonb_build_object('type', 'call', 'ref', new.booking_ref, 'call_type', new.call_type,
      'name', d.full_name, 'name_bn', d.full_name_bn, 'until', to_char(new.ring_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), true, 60);
  elsif was_ringing and new.call_state <> 'ringing' then
    perform public.send_push(new.user_id, jsonb_build_object('type', 'call_end', 'ref', new.booking_ref), true, 60);
  end if;
  return null;
exception when others then
  raise warning 'call push for % not sent: %', new.booking_ref, sqlerrm;
  return null;
end;
$$;
revoke all on function public.push_call_signal() from public, anon, authenticated;
drop trigger if exists trg_call_signal_push on public.consult_call_signals;
create trigger trg_call_signal_push after insert or update on public.consult_call_signals for each row execute function public.push_call_signal();

-- That there is a message and from whom, not what it says.
create or replace function public.push_consult_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare b public.consult_bookings; d public.vet_directory;
begin
  select * into b from public.consult_bookings where booking_ref = new.booking_ref;
  select * into d from public.vet_directory where id = b.vet_directory_id;
  perform public.send_push(case when new.from_vet then b.user_id else d.profile_id end, jsonb_build_object('type', 'message', 'ref', new.booking_ref, 'kind', new.kind,
    'name', case when new.from_vet then d.full_name else b.caller_name end, 'name_bn', case when new.from_vet then d.full_name_bn else b.caller_name end,
    'starts_at', case when new.kind = 'moved' then new.body end), true, 86400);
  return null;
exception when others then
  raise warning 'message push for % not sent: %', new.booking_ref, sqlerrm;
  return null;
end;
$$;
revoke all on function public.push_consult_message() from public, anon, authenticated;
drop trigger if exists trg_consult_message_push on public.consult_messages;
create trigger trg_consult_message_push after insert on public.consult_messages for each row execute function public.push_consult_message();

-- Confirmed: both are told. Moved or cancelled: the 15- and 5-minute alarms of both phones follow, also
-- when nobody has opened the app since.
create or replace function public.push_booking_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare d public.vet_directory; v_type text; v_at text := '';
begin
  if new.status = 'confirmed' and old.status <> 'confirmed' then v_type := 'booked';
  elsif new.status = 'confirmed' and new.slot_starts_at <> old.slot_starts_at then v_type := 'times';
  elsif new.status = 'cancelled' and old.status = 'confirmed' then v_type := 'times';
  else return null; end if;
  if new.status = 'confirmed' then v_at := to_char(new.slot_starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'); end if;
  select * into d from public.vet_directory where id = new.vet_directory_id;
  perform public.send_push(new.user_id, jsonb_build_object('type', v_type, 'ref', new.booking_ref, 'role', 'user', 'name', d.full_name, 'name_bn', d.full_name_bn, 'starts_at', v_at), v_type = 'booked', 86400);
  if d.profile_id is distinct from new.user_id then
    perform public.send_push(d.profile_id, jsonb_build_object('type', v_type, 'ref', new.booking_ref, 'role', 'vet', 'name', new.caller_name, 'name_bn', new.caller_name, 'starts_at', v_at), v_type = 'booked', 86400);
  end if;
  return null;
exception when others then
  raise warning 'booking push for % not sent: %', new.booking_ref, sqlerrm;
  return null;
end;
$$;
revoke all on function public.push_booking_change() from public, anon, authenticated;
drop trigger if exists trg_consult_booking_push on public.consult_bookings;
create trigger trg_consult_booking_push after update of status, slot_starts_at on public.consult_bookings for each row execute function public.push_booking_change();

create or replace function public.push_payment_refused()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.send_push(new.user_id, jsonb_build_object('type', 'payment_no', 'ref', new.booking_id), true, 86400);
  return null;
exception when others then
  raise warning 'payment push not sent: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.push_payment_refused() from public, anon, authenticated;
drop trigger if exists trg_payment_refused_push on public.telemedicine_payments;
create trigger trg_payment_refused_push after update of status on public.telemedicine_payments for each row
  when (old.status = 'pending' and new.status = 'failed' and new.purpose = 'telemedicine') execute function public.push_payment_refused();
