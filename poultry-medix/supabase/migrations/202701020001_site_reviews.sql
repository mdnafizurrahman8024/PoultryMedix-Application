-- Ratings and comments from visitors of pranimedix.app, written without an account.
--   * a visitor gives a rating, a comment, or both; an ordinary comment is on the site at once
--   * abuse, links, phone numbers and adverts are held back until pranimedix@gmail.com decides at /admin/
--   * every new comment sends that address one email, through the academy's mail server (pg_net)
--   * nobody can write to the table directly: only submit_site_review() can, with daily limits
-- Safe to re-run.

create extension if not exists pg_net with schema extensions;

create table if not exists public.site_reviews (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (length(name) <= 60),
  who text not null default '' check (who in ('', 'farmer', 'vet', 'student', 'other')),
  rating smallint check (rating between 1 and 5),
  comment text not null default '' check (length(comment) <= 1000),
  status text not null default 'held' check (status in ('shown', 'held', 'hidden')),
  held_for text not null default '',
  visitor text not null default '', -- changes every day, emptied after two days, readable by nobody
  created_at timestamptz not null default now(),
  check (rating is not null or comment <> '')
);
create index if not exists site_reviews_shown_idx on public.site_reviews (created_at desc) where status = 'shown';
create index if not exists site_reviews_visitor_idx on public.site_reviews (visitor, created_at) where visitor <> '';

alter table public.site_reviews enable row level security;
revoke all on public.site_reviews from public, anon, authenticated;
grant select (id, name, who, rating, comment, status, created_at) on public.site_reviews to anon;
grant select (id, name, who, rating, comment, status, held_for, created_at) on public.site_reviews to authenticated;
grant update (status), delete on public.site_reviews to authenticated;

drop policy if exists "Anyone reads shown reviews" on public.site_reviews;
create policy "Anyone reads shown reviews" on public.site_reviews for select to anon, authenticated using (status = 'shown');
drop policy if exists "Site editor manages reviews" on public.site_reviews;
create policy "Site editor manages reviews" on public.site_reviews for all to authenticated
  using ((select public.is_site_editor())) with check ((select public.is_site_editor()));

