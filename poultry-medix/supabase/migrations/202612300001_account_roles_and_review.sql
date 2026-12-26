-- One account, several roles, and an administrator's queue for identity checks.
--
-- * profiles.role stays the role a person is using now, so every existing policy keeps working.
--   account_roles remembers every role the account holds, with the state of its identity check and
--   the role's own fields (a BVC number must survive a day spent in farmer mode).
-- * request_account_role: farmer is active at once; student, intern and registered vet wait for an
--   administrator and need a photo of the ID card / certificate.
-- * switch_account_role: only between approved roles. The role's fields come from the approved copy,
--   never from what the client wrote in the meantime.
-- * list_account_reviews / decide_account_role: administrators only, never for their own account.
-- * The table is closed to clients; everything goes through the functions below.
--
-- It also closes a hole in the profile guard: onboarding_completed could be set back to false and the
-- profile "onboarded" again under another role while is_verified stayed true, so a verified student
-- could turn into a verified Registered Vet. Safe to re-run.

-- ---------------------------------------------------------------- table

create table if not exists public.account_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.user_role not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  review_note text not null default '' check (char_length(review_note) <= 500),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  primary key (user_id, role)
);
create index if not exists account_roles_queue_idx on public.account_roles (status, requested_at);
alter table public.account_roles enable row level security;
revoke all on table public.account_roles from anon, authenticated;

-- ---------------------------------------------------------------- helpers

-- The profile columns that belong to one role.
create or replace function public.account_role_fields(p_role public.user_role)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_role
    when 'farmer' then array['farm_type', 'farm_name', 'approx_flock_size', 'shed_type', 'farm_location']
    when 'vet_student' then array['university_name', 'student_id', 'academic_year_semester', 'clinical_interest_tags', 'student_id_card_url']
    when 'intern_vet' then array['university_name', 'intern_id', 'supervisor_id', 'manual_supervisor', 'manual_supervisor_name',
      'manual_supervisor_designation_org', 'manual_supervisor_bvc_no', 'manual_supervisor_contact', 'intern_placement_location', 'student_id_card_url']
    when 'reg_vet' then array['bvc_reg_no', 'academic_degrees', 'designation', 'clinic_details', 'consultation_fee_bdt',
      'consultation_schedule_note', 'clinic_phone_public', 'bvc_certificate_url', 'digital_signature_url']
  end;
$$;
revoke all on function public.account_role_fields(public.user_role) from public, anon, authenticated;

