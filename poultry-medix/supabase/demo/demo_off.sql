-- Takes the demo of demo_on.sql away: the demo vet, its times, bookings, calls, payments and prescriptions,
-- the demo bank line, and the vet role of pranimedix@gmail.com. Nothing else is touched. Safe to re-run.
do $$
declare
  owner_id uuid := (select id from auth.users where lower(email) = 'pranimedix@gmail.com');
  refs text[] := array(select booking_ref from public.consult_bookings where vet_directory_id = 'demo_vet');
  p jsonb := (select value from public.demo_backup where item = 'profile');
  r jsonb := (select value from public.demo_backup where item = 'role');
begin
  delete from public.telemedicine_payments where purpose = 'telemedicine' and booking_id = any (refs);
  delete from public.prescriptions where booking_id = any (refs);
  delete from public.vet_directory where id = 'demo_vet'; -- its times, bookings and calls go with it
  delete from public.admin_log where item in ('telemedicine_payments', 'consult_bookings') and exists (select 1 from unnest(refs) x where title like '%' || x || '%');
  update public.payment_settings set bank = '' where id and bank = 'ডেমো: টাকা পাঠাবেন না (DEMO, do not send money)';

  if p is not null then
    update public.profiles set role = (p ->> 'role')::public.user_role, is_verified = (p ->> 'is_verified')::boolean, onboarding_completed = (p ->> 'onboarding_completed')::boolean,
      bvc_reg_no = coalesce(p ->> 'bvc_reg_no', ''), clinic_details = coalesce(p ->> 'clinic_details', ''), academic_degrees = coalesce(p ->> 'academic_degrees', ''),
      designation = coalesce(p ->> 'designation', ''), full_name = coalesce(p ->> 'full_name', '')
    where id = owner_id;
    -- After the profile: leaving a role is remembered in account_roles by itself.
    delete from public.account_roles where user_id = owner_id and role = 'reg_vet';
    if r is not null then insert into public.account_roles select * from jsonb_populate_record(null::public.account_roles, r); end if;
  end if;
end;
$$;
drop table if exists public.demo_backup;
