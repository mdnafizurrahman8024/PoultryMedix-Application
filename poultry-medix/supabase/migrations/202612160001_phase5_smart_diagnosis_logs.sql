-- Phase 5: structured, de-identified research log for Smart Disease Diagnosis.
-- One row per analysis, written only by the AI gateway with the user's own token. No photos are
-- stored: only what the image guardrail decided, the flock context, the written signs, the
-- differentials (disease slugs + match levels) and biosecurity alert codes.

create table if not exists public.smart_diagnosis_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null default 'web' check (platform in ('web', 'android')),
  language text not null default 'en' check (language in ('en', 'bn')),
  species text check (species in ('broiler', 'layer', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail', 'turkey', 'pigeon', 'other')),
  age_days integer check (age_days between 0 and 3000),
  flock_size integer check (flock_size between 1 and 1000000),
  district text check (char_length(district) <= 80),
  signs_text text check (char_length(signs_text) <= 4000),
  has_image boolean not null default false,
  guardrail_status text not null check (guardrail_status in ('accepted', 'no_image', 'rejected_device', 'rejected_ai', 'rejected_unverified')),
  reject_reason text check (reject_reason in ('blank', 'tooSmall', 'document', 'grayscale', 'undecodable', 'not_poultry', 'unclear_subject', 'blurry', 'too_dark', 'too_far', 'unverified')),
  image_subject text check (image_subject in ('live_bird', 'droppings', 'necropsy_lesion', 'egg', 'feed_or_litter', 'not_poultry', 'unclear')),
  image_quality text check (image_quality in ('clear', 'blurry', 'too_dark', 'too_far')),
  on_device jsonb,
  differentials jsonb not null default '[]'::jsonb,
  alerts text[] not null default '{}',
  ai_used boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists smart_diagnosis_logs_owner_created_idx on public.smart_diagnosis_logs (user_id, created_at desc);
create index if not exists smart_diagnosis_logs_created_idx on public.smart_diagnosis_logs (created_at desc);

alter table public.smart_diagnosis_logs enable row level security;

drop policy if exists "Users read their own smart diagnoses" on public.smart_diagnosis_logs;
create policy "Users read their own smart diagnoses"
  on public.smart_diagnosis_logs for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users save their own smart diagnoses" on public.smart_diagnosis_logs;
create policy "Users save their own smart diagnoses"
  on public.smart_diagnosis_logs for insert to authenticated
  with check (auth.uid() = user_id);

revoke all on public.smart_diagnosis_logs from anon;
grant select, insert on public.smart_diagnosis_logs to authenticated;

comment on table public.smart_diagnosis_logs is
  'Phase 5 Smart Diagnosis research log (de-identified; no images). Written by the AI gateway with the user''s token; owner can read their own rows; no updates or deletes from clients.';
