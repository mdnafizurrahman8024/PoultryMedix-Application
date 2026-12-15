-- Personal MFS (bKash / Nagad / Rocket) and bank-transfer payments, verified automatically from the
-- payment SMS forwarded by the receiving phone. See docs/MFS_PAYMENTS.md.
--
-- * telemedicine_payments: every app payment (purpose = telemedicine | course | workshop, the last
--   being a Farm Blueprint workshop seat). Payers can read and
--   insert only their own rows and only as 'pending'; status changes are server-only (service role).
-- * verified_mfs_inbox: one row per incoming payment SMS (provider, TrxID, amount, sender, SMS hash;
--   never the SMS text). No client access at all.
-- * claim_mfs_payment(payment_id): service-role-only, claims the inbox row and verifies the payment
--   in one transaction; a verified course payment enrols the payer (workshop_enrollments, 'paid').

-- 1. Payments -------------------------------------------------------------------------------------
create table if not exists public.telemedicine_payments (
  id uuid primary key default gen_random_uuid(),
  purpose text not null default 'telemedicine' check (purpose in ('telemedicine', 'course', 'workshop')),
  booking_id text not null check (char_length(trim(booking_id)) between 1 and 80),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_bdt integer not null check (amount_bdt > 0),
  payment_method text not null check (payment_method in ('bkash', 'nagad', 'rocket', 'bank')),
  sender_number text check (char_length(sender_number) <= 40),
  transaction_id text unique not null check (transaction_id ~ '^[A-Z0-9]{6,30}$'),
  status text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  failure_reason text check (char_length(failure_reason) <= 60),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists telemedicine_payments_user_id_idx on public.telemedicine_payments (user_id, created_at desc);
create index if not exists telemedicine_payments_status_idx on public.telemedicine_payments (status);

-- 2. Inbox of verified payment SMS (service role only) ----------------------------------------------
create table if not exists public.verified_mfs_inbox (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('bkash', 'nagad', 'rocket', 'bank')),
  transaction_id text unique not null check (transaction_id ~ '^[A-Z0-9]{6,30}$'),
  amount_bdt integer check (amount_bdt > 0),
  sender_number text check (char_length(sender_number) <= 40),
  raw_sms_hash text not null check (raw_sms_hash ~ '^[0-9a-f]{64}$'),
  claimed_by_payment_id uuid unique references public.telemedicine_payments(id) on delete set null,
  received_at timestamptz not null default now()
);

-- 3. Row level security ----------------------------------------------------------------------------
alter table public.telemedicine_payments enable row level security;
alter table public.verified_mfs_inbox enable row level security;

drop policy if exists "Payers read own payments" on public.telemedicine_payments;
create policy "Payers read own payments"
  on public.telemedicine_payments for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Payers create own pending payments" on public.telemedicine_payments;
create policy "Payers create own pending payments"
  on public.telemedicine_payments for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and verified_at is null and failure_reason is null);

-- No update / delete policies: only the server (service role) changes a payment's status.
revoke all on public.telemedicine_payments from anon;
revoke update, delete, truncate on public.telemedicine_payments from authenticated;
grant select, insert on public.telemedicine_payments to authenticated;
grant select, insert, update, delete on public.telemedicine_payments to service_role;

-- verified_mfs_inbox: RLS on and deliberately no policies; only the service role (which bypasses RLS).
revoke all on public.verified_mfs_inbox from public, anon, authenticated;
grant select, insert, update, delete on public.verified_mfs_inbox to service_role;

-- 4. Paid workshops and paid enrolments ------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.poultry_workshops'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%access_mode%'
  loop
    execute format('alter table public.poultry_workshops drop constraint if exists %I', c.conname);
  end loop;
  for c in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.workshop_enrollments'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%enrollment_type%'
  loop
    execute format('alter table public.workshop_enrollments drop constraint if exists %I', c.conname);
  end loop;
end;
$$;

alter table public.poultry_workshops drop constraint if exists poultry_workshops_access_mode_check;
alter table public.poultry_workshops add constraint poultry_workshops_access_mode_check
  check (access_mode in ('free', 'points', 'sponsored', 'paid'));

alter table public.workshop_enrollments drop constraint if exists workshop_enrollments_enrollment_type_check;
alter table public.workshop_enrollments add constraint workshop_enrollments_enrollment_type_check
  check (enrollment_type in ('free', 'points_redeemed', 'doctor_sponsored', 'paid'));

-- The existing "Users manage own workshop enrollments" policy is FOR ALL. A client may only hold a
-- 'paid' enrolment when it has a verified course payment for that workshop.
drop policy if exists "Paid enrolments need a verified payment" on public.workshop_enrollments;
create policy "Paid enrolments need a verified payment"
  on public.workshop_enrollments as restrictive for insert to authenticated
  with check (
    enrollment_type <> 'paid'
    or exists (
      select 1 from public.telemedicine_payments p
       where p.user_id = auth.uid()
         and p.purpose = 'course'
         and p.status = 'verified'
         and p.booking_id = workshop_enrollments.workshop_id::text
    )
  );

drop policy if exists "Paid enrolments need a verified payment (update)" on public.workshop_enrollments;
create policy "Paid enrolments need a verified payment (update)"
  on public.workshop_enrollments as restrictive for update to authenticated
  using (true)
  with check (
    enrollment_type <> 'paid'
    or exists (
      select 1 from public.telemedicine_payments p
       where p.user_id = auth.uid()
         and p.purpose = 'course'
         and p.status = 'verified'
         and p.booking_id = workshop_enrollments.workshop_id::text
    )
  );

