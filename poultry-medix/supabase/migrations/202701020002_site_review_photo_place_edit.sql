-- Reviews on pranimedix.app: a place, one picture, and one review for each browser that its writer can change or delete.
--   * the browser keeps a random key; the database keeps only its hash, so nobody else can open the review for editing
--   * a picture is public together with its review; pranimedix@gmail.com can take down either at /admin/
--   * several phones can share one internet address, so an address may send ten new reviews a day, not three
-- Run after 202701020001_site_reviews.sql. Safe to re-run.

alter table public.site_reviews add column if not exists owner text not null default '';
alter table public.site_reviews add column if not exists district text not null default '';
alter table public.site_reviews add column if not exists upazila text not null default '';
alter table public.site_reviews add column if not exists edits smallint not null default 0;
alter table public.site_reviews add column if not exists edited_on date;
create unique index if not exists site_reviews_owner_idx on public.site_reviews (owner) where owner <> '';
grant select (district, upazila) on public.site_reviews to anon, authenticated;

-- A place is one of the 64 districts, or 'Outside' for everybody who lives outside Bangladesh.
create or replace function public.review_place_ok(p_district text, p_upazila text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_district = '' and p_upazila = '') or (p_district = 'Outside' and p_upazila = '')
    or (p_upazila ~ '^[A-Za-z .''()-]{0,60}$' and p_district = any (array['Bagerhat', 'Bandarban', 'Barguna', 'Barishal', 'Bhola', 'Bogura', 'Brahmanbaria', 'Chandpur', 'Chapainababganj', 'Chattogram', 'Chuadanga', 'Cox''s Bazar', 'Cumilla', 'Dhaka', 'Dinajpur', 'Faridpur', 'Feni', 'Gaibandha', 'Gazipur', 'Gopalganj', 'Habiganj', 'Jamalpur', 'Jashore', 'Jhalokati', 'Jhenaidah', 'Joypurhat', 'Khagrachhari', 'Khulna', 'Kishoreganj', 'Kurigram', 'Kushtia', 'Lakshmipur', 'Lalmonirhat', 'Madaripur', 'Magura', 'Manikganj', 'Meherpur', 'Moulvibazar', 'Munshiganj', 'Mymensingh', 'Naogaon', 'Narail', 'Narayanganj', 'Narsingdi', 'Natore', 'Netrakona', 'Nilphamari', 'Noakhali', 'Pabna', 'Panchagarh', 'Patuakhali', 'Pirojpur', 'Rajbari', 'Rajshahi', 'Rangamati', 'Rangpur', 'Satkhira', 'Shariatpur', 'Sherpur', 'Sirajganj', 'Sunamganj', 'Sylhet', 'Tangail', 'Thakurgaon']));
$$;
revoke all on function public.review_place_ok(text, text) from public, anon, authenticated;

-- One picture for each review, made small in the browser and shown with it at once. A word check cannot read pictures,
-- so admins look through them and take down what does not belong.
-- ponytail: kept in the database so that a picture always goes with its review; move to Storage beyond a few thousand.
create table if not exists public.site_review_photos (
  review_id uuid primary key references public.site_reviews (id) on delete cascade,
  data text not null check (length(data) <= 280000 and data ~ '^data:image/(webp;base64,UklGR|jpeg;base64,/9j/)[A-Za-z0-9+/]+={0,2}$'),
  created_at timestamptz not null default now()
);
create index if not exists site_review_photos_day_idx on public.site_review_photos (created_at);
alter table public.site_review_photos enable row level security;
revoke all on public.site_review_photos from public, anon, authenticated;
grant select (review_id, data) on public.site_review_photos to anon, authenticated;
grant delete on public.site_review_photos to authenticated;

drop policy if exists "Anyone sees pictures of shown reviews" on public.site_review_photos;
create policy "Anyone sees pictures of shown reviews" on public.site_review_photos for select to anon, authenticated
  using (exists (select 1 from public.site_reviews r where r.id = review_id and r.status = 'shown'));
drop policy if exists "Site editor manages pictures" on public.site_review_photos;
create policy "Site editor manages pictures" on public.site_review_photos for all to authenticated
  using ((select public.is_site_editor())) with check ((select public.is_site_editor()));

-- New reviews for each address and day. Counted apart from the reviews, so deleting one does not give a new turn.
create table if not exists public.review_visits (visitor text primary key, sent int not null default 0, created_at timestamptz not null default now());
alter table public.review_visits enable row level security;
revoke all on public.review_visits from public, anon, authenticated;
drop index if exists public.site_reviews_visitor_idx;
alter table public.site_reviews drop column if exists visitor;

create or replace function public.review_owner(p_key uuid)
returns text
language sql
immutable
set search_path = ''
as $$ select encode(sha256(convert_to(p_key::text, 'UTF8')), 'hex'); $$;
revoke all on function public.review_owner(uuid) from public, anon, authenticated;

drop function if exists public.submit_site_review(text, text, int, text, text);

create or replace function public.save_site_review(p_key uuid, p_name text, p_who text, p_rating int, p_comment text,
  p_district text, p_upazila text, p_photo text default null, p_website text default '')
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '[[:space:]]+', ' ', 'g'), 60);
  v_comment text := trim(regexp_replace(coalesce(p_comment, ''), '\n{3,}', E'\n\n', 'g'));
  v_district text := coalesce(p_district, ''); v_upazila text := coalesce(p_upazila, '');
  v_head json; v_visitor text; v_flag text; v_status text; v_sent int; v_id uuid;
  v_new_photo boolean := false;
  v_owner text;
  old public.site_reviews;
