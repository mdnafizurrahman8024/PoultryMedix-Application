-- DEMO ONLY (AI Battle, 9-10 January 2027). Adds one vet that is clearly named as a demo, run by the owner's
-- account pranimedix@gmail.com, with free times until 12 January. Run demo_off.sql afterwards: it takes
-- everything away again, with every booking and payment made for this vet, and puts the account back.
-- Nothing here is a real doctor and no money may be sent. Safe to re-run.

create table if not exists public.demo_backup (item text primary key, value jsonb not null, at timestamptz not null default now());
alter table public.demo_backup enable row level security;
revoke all on table public.demo_backup from public, anon, authenticated;

do $$
declare
  owner_id uuid := (select id from auth.users where lower(email) = 'pranimedix@gmail.com');
  d date;
begin
  if owner_id is null then raise exception 'The owner account pranimedix@gmail.com was not found'; end if;
  -- The account as it was before the first run.
  if not exists (select 1 from public.demo_backup) then
    insert into public.demo_backup (item, value)
      select 'profile', jsonb_build_object('role', role, 'is_verified', is_verified, 'onboarding_completed', onboarding_completed, 'bvc_reg_no', bvc_reg_no,
        'clinic_details', clinic_details, 'academic_degrees', academic_degrees, 'designation', designation, 'full_name', full_name)
      from public.profiles where id = owner_id;
    insert into public.demo_backup (item, value)
      select 'role', to_jsonb(a) from public.account_roles a where user_id = owner_id and role = 'reg_vet';
  end if;

  update public.profiles set role = 'reg_vet', is_verified = true, onboarding_completed = true, bvc_reg_no = 'BVC-DEMO-2027',
    full_name = coalesce(nullif(btrim(full_name), ''), 'PraniMedix Demo'), clinic_details = 'PraniMedix demo (not a real clinic)', academic_degrees = 'Demo', designation = 'Demo'
  where id = owner_id;
  insert into public.account_roles (user_id, role, status, details, review_note, decided_at)
    values (owner_id, 'reg_vet', 'approved', jsonb_build_object('bvc_reg_no', 'BVC-DEMO-2027', 'clinic_details', 'PraniMedix demo (not a real clinic)', 'academic_degrees', 'Demo', 'designation', 'Demo'), 'Demo for the AI Battle', now())
    on conflict (user_id, role) do update set status = 'approved', details = excluded.details, review_note = excluded.review_note, decided_at = now();

  insert into public.vet_directory (id, full_name, full_name_bn, bvc_reg_no, qualification, qualification_bn, field_experience, field_experience_bn, image_key, sort_order, gender, profile_id, is_active)
    values ('demo_vet', 'Dr. Demo (DEMO, not a real vet)', 'ডা. ডেমো (ডেমো, আসল ভেট নন)', 'BVC-DEMO-2027', 'For showing the app only', 'শুধু অ্যাপ দেখানোর জন্য', 'Do not send money', 'টাকা পাঠাবেন না', 'demo_vet', 1, 'male', owner_id, true)
    on conflict (id) do update set profile_id = owner_id, is_active = true, is_available = true;

  -- 9 AM to 10 PM: every 30 minutes, and every 15 minutes on the two show days.
  for d in select generate_series((now() at time zone 'Asia/Dhaka')::date, date '2027-01-12', interval '1 day')::date loop
    insert into public.vet_slots (vet_directory_id, starts_at, duration_mins)
      select 'demo_vet', t at time zone 'Asia/Dhaka', 15
      from generate_series(d + time '09:00', d + time '21:45', case when d in (date '2027-01-09', date '2027-01-10') then interval '15 minutes' else interval '30 minutes' end) t
      where t at time zone 'Asia/Dhaka' > now()
        and not exists (select 1 from public.vet_slots x where x.vet_directory_id = 'demo_vet' and x.starts_at = t at time zone 'Asia/Dhaka');
  end loop;

  -- A payment method without a number: the steps can be shown and no money can go anywhere.
  update public.payment_settings set bank = 'ডেমো: টাকা পাঠাবেন না (DEMO, do not send money)'
   where id and bkash = '' and nagad = '' and rocket = '' and bank = '';
end;
$$;
