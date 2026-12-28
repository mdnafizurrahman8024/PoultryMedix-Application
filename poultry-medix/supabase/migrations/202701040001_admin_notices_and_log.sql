-- The admin panel at pranimedix.app/admin/ also manages the apps:
--   * official notices (govt_notices) can be written by the PraniMedix owner account, not only by an
--     account with the "admin" claim; both apps read the same table
--   * admin_log keeps who added, changed or removed a training, a notice or a website post, and what
--     it said before. Written by triggers, so no client can skip or change it.
-- Trainings need nothing here: 202701030001 already lets is_account_reviewer() manage them.
-- Safe to re-run.

alter table public.govt_notices drop constraint if exists govt_notices_circular_url_web;
alter table public.govt_notices add constraint govt_notices_circular_url_web
  check (circular_url is null or circular_url = '' or circular_url ~* '^https?://[^[:space:]]+$');

-- Everyone reads the active ones; administrators read and change all of them.
drop policy if exists "Anyone can read active govt notices" on public.govt_notices;
create policy "Anyone can read active govt notices" on public.govt_notices for select to anon, authenticated using (is_active);
drop policy if exists "Admins manage govt notices" on public.govt_notices;
create policy "Admins manage govt notices" on public.govt_notices for all to authenticated
  using ((select public.is_account_reviewer())) with check ((select public.is_account_reviewer()));

create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  who uuid,
  action text not null check (action in ('insert', 'update', 'delete')),
  item text not null,
  item_id text not null,
  title text not null default '',
  before jsonb,
  after jsonb
);
create index if not exists admin_log_at_idx on public.admin_log (at desc);
alter table public.admin_log enable row level security;
revoke all on table public.admin_log from public, anon, authenticated;

create or replace function public.write_admin_log()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) - 'updated_at' end;
  n jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) - 'updated_at' end;
  b jsonb;
  a jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into b, a
    from jsonb_object_keys(n) k where n -> k is distinct from o -> k;
    if a is null then return null; end if; -- saved without a change
  else
    b := nullif(o, '{}'::jsonb);
  end if;
  insert into public.admin_log (who, action, item, item_id, title, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(n ->> 'id', o ->> 'id'), left(coalesce(n ->> 'title_bn', o ->> 'title_bn', ''), 200), b, a);
  return null;
end;
$$;
revoke all on function public.write_admin_log() from public, anon, authenticated;

drop trigger if exists admin_log_training on public.training_events;
create trigger admin_log_training after insert or update or delete on public.training_events
  for each row execute function public.write_admin_log();
drop trigger if exists admin_log_notice on public.govt_notices;
create trigger admin_log_notice after insert or update or delete on public.govt_notices
  for each row execute function public.write_admin_log();
drop trigger if exists admin_log_post on public.site_posts;
create trigger admin_log_post after insert or update or delete on public.site_posts
  for each row execute function public.write_admin_log();

-- The newest changes, with the account that made them. Administrators only.
create or replace function public.list_admin_log(p_limit integer default 100)
returns table (at timestamptz, who text, action text, item text, item_id text, title text, before jsonb, after jsonb)
language sql stable security definer set search_path = public, pg_temp
as $$
  select l.at, coalesce(u.email::text, ''), l.action, l.item, l.item_id, l.title, l.before, l.after
  from public.admin_log l left join auth.users u on u.id = l.who
  where public.is_account_reviewer()
  order by l.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
revoke all on function public.list_admin_log(integer) from public, anon;
grant execute on function public.list_admin_log(integer) to authenticated;
