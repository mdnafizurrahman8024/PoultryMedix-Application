-- Payments approved by hand, without a paid gateway.
--   * the payer sends the money to PraniMedix's own bKash / Nagad / Rocket number or bank account and
--     enters the sender number and the TrxID; the owner compares them with the real SMS or statement
--     and approves or refuses in the admin panel. Approving confirms the booking at once.
--   * the receiving numbers and the consultation fee live here and are changed in the admin panel
--   * every new payment, and every change of the receiving numbers, is emailed to the owner
-- The apps talk to these functions directly, so the AI server (which sleeps) is not needed. A forwarded
-- payment SMS (docs/MFS_PAYMENTS.md) still verifies by itself when it is set up. Safe to re-run.

-- ---------------------------------------------------------------- settings

create table if not exists public.payment_settings (
  id boolean primary key default true check (id),
  bkash text not null default '' check (bkash = '' or bkash ~ '^01[3-9][0-9]{8}$'),
  nagad text not null default '' check (nagad = '' or nagad ~ '^01[3-9][0-9]{8}$'),
  rocket text not null default '' check (rocket = '' or rocket ~ '^01[3-9][0-9]{8,9}$'),
  bank text not null default '' check (char_length(bank) <= 240 and bank !~ '[<>`[:cntrl:]]'),
  account_name text not null default 'PraniMedix' check (char_length(account_name) <= 120 and account_name !~ '[<>`[:cntrl:]]'),
  consultation_fee_bdt integer not null default 500 check (consultation_fee_bdt between 10 and 20000),
  updated_at timestamptz not null default now()
);
insert into public.payment_settings default values on conflict do nothing;
alter table public.payment_settings enable row level security;
revoke all on table public.payment_settings from public, anon, authenticated;

alter table public.telemedicine_payments add column if not exists note text not null default '' check (char_length(note) <= 300);
alter table public.telemedicine_payments add column if not exists decided_by uuid references auth.users(id) on delete set null;
alter table public.telemedicine_payments add column if not exists decided_at timestamptz;

-- A payment is created only by submit_payment (or the server), never with an amount of the payer's choice.
drop policy if exists "Payers create own pending payments" on public.telemedicine_payments;
revoke insert on public.telemedicine_payments from authenticated;

-- ---------------------------------------------------------------- email to the owner

create table if not exists public.payment_alerts (
  token uuid primary key default gen_random_uuid(),
  payment_id uuid references public.telemedicine_payments(id) on delete cascade, -- null: the receiving numbers changed
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists payment_alerts_day_idx on public.payment_alerts (created_at);
alter table public.payment_alerts enable row level security;
revoke all on table public.payment_alerts from public, anon, authenticated;

create or replace function public.send_payment_alert(p_payment uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_token uuid;
begin
  -- The token is the only key to the details, works once, and never reaches the payer.
  if p_payment is not null and (select count(*) from public.payment_alerts where created_at > now() - interval '1 day') >= 80 then return; end if;
  insert into public.payment_alerts (payment_id) values (p_payment) returning token into v_token;
  perform net.http_post(
    url := 'https://www.zunsynthesisacademy.me/api/review-alert',
    body := jsonb_build_object('site', 'pranimedix-payment', 'token', v_token),
    headers := '{"content-type": "application/json"}'::jsonb,
    timeout_milliseconds := 25000);
exception when others then
  raise warning 'payment alert not sent: %', sqlerrm; -- a payment is never lost because of an email
end;
$$;
revoke all on function public.send_payment_alert(uuid) from public, anon, authenticated;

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
    select jsonb_build_object('kind', 'payment', 'id', p.id, 'purpose', p.purpose, 'amount', p.amount_bdt, 'method', p.payment_method,
      'sender', p.sender_number, 'trx', p.transaction_id, 'booking', p.booking_id, 'caller', b.caller_name, 'doctor', d.full_name,
      'slot', to_char(b.slot_starts_at at time zone 'Asia/Dhaka', 'DD Mon YYYY, HH12:MI AM'), 'course', w.title)
    from public.telemedicine_payments p
    left join public.consult_bookings b on p.purpose = 'telemedicine' and b.booking_ref = p.booking_id and b.user_id = p.user_id
    left join public.vet_directory d on d.id = b.vet_directory_id
    left join public.poultry_workshops w on p.purpose = 'course' and w.id::text = p.booking_id
    where p.id = a.payment_id);
end;
$$;
revoke all on function public.read_payment_alert(uuid) from public;
grant execute on function public.read_payment_alert(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- the payer

-- Same shape as GET /api/payments/methods, plus the consultation fee. Signed-in people only.
create or replace function public.list_payment_methods()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('currency', 'BDT', 'autoVerify', false, 'accountName', s.account_name, 'consultationFeeBdt', s.consultation_fee_bdt,
    'methods', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'label', m.label, 'kind', m.kind, 'account', m.account, 'action', m.action) order by m.n)
      from (values (1, 'bkash', 'bKash', 'mfs', s.bkash, 'Send Money'), (2, 'nagad', 'Nagad', 'mfs', s.nagad, 'Send Money'),
                   (3, 'rocket', 'Rocket', 'mfs', s.rocket, 'Send Money'), (4, 'bank', 'Bank transfer', 'bank', s.bank, 'Transfer'))
        as m(n, id, label, kind, account, action) where m.account <> ''), '[]'::jsonb))
  from public.payment_settings s;
