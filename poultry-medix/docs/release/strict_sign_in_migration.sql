-- DRAFT: strict sign-in migration for app store release. NOT in supabase/migrations on purpose, so it
-- is never pushed by accident. When you are ready to release (see docs/LOCAL_TEST_BYPASS.md):
--   1. purge test rows:  node scripts/data_access_requests.mjs purge-tests --yes
--   2. copy this file to supabase/migrations/<timestamp>_strict_sign_in.sql and push it.
-- It removes the service-role test branch, so every data request again needs a signed-in account,
-- and makes the database refuse any test row from now on.

-- Back to the original rule: only a signed-in user can file a request (as in 202612190001).
create or replace function public.prepare_data_access_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  app_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
  profile_role text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to request data access.';
  end if;
  select p.role into profile_role from public.profiles p where p.id = auth.uid();
  new.user_id := auth.uid();
  new.requester_role := case
    when app_role in ('dls_officer', 'admin') then app_role
    when profile_role in ('vet_student', 'intern_vet', 'reg_vet') then profile_role
    else null
  end;
  if new.requester_role is null then
    raise exception 'Data access is available to vet students, interns, Registered Vets and DLS officers.';
  end if;
  if (select count(*) from public.data_access_requests r where r.user_id = auth.uid() and r.status in ('pending', 'approved')) >= 3 then
    raise exception 'You already have 3 open requests. Please wait for the team to reply.';
  end if;
  new.organization := trim(new.organization);
  new.purpose_details := trim(new.purpose_details);
  new.districts := coalesce((select array_agg(distinct trim(d)) from unnest(new.districts) d where trim(d) <> ''), '{}');
  new.status := 'pending';
  new.team_note := null;
  new.reviewed_at := null;
  new.fulfilled_at := null;
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

-- No test rows, ever (fails if any are left: purge them first).
alter table public.smart_diagnosis_logs drop constraint if exists smart_diagnosis_logs_owner_or_local_test;
alter table public.smart_diagnosis_logs add constraint smart_diagnosis_logs_signed_in_only
  check (user_id is not null and not is_local_test);
alter table public.data_access_requests drop constraint if exists data_access_requests_owner_or_local_test;
alter table public.data_access_requests add constraint data_access_requests_signed_in_only
  check (user_id is not null and not is_local_test);

-- The server no longer needs to write diagnosis logs itself.
revoke insert, update, delete on public.smart_diagnosis_logs from service_role;
revoke insert, delete on public.data_access_requests from service_role;
