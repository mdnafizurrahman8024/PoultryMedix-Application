-- After a booking:
--   * messages between the person who booked and the booked vet, and nobody else
--   * the person can move the booking to another free time of the same vet
--   * the person can cancel; money that was paid is then due back within 7 working days, and the owner
--     has a list of it and an email about each one
-- The call itself is unchanged: only the vet can start it (202612260001). Safe to re-run.

-- ---------------------------------------------------------------- messages

create table if not exists public.consult_messages (
  id bigint generated always as identity primary key,
  booking_ref text not null references public.consult_bookings(booking_ref) on delete cascade,
  from_vet boolean not null,
  -- text: written by a person · moved: body is the new time · cancelled: body is the reason, if any
  kind text not null default 'text' check (kind in ('text', 'moved', 'cancelled')),
  body text not null check (char_length(body) <= 1000 and (kind <> 'text' or char_length(btrim(body)) >= 1)),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists consult_messages_booking_idx on public.consult_messages (booking_ref, id);
alter table public.consult_messages enable row level security;
revoke all on table public.consult_messages from public, anon, authenticated;
grant select on table public.consult_messages to authenticated;
-- Only the two parties, as in consult_call_signals; realtime follows the same rule.
drop policy if exists "Parties read their messages" on public.consult_messages;
create policy "Parties read their messages" on public.consult_messages for select to authenticated
  using (exists (select 1 from public.consult_call_signals s where s.booking_ref = consult_messages.booking_ref and (s.user_id = (select auth.uid()) or s.vet_profile_id = (select auth.uid()))));
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'consult_messages') then
    execute 'alter publication supabase_realtime add table public.consult_messages';
  end if;
end $$;

-- 'vet', 'user' or null for the signed-in person.
create or replace function public.consult_party(b public.consult_bookings)
returns text language sql stable security definer set search_path = public, pg_temp
as $$ select case when auth.uid() is null then null when b.user_id = auth.uid() then 'user' when b.vet_directory_id = public.my_vet_directory_id() then 'vet' end; $$;
revoke all on function public.consult_party(public.consult_bookings) from public, anon, authenticated;

-- Open from the moment the payment is sent until three days after the consultation.
create or replace function public.consult_chat_open(b public.consult_bookings)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select b.slot_starts_at > now() - interval '3 days' and (b.status in ('confirmed', 'completed')
    or (b.status = 'held' and exists (select 1 from public.telemedicine_payments p where p.purpose = 'telemedicine' and p.booking_id = b.booking_ref and p.user_id = b.user_id and p.status = 'pending')));
$$;
revoke all on function public.consult_chat_open(public.consult_bookings) from public, anon, authenticated;

create or replace function public.send_consult_message(p_ref text, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; me text; m public.consult_messages; v_body text := btrim(regexp_replace(coalesce(p_body, ''), '[\x01-\x09\x0B-\x1F]', ' ', 'g'));
begin
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref));
  me := public.consult_party(b);
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if not public.consult_chat_open(b) then return jsonb_build_object('ok', false, 'code', 'closed'); end if;
  if char_length(v_body) not between 1 and 1000 then return jsonb_build_object('ok', false, 'code', 'length'); end if;
  if (select count(*) from public.consult_messages where booking_ref = b.booking_ref and from_vet = (me = 'vet') and created_at > now() - interval '10 minutes') >= 30 then
    return jsonb_build_object('ok', false, 'code', 'too_many');
  end if;
  insert into public.consult_messages (booking_ref, from_vet, body) values (b.booking_ref, me = 'vet', v_body) returning * into m;
  return jsonb_build_object('ok', true, 'message', to_jsonb(m) - 'booking_ref');
end;
$$;

-- The conversation; reading it marks what the other side wrote as read.
create or replace function public.read_consult_messages(p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; me text;
begin
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref));
  me := public.consult_party(b);
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  update public.consult_messages set read_at = now() where booking_ref = b.booking_ref and read_at is null and from_vet <> (me = 'vet');
  return jsonb_build_object('ok', true, 'role', me, 'open', public.consult_chat_open(b),
    'messages', coalesce((select jsonb_agg(to_jsonb(x) - 'booking_ref' order by x.id) from (select * from public.consult_messages where booking_ref = b.booking_ref order by id desc limit 200) x), '[]'::jsonb));
