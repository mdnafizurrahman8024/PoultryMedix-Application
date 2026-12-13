-- Phase 1: single source of truth for poultry drugs, withdrawal periods, regulatory status, diseases and
-- ML models, plus research-ready prescription analysis logs.
--
-- Reference tables are readable by everyone (Guest Preview browses them) and writable only by
-- admins / DLS officers (JWT app_metadata.role) or the service role. Every clinical fact carries
-- jurisdiction + source + vet sign-off fields (verified_by / verified_at / review_due).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------------------------
-- Helper: knowledge-base editors (admin / DLS officer / service role)
-- ---------------------------------------------------------------------------------------------
create or replace function public.is_kb_editor()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('admin', 'dls_officer');
$$;

grant execute on function public.is_kb_editor() to anon, authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- evidence_sources: every document, label, notice or paper a fact comes from
-- ---------------------------------------------------------------------------------------------
create table if not exists public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,63}$'),
  title text not null check (char_length(title) <= 300),
  publisher text check (char_length(publisher) <= 200),
  jurisdiction text not null check (char_length(jurisdiction) <= 60),
  source_type text not null check (source_type in ('regulatory_notice', 'field_reference', 'product_catalogue', 'drug_label', 'literature', 'textbook', 'guideline', 'database')),
  source_file text check (char_length(source_file) <= 300),
  url text check (url is null or url ~ '^https://'),
  published_on date,
  retrieved_on date,
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- antimicrobials: one row per active ingredient (or banned class such as nitrofurans)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.antimicrobials (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_]{1,79}$'),
  generic_name text not null check (char_length(generic_name) <= 160),
  drug_class text check (char_length(drug_class) <= 120),
  is_antimicrobial boolean not null default true,
  is_class_group boolean not null default false,
  synonyms text[] not null default '{}',
  indications text check (char_length(indications) <= 1000),
  standard_dose text check (char_length(standard_dose) <= 300),
  who_mia_category text check (who_mia_category in ('HIA', 'CIA', 'HPCIA', 'IA', 'Not classified')),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists antimicrobials_generic_lower_idx on public.antimicrobials (lower(generic_name));
create index if not exists antimicrobials_synonyms_idx on public.antimicrobials using gin (synonyms);

-- ---------------------------------------------------------------------------------------------
-- drug_products: marketed products (trade names) in Bangladesh, antimicrobial or not
-- ---------------------------------------------------------------------------------------------
create table if not exists public.drug_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]{1,119}$'),
  antimicrobial_id uuid references public.antimicrobials(id) on delete set null,
  generic_label text not null check (char_length(generic_label) <= 200),
  category text not null check (category in ('antibiotic', 'antipyretic_anti_inflammatory', 'respiratory_support', 'anticoccidial', 'antiviral_immune_support', 'vitamin_mineral_gut_health')),
  trade_names text[] not null default '{}',
  companies text[] not null default '{}',
  pack_size text check (char_length(pack_size) <= 160),
  approx_mrp_bdt text check (char_length(approx_mrp_bdt) <= 120),
  standard_dose text check (char_length(standard_dose) <= 200),
  route text check (route in ('drinking_water', 'feed', 'injection', 'oral', 'topical')),
  is_antimicrobial boolean not null default false,
  requires_vet_prescription boolean not null default false,
  species text[] not null default '{chicken}',
  jurisdiction text not null default 'BD-DGDA/DLS',
  source_id uuid references public.evidence_sources(id) on delete restrict,
  source_file text,
  record_status text not null default 'active' check (record_status in ('active', 'pending_review', 'retired')),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  review_due date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists drug_products_antimicrobial_idx on public.drug_products (antimicrobial_id);
create index if not exists drug_products_trade_names_idx on public.drug_products using gin (trade_names);
create index if not exists drug_products_category_idx on public.drug_products (category);