create or replace function public.account_role_pick(p_role public.user_role, p_source jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(coalesce(p_source, '{}'::jsonb)) e
  where e.key = any (public.account_role_fields(p_role));
$$;
revoke all on function public.account_role_pick(public.user_role, jsonb) from public, anon, authenticated;

-- The photo an administrator checks. Only a file in the person's own folder counts.
create or replace function public.account_role_proof(p_user uuid, p_role public.user_role, p_details jsonb)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when path like p_user::text || '/%' then path else '' end
  from (select coalesce(case when p_role = 'reg_vet' then p_details ->> 'bvc_certificate_url' else p_details ->> 'student_id_card_url' end, '') as path) x;
$$;
revoke all on function public.account_role_proof(uuid, public.user_role, jsonb) from public, anon, authenticated;

-- Who may check accounts: an administrator, or the PraniMedix owner account.
create or replace function public.is_account_reviewer()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' or public.is_site_editor());
$$;
revoke all on function public.is_account_reviewer() from public, anon;
grant execute on function public.is_account_reviewer() to authenticated;

-- A verified vet stays a verified vet while using another role (interns keep their supervisor).
create or replace function public.is_verified_reg_vet(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles where id = p_id and role = 'reg_vet' and is_verified = true)
      or exists (select 1 from public.account_roles where user_id = p_id and role = 'reg_vet' and status = 'approved');
$$;
revoke all on function public.is_verified_reg_vet(uuid) from public;
grant execute on function public.is_verified_reg_vet(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- profile guard

-- Latest version from 202612020001 with these changes:
--  * trusted security-definer functions (the ones below) may change role and verification;
--  * a client can no longer reopen onboarding, and a role picked during onboarding starts unverified;
--  * the supervisor rule runs when the supervisor or the role changes, not on every update, so an
--    intern's points no longer fail after the supervisor's own approval was withdrawn.
create or replace function public.enforce_profile_security()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  trusted_function_write boolean := current_user not in ('anon', 'authenticated');
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  is_admin_caller boolean := (jwt_role = 'service_role' or app_role in ('admin', 'dls_officer'));
  is_initial_onboarding boolean := (
    tg_op = 'UPDATE'
    and coalesce(old.onboarding_completed, false) = false
    and coalesce(new.onboarding_completed, false) = true
  );
  check_supervisor boolean := tg_op = 'INSERT';
begin
  new.updated_at := now();

  if tg_op = 'UPDATE' then
    check_supervisor := is_initial_onboarding
      or new.role is distinct from old.role
      or new.supervisor_id is distinct from old.supervisor_id
      or new.manual_supervisor is distinct from old.manual_supervisor
      or new.manual_supervisor_name is distinct from old.manual_supervisor_name
      or new.manual_supervisor_designation_org is distinct from old.manual_supervisor_designation_org;
  end if;

  -- Supervisor rules apply once onboarding is complete (sign-up may create the row first).
  if new.role = 'intern_vet' and coalesce(new.onboarding_completed, false) = true and check_supervisor then
    if coalesce(new.manual_supervisor, false) = true then
      new.supervisor_id := null;
      if char_length(trim(coalesce(new.manual_supervisor_name, ''))) = 0
         or char_length(trim(coalesce(new.manual_supervisor_designation_org, ''))) = 0 then
        raise exception 'Manual supervisor requires both supervisor name and designation / organization.';
      end if;
    else
      if not public.is_verified_reg_vet(new.supervisor_id) then
        raise exception 'Intern Doctor supervisor_id must reference a verified Registered Veterinarian (reg_vet).';
      end if;
    end if;
  end if;

  if not is_admin_caller then
    if tg_op = 'INSERT' then
      new.is_verified := false;
      new.verification_status := 'pending';
      new.total_points := 0;
      new.contribution_points := 0;
    end if;

    if tg_op = 'UPDATE' and not trusted_function_write then
      if coalesce(old.onboarding_completed, false) and not coalesce(new.onboarding_completed, false) then
        raise exception 'Unauthorized: onboarding cannot be reopened from client session.';
      end if;
      if new.role is distinct from old.role then
        if not is_initial_onboarding then
          raise exception 'Unauthorized: user role cannot be changed from client session.';
        end if;
        if old.is_verified then
          raise exception 'Unauthorized: a verified account cannot pick another role during onboarding.';
        end if;
      end if;
      if new.is_verified is distinct from old.is_verified then
        raise exception 'Unauthorized: verification status can only be modified by administrators.';
      end if;
      if new.verification_status is distinct from old.verification_status
         and not (is_initial_onboarding and new.verification_status = 'pending') then
        raise exception 'Unauthorized: verification status can only be modified by administrators.';
      end if;
      if new.total_points is distinct from old.total_points then
        raise exception 'Unauthorized: contribution points are awarded server-side only.';
      end if;
      if new.contribution_points is distinct from old.contribution_points then
        raise exception 'Unauthorized: contribution points are awarded server-side only.';
      end if;
      if old.is_verified = true and new.bvc_reg_no is distinct from old.bvc_reg_no then
        raise exception 'Unauthorized: verified BVC registration number cannot be modified directly.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------- keep account_roles in step

-- The role in use is mirrored whenever the profile's role or its check changes, whoever changed it.
create or replace function public.profiles_sync_account_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  st text := case
    when new.role = 'farmer' or new.is_verified then 'approved'
    when new.verification_status = 'rejected' then 'rejected'
    else 'pending' end;
begin
  if not coalesce(new.onboarding_completed, false) then return null; end if;
  insert into public.account_roles as a (user_id, role, status, details)
  values (new.id, new.role, st, public.account_role_pick(new.role, to_jsonb(new)))
  on conflict (user_id, role) do update set status = excluded.status
   where a.status is distinct from excluded.status;
  return null;
end;
$$;
revoke all on function public.profiles_sync_account_role() from public, anon, authenticated;

drop trigger if exists trg_profiles_sync_account_role on public.profiles;
create trigger trg_profiles_sync_account_role
  after insert or update of role, is_verified, verification_status, onboarding_completed on public.profiles
  for each row execute function public.profiles_sync_account_role();

insert into public.account_roles (user_id, role, status, details, requested_at)
select p.id, p.role,
       case when p.role = 'farmer' or p.is_verified then 'approved' when p.verification_status = 'rejected' then 'rejected' else 'pending' end,
       public.account_role_pick(p.role, to_jsonb(p)), p.created_at
from public.profiles p
where p.onboarding_completed
on conflict (user_id, role) do nothing;

-- The current details of a role: live from the profile while it is in use, the saved copy otherwise.
create or replace function public.account_role_details(p_user uuid, p_role public.user_role)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when p.role = a.role then public.account_role_pick(a.role, to_jsonb(p)) else a.details end
  from public.account_roles a join public.profiles p on p.id = a.user_id
  where a.user_id = p_user and a.role = p_role;
$$;
revoke all on function public.account_role_details(uuid, public.user_role) from public, anon, authenticated;

-- Writes a role's saved fields into the profile and makes it the role in use.
create or replace function public.account_role_apply(p_user uuid, p_role public.user_role, p_details jsonb, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p public.profiles%rowtype;
begin
  select * into p from public.profiles where id = p_user for update;
  -- A field the saved copy does not hold is emptied, not left over from another role.
  p := jsonb_populate_record(p, (select jsonb_object_agg(f, null) from unnest(public.account_role_fields(p_role)) f)
                                || public.account_role_pick(p_role, p_details));
  update public.profiles set
    role = p_role,
    is_verified = (p_role <> 'farmer' and p_status = 'approved'),
    verification_status = case when p_role = 'farmer' then 'pending' when p_status = 'approved' then 'verified' else p_status end,
    farm_type = coalesce(p.farm_type, ''), farm_name = coalesce(p.farm_name, ''), approx_flock_size = p.approx_flock_size,
    shed_type = coalesce(p.shed_type, ''), farm_location = coalesce(p.farm_location, ''),
    university_name = coalesce(p.university_name, ''), student_id = coalesce(p.student_id, ''),
    academic_year_semester = coalesce(p.academic_year_semester, ''),
    clinical_interest_tags = coalesce(p.clinical_interest_tags, '[]'::jsonb),
    student_id_card_url = coalesce(p.student_id_card_url, ''),
    intern_id = coalesce(p.intern_id, ''), supervisor_id = p.supervisor_id,
    manual_supervisor = coalesce(p.manual_supervisor, false),
    manual_supervisor_name = coalesce(p.manual_supervisor_name, ''),
    manual_supervisor_designation_org = coalesce(p.manual_supervisor_designation_org, ''),
    manual_supervisor_bvc_no = coalesce(p.manual_supervisor_bvc_no, ''),
    manual_supervisor_contact = coalesce(p.manual_supervisor_contact, ''),
    intern_placement_location = coalesce(p.intern_placement_location, ''),
    bvc_reg_no = coalesce(p.bvc_reg_no, ''), academic_degrees = coalesce(p.academic_degrees, ''),
    designation = coalesce(p.designation, ''), clinic_details = coalesce(p.clinic_details, ''),
    consultation_fee_bdt = coalesce(p.consultation_fee_bdt, 500),
    consultation_schedule_note = coalesce(p.consultation_schedule_note, ''),
    clinic_phone_public = coalesce(p.clinic_phone_public, false),
    bvc_certificate_url = coalesce(p.bvc_certificate_url, ''),
    digital_signature_url = coalesce(p.digital_signature_url, '')
  where id = p_user;
end;
$$;
revoke all on function public.account_role_apply(uuid, public.user_role, jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the person's own roles

create or replace function public.my_account_roles()
returns table (role text, status text, is_current boolean, review_note text, requested_at timestamptz, decided_at timestamptz, details jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.role::text, a.status, a.role = p.role, a.review_note, a.requested_at, a.decided_at,
         public.account_role_details(a.user_id, a.role)
  from public.account_roles a join public.profiles p on p.id = a.user_id
  where a.user_id = auth.uid()
  order by a.role;
$$;
revoke all on function public.my_account_roles() from public, anon;
grant execute on function public.my_account_roles() to authenticated;

-- Asks for another role, or sends a refused one again. Codes: approved (farmer), pending,
-- not_signed_in, finish_profile, bad_role, already, fields_required, bvc_invalid,
-- supervisor_invalid, proof_required.
create or replace function public.request_account_role(p_role text, p_details jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  p public.profiles%rowtype;
  a public.account_roles%rowtype;
  r public.user_role;
  d jsonb;
  sup uuid;
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  if p_role is null or p_role not in ('farmer', 'vet_student', 'intern_vet', 'reg_vet') or jsonb_typeof(coalesce(p_details, '{}'::jsonb)) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'bad_role');
  end if;
  r := p_role::public.user_role;
  select * into p from public.profiles where id = me for update;
  if not found or not p.onboarding_completed then return jsonb_build_object('ok', false, 'code', 'finish_profile'); end if;
  select * into a from public.account_roles where user_id = me and role = r for update;
  if a.status = 'approved' and not (
    r = 'intern_vet'
    and not coalesce((public.account_role_details(me, r) ->> 'manual_supervisor')::boolean, false)
    and not public.is_verified_reg_vet(nullif(public.account_role_details(me, r) ->> 'supervisor_id', '')::uuid)
  ) then
    return jsonb_build_object('ok', false, 'code', 'already');
  end if;

  -- Known fields only, as short plain values within the limits of the profile columns.
  select coalesce(jsonb_object_agg(x.key, x.v), '{}'::jsonb) into d
  from (
    select e.key, case
        when e.key in ('manual_supervisor', 'clinic_phone_public') then case when jsonb_typeof(e.value) = 'boolean' then e.value end
        when e.key in ('approx_flock_size', 'consultation_fee_bdt') then case when e.value::text ~ '^[0-9]{1,7}$' then e.value end
        when e.key = 'clinical_interest_tags' then case when jsonb_typeof(e.value) = 'array' and char_length(e.value::text) <= 600 then e.value end
        when jsonb_typeof(e.value) = 'string' then to_jsonb(btrim(left(btrim(e.value #>> '{}'), case
          when e.key in ('student_id', 'intern_id') then 80
          when e.key = 'bvc_reg_no' then 60
          when e.key in ('university_name', 'farm_location') then 160
          else 200 end)))
      end as v
    from jsonb_each(public.account_role_pick(r, p_details)) e
  ) x
  where x.v is not null;
  if coalesce(d ->> 'shed_type', '') not in ('', 'Open', 'Controlled') then d := d - 'shed_type'; end if;

  if r = 'farmer' then
    if coalesce(d ->> 'farm_type', '') = '' then return jsonb_build_object('ok', false, 'code', 'fields_required'); end if;
  elsif r = 'vet_student' then
    if coalesce(d ->> 'university_name', '') = '' or coalesce(d ->> 'student_id', '') = '' then
      return jsonb_build_object('ok', false, 'code', 'fields_required');
    end if;
  elsif r = 'intern_vet' then
    if coalesce(d ->> 'university_name', '') = '' or coalesce(d ->> 'intern_id', '') = '' then
      return jsonb_build_object('ok', false, 'code', 'fields_required');
    end if;
    if coalesce((d ->> 'manual_supervisor')::boolean, false) then
      d := d - 'supervisor_id';
      if coalesce(d ->> 'manual_supervisor_name', '') = '' or coalesce(d ->> 'manual_supervisor_designation_org', '') = '' then
        return jsonb_build_object('ok', false, 'code', 'supervisor_invalid');
      end if;
    else
      if coalesce(d ->> 'supervisor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return jsonb_build_object('ok', false, 'code', 'supervisor_invalid');
      end if;
      sup := (d ->> 'supervisor_id')::uuid;
      if sup = me or not public.is_verified_reg_vet(sup) then
        return jsonb_build_object('ok', false, 'code', 'supervisor_invalid');
      end if;
    end if;
  else
    d := d || jsonb_build_object('bvc_reg_no', left(upper(coalesce(d ->> 'bvc_reg_no', '')), 60));
    if public.bvc_digits(d ->> 'bvc_reg_no') = '' then return jsonb_build_object('ok', false, 'code', 'bvc_invalid'); end if;
    if coalesce(d ->> 'clinic_details', '') = '' then return jsonb_build_object('ok', false, 'code', 'fields_required'); end if;
  end if;

  if r <> 'farmer' and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'profile-verification-media'
      and o.name = nullif(public.account_role_proof(me, r, d), '')
  ) then
    return jsonb_build_object('ok', false, 'code', 'proof_required');
  end if;

  insert into public.account_roles as t (user_id, role, status, details)
  values (me, r, case when r = 'farmer' then 'approved' else 'pending' end, d)
  on conflict (user_id, role) do update
     set status = excluded.status, details = excluded.details, review_note = '',
         requested_at = now(), decided_at = null, decided_by = null;
  if p.role = r then
    perform public.account_role_apply(me, r, d, case when r = 'farmer' then 'approved' else 'pending' end);
  end if;
  return jsonb_build_object('ok', true, 'code', case when r = 'farmer' then 'approved' else 'pending' end);
end;
$$;
revoke all on function public.request_account_role(text, jsonb) from public, anon;
grant execute on function public.request_account_role(text, jsonb) to authenticated;

-- Changes the role in use. Codes: switched, same, not_signed_in, not_approved, supervisor_invalid.
create or replace function public.switch_account_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  p public.profiles%rowtype;
  a public.account_roles%rowtype;
begin
  if me is null then return jsonb_build_object('ok', false, 'code', 'not_signed_in'); end if;
  select * into p from public.profiles where id = me for update;
  if not found or not p.onboarding_completed then return jsonb_build_object('ok', false, 'code', 'not_approved'); end if;
  if p.role::text = p_role then return jsonb_build_object('ok', true, 'code', 'same'); end if;
  select * into a from public.account_roles where user_id = me and role::text = p_role for update;
  if not found or a.status <> 'approved' then return jsonb_build_object('ok', false, 'code', 'not_approved'); end if;
  if a.role = 'intern_vet' and not coalesce((a.details ->> 'manual_supervisor')::boolean, false)
     and not public.is_verified_reg_vet(nullif(a.details ->> 'supervisor_id', '')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'supervisor_invalid');
  end if;

  update public.account_roles set details = public.account_role_pick(p.role, to_jsonb(p))
   where user_id = me and role = p.role;
  perform public.account_role_apply(me, a.role, a.details, 'approved');
  return jsonb_build_object('ok', true, 'code', 'switched');
end;
$$;
revoke all on function public.switch_account_role(text) from public, anon;
grant execute on function public.switch_account_role(text) to authenticated;

-- ---------------------------------------------------------------- the administrator's queue

-- Another account already holds this BVC number as an approved vet.
create or replace function public.account_bvc_taken(p_user uuid, p_bvc text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.bvc_digits(p_bvc) <> '' and exists (
    select 1 from public.account_roles o
    where o.user_id <> p_user and o.role = 'reg_vet' and o.status = 'approved'
      and public.bvc_digits(public.account_role_details(o.user_id, o.role) ->> 'bvc_reg_no') = public.bvc_digits(p_bvc)
  );
$$;
revoke all on function public.account_bvc_taken(uuid, text) from public, anon, authenticated;

create or replace function public.list_account_reviews(p_status text default 'pending')
returns table (
  user_id uuid, role text, status text, full_name text, email text, phone text, area text,
  details jsonb, proof_path text, bvc_taken boolean, other_roles text[],
  review_note text, requested_at timestamptz, decided_at timestamptz, seen text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.user_id, a.role::text, a.status, p.full_name,
         -- the login address, not the one the person can type in the profile
         case when u.email ~* '^phone_[0-9]+@poultrymedix[.]app$' then '' else coalesce(u.email, '') end,
         p.phone,
         concat_ws(', ', nullif(p.union_name, ''), nullif(p.upazila, ''), nullif(p.district, '')),
         x.d - 'student_id_card_url' - 'bvc_certificate_url' - 'digital_signature_url' - 'supervisor_id'
           || case when a.role = 'intern_vet' and x.d ->> 'supervisor_id' is not null
                   then jsonb_build_object('supervisor_name', coalesce((select s.full_name from public.profiles s where s.id::text = x.d ->> 'supervisor_id'), ''))
                   else '{}'::jsonb end,
         public.account_role_proof(a.user_id, a.role, x.d),
         a.role = 'reg_vet' and public.account_bvc_taken(a.user_id, x.d ->> 'bvc_reg_no'),
         array(select o.role::text from public.account_roles o where o.user_id = a.user_id and o.role <> a.role and o.status = 'approved' order by o.role),
         a.review_note, a.requested_at, a.decided_at,
         md5(p.full_name || x.d::text)
  from public.account_roles a
  join public.profiles p on p.id = a.user_id
  join auth.users u on u.id = a.user_id
  cross join lateral (select public.account_role_details(a.user_id, a.role) as d) x
  where public.is_account_reviewer()
    and a.role <> 'farmer'
    and a.status = p_status
  order by case when p_status = 'pending' then a.requested_at end, a.decided_at desc nulls last, a.requested_at desc
  limit 100;
$$;

revoke all on function public.list_account_reviews(text) from public, anon;
grant execute on function public.list_account_reviews(text) to authenticated;

-- Approves, refuses, or withdraws an approval. p_seen is the value the list returned, so a detail
-- changed after the administrator looked is never approved unseen. Codes: approved, rejected,
-- not_allowed, own_account, not_found, note_required, changed, bvc_taken.
create or replace function public.decide_account_role(p_user uuid, p_role text, p_approve boolean, p_note text, p_seen text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p public.profiles%rowtype;
  a public.account_roles%rowtype;
  d jsonb;
  note text := left(btrim(coalesce(p_note, '')), 500);
  st text := case when coalesce(p_approve, false) then 'approved' else 'rejected' end;
begin
  if not public.is_account_reviewer() then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  if p_user = auth.uid() then return jsonb_build_object('ok', false, 'code', 'own_account'); end if;
  select * into p from public.profiles where id = p_user for update;
  select * into a from public.account_roles where user_id = p_user and role::text = p_role and role <> 'farmer' for update;
  if not found or a.status = st then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  d := public.account_role_details(p_user, a.role);
  if st = 'approved' then
    if p_seen is distinct from md5(p.full_name || d::text) then return jsonb_build_object('ok', false, 'code', 'changed'); end if;
    if a.role = 'reg_vet' then
      -- two requests with one BVC number cannot be approved at the same moment
      perform pg_advisory_xact_lock(hashtext('bvc:' || public.bvc_digits(d ->> 'bvc_reg_no')));
      if public.account_bvc_taken(p_user, d ->> 'bvc_reg_no') then return jsonb_build_object('ok', false, 'code', 'bvc_taken'); end if;
    end if;
  elsif char_length(note) < 3 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;

  update public.account_roles
     set status = st, details = d, review_note = case when st = 'approved' then '' else note end,
         decided_at = now(), decided_by = auth.uid()
   where user_id = p_user and role = a.role;
  if p.role = a.role then
    update public.profiles
       set is_verified = (st = 'approved'), verification_status = case when st = 'approved' then 'verified' else 'rejected' end
     where id = p_user;
  end if;
  return jsonb_build_object('ok', true, 'code', st);
end;
$$;
revoke all on function public.decide_account_role(uuid, text, boolean, text, text) from public, anon;
grant execute on function public.decide_account_role(uuid, text, boolean, text, text) to authenticated;

-- The administrator may open ID cards and BVC certificates, not profile photos or signatures.
drop policy if exists "Account reviewers read ID proof" on storage.objects;
create policy "Account reviewers read ID proof"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-verification-media'
    and name ~ '^[0-9a-f-]{36}/(student-id|bvc-cert)-'
    and (select public.is_account_reviewer())
  );