create table if not exists public.review_alerts (
  token uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.site_reviews (id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists review_alerts_day_idx on public.review_alerts (created_at);
alter table public.review_alerts enable row level security;
revoke all on public.review_alerts from public, anon, authenticated;

create table if not exists public.review_salt (only_row boolean primary key default true check (only_row), salt text not null);
alter table public.review_salt enable row level security;
revoke all on public.review_salt from public, anon, authenticated;
insert into public.review_salt (salt) values (gen_random_uuid()::text || gen_random_uuid()::text) on conflict do nothing;

create or replace function public.review_flag(p_text text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := lower(normalize(coalesce(p_text, ''), NFC));
  plain text;
begin
  t := translate(t, '০১২৩৪৫৬৭৮৯' || chr(8203) || chr(8204) || chr(8205) || chr(8288) || chr(65279), '0123456789');
  -- A link, an email address or a phone number (our own addresses are fine).
  plain := regexp_replace(t, '(https?://)?(www\.)?(pranimedix\.app|zunsynthesisacademy\.me)', ' ', 'g');
  if plain ~ '(https?://|www\.|[a-z0-9]@[a-z0-9]|[a-z0-9-]\.(com|net|org|info|xyz|top|ru|io|me|shop|site|online|club|link|app|ly)([^a-z]|$))'
     or plain ~ '([0-9][ .()+-]{0,2}){10,}' then
    return 'contact';
  end if;
  -- Abuse. Only letters and digits count, so signs between words change nothing. Whole words only where the letters also occur in ordinary words (বালি, কর্মশালা, চোদ্দ).
  plain := ' ' || regexp_replace(t, '[^a-z0-9' || chr(2432) || '-' || chr(2531) || ']+', ' ', 'g') || ' ';
  if plain ~ normalize('(চুদ|চোদ(?!্দ)|খানকি|খানকী|হারামজাদ|হারামখোর|মাদারচ|বেশ্যা|পোঁদ| মাগি| মাগী| মাগির| বাল | বালের | বালছাল| ভোদা| গুদ | ধোন |(কুত্তা|শুয়োর|শুয়ার|শুওর|শূকর|জারজ)(র|ের)? (বাচ্চা|পোলা|জাত))', NFC)
     or plain ~ '( f+u+c+k| motherf| shit | shitty | bullshit | bitch| bastard| asshole| dickhead| cunt| whore| slut| porn| xxx | nude|chud(i|a|e|o|b|m|n|t)|choda|chodna|khanki|khankir| magir? |madarch|haramjad|haramkhor| bal | baler | balchal|bessha|(kuttar|suorer|shuorer|shuyorer) ba(ch|cch|chch)a)' then
    return 'words';
  end if;
  if plain ~ '( casino | viagra | betting | bet365 | 1xbet | jackpot | forex )' then return 'advert'; end if;
  if t ~ '(.)\1{11,}' then return 'nonsense'; end if;
  return '';
end;
$$;
revoke all on function public.review_flag(text) from public, anon, authenticated;

create or replace function public.send_review_alert(p_review uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_token uuid;
begin
  -- The token is the only key to the text of a comment, works once, and never reaches the visitor.
  if (select count(*) from public.review_alerts where created_at > now() - interval '1 day') >= 40 then return; end if;
  insert into public.review_alerts (review_id) values (p_review) returning token into v_token;
  perform net.http_post(
    url := 'https://www.zunsynthesisacademy.me/api/review-alert',
    body := jsonb_build_object('site', 'pranimedix', 'token', v_token),
    headers := '{"content-type": "application/json"}'::jsonb,
    timeout_milliseconds := 25000);
exception when others then
  raise warning 'review alert not sent: %', sqlerrm; -- a comment is never lost because of an email
end;
$$;
revoke all on function public.send_review_alert(uuid) from public, anon, authenticated;

create or replace function public.submit_site_review(p_name text, p_who text, p_rating int, p_comment text, p_website text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '[[:space:]]+', ' ', 'g'), 60);
  v_comment text := trim(regexp_replace(coalesce(p_comment, ''), '\n{3,}', E'\n\n', 'g'));
  v_head json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_ip text := coalesce(nullif(v_head ->> 'cf-connecting-ip', ''), nullif(split_part(v_head ->> 'x-forwarded-for', ',', 1), ''), 'unknown');
  v_visitor text;
  v_flag text;
  v_id uuid;
begin
  if coalesce(p_website, '') <> '' then return 'held'; end if; -- a field people cannot see: only robots fill it
  if p_rating is null and v_comment = '' then raise exception 'review_empty'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then raise exception 'review_rating'; end if;
  if length(v_comment) > 1000 then raise exception 'review_long'; end if;
  if coalesce(p_who, '') not in ('', 'farmer', 'vet', 'student', 'other') then raise exception 'review_who'; end if;

  select encode(sha256(convert_to(salt || current_date::text || v_ip, 'UTF8')), 'hex') into v_visitor from public.review_salt;
  perform pg_advisory_xact_lock(hashtext(v_visitor));
  update public.site_reviews set visitor = '' where visitor <> '' and created_at < now() - interval '2 days';
  delete from public.review_alerts where created_at < now() - interval '7 days';
  if (select count(*) from public.site_reviews where visitor = v_visitor) >= 3
     or (select count(*) from public.site_reviews where created_at > now() - interval '1 day') >= 200 then
    raise exception 'review_too_many';
  end if;

  v_flag := public.review_flag(v_name || ' ' || v_comment);
  if v_flag = '' and v_comment <> '' and exists (select 1 from public.site_reviews where comment = v_comment and created_at > now() - interval '7 days') then
    v_flag := 'repeat';
  end if;
  insert into public.site_reviews (name, who, rating, comment, status, held_for, visitor)
  values (v_name, coalesce(p_who, ''), p_rating, v_comment, case when v_flag = '' then 'shown' else 'held' end, v_flag, v_visitor)
  returning id into v_id;
  if v_comment <> '' or v_flag <> '' then perform public.send_review_alert(v_id); end if;
  return case when v_flag = '' then 'shown' else 'held' end;
end;
$$;
revoke all on function public.submit_site_review(text, text, int, text, text) from public;
grant execute on function public.submit_site_review(text, text, int, text, text) to anon, authenticated;

create or replace function public.site_review_summary()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object('average', round(avg(rating), 1), 'ratings', count(rating), 'comments', count(*) filter (where comment <> ''))
  from public.site_reviews where status = 'shown';
$$;
revoke all on function public.site_review_summary() from public;
grant execute on function public.site_review_summary() to anon, authenticated;

create or replace function public.read_review_alert(p_token uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare v_review uuid; v_out json;
begin
  update public.review_alerts set read_at = now()
  where token = p_token and read_at is null and created_at > now() - interval '1 day' returning review_id into v_review;
  if v_review is null then return null; end if;
  select json_build_object('name', name, 'about', who, 'rating', rating, 'comment', comment, 'shown', status = 'shown', 'held_for', held_for)
  into v_out from public.site_reviews where id = v_review;
  return v_out;
end;
$$;
revoke all on function public.read_review_alert(uuid) from public;
grant execute on function public.read_review_alert(uuid) to anon, authenticated;
