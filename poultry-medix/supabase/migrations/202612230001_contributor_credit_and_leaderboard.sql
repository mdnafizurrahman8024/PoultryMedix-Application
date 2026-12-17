-- PoultryMedix contributor credit (Handbook) and Leaderboard, for every role.
--
-- 1. contributor_public_profiles: what a person CHOOSES to show publicly. Nothing is copied from
--    profiles automatically; a field is public only when the person typed it here (non-empty).
--    Only the owner can read or write their row. Everyone else sees it only through the two
--    security-definer functions below, which return just the non-empty public fields.
-- 2. book_contributions.reviewed_at: stamped when a reviewer changes the status.
-- 3. handbook_credits(chapter_key): accepted Handbook edits with the contributor's public credit.
-- 4. leaderboard(period, role, limit): ranked points. People who did not choose a public name
--    appear as an anonymous handle ("Contributor 4F2A"), so ranks stay honest. The caller's own
--    row is always returned (is_me) even when outside the top list.

create table if not exists public.contributor_public_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  credit_enabled boolean not null default true,
  show_on_leaderboard boolean not null default true,
  show_role boolean not null default false,
  display_name text not null default '' check (char_length(display_name) <= 80),
  district text not null default '' check (char_length(district) <= 80),
  upazila text not null default '' check (char_length(upazila) <= 80),
  education text not null default '' check (char_length(education) <= 160),
  institution text not null default '' check (char_length(institution) <= 160),
  profession text not null default '' check (char_length(profession) <= 120),
  organization text not null default '' check (char_length(organization) <= 160),
  about text not null default '' check (char_length(about) <= 280),
  updated_at timestamptz not null default now()
);

alter table public.contributor_public_profiles enable row level security;

drop policy if exists "Owner reads own public credit profile" on public.contributor_public_profiles;
create policy "Owner reads own public credit profile" on public.contributor_public_profiles
  for select using (auth.uid() = user_id);
drop policy if exists "Owner inserts own public credit profile" on public.contributor_public_profiles;
create policy "Owner inserts own public credit profile" on public.contributor_public_profiles
  for insert with check (auth.uid() = user_id);
drop policy if exists "Owner updates own public credit profile" on public.contributor_public_profiles;
create policy "Owner updates own public credit profile" on public.contributor_public_profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Owner deletes own public credit profile" on public.contributor_public_profiles;
create policy "Owner deletes own public credit profile" on public.contributor_public_profiles
  for delete using (auth.uid() = user_id);

create or replace function public.contributor_public_profiles_touch()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_contributor_public_profiles_touch on public.contributor_public_profiles;
create trigger trg_contributor_public_profiles_touch
  before update on public.contributor_public_profiles
  for each row execute function public.contributor_public_profiles_touch();

-- Public credit object: only fields the person filled in (and role only when they allow it).
create or replace function public.contributor_credit_json(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select jsonb_strip_nulls(jsonb_build_object(
      'name', nullif(trim(c.display_name), ''),
      'role', case when c.show_role then p.role::text end,
      'district', nullif(trim(c.district), ''),
      'upazila', nullif(trim(c.upazila), ''),
      'education', nullif(trim(c.education), ''),
      'institution', nullif(trim(c.institution), ''),
      'profession', nullif(trim(c.profession), ''),
      'organization', nullif(trim(c.organization), ''),
      'about', nullif(trim(c.about), '')
    ))
    from public.contributor_public_profiles c
    join public.profiles p on p.id = c.user_id
    where c.user_id = p_user and c.credit_enabled
  ), '{}'::jsonb);
$$;
revoke all on function public.contributor_credit_json(uuid) from public, anon, authenticated;

-- reviewed_at: set by the review trigger, never by clients.
alter table public.book_contributions add column if not exists reviewed_at timestamptz;

