-- Farm density for maps: area counts only. No exact farm position leaves the database any more.
--
-- The first version (202612010001) sent the exact pin of every farmer who set precise_location_consent
-- to any signed-in user. The Android outbreak map still calls this function, so it stays, with the same
-- columns, but every farm is now counted in a ~5 km cell and is_precise is always false.
-- The neighbour farm map uses get_neighbor_farm_points (202612270001, ~150 m, consented farms only).
-- No table or policy changes. Safe to re-run.

create or replace function public.get_public_farm_location_points()
returns table (
  latitude double precision,
  longitude double precision,
  farm_count integer,
  is_precise boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (round((p.latitude / 0.05)::numeric) * 0.05)::double precision as latitude,
    (round((p.longitude / 0.05)::numeric) * 0.05)::double precision as longitude,
    count(*)::integer as farm_count,
    false as is_precise
  from public.profiles p
  where p.role = 'farmer'
    and p.latitude is not null
    and p.longitude is not null
    and p.location_source in ('map_pin', 'gps')
  group by 1, 2;
$$;

comment on function public.get_public_farm_location_points() is
  'Farm density for maps: farms counted per ~5 km cell. Never returns an exact position. Signed-in users only.';

revoke all on function public.get_public_farm_location_points() from public, anon;
grant execute on function public.get_public_farm_location_points() to authenticated;