begin
  if coalesce(p_website, '') <> '' then return json_build_object('status', 'held'); end if; -- only robots fill it
  if p_key is null then raise exception 'review_key'; end if;
  if p_rating is null and v_comment = '' then raise exception 'review_empty'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then raise exception 'review_rating'; end if;
  if length(v_comment) > 1000 then raise exception 'review_long'; end if;
  if coalesce(p_who, '') not in ('', 'farmer', 'vet', 'student', 'other') then raise exception 'review_who'; end if;
  if v_district = '' or not public.review_place_ok(v_district, v_upazila) then raise exception 'review_place'; end if;

  v_owner := public.review_owner(p_key);
  perform pg_advisory_xact_lock(hashtext(v_owner));
  select * into old from public.site_reviews where owner = v_owner;
  v_flag := public.review_flag(v_name || ' ' || v_comment);
  if v_flag = '' and v_comment <> '' and exists (select 1 from public.site_reviews
      where comment = v_comment and owner <> v_owner and created_at > now() - interval '7 days') then
    v_flag := 'repeat';
  end if;

  if old.id is null then
    v_head := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
    select encode(sha256(convert_to(salt || current_date::text || coalesce(nullif(v_head ->> 'cf-connecting-ip', ''),
      nullif(split_part(v_head ->> 'x-forwarded-for', ',', 1), ''), 'unknown'), 'UTF8')), 'hex') into v_visitor from public.review_salt;
    delete from public.review_visits where created_at < now() - interval '2 days';
    delete from public.review_alerts where created_at < now() - interval '7 days';
    insert into public.review_visits as v (visitor, sent) values (v_visitor, 1)
    on conflict (visitor) do update set sent = v.sent + 1 returning sent into v_sent;
    if v_sent > 10 or (select count(*) from public.site_reviews where created_at > now() - interval '1 day') >= 200 then
      raise exception 'review_too_many';
    end if;
    v_status := case when v_flag = '' then 'shown' else 'held' end;
    insert into public.site_reviews (owner, name, who, rating, comment, district, upazila, status, held_for)
    values (v_owner, v_name, coalesce(p_who, ''), p_rating, v_comment, v_district, v_upazila, v_status, v_flag)
    returning id into v_id;
  else
    if old.edited_on = current_date and old.edits >= 5 then raise exception 'review_too_many'; end if;
    v_id := old.id;
    -- What an admin took down comes back only through an admin.
    if v_flag = '' and (old.status = 'hidden' or old.held_for = 'edited' and old.status = 'held') then v_flag := 'edited'; end if;
    v_status := case when v_flag = '' then 'shown' else 'held' end;
    -- What an admin has already allowed stays allowed while its words stay the same.
    if old.status = 'shown' and old.name = v_name and old.comment = v_comment then v_status := 'shown'; v_flag := old.held_for; end if;
    update public.site_reviews set name = v_name, who = coalesce(p_who, ''), rating = p_rating, comment = v_comment,
      district = v_district, upazila = v_upazila, status = v_status, held_for = v_flag,
      edits = case when edited_on = current_date then edits + 1 else 1 end, edited_on = current_date
    where id = v_id;
  end if;

  -- null keeps the picture, '' removes it, anything else is a new one.
  if p_photo = '' then
    delete from public.site_review_photos where review_id = v_id;
  elsif p_photo is not null and not exists (select 1 from public.site_review_photos where review_id = v_id and data = p_photo) then
    if (select count(*) from public.site_review_photos where created_at > now() - interval '1 day') >= 60 then raise exception 'review_photo_full'; end if;
    insert into public.site_review_photos (review_id, data) values (v_id, p_photo)
    on conflict (review_id) do update set data = excluded.data, created_at = now();
    v_new_photo := true;
  end if;

  if v_new_photo or (old.id is null and (v_comment <> '' or v_status = 'held'))
     or (old.id is not null and (v_comment <> old.comment and v_comment <> '' or v_name <> old.name)) then
    perform public.send_review_alert(v_id);
  end if;
  return json_build_object('status', v_status);
end;
$$;
revoke all on function public.save_site_review(uuid, text, text, int, text, text, text, text, text) from public;
grant execute on function public.save_site_review(uuid, text, text, int, text, text, text, text, text) to anon, authenticated;

create or replace function public.my_site_review(p_key uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object('name', r.name, 'who', r.who, 'rating', r.rating, 'comment', r.comment, 'district', r.district, 'upazila', r.upazila,
    'status', r.status, 'photo', p.data)
  from public.site_reviews r left join public.site_review_photos p on p.review_id = r.id where r.owner = public.review_owner(p_key);
$$;
revoke all on function public.my_site_review(uuid) from public;
grant execute on function public.my_site_review(uuid) to anon, authenticated;

create or replace function public.delete_my_site_review(p_key uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.site_reviews where owner = public.review_owner(p_key);
  return found;
end;
$$;
revoke all on function public.delete_my_site_review(uuid) from public;
grant execute on function public.delete_my_site_review(uuid) to anon, authenticated;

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
  select json_build_object('name', r.name, 'about', r.who, 'rating', r.rating, 'comment', r.comment, 'shown', r.status = 'shown', 'held_for', r.held_for,
    'place', concat_ws(', ', nullif(r.upazila, ''), nullif(r.district, '')), 'edited', r.edits > 0,
    'picture', exists (select 1 from public.site_review_photos p where p.review_id = r.id))
  into v_out from public.site_reviews r where r.id = v_review;
  return v_out;
end;
$$;
revoke all on function public.read_review_alert(uuid) from public;
grant execute on function public.read_review_alert(uuid) to anon, authenticated;