create or replace function public.book_contributions_review_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and auth.uid() <> old.user_id then
    new.user_id := old.user_id;
    new.disease_id := old.disease_id;
    new.contribution_type := old.contribution_type;
    new.image_category := old.image_category;
    new.description := old.description;
    new.reference_source := old.reference_source;
    new.image_url := old.image_url;
    new.points_awarded := old.points_awarded;
    new.created_at := old.created_at;
    new.chapter_key := old.chapter_key;
    new.chapter_title := old.chapter_title;
    new.section_key := old.section_key;
    new.section_label := old.section_label;
    new.passage_text := old.passage_text;
    new.start_offset := old.start_offset;
    new.end_offset := old.end_offset;
    new.suggested_text := old.suggested_text;
    new.ref_title := old.ref_title;
    new.ref_author_edition := old.ref_author_edition;
    new.ref_page := old.ref_page;
    new.ref_para := old.ref_para;
    new.ref_line := old.ref_line;
    new.notes := old.notes;
    new.batch_id := old.batch_id;
    new.lang := old.lang;
  end if;
  if new.status is distinct from old.status then
    new.reviewed_at := now();
  else
    new.reviewed_at := old.reviewed_at;
  end if;
  return new;
end;
$$;

-- Accepted Handbook edits for one chapter (or all chapters when p_chapter_key is null/empty).
create or replace function public.handbook_credits(p_chapter_key text default null)
returns table (
  contribution_id uuid,
  chapter_key text,
  chapter_title text,
  section_key text,
  section_label text,
  passage_text text,
  suggested_text text,
  start_offset integer,
  end_offset integer,
  lang text,
  ref_title text,
  ref_author_edition text,
  ref_page text,
  accepted_at timestamptz,
  credit jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.id, b.chapter_key, b.chapter_title, b.section_key, b.section_label, b.passage_text,
         b.suggested_text, b.start_offset, b.end_offset, b.lang, b.ref_title, b.ref_author_edition,
         b.ref_page, coalesce(b.reviewed_at, b.created_at), public.contributor_credit_json(b.user_id)
  from public.book_contributions b
  where b.status = 'approved'
    and char_length(trim(b.chapter_key)) > 0
    and (coalesce(trim(p_chapter_key), '') = '' or b.chapter_key = p_chapter_key)
  order by coalesce(b.reviewed_at, b.created_at) desc
  limit 500;
$$;
revoke all on function public.handbook_credits(text) from public;
grant execute on function public.handbook_credits(text) to anon, authenticated;

-- Leaderboard. p_period: 'all' (profiles.total_points) | 'month' | 'week' (points earned in the
-- ledger since the start of the period). p_role: null/'' for everyone, or a user_role value.
create or replace function public.leaderboard(
  p_period text default 'all',
  p_role text default null,
  p_limit integer default 50
)
returns table (
  rank integer,
  points integer,
  label text,
  is_anonymous boolean,
  role text,
  district text,
  accepted_edits integer,
  is_me boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with scored as (
    select p.id,
           p.role::text as role,
           case
             when coalesce(p_period, 'all') = 'month' then coalesce((
               select sum(t.amount) from public.point_transactions t
               where t.user_id = p.id and t.amount > 0 and t.created_at >= date_trunc('month', now())), 0)
             when p_period = 'week' then coalesce((
               select sum(t.amount) from public.point_transactions t
               where t.user_id = p.id and t.amount > 0 and t.created_at >= date_trunc('week', now())), 0)
             else greatest(coalesce(p.total_points, 0), 0)
           end::integer as pts
    from public.profiles p
    where coalesce(trim(p_role), '') = '' or p.role::text = p_role
  ),
  ranked as (
    select s.*, rank() over (order by s.pts desc)::integer as rnk
    from scored s
    where s.pts > 0
  )
  select r.rnk,
         r.pts,
         case when c.show_on_leaderboard and char_length(trim(coalesce(c.display_name, ''))) > 0
              then trim(c.display_name)
              else 'Contributor ' || upper(substr(md5(r.id::text), 1, 4)) end,
         not (coalesce(c.show_on_leaderboard, false) and char_length(trim(coalesce(c.display_name, ''))) > 0),
         r.role,
         case when c.show_on_leaderboard then nullif(trim(c.district), '') end,
         (select count(*) from public.book_contributions b where b.user_id = r.id and b.status = 'approved')::integer,
         r.id = auth.uid()
  from ranked r
  left join public.contributor_public_profiles c on c.user_id = r.id
  where r.rnk <= least(greatest(coalesce(p_limit, 50), 1), 200) or r.id = auth.uid()
  order by r.rnk, r.id;
$$;
revoke all on function public.leaderboard(text, text, integer) from public;
grant execute on function public.leaderboard(text, text, integer) to authenticated;