end;
$$;

-- What waits unread, one row per booking (notifications of both apps).
create or replace function public.my_unread_consult_messages()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with mine as (
    select b.*, coalesce(b.vet_directory_id = public.my_vet_directory_id(), false) as as_vet from public.consult_bookings b
    where auth.uid() is not null and (b.user_id = auth.uid() or b.vet_directory_id = public.my_vet_directory_id()) and b.slot_starts_at > now() - interval '10 days'
  )
  select jsonb_build_object('ref', m.booking_ref, 'role', case when m.as_vet then 'vet' else 'user' end, 'count', x.n, 'kind', x.kind, 'body', x.body, 'at', x.at,
    'name', case when m.as_vet then m.caller_name else d.full_name end, 'name_bn', case when m.as_vet then m.caller_name else d.full_name_bn end)
  from mine m join public.vet_directory d on d.id = m.vet_directory_id
  cross join lateral (select count(*) as n, (array_agg(c.kind order by c.id desc))[1] as kind, (array_agg(c.body order by c.id desc))[1] as body, max(c.created_at) as at
    from public.consult_messages c where c.booking_ref = m.booking_ref and c.read_at is null and c.from_vet <> m.as_vet) x
  where x.n > 0 order by x.at desc limit 50;
$$;

-- ---------------------------------------------------------------- another time

alter table public.consult_bookings add column if not exists moved_count smallint not null default 0;

