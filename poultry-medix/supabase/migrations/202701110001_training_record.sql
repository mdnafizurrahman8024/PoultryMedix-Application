-- Trainings keep a picture, and stay in the list after they are over: the board is also the record of what was held.
--   * image_url: a picture on our own two sites only; the app's own form does not change it
--   * list_training_events: the last 60 days became all of them, the newest 300
-- Safe to re-run.

alter table public.training_events add column if not exists image_url text not null default '';
alter table public.training_events drop constraint if exists training_events_image_url_check;
alter table public.training_events add constraint training_events_image_url_check check (
  image_url = '' or (image_url ~ '^https://(www\.)?(pranimedix\.app|zunsynthesisacademy\.me)/[^[:space:]]+$' and char_length(image_url) <= 300));

-- Every event, the newest 300 (soonest first), with the reader's own registration.
create or replace function public.list_training_events()
returns setof jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with e as (
    select t.*, public.can_manage_training(t.created_by) as can_manage from public.training_events t
    order by t.starts_at desc limit 300
  )
  select (to_jsonb(e) - 'created_by' - 'join_url' - 'updated_at')
    || jsonb_build_object(
         'join_url', case when e.can_manage or m.status = 'confirmed' then e.join_url else '' end,
         'registered', (select count(*) from public.training_registrations c where c.event_id = e.id and c.status = 'confirmed'),
         'my_status', coalesce(m.status, ''),
         'my_code', case when m.status = 'confirmed' then m.code else '' end)
  from e left join public.training_registrations m on m.event_id = e.id and m.user_id = auth.uid()
  where e.status = 'published' or e.can_manage or m.status = 'confirmed'
  order by e.starts_at;
$$;
revoke all on function public.list_training_events() from public;
grant execute on function public.list_training_events() to anon, authenticated;
