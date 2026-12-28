-- The consultation fee follows the number of birds in the booking: up to 500, up to 1,000, up to 2,000,
-- and more. The four amounts are set in the admin panel and decided here, never by the app.
--   * list_payment_methods(p_booking) also tells the exact amount of that booking, and refuses a booking
--     that can no longer be paid before anyone sees a number to send money to
-- The other functions are those of 202701050001 with this one change. Safe to re-run.

alter table public.payment_settings add column if not exists fee_1000_bdt integer not null default 750 check (fee_1000_bdt between 10 and 20000);
alter table public.payment_settings add column if not exists fee_2000_bdt integer not null default 1000 check (fee_2000_bdt between 10 and 20000);
alter table public.payment_settings add column if not exists fee_more_bdt integer not null default 1500 check (fee_more_bdt between 10 and 20000);

-- consultation_fee_bdt is the fee of the smallest flocks; it also counts while the number is unknown.
create or replace function public.consultation_fee(p_birds integer)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
  select case when coalesce(p_birds, 0) <= 500 then s.consultation_fee_bdt when p_birds <= 1000 then s.fee_1000_bdt
              when p_birds <= 2000 then s.fee_2000_bdt else s.fee_more_bdt end
  from public.payment_settings s;
$$;
revoke all on function public.consultation_fee(integer) from public, anon, authenticated;

drop function if exists public.list_payment_methods();
create or replace function public.list_payment_methods(p_booking text default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select case when p_booking is not null and b.id is null then jsonb_build_object('error', 'Booking not found.', 'code', 'not_found') else jsonb_build_object('currency', 'BDT', 'autoVerify', false, 'accountName', s.account_name, 'consultationFeeBdt', s.consultation_fee_bdt,
    'consultationFees', jsonb_build_array(jsonb_build_object('upTo', 500, 'fee', s.consultation_fee_bdt), jsonb_build_object('upTo', 1000, 'fee', s.fee_1000_bdt),
      jsonb_build_object('upTo', 2000, 'fee', s.fee_2000_bdt), jsonb_build_object('upTo', null, 'fee', s.fee_more_bdt)),
    'amountBdt', public.consultation_fee(b.flock_size),
    'methods', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'label', m.label, 'kind', m.kind, 'account', m.account, 'action', m.action) order by m.n)
      from (values (1, 'bkash', 'bKash', 'mfs', s.bkash, 'Send Money'), (2, 'nagad', 'Nagad', 'mfs', s.nagad, 'Send Money'),
                   (3, 'rocket', 'Rocket', 'mfs', s.rocket, 'Send Money'), (4, 'bank', 'Bank transfer', 'bank', s.bank, 'Transfer'))
        as m(n, id, label, kind, account, action) where m.account <> ''), '[]'::jsonb)) end
  from public.payment_settings s
  left join public.consult_bookings b on b.booking_ref = p_booking and b.user_id = auth.uid() and b.status in ('held', 'expired');
$$;
revoke all on function public.list_payment_methods(text) from public, anon;
grant execute on function public.list_payment_methods(text) to authenticated;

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
    v_fee := public.consultation_fee(b.flock_size);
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

create or replace function public.save_payment_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare o public.payment_settings; n public.payment_settings;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  select * into o from public.payment_settings for update;
  begin
    update public.payment_settings set bkash = btrim(coalesce(p ->> 'bkash', '')), nagad = btrim(coalesce(p ->> 'nagad', '')), rocket = btrim(coalesce(p ->> 'rocket', '')),
      bank = btrim(coalesce(p ->> 'bank', '')), account_name = btrim(coalesce(p ->> 'account_name', '')), consultation_fee_bdt = (p ->> 'consultation_fee_bdt')::integer, fee_1000_bdt = (p ->> 'fee_1000_bdt')::integer,
      fee_2000_bdt = (p ->> 'fee_2000_bdt')::integer, fee_more_bdt = (p ->> 'fee_more_bdt')::integer, updated_at = now() where id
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