$$;

create or replace function public.payment_json(p public.telemedicine_payments)
returns jsonb language sql stable set search_path = public, pg_temp
as $$
  select jsonb_build_object('payment', jsonb_build_object('id', p.id, 'purpose', p.purpose, 'bookingId', p.booking_id, 'amountBdt', p.amount_bdt,
      'method', p.payment_method, 'senderNumber', p.sender_number, 'transactionId', p.transaction_id, 'status', p.status,
      'verifiedAt', p.verified_at, 'createdAt', p.created_at, 'failureReason', p.failure_reason, 'note', p.note),
    'matched', p.status = 'verified',
    'code', case p.status when 'verified' then 'verified' when 'failed' then coalesce(p.failure_reason, 'failed') else 'pending_sms' end);
$$;
revoke all on function public.payment_json(public.telemedicine_payments) from public, anon, authenticated;

-- p: {purpose, bookingId, method, senderNumber, transactionId, amountBdt}. Answers like
-- POST /api/payments/verify-mfs, or {error, code}. The fee is decided here, never by the app.
create or replace function public.submit_payment(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_purpose text := coalesce(p ->> 'purpose', 'telemedicine');
  v_booking text := btrim(coalesce(p ->> 'bookingId', ''));
  v_method text := lower(coalesce(p ->> 'method', ''));
  v_sender text := btrim(coalesce(p ->> 'senderNumber', ''));
  v_trx text := upper(btrim(coalesce(p ->> 'transactionId', '')));
  s public.payment_settings;
  b public.consult_bookings;
  pay public.telemedicine_payments;
  v_fee integer;
begin
  if me is null then return jsonb_build_object('error', 'Sign in to pay.', 'code', 'auth_required'); end if;
  select * into s from public.payment_settings;
  if (case v_method when 'bkash' then s.bkash when 'nagad' then s.nagad when 'rocket' then s.rocket when 'bank' then s.bank else '' end) = ''
     or v_trx !~ '^[A-Z0-9]{6,30}$'
     or v_sender !~ (case v_method when 'bank' then '^[^<>`[:cntrl:]]{3,40}$' when 'rocket' then '^01[3-9][0-9]{8,9}$' else '^01[3-9][0-9]{8}$' end) then
    return jsonb_build_object('error', 'Check the payment details.', 'code', 'invalid_input');
  end if;

  if v_purpose = 'telemedicine' then
    select * into b from public.consult_bookings where booking_ref = v_booking and user_id = me;
    if not found or b.status not in ('held', 'expired') then return jsonb_build_object('error', 'Booking not found.', 'code', 'not_found'); end if;
    v_fee := s.consultation_fee_bdt;
  elsif v_purpose = 'course' then
    select fee_bdt into v_fee from public.poultry_workshops where id::text = v_booking and access_mode = 'paid' and fee_bdt > 0;
    if v_fee is null then return jsonb_build_object('error', 'Course not found.', 'code', 'not_found'); end if;
  else
    return jsonb_build_object('error', 'Unknown payment.', 'code', 'not_found');
  end if;
  if (p ->> 'amountBdt') is distinct from v_fee::text then
    return jsonb_build_object('error', 'The fee has changed.', 'code', 'amount_invalid', 'expectedAmountBdt', v_fee);
  end if;

  select * into pay from public.telemedicine_payments where transaction_id = v_trx;
  if found then
    if pay.user_id = me and pay.purpose = v_purpose and pay.booking_id = v_booking then return public.payment_json(pay); end if;
    return jsonb_build_object('error', 'This TrxID has been used.', 'code', 'trx_already_used');
  end if;
  if (select count(*) from public.telemedicine_payments where user_id = me and status = 'pending') >= 5
     or (select count(*) from public.telemedicine_payments where user_id = me and created_at > now() - interval '1 day') >= 12 then
    return jsonb_build_object('error', 'Too many payments are waiting.', 'code', 'burst_limited');
  end if;
  begin
    insert into public.telemedicine_payments (purpose, booking_id, user_id, amount_bdt, payment_method, sender_number, transaction_id)
    values (v_purpose, v_booking, me, v_fee, v_method, v_sender, v_trx) returning * into pay;
  exception when unique_violation then
    return jsonb_build_object('error', 'This TrxID has been used.', 'code', 'trx_already_used');
  end;
  perform public.claim_mfs_payment(pay.id); -- its SMS may already be here, when the forwarder is set up
  select * into pay from public.telemedicine_payments where id = pay.id;
  if pay.status = 'pending' then perform public.send_payment_alert(pay.id); end if;
  return public.payment_json(pay);
end;
$$;

create or replace function public.my_payment(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select public.payment_json(p) from public.telemedicine_payments p where p.id = p_id and p.user_id = auth.uid()),
                  jsonb_build_object('error', 'Payment not found.', 'code', 'not_found'));