-- 5. Sender-number comparison helper (last 10 digits of a Bangladeshi mobile; Rocket check digit dropped)
create or replace function public.mfs_sender_key(p_number text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  d text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g');
begin
  if d like '880%' then
    d := substr(d, 3);
  end if;
  if char_length(d) = 12 and d like '01%' then
    d := substr(d, 1, 11);
  end if;
  if char_length(d) < 10 then
    return null;
  end if;
  return right(d, 10);
end;
$$;

revoke all on function public.mfs_sender_key(text) from public, anon, authenticated;
grant execute on function public.mfs_sender_key(text) to service_role;

-- 6. Atomic claim ---------------------------------------------------------------------------------
create or replace function public.claim_mfs_payment(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  pay public.telemedicine_payments%rowtype;
  inbox public.verified_mfs_inbox%rowtype;
  ws public.poultry_workshops%rowtype;
  pay_sender text;
  sms_sender text;
begin
  -- Lock the payment: concurrent claims (verify + webhook) for one payment run one after the other.
  select * into pay from public.telemedicine_payments where id = p_payment_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found', 'code', 'not_found', 'payment_id', p_payment_id);
  end if;
  if pay.status = 'verified' then
    return jsonb_build_object('status', 'verified', 'code', 'verified', 'payment_id', pay.id);
  end if;
  if pay.status = 'failed' then
    return jsonb_build_object('status', 'failed', 'code', coalesce(pay.failure_reason, 'failed'), 'payment_id', pay.id);
  end if;

  select * into inbox
    from public.verified_mfs_inbox
   where transaction_id = pay.transaction_id
     and claimed_by_payment_id is null
   for update;
  if not found then
    return jsonb_build_object('status', 'pending', 'code', 'pending_sms', 'payment_id', pay.id);
  end if;

  if inbox.amount_bdt is distinct from pay.amount_bdt then
    update public.telemedicine_payments set status = 'failed', failure_reason = 'amount_mismatch' where id = pay.id;
    return jsonb_build_object('status', 'failed', 'code', 'amount_mismatch', 'payment_id', pay.id);
  end if;

  if pay.payment_method <> 'bank' then
    pay_sender := public.mfs_sender_key(pay.sender_number);
    sms_sender := public.mfs_sender_key(inbox.sender_number);
    if pay_sender is not null and sms_sender is not null and pay_sender <> sms_sender then
      update public.telemedicine_payments set status = 'failed', failure_reason = 'sender_mismatch' where id = pay.id;
      return jsonb_build_object('status', 'failed', 'code', 'sender_mismatch', 'payment_id', pay.id);
    end if;
  end if;

  -- A course payment must be for a paid workshop at its listed fee (also covers rows a client
  -- inserted directly with an amount of its own choosing).
  if pay.purpose = 'course' then
    if pay.booking_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      update public.telemedicine_payments set status = 'failed', failure_reason = 'amount_mismatch' where id = pay.id;
      return jsonb_build_object('status', 'failed', 'code', 'amount_mismatch', 'payment_id', pay.id);
    end if;
    select * into ws from public.poultry_workshops where id = pay.booking_id::uuid;
    if not found or ws.access_mode <> 'paid' or ws.fee_bdt <= 0 or ws.fee_bdt <> pay.amount_bdt then
      update public.telemedicine_payments set status = 'failed', failure_reason = 'amount_mismatch' where id = pay.id;
      return jsonb_build_object('status', 'failed', 'code', 'amount_mismatch', 'payment_id', pay.id);
    end if;
  end if;

  -- A Farm Blueprint seat must be paid at its listed fee (same list as server/services/paymentAdapter.js).
  if pay.purpose = 'workshop' and coalesce((
       select fee from (values ('ws-shed-brooding', 400), ('ws-biosecurity-hatchery', 350), ('ws-fcr-amr', 450)) as seats(seat, fee)
        where seats.seat = split_part(pay.booking_id, ':', 1)), -1) <> pay.amount_bdt then
    update public.telemedicine_payments set status = 'failed', failure_reason = 'amount_mismatch' where id = pay.id;
    return jsonb_build_object('status', 'failed', 'code', 'amount_mismatch', 'payment_id', pay.id);
  end if;

  update public.verified_mfs_inbox
     set claimed_by_payment_id = pay.id
   where id = inbox.id
     and claimed_by_payment_id is null;
  if not found then
    return jsonb_build_object('status', 'pending', 'code', 'pending_sms', 'payment_id', pay.id);
  end if;

  update public.telemedicine_payments
     set status = 'verified', verified_at = now(), failure_reason = null
   where id = pay.id;

  if pay.purpose = 'course' then
    insert into public.workshop_enrollments (workshop_id, user_id, enrollment_type)
    values (pay.booking_id::uuid, pay.user_id, 'paid')
    on conflict (workshop_id, user_id) do nothing;
  end if;

  return jsonb_build_object('status', 'verified', 'code', 'verified', 'payment_id', pay.id);
end;
$$;

revoke all on function public.claim_mfs_payment(uuid) from public, anon, authenticated;
grant execute on function public.claim_mfs_payment(uuid) to service_role;