create or replace function public.move_my_booking(p_ref text, p_slot uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; s public.vet_slots;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  -- The slot first, in the same order as book_vet_slot, so that two people never wait for each other.
  select * into s from public.vet_slots where id = p_slot for update;
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref)) and user_id = auth.uid() for update;
  if b.id is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if not public.consult_chat_open(b) or b.status = 'completed' then return jsonb_build_object('ok', false, 'code', 'not_movable'); end if;
  -- Also a little after the start, when the vet has written that they will be late.
  if b.call_answered_at is not null or b.rx_sent_at is not null or now() > b.slot_starts_at + make_interval(mins => b.slot_duration_mins) + interval '45 minutes' then
    return jsonb_build_object('ok', false, 'code', 'not_movable');
  end if;
  if b.moved_count >= 3 then return jsonb_build_object('ok', false, 'code', 'moved_often'); end if;
  if s.id is null or s.vet_directory_id <> b.vet_directory_id or s.id = b.slot_id then return jsonb_build_object('ok', false, 'code', 'slot_not_found'); end if;
  if s.starts_at <= now() then return jsonb_build_object('ok', false, 'code', 'slot_past'); end if;
  update public.consult_bookings set status = 'expired' where slot_id = s.id and status = 'held' and held_until <= now();
  if exists (select 1 from public.consult_bookings x where x.slot_id = s.id and x.status in ('held', 'confirmed', 'completed')) then return jsonb_build_object('ok', false, 'code', 'slot_taken'); end if;
  if not s.is_available or not (select d.is_available and d.is_active from public.vet_directory d where d.id = s.vet_directory_id) then return jsonb_build_object('ok', false, 'code', 'slot_unavailable'); end if;
  update public.consult_bookings set slot_id = s.id, slot_starts_at = s.starts_at, slot_duration_mins = s.duration_mins, moved_count = moved_count + 1,
    held_until = case when status = 'held' then s.starts_at end, call_state = 'none', call_type = null, call_room = null, ring_expires_at = null, call_ended_at = null
  where id = b.id;
  delete from public.consult_reminder_receipts where booking_ref = b.booking_ref; -- 15 and 5 minutes before the new time
  insert into public.consult_messages (booking_ref, from_vet, kind, body) values (b.booking_ref, false, 'moved', to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  return jsonb_build_object('ok', true, 'starts_at', s.starts_at);
end;
$$;

-- ---------------------------------------------------------------- cancel, and the money back

alter table public.telemedicine_payments add column if not exists refund text not null default '' check (refund in ('', 'due', 'sent'));
alter table public.telemedicine_payments add column if not exists refund_due_on date;
alter table public.telemedicine_payments add column if not exists refund_to text not null default '' check (char_length(refund_to) <= 120 and refund_to !~ '[<>`[:cntrl:]]');
alter table public.telemedicine_payments add column if not exists refund_reason text not null default '' check (char_length(refund_reason) <= 300);
alter table public.telemedicine_payments add column if not exists refund_trx text not null default '' check (char_length(refund_trx) <= 40);
alter table public.telemedicine_payments add column if not exists refund_sent_at timestamptz;

-- Friday and Saturday are not working days in Bangladesh.
create or replace function public.working_days_from_today(p_days integer)
returns date language sql stable set search_path = public, pg_temp
as $$
  select d::date from (select d, row_number() over (order by d) as n from generate_series(public.dhaka_today() + 1, public.dhaka_today() + 60, interval '1 day') d where extract(isodow from d) not in (5, 6)) x where n = greatest(p_days, 1);
$$;
revoke all on function public.working_days_from_today(integer) from public, anon, authenticated;

create or replace function public.owe_refund(p_payment uuid, p_reason text, p_to text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.telemedicine_payments set refund = 'due', refund_due_on = public.working_days_from_today(7), refund_reason = left(btrim(coalesce(p_reason, '')), 300),
    refund_to = left(coalesce(nullif(btrim(regexp_replace(coalesce(p_to, ''), '[<>`[:cntrl:]]', ' ', 'g')), ''), sender_number, ''), 120)
  where id = p_payment and refund = '';
  if found then perform public.send_payment_alert(p_payment); end if;
end;
$$;
revoke all on function public.owe_refund(uuid, text, text) from public, anon, authenticated;

-- Before the consultation, or afterwards when the vet never called. Answers whether money comes back.
create or replace function public.cancel_booking_with_refund(p_ref text, p_reason text default '', p_refund_to text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; pay public.telemedicine_payments; missed boolean;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into b from public.consult_bookings where booking_ref = upper(btrim(p_ref)) and user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  missed := now() > b.slot_starts_at + make_interval(mins => b.slot_duration_mins) + interval '45 minutes' and b.call_answered_at is null and b.rx_sent_at is null and b.slot_starts_at > now() - interval '7 days';
  if b.status not in ('held', 'confirmed') then return jsonb_build_object('ok', false, 'code', 'not_cancellable'); end if;
  if b.slot_starts_at <= now() and not missed then return jsonb_build_object('ok', false, 'code', 'slot_started'); end if;
  update public.consult_bookings set status = 'cancelled', held_until = null where id = b.id;
  insert into public.consult_messages (booking_ref, from_vet, kind, body) values (b.booking_ref, false, 'cancelled', left(btrim(coalesce(p_reason, '')), 300));
  select * into pay from public.telemedicine_payments where purpose = 'telemedicine' and booking_id = b.booking_ref and user_id = b.user_id and status in ('verified', 'pending') order by (status = 'verified') desc limit 1;
  if found and pay.status = 'verified' then
    perform public.owe_refund(pay.id, coalesce(nullif(btrim(p_reason), ''), case when missed then 'The vet did not call' else 'Cancelled by the person who booked' end), p_refund_to);
  elsif found then
    -- Not checked yet: the owner first looks whether the money came at all.
    update public.telemedicine_payments set refund_to = left(coalesce(nullif(btrim(regexp_replace(coalesce(p_refund_to, ''), '[<>`[:cntrl:]]', ' ', 'g')), ''), sender_number, ''), 120) where id = pay.id;
    perform public.send_payment_alert(pay.id);
  end if;
  return jsonb_build_object('ok', true, 'refund', case when pay.id is null then '' when pay.status = 'verified' then 'due' else 'checking' end, 'due_on', (select refund_due_on from public.telemedicine_payments where id = pay.id));
end;
$$;

-- The earlier function (older app versions) now owes the money back as well.
create or replace function public.cancel_my_booking(p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r jsonb := public.cancel_booking_with_refund(p_ref);
begin
  if (r ->> 'ok')::boolean then return jsonb_build_object('status', 'cancelled', 'code', 'cancelled', 'booking_ref', upper(btrim(p_ref))); end if;
  return jsonb_build_object('status', 'error', 'code', r ->> 'code');
end;
$$;

-- The person's own refunds are part of my_payment.
create or replace function public.payment_json(p public.telemedicine_payments)
returns jsonb language sql stable set search_path = public, pg_temp
as $$
  select jsonb_build_object('payment', jsonb_build_object('id', p.id, 'purpose', p.purpose, 'bookingId', p.booking_id, 'amountBdt', p.amount_bdt,
      'method', p.payment_method, 'senderNumber', p.sender_number, 'transactionId', p.transaction_id, 'status', p.status,
      'verifiedAt', p.verified_at, 'createdAt', p.created_at, 'failureReason', p.failure_reason, 'note', p.note,
      'refund', p.refund, 'refundDueOn', p.refund_due_on, 'refundTrx', p.refund_trx, 'refundTo', p.refund_to),
    'matched', p.status = 'verified',
    'code', case p.status when 'verified' then 'verified' when 'failed' then coalesce(p.failure_reason, 'failed') else 'pending_sms' end);
$$;

-- What the person sees under "my consultations": the refund of each booking that was cancelled.
create or replace function public.my_refunds()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('ref', p.booking_id, 'amount', p.amount_bdt, 'refund', case when p.status = 'pending' then 'checking' else p.refund end, 'due_on', p.refund_due_on, 'to', p.refund_to, 'trx', p.refund_trx, 'sent_at', p.refund_sent_at)
  from public.telemedicine_payments p
  where auth.uid() is not null and p.user_id = auth.uid() and p.purpose = 'telemedicine'
    and (p.refund <> '' or (p.status = 'pending' and exists (select 1 from public.consult_bookings b where b.booking_ref = p.booking_id and b.user_id = p.user_id and b.status = 'cancelled')))
  order by p.created_at desc limit 20;
$$;

-- ---------------------------------------------------------------- the owner

-- The money did arrive but the booking cannot take place (cancelled, time taken or past), or it is to be
-- given back for another reason: it goes on the refund list, and a booking still open is cancelled.
create or replace function public.refund_payment(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare pay public.telemedicine_payments;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if btrim(coalesce(p_reason, '')) = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
  select * into pay from public.telemedicine_payments where id = p_id for update;
  if not found or pay.refund <> '' then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  -- First the booking, so that a payment marked as received does not confirm it.
  update public.consult_bookings set status = 'cancelled', held_until = null where pay.purpose = 'telemedicine' and booking_ref = pay.booking_id and user_id = pay.user_id and status in ('held', 'confirmed', 'expired');
  if pay.status <> 'verified' then
    update public.telemedicine_payments set status = 'verified', verified_at = now(), failure_reason = null, decided_by = auth.uid(), decided_at = now() where id = p_id;
  end if;
  perform public.owe_refund(p_id, p_reason, pay.refund_to);
  perform public.log_admin('telemedicine_payments', p_id::text, '৳' || pay.amount_bdt || ' · ' || pay.transaction_id || ' · ' || pay.booking_id, jsonb_build_object('refund', ''), jsonb_build_object('refund', 'due', 'note', left(btrim(p_reason), 300)));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.mark_refund_sent(p_id uuid, p_trx text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare pay public.telemedicine_payments; v_trx text := upper(btrim(coalesce(p_trx, '')));
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if v_trx !~ '^[A-Z0-9-]{4,40}$' then return jsonb_build_object('ok', false, 'code', 'trx'); end if;
  update public.telemedicine_payments set refund = 'sent', refund_trx = v_trx, refund_sent_at = now() where id = p_id and refund = 'due' returning * into pay;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  perform public.log_admin('telemedicine_payments', p_id::text, '৳' || pay.amount_bdt || ' · ' || pay.transaction_id || ' · ' || pay.booking_id, jsonb_build_object('refund', 'due'), jsonb_build_object('refund', 'sent', 'note', v_trx));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.cancel_booking_by_admin(p_ref text, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings; v_pay uuid;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if btrim(coalesce(p_note, '')) = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
  select * into b from public.consult_bookings where booking_ref = p_ref for update;
  if not found or b.status not in ('held', 'confirmed') then return jsonb_build_object('ok', false, 'code', 'booking_gone'); end if;
  update public.consult_bookings set status = 'cancelled', held_until = null where id = b.id;
  insert into public.consult_messages (booking_ref, from_vet, kind, body) values (b.booking_ref, true, 'cancelled', left(btrim(p_note), 300));
  select id into v_pay from public.telemedicine_payments where purpose = 'telemedicine' and booking_id = b.booking_ref and user_id = b.user_id and status = 'verified' limit 1;
  if v_pay is not null then perform public.owe_refund(v_pay, p_note, ''); end if;
  perform public.log_admin('consult_bookings', b.booking_ref, b.booking_ref || ' · ' || b.caller_name, jsonb_build_object('status', b.status), jsonb_build_object('status', 'cancelled', 'note', left(btrim(p_note), 300)));
  return jsonb_build_object('ok', true);
end;
$$;

-- The same as before with the refund of each payment.
create or replace function public.list_admin_payments()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', p.id, 'created_at', p.created_at, 'purpose', p.purpose, 'amount', p.amount_bdt, 'method', p.payment_method,
    'sender', p.sender_number, 'trx', p.transaction_id, 'status', p.status, 'reason', p.failure_reason, 'note', p.note, 'decided_at', p.decided_at,
    'email', u.email, 'booking_ref', p.booking_id, 'caller', b.caller_name, 'doctor', d.full_name, 'doctor_bn', d.full_name_bn,
    'slot', b.slot_starts_at, 'booking_status', case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
    'refund', p.refund, 'refund_due_on', p.refund_due_on, 'refund_to', p.refund_to, 'refund_reason', p.refund_reason, 'refund_trx', p.refund_trx, 'refund_sent_at', p.refund_sent_at, 'birds', b.flock_size,
    'district', b.district, 'upazila', b.upazila, 'concern', b.concern, 'course', w.title)
  from public.telemedicine_payments p
  left join auth.users u on u.id = p.user_id
  left join public.consult_bookings b on p.purpose = 'telemedicine' and b.booking_ref = p.booking_id and b.user_id = p.user_id
  left join public.vet_directory d on d.id = b.vet_directory_id
  left join public.poultry_workshops w on p.purpose = 'course' and w.id::text = p.booking_id
  where public.is_account_reviewer()
  order by (p.status = 'pending') desc, (p.refund = 'due') desc, case when p.refund = 'due' then p.refund_due_on end nulls last, case when p.status = 'pending' then b.slot_starts_at end nulls last, p.created_at desc
  limit 300;
$$;

create or replace function public.read_payment_alert(p_token uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare a public.payment_alerts;
begin
  update public.payment_alerts set read_at = now()
   where token = p_token and read_at is null and created_at > now() - interval '1 day' returning * into a;
  if a.token is null then return null; end if;
  if a.payment_id is null then return jsonb_build_object('kind', 'settings'); end if;
  return (
    select jsonb_build_object('kind', case when p.refund = 'due' then 'refund' when b.status = 'cancelled' then 'cancelled' else 'payment' end, 'refund_to', p.refund_to, 'refund_due_on', to_char(p.refund_due_on, 'DD Mon YYYY'), 'reason', p.refund_reason, 'id', p.id, 'purpose', p.purpose, 'amount', p.amount_bdt, 'method', p.payment_method,
      'sender', p.sender_number, 'trx', p.transaction_id, 'booking', p.booking_id, 'caller', b.caller_name, 'doctor', d.full_name,
      'slot', to_char(b.slot_starts_at at time zone 'Asia/Dhaka', 'DD Mon YYYY, HH12:MI AM'), 'course', w.title)
    from public.telemedicine_payments p
    left join public.consult_bookings b on p.purpose = 'telemedicine' and b.booking_ref = p.booking_id and b.user_id = p.user_id
    left join public.vet_directory d on d.id = b.vet_directory_id
    left join public.poultry_workshops w on p.purpose = 'course' and w.id::text = p.booking_id
    where p.id = a.payment_id);
end;
$$;

revoke all on function public.send_consult_message(text, text), public.read_consult_messages(text), public.my_unread_consult_messages(), public.move_my_booking(text, uuid), public.cancel_booking_with_refund(text, text, text),
  public.my_refunds(), public.refund_payment(uuid, text), public.mark_refund_sent(uuid, text) from public, anon;
grant execute on function public.send_consult_message(text, text), public.read_consult_messages(text), public.my_unread_consult_messages(), public.move_my_booking(text, uuid), public.cancel_booking_with_refund(text, text, text),
  public.my_refunds(), public.refund_payment(uuid, text), public.mark_refund_sent(uuid, text) to authenticated;