$$;

-- A payment waiting for the owner keeps its slot until the slot begins (it was 2 hours, for the SMS).
create or replace function public.payments_drive_consult_booking()
returns trigger language plpgsql security definer set search_path = public, pg_temp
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
      update public.consult_bookings set held_until = greatest(b.held_until, b.slot_starts_at) where id = b.id;
    elsif new.status = 'failed' and b.status = 'held' then
      update public.consult_bookings set held_until = now() where id = b.id;
    end if;
  exception when others then
    raise warning 'consult booking % not updated from payment %: %', b.booking_ref, new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- ---------------------------------------------------------------- the owner

create or replace function public.log_admin(p_item text, p_id text, p_title text, p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = public, pg_temp
as $$
  insert into public.admin_log (who, action, item, item_id, title, before, after) values (auth.uid(), 'update', p_item, p_id, left(p_title, 200), p_before, p_after);
$$;
revoke all on function public.log_admin(text, text, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.list_admin_payments()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', p.id, 'created_at', p.created_at, 'purpose', p.purpose, 'amount', p.amount_bdt, 'method', p.payment_method,
    'sender', p.sender_number, 'trx', p.transaction_id, 'status', p.status, 'reason', p.failure_reason, 'note', p.note, 'decided_at', p.decided_at,
    'email', u.email, 'booking_ref', p.booking_id, 'caller', b.caller_name, 'doctor', d.full_name, 'doctor_bn', d.full_name_bn,
    'slot', b.slot_starts_at, 'booking_status', case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
    'district', b.district, 'upazila', b.upazila, 'concern', b.concern, 'course', w.title)
  from public.telemedicine_payments p
  left join auth.users u on u.id = p.user_id
  left join public.consult_bookings b on p.purpose = 'telemedicine' and b.booking_ref = p.booking_id and b.user_id = p.user_id
  left join public.vet_directory d on d.id = b.vet_directory_id
  left join public.poultry_workshops w on p.purpose = 'course' and w.id::text = p.booking_id
  where public.is_account_reviewer()
  order by (p.status = 'pending') desc, case when p.status = 'pending' then b.slot_starts_at end nulls last, p.created_at desc
  limit 300;
$$;

-- p_approve true: verified, and the booking is confirmed or the course opened. false: refused; the payer
-- reads p_note and the slot is free again. A refused payment can still be approved later.
create or replace function public.decide_payment(p_id uuid, p_approve boolean, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  pay public.telemedicine_payments;
  b public.consult_bookings;
  v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into pay from public.telemedicine_payments where id = p_id for update;
  if not found or p_approve is null then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if pay.status = 'verified' then return jsonb_build_object('ok', false, 'code', 'already_approved'); end if;
  if not p_approve then
    if pay.status <> 'pending' then return jsonb_build_object('ok', false, 'code', 'already_refused'); end if;
    if v_note = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
    update public.telemedicine_payments set status = 'failed', failure_reason = 'rejected', note = v_note, decided_by = auth.uid(), decided_at = now() where id = p_id;
  else
    if pay.purpose = 'telemedicine' then
      select * into b from public.consult_bookings where booking_ref = pay.booking_id and user_id = pay.user_id for update;
      if not found or b.status in ('cancelled', 'completed') then return jsonb_build_object('ok', false, 'code', 'booking_gone'); end if;
      if b.slot_starts_at + make_interval(mins => b.slot_duration_mins) <= now() then return jsonb_build_object('ok', false, 'code', 'slot_past'); end if;
      if b.status <> 'confirmed' then
        update public.consult_bookings set status = 'expired' where slot_id = b.slot_id and id <> b.id and status = 'held' and held_until <= now();
        if b.slot_id is null or exists (select 1 from public.consult_bookings x where x.slot_id = b.slot_id and x.id <> b.id and x.status in ('held', 'confirmed', 'completed')) then
          return jsonb_build_object('ok', false, 'code', 'slot_taken');
        end if;
      end if;
    end if;
    update public.telemedicine_payments set status = 'verified', verified_at = now(), failure_reason = null, note = v_note, decided_by = auth.uid(), decided_at = now() where id = p_id;
    if pay.purpose = 'course' then
      insert into public.workshop_enrollments (workshop_id, user_id, enrollment_type) values (pay.booking_id::uuid, pay.user_id, 'paid') on conflict (workshop_id, user_id) do nothing;
    end if;
  end if;
  perform public.log_admin('telemedicine_payments', p_id::text, '৳' || pay.amount_bdt || ' · ' || pay.payment_method || ' · ' || pay.transaction_id || ' · ' || pay.booking_id,
    jsonb_build_object('status', pay.status), jsonb_build_object('status', case when p_approve then 'verified' else 'failed' end, 'note', v_note));
  return jsonb_build_object('ok', true);
end;
$$;

-- Bookings of the last 30 days and all coming ones.
create or replace function public.list_admin_bookings()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('ref', b.booking_ref, 'slot', b.slot_starts_at, 'minutes', b.slot_duration_mins, 'created_at', b.created_at,
    'status', case when b.status = 'held' and b.held_until <= now() then 'expired' else b.status end,
    'doctor', d.full_name, 'doctor_bn', d.full_name_bn, 'caller', b.caller_name, 'species', b.species, 'birds', b.flock_size,
    'district', b.district, 'upazila', b.upazila, 'concern', b.concern, 'email', u.email,
    'payment', (select p.status from public.telemedicine_payments p where p.booking_id = b.booking_ref and p.user_id = b.user_id order by (p.status = 'verified') desc, p.created_at desc limit 1))
  from public.consult_bookings b
  join public.vet_directory d on d.id = b.vet_directory_id
  left join auth.users u on u.id = b.user_id
  where public.is_account_reviewer() and b.slot_starts_at > now() - interval '30 days'
  order by b.slot_starts_at desc, b.booking_ref
  limit 400;
$$;

create or replace function public.cancel_booking_by_admin(p_ref text, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.consult_bookings;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if btrim(coalesce(p_note, '')) = '' then return jsonb_build_object('ok', false, 'code', 'note'); end if;
  select * into b from public.consult_bookings where booking_ref = p_ref for update;
  if not found or b.status not in ('held', 'confirmed') then return jsonb_build_object('ok', false, 'code', 'booking_gone'); end if;
  update public.consult_bookings set status = 'cancelled', held_until = null where id = b.id;
  perform public.log_admin('consult_bookings', b.booking_ref, b.booking_ref || ' · ' || b.caller_name, jsonb_build_object('status', b.status), jsonb_build_object('status', 'cancelled', 'note', left(btrim(p_note), 300)));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_payment_settings()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$ select to_jsonb(s) - 'id' from public.payment_settings s where public.is_account_reviewer(); $$;

create or replace function public.save_payment_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare o public.payment_settings; n public.payment_settings;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into o from public.payment_settings for update;
  begin
    update public.payment_settings set bkash = btrim(coalesce(p ->> 'bkash', '')), nagad = btrim(coalesce(p ->> 'nagad', '')), rocket = btrim(coalesce(p ->> 'rocket', '')),
      bank = btrim(coalesce(p ->> 'bank', '')), account_name = btrim(coalesce(p ->> 'account_name', '')), consultation_fee_bdt = (p ->> 'consultation_fee_bdt')::integer, updated_at = now() where id
    returning * into n;
  exception when check_violation or not_null_violation or data_exception then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end;
  if to_jsonb(o) - 'updated_at' is distinct from to_jsonb(n) - 'updated_at' then
    perform public.log_admin('payment_settings', '1', '', to_jsonb(o) - 'updated_at' - 'id', to_jsonb(n) - 'updated_at' - 'id');
    perform public.send_payment_alert(null); -- a changed receiving number must never go unnoticed
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.list_payment_methods(), public.submit_payment(jsonb), public.my_payment(uuid), public.list_admin_payments(), public.decide_payment(uuid, boolean, text),
  public.list_admin_bookings(), public.cancel_booking_by_admin(text, text), public.admin_payment_settings(), public.save_payment_settings(jsonb) from public, anon;
grant execute on function public.list_payment_methods(), public.submit_payment(jsonb), public.my_payment(uuid), public.list_admin_payments(), public.decide_payment(uuid, boolean, text),
  public.list_admin_bookings(), public.cancel_booking_by_admin(text, text), public.admin_payment_settings(), public.save_payment_settings(jsonb) to authenticated;
