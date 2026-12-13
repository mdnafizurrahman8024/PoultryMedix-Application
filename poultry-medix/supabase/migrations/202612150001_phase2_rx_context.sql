-- Phase 2: simplified prescription context (no vet name / registration number), prescriber source
-- types for AMR analytics, and an optional location (GPS, map pin, profile or ULO / union pick).
-- Logs are written by the AI gateway with the caller's own token (RLS: user_id = auth.uid()).

drop view if exists public.prescription_analysis_export;

alter table public.prescription_analysis_logs drop constraint if exists prescription_analysis_logs_epi_check;

alter table public.prescription_analysis_logs
  drop column if exists vet_name,
  drop column if exists vet_reg_no;

alter table public.prescription_analysis_logs
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists location_source text,
  add column if not exists union_name text,
  add column if not exists ulo_name text,
  add column if not exists alerts text[] not null default '{}';

alter table public.prescription_analysis_logs add constraint prescription_analysis_logs_epi_check check (
  request_source in ('image_scan', 'manual_search')
  and (platform is null or platform in ('web', 'android'))
  and (app_language is null or app_language in ('en', 'bn'))
  and (prescribed_by is null or prescribed_by in ('registered_vet', 'quack_village_practitioner', 'self_medicated', 'pharmacy_feed_dealer', 'unknown'))
  and (species is null or species in ('chicken', 'duck', 'quail', 'turkey', 'pigeon', 'other'))
  and (production_type is null or production_type in ('broiler', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail', 'other'))
  and (flock_size is null or flock_size between 1 and 10000000)
  and (bird_age_days is null or bird_age_days between 0 and 3650)
  and (target_disease is null or char_length(target_disease) <= 300)
  and (clinical_signs is null or char_length(clinical_signs) <= 2000)
  and (search_query is null or char_length(search_query) <= 200)
  and (division is null or char_length(division) <= 80)
  and (district is null or char_length(district) <= 80)
  and (upazila is null or char_length(upazila) <= 80)
  and (union_name is null or char_length(union_name) <= 120)
  and (ulo_name is null or char_length(ulo_name) <= 200)
  and (location_source is null or location_source in ('gps', 'map_pin', 'profile', 'ulo_select', 'none'))
  and ((latitude is null and longitude is null)
       or (latitude between 20.3 and 26.85 and longitude between 87.9 and 92.9))
);

-- De-identified research export. Coordinates are coarsened to 0.01° (about 1 km) so individual
-- farms cannot be located; dates are week-level; no user id, file names or transcriptions.
create view public.prescription_analysis_export
with (security_invoker = true)
as
select
  l.id as record_id,
  date_trunc('week', l.created_at)::date as week_start,
  l.request_source,
  l.platform,
  l.app_language,
  l.prescribed_by,
  l.target_disease,
  l.clinical_signs,
  l.species,
  l.production_type,
  l.flock_size,
  l.bird_age_days,
  l.division,
  l.district,
  l.upazila,
  l.union_name,
  l.ulo_name,
  l.location_source,
  round(l.latitude::numeric, 2) as latitude_1km,
  round(l.longitude::numeric, 2) as longitude_1km,
  l.antimicrobial_generics,
  l.antimicrobial_count,
  l.banned_drug_detected,
  l.withdrawal_statuses,
  l.alerts
from public.prescription_analysis_logs l;

grant select on public.prescription_analysis_export to authenticated;

-- The gateway loads the knowledge base from this view; add withdrawal notes (e.g. dose caveats)
-- and the class-group flag. New columns go at the end so the view can be replaced in place.
create or replace view public.antimicrobial_withdrawal_summary
with (security_invoker = true)
as
select
  a.id as antimicrobial_id,
  a.slug,
  a.generic_name,
  a.drug_class,
  a.synonyms,
  coalesce(r.status, 'unknown') as bd_regulatory_status,
  r.notice_ref as bd_notice_ref,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'tissue', w.tissue,
      'production_type', w.production_type,
      'status', w.status,
      'days_min', w.days_min,
      'days_max', w.days_max,
      'raw_text', w.raw_text,
      'notes', w.notes,
      'jurisdiction', w.jurisdiction,
      'source_code', s.code,
      'verified', w.verified_at is not null,
      'review_due', w.review_due
    ) order by (w.jurisdiction = 'BD-DGDA/DLS') desc, w.tissue)
    from public.withdrawal_periods w
    join public.evidence_sources s on s.id = w.source_id
    where w.antimicrobial_id = a.id and w.record_status = 'active'
  ), '[]'::jsonb) as withdrawal,
  a.is_class_group
from public.antimicrobials a
left join public.regulatory_status r on r.antimicrobial_id = a.id and r.jurisdiction = 'BD-DGDA/DLS';

grant select on public.antimicrobial_withdrawal_summary to anon, authenticated;
