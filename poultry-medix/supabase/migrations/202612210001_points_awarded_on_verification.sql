-- Points are awarded by the database only, when something is actually verified or recorded.
--
-- Before: apps called record_clinical_point_reward() themselves with any reference id, so a signed-in
-- user could award themselves unlimited +5s (e.g. a new "verified_outbreak_report" per submission,
-- before anyone verified it). Now:
--   * clinical_submissions → 'verified'           +5 to the submitter (once per submission)
--   * clinical_flock_logs insert (farmer)         +5 'weekly_clinical_log' (once per ISO week)
--   * weekly_challenge_submissions insert          +5 'case_challenge_completed' (once per challenge)
--   * grand_rounds → 'archived' (session held)     +5 'grand_round_session' (max 2 per week)
--   * reg_vet's own approved prescription          +5 as before, now max 10 per day
-- and record_clinical_point_reward() can no longer be called by app users.

-- 1. One internal award helper (not callable by app users) ---------------------------------------
create or replace function public.pmx_award_points(
  p_user_id uuid,
  p_reason text,
  p_reference_id text,
  p_max_per_day integer default null,
  p_max_per_week integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer := 0;
  recent integer := 0;
begin
  if p_user_id is null or coalesce(trim(p_reference_id), '') = '' then
    return false;
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return false;
  end if;

  if p_max_per_day is not null then
    select count(*) into recent from public.point_transactions
     where user_id = p_user_id and reason = p_reason and amount > 0
       and created_at > now() - interval '1 day';
    if recent >= p_max_per_day then return false; end if;
  end if;
  if p_max_per_week is not null then
    select count(*) into recent from public.point_transactions
     where user_id = p_user_id and reason = p_reason and amount > 0
       and created_at > now() - interval '7 days';
    if recent >= p_max_per_week then return false; end if;
  end if;

  insert into public.point_transactions (user_id, amount, reason, reference_id)
  values (p_user_id, 5, p_reason, p_reference_id)
  on conflict do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count > 0 then
    update public.profiles
       set total_points = total_points + 5,
           verified_contributions_count = verified_contributions_count + 1,
           updated_at = now()
     where id = p_user_id;
  end if;
  return inserted_count > 0;
end;
$$;

revoke all on function public.pmx_award_points(uuid, text, text, integer, integer) from public, anon, authenticated;

-- 2. Self-awarding is closed ---------------------------------------------------------------------
revoke execute on function public.record_clinical_point_reward(text, text) from public, anon, authenticated;

-- 3. Clinical / outbreak submission verified by a DLS or veterinary officer ---------------------
create or replace function public.award_points_on_submission_verified()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  submitter_role public.user_role;
begin
  if new.status = 'verified' and coalesce(old.status, '') <> 'verified' then
    select role into submitter_role from public.profiles where id = new.user_id;
    perform public.pmx_award_points(
      new.user_id,
      case when submitter_role = 'farmer' then 'verified_outbreak_report' else 'clinical_submission_verified' end,
      new.id::text
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_points_on_submission_verified on public.clinical_submissions;
create trigger trg_award_points_on_submission_verified
  after update of status on public.clinical_submissions
  for each row execute function public.award_points_on_submission_verified();

-- 4. Weekly flock log (farmers): one award per ISO week, Bangladesh time -------------------------
create or replace function public.award_points_on_weekly_flock_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.profiles where id = new.user_id and role = 'farmer') then
    perform public.pmx_award_points(
      new.user_id,
      'weekly_clinical_log',
      'weekly-log-' || to_char(now() at time zone 'Asia/Dhaka', 'IYYY-"W"IW')
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_points_on_weekly_flock_log on public.clinical_flock_logs;
create trigger trg_award_points_on_weekly_flock_log
  after insert on public.clinical_flock_logs
  for each row execute function public.award_points_on_weekly_flock_log();

-- 5. Answer to a registered vet's weekly case challenge (students and interns) -------------------
create or replace function public.award_points_on_case_challenge_answer()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
      from public.profiles p
      join public.weekly_case_challenges c on c.id = new.challenge_id
     where p.id = new.author_id
       and p.role in ('vet_student', 'intern_vet')
       and c.host_doctor_id <> new.author_id
  ) then
    perform public.pmx_award_points(new.author_id, 'case_challenge_completed', new.challenge_id::text);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_points_on_case_challenge_answer on public.weekly_challenge_submissions;
create trigger trg_award_points_on_case_challenge_answer
  after insert on public.weekly_challenge_submissions
  for each row execute function public.award_points_on_case_challenge_answer();

-- 6. Grand round held (host marks it archived): verified reg_vet host, max 2 per week ----------
create or replace function public.award_points_on_grand_round_held()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'archived' and coalesce(old.status, '') <> 'archived'
     and new.scheduled_at <= now()
     and exists (select 1 from public.profiles where id = new.host_doctor_id and role = 'reg_vet' and is_verified = true) then
    perform public.pmx_award_points(new.host_doctor_id, 'grand_round_session', new.id::text, null, 2);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_award_points_on_grand_round_held on public.grand_rounds;
create trigger trg_award_points_on_grand_round_held
  after update of status on public.grand_rounds
  for each row execute function public.award_points_on_grand_round_held();

-- 7. Prescriptions: same rewards, through the helper; a reg_vet's own Rx is capped at 10 a day ---
create or replace function public.award_points_on_prescription_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'approved' and coalesce(old.status, '') <> 'approved' then
    if new.creator_role = 'intern_vet' and new.supervisor_id is not null
       and new.supervisor_id <> new.created_by_id then
      perform public.pmx_award_points(new.created_by_id, 'intern_rx_cosigned', new.rx_code);
      perform public.pmx_award_points(new.supervisor_id, 'reg_vet_rx_cosign', new.rx_code);
    elsif new.creator_role = 'reg_vet' then
      perform public.pmx_award_points(new.created_by_id, 'telemedicine_consultation_completed', new.rx_code, 10);
    end if;
  end if;
  return new;
end;
$$;