-- ---------------------------------------------------------------------------------------------
-- withdrawal_periods: meat / egg withdrawal per jurisdiction and source
-- ---------------------------------------------------------------------------------------------
create table if not exists public.withdrawal_periods (
  id uuid primary key default gen_random_uuid(),
  antimicrobial_id uuid not null references public.antimicrobials(id) on delete cascade,
  product_id uuid references public.drug_products(id) on delete set null,
  species text not null default 'chicken' check (species in ('chicken', 'duck', 'quail', 'turkey', 'all_poultry')),
  production_type text not null default 'all' check (production_type in ('all', 'broiler', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali')),
  tissue text not null check (tissue in ('meat', 'egg')),
  status text not null check (status in ('days', 'zero', 'prohibited', 'not_recommended', 'banned', 'unknown')),
  days_min numeric(5,1) check (days_min is null or days_min >= 0),
  days_max numeric(5,1) check (days_max is null or days_max >= 0),
  raw_text text not null check (char_length(raw_text) <= 500),
  dose_context text check (char_length(dose_context) <= 300),
  notes text check (char_length(notes) <= 1000),
  jurisdiction text not null,
  source_id uuid not null references public.evidence_sources(id) on delete restrict,
  source_file text,
  record_status text not null default 'active' check (record_status in ('active', 'pending_review', 'retired')),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  review_due date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint withdrawal_days_consistent check (
    (status = 'days' and days_min is not null and (days_max is null or days_max >= days_min))
    or (status = 'zero' and coalesce(days_min, 0) = 0 and coalesce(days_max, 0) = 0)
    or (status not in ('days', 'zero'))
  ),
  constraint withdrawal_periods_unique unique (antimicrobial_id, species, production_type, tissue, jurisdiction, source_id)
);

create index if not exists withdrawal_periods_lookup_idx on public.withdrawal_periods (antimicrobial_id, tissue, record_status);

-- ---------------------------------------------------------------------------------------------
-- regulatory_status: approval / ban per jurisdiction (DGDA bans override every other source)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.regulatory_status (
  id uuid primary key default gen_random_uuid(),
  antimicrobial_id uuid not null references public.antimicrobials(id) on delete cascade,
  jurisdiction text not null,
  status text not null check (status in ('approved', 'prescription_only', 'restricted', 'banned', 'not_registered', 'unknown')),
  scope text check (char_length(scope) <= 300),
  effective_from date,
  notice_ref text check (char_length(notice_ref) <= 300),
  notes text check (char_length(notes) <= 1000),
  source_id uuid references public.evidence_sources(id) on delete restrict,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  review_due date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint regulatory_status_unique unique (antimicrobial_id, jurisdiction)
);

-- ---------------------------------------------------------------------------------------------
-- diseases + antimicrobial indications
-- ---------------------------------------------------------------------------------------------
create table if not exists public.diseases (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_]{1,79}$'),
  name_en text not null check (char_length(name_en) <= 160),
  name_bn text check (char_length(name_bn) <= 160),
  aliases text[] not null default '{}',
  pathogen_type text check (pathogen_type in ('bacterial', 'viral', 'protozoal', 'parasitic', 'fungal', 'mycoplasmal', 'non_infectious', 'none')),
  causative_agent text check (char_length(causative_agent) <= 200),
  woah_listed boolean,
  ml_label text check (char_length(ml_label) <= 160),
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.antimicrobial_indications (
  antimicrobial_id uuid not null references public.antimicrobials(id) on delete cascade,
  disease_id uuid not null references public.diseases(id) on delete cascade,
  source_id uuid references public.evidence_sources(id) on delete restrict,
  primary key (antimicrobial_id, disease_id)
);

-- ---------------------------------------------------------------------------------------------
-- withdrawal_lookup_queue: background vet-review queue for online / unknown withdrawal results
-- ---------------------------------------------------------------------------------------------
create table if not exists public.withdrawal_lookup_queue (
  id uuid primary key default gen_random_uuid(),
  generic_name text not null check (char_length(generic_name) between 2 and 160),
  normalized_name text generated always as (lower(regexp_replace(generic_name, '\s+', ' ', 'g'))) stored,
  antimicrobial_id uuid references public.antimicrobials(id) on delete set null,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null,
  request_source text not null default 'prescription_scan' check (request_source in ('prescription_scan', 'manual_search', 'admin')),
  online_result jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'in_review', 'resolved', 'rejected')),
  resolved_withdrawal_id uuid references public.withdrawal_periods(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text check (char_length(review_notes) <= 2000),
  created_at timestamptz not null default now()
);

create index if not exists withdrawal_lookup_queue_status_idx on public.withdrawal_lookup_queue (status, created_at desc);
create index if not exists withdrawal_lookup_queue_name_idx on public.withdrawal_lookup_queue (normalized_name);

-- ---------------------------------------------------------------------------------------------
-- ml_model_registry: deployed / training models and their guardrail thresholds
-- ---------------------------------------------------------------------------------------------
create table if not exists public.ml_model_registry (
  id uuid primary key default gen_random_uuid(),
  model_key text not null check (model_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  version text not null check (char_length(version) <= 40),
  modality text not null check (modality in ('image', 'audio', 'text', 'multimodal')),
  platforms text[] not null default '{}',
  architecture text check (char_length(architecture) <= 160),
  status text not null check (status in ('training', 'active', 'disabled', 'retired')),
  class_labels jsonb not null default '[]'::jsonb,
  thresholds jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  dataset_notes text check (char_length(dataset_notes) <= 2000),
  artifact_path text check (char_length(artifact_path) <= 300),
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ml_model_registry_unique unique (model_key, version)
);

-- ---------------------------------------------------------------------------------------------
-- prescription_analysis_logs: structured epidemiological fields (additive, nullable)
-- ---------------------------------------------------------------------------------------------
alter table public.prescription_analysis_logs alter column file_name drop not null;
alter table public.prescription_analysis_logs alter column image_path drop not null;

alter table public.prescription_analysis_logs
  add column if not exists request_source text not null default 'image_scan',
  add column if not exists platform text,
  add column if not exists app_language text,
  add column if not exists prescribed_by text,
  add column if not exists vet_name text,
  add column if not exists vet_reg_no text,
  add column if not exists target_disease text,
  add column if not exists clinical_signs text,
  add column if not exists species text,
  add column if not exists production_type text,
  add column if not exists flock_size integer,
  add column if not exists bird_age_days integer,
  add column if not exists division text,
  add column if not exists district text,
  add column if not exists upazila text,
  add column if not exists search_query text,
  add column if not exists antimicrobial_generics text[] not null default '{}',
  add column if not exists antimicrobial_count integer generated always as (coalesce(array_length(antimicrobial_generics, 1), 0)) stored,
  add column if not exists banned_drug_detected boolean not null default false,
  add column if not exists withdrawal_statuses text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'prescription_analysis_logs_epi_check') then
    alter table public.prescription_analysis_logs add constraint prescription_analysis_logs_epi_check check (
      request_source in ('image_scan', 'manual_search')
      and (platform is null or platform in ('web', 'android'))
      and (app_language is null or app_language in ('en', 'bn'))
      and (prescribed_by is null or prescribed_by in ('registered_vet', 'non_vet', 'self_medicated', 'unknown'))
      and (species is null or species in ('chicken', 'duck', 'quail', 'turkey', 'pigeon', 'other'))
      and (production_type is null or production_type in ('broiler', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail', 'other'))
      and (flock_size is null or flock_size between 1 and 10000000)
      and (bird_age_days is null or bird_age_days between 0 and 3650)
      and (vet_name is null or char_length(vet_name) <= 160)
      and (vet_reg_no is null or char_length(vet_reg_no) <= 60)
      and (target_disease is null or char_length(target_disease) <= 300)
      and (clinical_signs is null or char_length(clinical_signs) <= 2000)
      and (search_query is null or char_length(search_query) <= 200)
      and (division is null or char_length(division) <= 80)
      and (district is null or char_length(district) <= 80)
      and (upazila is null or char_length(upazila) <= 80)
      and (request_source = 'manual_search' or image_path is not null)
    );
  end if;
end;
$$;

create index if not exists prescription_analysis_logs_epi_idx
  on public.prescription_analysis_logs (district, production_type, created_at desc);

-- Research export: de-identified (no user id, vet name / reg no, file paths or transcription),
-- week-level dates. security_invoker keeps RLS: users export their own rows, officers export all.
create or replace view public.prescription_analysis_export
with (security_invoker = true)
as
select
  l.id as record_id,
  date_trunc('week', l.created_at)::date as week_start,
  l.request_source,
  l.platform,
  l.app_language,
  l.prescribed_by,
  (l.vet_reg_no is not null and l.vet_reg_no <> '') as vet_reg_no_provided,
  l.target_disease,
  l.clinical_signs,
  l.species,
  l.production_type,
  l.flock_size,
  l.bird_age_days,
  l.division,
  l.district,
  l.upazila,
  l.antimicrobial_generics,
  l.antimicrobial_count,
  l.banned_drug_detected,
  l.withdrawal_statuses
from public.prescription_analysis_logs l;

grant select on public.prescription_analysis_export to authenticated;

-- DLS / veterinary officers and admins may read all logs for AMR analytics.
drop policy if exists "Officers read all prescription analyses" on public.prescription_analysis_logs;
create policy "Officers read all prescription analyses"
  on public.prescription_analysis_logs for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer', 'vet_officer'));

-- ---------------------------------------------------------------------------------------------
-- updated_at triggers, RLS and grants for the reference tables
-- ---------------------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['evidence_sources', 'antimicrobials', 'drug_products', 'withdrawal_periods', 'regulatory_status', 'diseases', 'ml_model_registry']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch_updated_at', t);
  end loop;

  foreach t in array array['evidence_sources', 'antimicrobials', 'drug_products', 'withdrawal_periods', 'regulatory_status', 'diseases', 'antimicrobial_indications', 'ml_model_registry']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'Public read ' || t, t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', 'Public read ' || t, t);
    execute format('drop policy if exists %I on public.%I', 'Editors write ' || t, t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_kb_editor()) with check (public.is_kb_editor())', 'Editors write ' || t, t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

alter table public.withdrawal_lookup_queue enable row level security;

drop policy if exists "Users queue lookups" on public.withdrawal_lookup_queue;
create policy "Users queue lookups"
  on public.withdrawal_lookup_queue for insert to authenticated
  with check (requested_by = auth.uid() and status = 'pending' and reviewed_by is null and resolved_withdrawal_id is null);

drop policy if exists "Users read own lookups" on public.withdrawal_lookup_queue;
create policy "Users read own lookups"
  on public.withdrawal_lookup_queue for select to authenticated
  using (requested_by = auth.uid() or public.is_kb_editor());

drop policy if exists "Editors review lookups" on public.withdrawal_lookup_queue;
create policy "Editors review lookups"
  on public.withdrawal_lookup_queue for update to authenticated
  using (public.is_kb_editor()) with check (public.is_kb_editor());

grant select, insert, update on public.withdrawal_lookup_queue to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Convenience view for clients and the gateway: one row per antimicrobial with BD status and
-- active meat / egg withdrawal entries (BD first).
-- ---------------------------------------------------------------------------------------------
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
      'jurisdiction', w.jurisdiction,
      'source_code', s.code,
      'verified', w.verified_at is not null,
      'review_due', w.review_due
    ) order by (w.jurisdiction = 'BD-DGDA/DLS') desc, w.tissue)
    from public.withdrawal_periods w
    join public.evidence_sources s on s.id = w.source_id
    where w.antimicrobial_id = a.id and w.record_status = 'active'
  ), '[]'::jsonb) as withdrawal
from public.antimicrobials a
left join public.regulatory_status r on r.antimicrobial_id = a.id and r.jurisdiction = 'BD-DGDA/DLS';

grant select on public.antimicrobial_withdrawal_summary to anon, authenticated;
