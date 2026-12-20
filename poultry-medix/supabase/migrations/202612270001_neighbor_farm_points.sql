-- Neighbour farm map: privacy-safe registered farms around a point, blurred on the server.
--
-- get_public_farm_location_points() (202612010001) sends the exact pin of every farmer who set
-- precise_location_consent, and no farm type. The Farm Planner neighbour map only needs "which
-- kind of farm is roughly how far away", so this function:
--   * returns only farmers who consented to a precise location (pins from map_pin / gps);
--   * snaps each pin to a ~150 m grid ON THE SERVER, so the exact house never leaves the database;
--   * returns the farm type as a category (broiler / layer / sonali / duck / mixed, else null);
--   * counts farms per (cell, type) — no ids, names, phones, farm names or exact coordinates;
--   * only answers for signed-in users, only within 1–60 km of the given centre, and never
--     includes the caller's own farm.
-- No table, column or policy changes. Read-only (stable). Safe to re-run.

create or replace function public.get_neighbor_farm_points(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_km double precision default 50
)
returns table (
  latitude double precision,
  longitude double precision,
  farm_type text,
  farm_count integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with params as (
    select
      least(60.0, greatest(1.0, coalesce(p_radius_km, 50.0))) as r_km,
      150.0 / 111320.0 as d_lat,
      greatest(0.2, cos(radians(p_latitude))) as cos_c
    where auth.uid() is not null
      and p_latitude between -90 and 90
      and p_longitude between -180 and 180
  ),
  near as (
    select
      p.latitude as lat,
      p.longitude as lng,
      case lower(trim(coalesce(p.farm_type, '')))
        when 'broiler' then 'broiler'
        when 'layer' then 'layer'
        when 'sonali' then 'sonali'
        when 'duck' then 'duck'
        when 'mixed' then 'mixed'
        else null
      end as ftype,
      k.d_lat
    from public.profiles p
    cross join params k
    where p.role = 'farmer'
      and p.precise_location_consent
      and p.location_source in ('map_pin', 'gps')
      and p.latitude is not null
      and p.longitude is not null
      and p.id <> auth.uid()
      -- bounding box first (uses profiles_lat_lng_idx), then the exact great-circle distance
      and p.latitude between p_latitude - k.r_km / 111.32 and p_latitude + k.r_km / 111.32
      and p.longitude between p_longitude - k.r_km / (111.32 * k.cos_c) and p_longitude + k.r_km / (111.32 * k.cos_c)
      and 2 * 6371.0088 * asin(least(1.0, sqrt(
            power(sin(radians(p.latitude - p_latitude) / 2), 2)
            + cos(radians(p_latitude)) * cos(radians(p.latitude)) * power(sin(radians(p.longitude - p_longitude) / 2), 2)
          ))) <= k.r_km
  ),
  snapped as (
    select round(n.lat / n.d_lat) * n.d_lat as s_lat, n.lng, n.ftype
    from near n
  ),
  cells as (
    select
      s.s_lat,
      -- longitude step from the snapped latitude, so every pin in a cell lands on one spot
      round(s.lng / (150.0 / (111320.0 * greatest(0.2, cos(radians(s.s_lat))))))
        * (150.0 / (111320.0 * greatest(0.2, cos(radians(s.s_lat))))) as s_lng,
      s.ftype
    from snapped s
  )
  select
    round(c.s_lat::numeric, 6)::double precision as latitude,
    round(c.s_lng::numeric, 6)::double precision as longitude,
    c.ftype as farm_type,
    count(*)::integer as farm_count
  from cells c
  group by 1, 2, 3;
$$;

comment on function public.get_neighbor_farm_points(double precision, double precision, double precision) is
  'Neighbour farm map: consented farmer pins within 1–60 km, snapped to a ~150 m grid on the server, with farm type category and count. No ids, names, contacts or exact coordinates. Signed-in users only; excludes the caller.';

revoke all on function public.get_neighbor_farm_points(double precision, double precision, double precision) from public;
revoke all on function public.get_neighbor_farm_points(double precision, double precision, double precision) from anon;
grant execute on function public.get_neighbor_farm_points(double precision, double precision, double precision) to authenticated;
