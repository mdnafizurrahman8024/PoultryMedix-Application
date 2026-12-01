-- Fix three profile rules that block valid accounts and actions:
--  1. Role-specific fields were required at row creation, so a sign-up that collects them at
--     onboarding (Google OAuth, the Android app, phone sign-up) failed in handle_new_user_profile
--     with "Database error saving new user". They now apply once onboarding_completed = true.
--  2. The intern rule always required supervisor_id, but the manual-supervisor flow (202611300007)
--     deliberately sets supervisor_id to NULL, so manual-supervisor interns could never be saved.
--     Interns now need either an in-app supervisor or a manual supervisor name + designation.
--  3. enforce_profile_security() rejected every points change made by the security-definer points
--     RPCs when called with a user JWT (see the comment on the function below).

alter table public.profiles drop constraint if exists profiles_vet_student_fields_chk;
alter table public.profiles drop constraint if exists profiles_intern_vet_fields_chk;
alter table public.profiles drop constraint if exists profiles_reg_vet_fields_chk;

alter table public.profiles
  add constraint profiles_vet_student_fields_chk check (
    role <> 'vet_student'
    or onboarding_completed = false
    or (
      nullif(trim(university_name), '') is not null
      and nullif(trim(student_id), '') is not null
    )
  ),
  add constraint profiles_intern_vet_fields_chk check (
    role <> 'intern_vet'
    or onboarding_completed = false
    or (
      nullif(trim(university_name), '') is not null
      and nullif(trim(intern_id), '') is not null
      and (
        supervisor_id is not null
        or (
          manual_supervisor = true
          and nullif(trim(manual_supervisor_name), '') is not null
          and nullif(trim(manual_supervisor_designation_org), '') is not null
        )
      )
    )
  ),
  add constraint profiles_reg_vet_fields_chk check (
    role <> 'reg_vet'
    or onboarding_completed = false
    or (
      nullif(trim(bvc_reg_no), '') is not null
      and nullif(trim(clinic_details), '') is not null
    )
  );

-- Supervisor lookup used by the guard below; security definer so it can see the supervisor row
-- regardless of the caller's profile RLS.
create or replace function public.is_verified_reg_vet(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles where id = p_id and role = 'reg_vet' and is_verified = true);
$$;

revoke all on function public.is_verified_reg_vet(uuid) from public;
grant execute on function public.is_verified_reg_vet(uuid) to authenticated, service_role;

-- Profile guard (latest version from 202612010002) with two changes:
--  * the intern supervisor rule applies once onboarding_completed = true (same timing as above);
--  * it now runs as SECURITY INVOKER, so current_user tells a direct client UPDATE (anon /
--    authenticated) apart from an UPDATE made inside a trusted security-definer function
--    (record_clinical_point_reward, redeem_user_points, create_doctor_sponsorship_offer,
--    award_case_challenge_winner, ...). Before this, those RPCs raised "contribution points are
--    awarded server-side only" for every signed-in user, because the guard only trusted admin JWTs.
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
begin
  new.updated_at := now();

  -- Supervisor rules apply once onboarding is complete (sign-up may create the row first).
  if new.role = 'intern_vet' and coalesce(new.onboarding_completed, false) = true then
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

    if tg_op = 'UPDATE' then
      if new.role is distinct from old.role and not is_initial_onboarding then
        raise exception 'Unauthorized: user role cannot be changed from client session.';
      end if;
      if new.is_verified is distinct from old.is_verified then
        raise exception 'Unauthorized: verification status can only be modified by administrators.';
      end if;
      if new.verification_status is distinct from old.verification_status then
        if is_initial_onboarding and new.verification_status = 'pending' then
          new.verification_status := 'pending';
        else
          raise exception 'Unauthorized: verification status can only be modified by administrators.';
        end if;
      end if;
      if new.total_points is distinct from old.total_points and not trusted_function_write then
        raise exception 'Unauthorized: contribution points are awarded server-side only.';
      end if;
      if new.contribution_points is distinct from old.contribution_points and not trusted_function_write then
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
