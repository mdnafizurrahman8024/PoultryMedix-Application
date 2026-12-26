-- Medicine-use research: counts for the graphs and the team's export (antimicrobial stewardship, phase 3).
--
-- What is counted, always with its source, so the numbers can also be shown apart:
--   * app: medicines that a user checked to treat birds AND then said were given (rx_record_use,
--     202612310001). A scan or search alone never counts;
--   * vet: medicines, diagnosis and signs in an approved prescription;
--   * contribute: contributions verified by a reviewer.
-- Privacy rules (enforced here, not in the apps):
--   * only people who agreed to share data for research (profiles.research_consent), read at the time of
--     the count, so switching it off also removes that person's older entries from later counts. For a
--     prescription both the writer and the linked farmer must agree;
--   * clients get totals only; a group is returned only when at least 3 different people are in it;
--   * no user, record, date, upazila, coordinates or typed text. A typed disease counts only when it
--     holds the name of a disease in the reference table; anything else is 'other'.
-- The disease counts of the outbreak map (dx_outbreak_summary, dx_research_export) follow the same
-- sources and the same consent rule from here on.
-- The numbers describe app users who agreed, not the country.
-- Safe to re-run.

create index if not exists prescription_analysis_logs_given_idx
  on public.prescription_analysis_logs (created_at desc)
  where purpose = 'treatment' and use_status = 'given';

-- The signed-in user's own choice (Settings). Same column as the sign-up question.
create or replace function public.set_research_consent(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_on is null then raise exception 'Unknown answer.'; end if;
  update public.profiles set research_consent = p_on where id = auth.uid();
  return found;
end;
$$;
revoke all on function public.set_research_consent(boolean) from public, anon;
grant execute on function public.set_research_consent(boolean) to authenticated;

-- Lower case, no punctuation, one spelling for ণ/ন, ী/ি and ূ/ু, single spaces around every word.
create or replace function public.rx_plain_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select ' ' || trim(regexp_replace(
    translate(lower(normalize(coalesce(p_text, ''), nfc)), 'ণীূ', 'নিু'),
    '[\s.,;:!?()/''"+*_&|।–—-]+', ' ', 'g')) || ' ';
$$;
revoke all on function public.rx_plain_text(text) from public, anon, authenticated;

-- Slug of the disease named in a typed text (longest name wins), 'other', or null when nothing was typed.
create or replace function public.rx_disease_slug(p_text text)
returns text
language sql
stable
set search_path = ''
as $$
  with typed as (select public.rx_plain_text(split_part(coalesce(p_text, ''), ' — ', 1)) as body),
  names as (
    select d.slug, public.rx_plain_text(n) as name
      from public.diseases d
      cross join lateral (
        select unnest(string_to_array(translate(d.name_en, '()', '//'), '/')
          || string_to_array(translate(coalesce(d.name_bn, ''), '()', '//'), '/')
          || d.aliases) as n
      ) x
    union all
    select v.slug, public.rx_plain_text(v.name)
      from (values
        ('newcastle_disease', 'newcastle'), ('coccidiosis', 'কক্সি'), ('infectious_coryza', 'করাইজা'),
        ('fowl_cholera', 'কলেরা'), ('fowl_typhoid', 'টাইফয়েড'), ('infectious_bronchitis', 'ব্রঙ্কাইটিস'),
        ('helminthiasis', 'কৃমি'), ('salmonellosis', 'সালমোনেলা'), ('salmonellosis', 'salmonella'),
        ('mycoplasmosis', 'মাইকোপ্লাজমা'), ('colibacillosis', 'e coli'), ('fowlpox', 'fowl pox'),
        ('fowl_typhoid', 'typhoid'), ('fowl_cholera', 'cholera'), ('infectious_coryza', 'coryza'), ('infectious_bronchitis', 'bronchitis')
      ) v(slug, name)
  )
  select case
    when trim(t.body) = '' then null
    else coalesce((
      select n.slug from names n
       where length(trim(n.name)) >= 2
         and case when n.name ~ '[a-z]' then position(n.name in t.body) > 0 else position(trim(n.name) in t.body) > 0 end
       order by length(n.name) desc, n.slug
       limit 1), 'other')
  end
  from typed t;
$$;
revoke all on function public.rx_disease_slug(text) from public, anon, authenticated;

-- JSON object from a text column, or {} when the text is not a JSON object (older contributions).
create or replace function public.rx_json_object(p_text text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare parsed jsonb;
begin
  if left(ltrim(coalesce(p_text, '')), 1) <> '{' then return '{}'::jsonb; end if;
  parsed := p_text::jsonb;
  return parsed;
exception when others then
  return '{}'::jsonb;
end;
$$;
revoke all on function public.rx_json_object(text) from public, anon, authenticated;

-- Bird type written on a prescription or contribution -> the app's codes; null when it is not clear.
create or replace function public.rx_bird_type(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when b.body ~ 'broiler' then 'broiler'
    when b.body ~ 'sonali' or position(trim(public.rx_plain_text('সোনালি')) in b.body) > 0 then 'sonali'
    when b.body ~ 'breeder' then 'breeder'
    when b.body ~ 'layer' then 'layer'
    when b.body ~ 'duck' then 'duck'
    when b.body ~ 'quail' then 'quail'
  end
  from (select public.rx_plain_text(p_text) as body) b;
$$;
revoke all on function public.rx_bird_type(text) from public, anon, authenticated;

-- Sign codes the apps read from the vet's or contributor's own words (dxSignLexicon.json). Codes only.
create or replace function public.rx_sign_codes(p_signs jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct s.code), '{}'::text[])
    from jsonb_array_elements_text(case when jsonb_typeof(p_signs) = 'array' then p_signs else '[]'::jsonb end) as s(code)
   where s.code ~ '^[a-z][a-z0-9_]{2,59}$';
$$;
revoke all on function public.rx_sign_codes(jsonb) from public, anon, authenticated;

-- Every name of every medicine in the medicine tables: active ingredient, its other names, trade names.
create or replace function public.rx_medicine_names()
returns table (name text, generic text, kind text, banned boolean)
language sql
stable
set search_path = ''
as $$
  with ingredient as (
    select a.id, a.generic_name, a.synonyms, b.banned,
           case when b.banned then 'antibiotic'
                else coalesce(
                  (select p.category from public.drug_products p
                    where p.antimicrobial_id = a.id and p.is_antimicrobial order by p.slug limit 1),
                  case when a.drug_class ilike '%coccid%' then 'anticoccidial' else 'antibiotic' end) end as kind
      from public.antimicrobials a
      cross join lateral (
        select exists (select 1 from public.regulatory_status r
                        where r.antimicrobial_id = a.id and r.jurisdiction like 'BD%' and r.status = 'banned') as banned
      ) b
     where a.is_antimicrobial
  )
  select distinct x.name, x.generic, x.kind, x.banned
    from (
      select public.rx_plain_text(n) as name, i.generic_name as generic, i.kind, i.banned
        from ingredient i cross join lateral unnest(array[i.generic_name] || i.synonyms) n
      union all
      select public.rx_plain_text(n), i.generic_name, coalesce(i.kind, p.category), coalesce(i.banned, false)
        from public.drug_products p
        left join ingredient i on i.id = p.antimicrobial_id
        cross join lateral unnest(p.trade_names) n
       where p.record_status = 'active'
    ) x
   where length(trim(x.name)) >= 4;
$$;
revoke all on function public.rx_medicine_names() from public, anon, authenticated;

-- One row per medicine, from people who agreed. Internal: nobody can call it directly.
-- source: 'app'        = treatment checks whose medicine the user said was given;
--         'vet'        = approved prescriptions (the medicine was prescribed; giving it is not confirmed).
--                        The vet or intern who wrote it agreed, and so did the farmer when one is linked;
--         'contribute' = contributions that a reviewer verified. A laboratory (AST) report is left out:
--                        its antibiotic was tested, not used.
-- With all sources together, a prescription that its farmer already answered for in the app (same
-- ingredient within 14 days) is counted once, as the answer.
create or replace function public.rx_use_rows(p_days integer, p_districts text[] default null, p_source text default 'all')
returns table (
  record_id uuid,
  user_id uuid,
  source text,
  used_month date,
  district text,
  production_type text,
  prescribed_by text,
  disease text,
  signs text[],
  medicine_kind text,
  generics text[],
  is_antibiotic boolean,
  banned boolean,
  days_given integer,
  birds integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with scope as (
    select now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 730)) as since,
           (select array_agg(lower(trim(d))) from unnest(coalesce(p_districts, '{}')) d where trim(d) <> '') as districts,
           coalesce(p_source, 'all') as wanted
  ),
  answered as materialized (
    select l.id as record_id, l.user_id, null::uuid as farmer_id, 'app'::text as source, l.created_at as at,
           l.district, l.production_type, coalesce(l.prescribed_by, 'unknown') as prescribed_by,
           l.target_disease as disease_text, '{}'::text[] as signs,
           case when x.is_banned then 'antibiotic'
                when m.item ->> 'match' = 'none' then 'not_in_database'
                when m.item ->> 'category' in ('antibiotic', 'anticoccidial', 'antipyretic_anti_inflammatory', 'respiratory_support', 'antiviral_immune_support', 'vitamin_mineral_gut_health') then m.item ->> 'category'
                else 'other' end as medicine_kind,
           case when cardinality(g.names) = 0 and x.is_banned then array['banned_other'] else g.names end as generics,
           x.is_banned or (m.item ->> 'match' is distinct from 'none' and m.item ->> 'category' = 'antibiotic') as is_antibiotic,
           x.is_banned as banned,
           case when u.item ->> 'days' ~ '^\d{1,2}$' then (u.item ->> 'days')::integer end as days_given,
           l.flock_size as birds
      from scope s
      join public.prescription_analysis_logs l on l.created_at >= s.since
      join public.profiles p on p.id = l.user_id and p.research_consent
      cross join lateral jsonb_array_elements(l.medicine_use) as u(item)
      cross join lateral (select case when u.item ->> 'index' ~ '^\d{1,2}$' then l.medicines -> (u.item ->> 'index')::integer end as item) m
      cross join lateral (select coalesce(m.item ->> 'status' = 'banned_bd', false) as is_banned) x
      -- Only names from the medicine table leave this function, never a typed name.
      cross join lateral (
        select coalesce(array_agg(distinct a.generic_name), '{}'::text[]) as names
          from jsonb_array_elements_text(case when jsonb_typeof(m.item -> 'generics') = 'array' and (x.is_banned or m.item ->> 'match' is distinct from 'none') then m.item -> 'generics' else '[]'::jsonb end) v
          join public.antimicrobials a on lower(a.generic_name) = lower(trim(v))
      ) g
     where s.wanted in ('all', 'app')
       and l.purpose = 'treatment'
       and l.use_status = 'given'
       and m.item is not null
  ),
  written as materialized (
    select r.id as record_id, r.created_by_id as user_id, f.farmer_id, 'vet'::text as source,
           coalesce(r.approved_at, r.created_at) as at,
           r.patient_flock_data ->> 'district' as district,
           public.rx_bird_type(r.patient_flock_data ->> 'birdType') as production_type,
           'registered_vet'::text as prescribed_by,
           r.diagnosis as disease_text,
           public.rx_sign_codes(r.patient_flock_data -> 'signCodes') as signs,
           m.ord,
           public.rx_plain_text(concat_ws(' ', m.item ->> 'genericName', m.item ->> 'tradeName', m.item ->> 'name')) as body,
           case when m.item ->> 'duration' ~ '^\d{1,2}$'
                then (m.item ->> 'duration')::integer * case when m.item ->> 'durationType' = 'Weeks' then 7 else 1 end end as days_given,
           case when replace(r.patient_flock_data ->> 'flockSize', ',', '') ~ '^\d{1,7}$'
                then replace(r.patient_flock_data ->> 'flockSize', ',', '')::integer end as birds
      from scope s
      join public.prescriptions r on r.status = 'approved' and coalesce(r.approved_at, r.created_at) >= s.since
      join public.profiles p on p.id = r.created_by_id and p.research_consent
      cross join lateral (
        select case when r.patient_flock_data ->> 'farmer_user_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                    then (r.patient_flock_data ->> 'farmer_user_id')::uuid end as farmer_id
      ) f
      cross join lateral jsonb_array_elements(case when jsonb_typeof(r.medications) = 'array' then r.medications else '[]'::jsonb end) with ordinality as m(item, ord)
     where s.wanted in ('all', 'vet')
       and (f.farmer_id is null or exists (select 1 from public.profiles q where q.id = f.farmer_id and q.research_consent))
    union all
    select c.id, c.user_id, null::uuid, 'contribute', c.created_at,
           n.note -> 'location' ->> 'district',
           public.rx_bird_type(n.note -> 'poultryBirdInformation' ->> 'speciesBreed'),
           case when c.topic = 'Farmer Self-Medication / OTC Usage' then 'self_medicated' else 'unknown' end,
           n.note ->> 'disease',
           public.rx_sign_codes(n.note -> 'signCodes'),
           1::bigint,
           public.rx_plain_text(c.antibiotic_name),
           null::integer,
           case when n.note -> 'poultryBirdInformation' ->> 'flockSize' ~ '^\d{1,7}$'
                then (n.note -> 'poultryBirdInformation' ->> 'flockSize')::integer end
      from scope s
      join public.clinical_submissions c on c.status = 'verified' and c.created_at >= s.since
      join public.profiles p on p.id = c.user_id and p.research_consent
      cross join lateral (select public.rx_json_object(c.notes) as note) n
     where s.wanted in ('all', 'contribute')
       and c.topic <> 'Bacterial Culture & AST Results'
       and trim(coalesce(c.antibiotic_name, '')) <> ''
  ),
  known as materialized (select k.* from public.rx_medicine_names() k),
  hits as materialized (
    select w.record_id, w.ord, k.name, k.generic, k.kind, k.banned
      from written w join known k on position(k.name in w.body) > 0
  ),
  -- "amoxicillin" inside "amoxicillin clavulanic acid" is not a second medicine.
  named as (
    select h.record_id, h.ord,
           coalesce(array_agg(distinct h.generic) filter (where h.generic is not null), '{}'::text[]) as generics,
           bool_or(h.kind = 'antibiotic') as is_antibiotic,
           bool_or(h.banned) as banned,
           min(h.kind) as kind
      from hits h
     where not exists (
       select 1 from hits longer
        where longer.record_id = h.record_id and longer.ord = h.ord
          and length(longer.name) > length(h.name) and position(h.name in longer.name) > 0)
     group by h.record_id, h.ord
  ),
  entries as (
    select a.* from answered a
    union all
    select w.record_id, w.user_id, w.farmer_id, w.source, w.at, w.district, w.production_type, w.prescribed_by,
           w.disease_text, w.signs,
           case when n.is_antibiotic then 'antibiotic' else coalesce(n.kind, 'not_in_database') end,
           coalesce(n.generics, '{}'::text[]),
           coalesce(n.is_antibiotic, false),
           coalesce(n.banned, false),
           w.days_given, w.birds
      from written w left join named n on n.record_id = w.record_id and n.ord = w.ord
     where trim(w.body) <> ''
  )
  select e.record_id, e.user_id, e.source,
         date_trunc('month', e.at at time zone 'Asia/Dhaka')::date,
         nullif(trim(e.district), ''),
         e.production_type, e.prescribed_by,
         public.rx_disease_slug(e.disease_text),
         e.signs, e.medicine_kind, e.generics, e.is_antibiotic, e.banned, e.days_given, e.birds
    from scope s
    join entries e on s.districts is null or lower(trim(e.district)) = any (s.districts)
   where not (e.source = 'vet' and e.farmer_id is not null and exists (
           select 1 from answered a
            where a.user_id = e.farmer_id and a.generics && e.generics
              and a.at between e.at - interval '14 days' and e.at + interval '14 days'));
$$;
revoke all on function public.rx_use_rows(integer, text[], text) from public, anon, authenticated;

-- Totals for the graphs: {"<section>": [{"key": …, "count": …}, …]}. count = treatments (records).
-- Sections about antibiotics: antibiotic, district, month, disease, sign, prescriber, bird, source, banned.
-- kind = every medicine kind; total = 'antibiotic' and 'all'; answer = what app users said after a check.
create or replace function public.rx_use_summary(p_days integer default 90, p_district text default null, p_source text default 'all')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with area as (select case when trim(coalesce(p_district, '')) = '' then null else array[p_district] end as districts),
  used as materialized (select r.* from area, public.rx_use_rows(p_days, area.districts, p_source) r),
  facts as (
    select 'antibiotic' as section, g as key, r.record_id, r.user_id from used r cross join lateral unnest(r.generics) g where r.is_antibiotic
    union all select 'banned', g, r.record_id, r.user_id from used r cross join lateral unnest(r.generics) g where r.banned
    union all select 'district', r.district, r.record_id, r.user_id from used r where r.is_antibiotic and r.district is not null
    union all select 'month', to_char(r.used_month, 'YYYY-MM'), r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'disease', coalesce(r.disease, 'not_said'), r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'sign', g, r.record_id, r.user_id from used r cross join lateral unnest(r.signs) g where r.is_antibiotic
    union all select 'prescriber', r.prescribed_by, r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'bird', r.production_type, r.record_id, r.user_id from used r where r.is_antibiotic and r.production_type is not null
    union all select 'source', r.source, r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'kind', r.medicine_kind, r.record_id, r.user_id from used r
    union all select 'total', 'antibiotic', r.record_id, r.user_id from used r where r.is_antibiotic
    union all select 'total', 'all', r.record_id, r.user_id from used r
    union all
    select 'answer', coalesce(l.use_status, 'not_answered'), l.id, l.user_id
      from area, public.prescription_analysis_logs l
      join public.profiles p on p.id = l.user_id and p.research_consent
     where l.purpose = 'treatment'
       and coalesce(p_source, 'all') in ('all', 'app')
       and l.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 730))
       and (area.districts is null or lower(trim(l.district)) = lower(trim(area.districts[1])))
  ),
  cells as (
    select f.section, f.key, count(distinct f.record_id)::integer as n
      from facts f
     group by f.section, f.key
    having count(distinct f.user_id) >= 3
  )
  select coalesce(jsonb_object_agg(s.section, s.items), '{}'::jsonb)
    from (
      select c.section, jsonb_agg(jsonb_build_object('key', c.key, 'count', c.n) order by c.n desc, c.key) as items
        from cells c group by c.section
    ) s;
$$;
revoke all on function public.rx_use_summary(integer, text, text) from public;
grant execute on function public.rx_use_summary(integer, text, text) to anon, authenticated;

-- The team's export (service role or an admin account), delivered through approved data access
-- requests like dx_research_export: month x district x medicine x source x who gave it, at least 3 users.
create or replace function public.rx_use_export(p_days integer default 90, p_districts text[] default null)
returns table (
  month_start date,
  district text,
  source text,
  medicine_kind text,
  generic text,
  prescribed_by text,
  banned boolean,
  treatments integer,
  users integer,
  median_days numeric,
  birds_treated bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (coalesce(auth.jwt() ->> 'role', '') = 'service_role' or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin') then
    raise exception 'Research data is delivered by the PoultryMedix team. Please submit a data access request.';
  end if;
  return query
  select r.used_month, coalesce(r.district, 'not_said'), r.source, r.medicine_kind, coalesce(g.name, 'not_named'), r.prescribed_by, r.banned,
         count(distinct r.record_id)::integer,
         count(distinct r.user_id)::integer,
         round((percentile_cont(0.5) within group (order by r.days_given))::numeric, 1),
         round(sum(r.birds), -2)::bigint -- nearest 100, so one flock cannot be worked out
    from public.rx_use_rows(p_days, p_districts, 'all') r
    left join lateral unnest(r.generics) as g(name) on true
   group by 1, 2, 3, 4, 5, 6, 7
  having count(distinct r.user_id) >= 3
   order by 1 desc, 2, 8 desc, 5;
end;
$$;
revoke all on function public.rx_use_export(integer, text[]) from public, anon, authenticated;
grant execute on function public.rx_use_export(integer, text[]) to service_role;

-- Disease counts (outbreak map and research file): same three sources, same consent rule -------------
-- One row per case. match_level: the app's level, 'vet_diagnosis' or 'reported'.
-- With all sources together, an app result that a vet diagnosed as the same disease for the same farmer
-- within 14 days is counted once, as the vet's diagnosis.
create or replace function public.dx_case_rows(p_days integer, p_source text default 'all')
returns table (
  record_id uuid,
  user_id uuid,
  source text,
  at timestamptz,
  district text,
  species text,
  age_days integer,
  flock_size integer,
  disease_slug text,
  match_level text,
  has_image boolean,
  ai_used boolean,
  notifiable boolean,
  escalated boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with scope as (
    select now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 730)) as since, coalesce(p_source, 'all') as wanted
  ),
  vet as materialized (
    select r.id, r.created_by_id, f.farmer_id, coalesce(r.approved_at, r.created_at) as at,
           r.patient_flock_data as flock, public.rx_disease_slug(r.diagnosis) as slug
      from scope s
      join public.prescriptions r on r.status = 'approved' and coalesce(r.approved_at, r.created_at) >= s.since
      join public.profiles p on p.id = r.created_by_id and p.research_consent
      cross join lateral (
        select case when r.patient_flock_data ->> 'farmer_user_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                    then (r.patient_flock_data ->> 'farmer_user_id')::uuid end as farmer_id
      ) f
     where s.wanted in ('all', 'vet')
       and (f.farmer_id is null or exists (select 1 from public.profiles q where q.id = f.farmer_id and q.research_consent))
  )
  select l.id, l.user_id, 'app'::text, l.created_at, nullif(trim(l.district), ''), l.species::text, l.age_days::integer, l.flock_size::integer,
         l.differentials -> 0 ->> 'slug', l.differentials -> 0 ->> 'level', l.has_image, l.ai_used,
         coalesce('notifiable_suspected' = any (l.alerts), false), l.escalated_at is not null
    from scope s
    join public.smart_diagnosis_logs l on l.created_at >= s.since
    join public.profiles p on p.id = l.user_id and p.research_consent
   where s.wanted in ('all', 'app')
     and not l.is_local_test
     and l.differentials -> 0 ->> 'slug' is not null
     and not exists (
       select 1 from vet v
        where v.farmer_id = l.user_id and v.slug = l.differentials -> 0 ->> 'slug'
          and v.at between l.created_at - interval '14 days' and l.created_at + interval '14 days')
  union all
  select v.id, v.created_by_id, 'vet', v.at, nullif(trim(v.flock ->> 'district'), ''), public.rx_bird_type(v.flock ->> 'birdType'),
         case when v.flock ->> 'age' ~ '^\d{1,4} days$' then split_part(v.flock ->> 'age', ' ', 1)::integer end,
         case when replace(v.flock ->> 'flockSize', ',', '') ~ '^\d{1,7}$' then replace(v.flock ->> 'flockSize', ',', '')::integer end,
         v.slug, 'vet_diagnosis', false, false, false, false
    from vet v
   where v.slug is not null and v.slug <> 'other'
  union all
  select c.id, c.user_id, 'contribute', c.created_at, nullif(trim(n.note -> 'location' ->> 'district'), ''),
         public.rx_bird_type(n.note -> 'poultryBirdInformation' ->> 'speciesBreed'), null::integer,
         case when n.note -> 'poultryBirdInformation' ->> 'flockSize' ~ '^\d{1,7}$' then (n.note -> 'poultryBirdInformation' ->> 'flockSize')::integer end,
         d.slug, 'reported', cardinality(c.attachment_paths) > 0, false, false, false
    from scope s
    join public.clinical_submissions c on c.status = 'verified' and c.created_at >= s.since
    join public.profiles p on p.id = c.user_id and p.research_consent
    cross join lateral (select public.rx_json_object(c.notes) as note) n
    cross join lateral (select public.rx_disease_slug(n.note ->> 'disease') as slug) d
   where s.wanted in ('all', 'contribute')
     and d.slug is not null and d.slug <> 'other';
$$;
revoke all on function public.dx_case_rows(integer, text) from public, anon, authenticated;

-- Older app versions send only p_days and get all sources.
drop function if exists public.dx_outbreak_summary(integer);
create or replace function public.dx_outbreak_summary(p_days integer default 30, p_source text default 'all')
returns table (
  district text,
  disease_slug text,
  cases integer,
  reporters integer,
  escalated integer,
  likely integer,
  last_report date
)
language sql
stable
security definer
set search_path = ''
as $$
  select min(c.district),
         c.disease_slug,
         count(*)::integer as cases,
         count(distinct c.user_id)::integer,
         count(*) filter (where c.escalated)::integer,
         count(*) filter (where c.match_level in ('likely', 'vet_diagnosis'))::integer,
         max(c.at)::date
    from public.dx_case_rows(least(coalesce(p_days, 30), 180), p_source) c
   where c.district is not null
     and c.match_level in ('likely', 'possible', 'vet_diagnosis', 'reported')
   group by lower(c.district), c.disease_slug
  having count(distinct c.user_id) >= 3
   order by cases desc;
$$;
revoke all on function public.dx_outbreak_summary(integer, text) from public;
grant execute on function public.dx_outbreak_summary(integer, text) to anon, authenticated;

drop function if exists public.dx_research_export(integer, text[]);
create or replace function public.dx_research_export(p_days integer default 90, p_districts text[] default null)
returns table (
  week_start date,
  district text,
  source text,
  species text,
  age_band text,
  flock_band text,
  disease_slug text,
  match_level text,
  cases integer,
  reporters integer,
  with_photo integer,
  ai_used integer,
  notifiable_alerts integer,
  escalated integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  wanted text[] := (select array_agg(lower(trim(d))) from unnest(coalesce(p_districts, '{}')) d where trim(d) <> '');
begin
  if not (coalesce(auth.jwt() ->> 'role', '') = 'service_role' or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin') then
    raise exception 'Research data is delivered by the PoultryMedix team. Please submit a data access request.';
  end if;
  return query
  select b.wk, min(b.district), b.source, b.species_key, b.age_band, b.flock_band, b.disease_slug, b.match_level,
         count(*)::integer,
         count(distinct b.user_id)::integer,
         count(*) filter (where b.has_image)::integer,
         count(*) filter (where b.ai_used)::integer,
         count(*) filter (where b.notifiable)::integer,
         count(*) filter (where b.escalated)::integer
    from (
      select c.*, date_trunc('week', c.at)::date as wk,
             coalesce(c.species, 'unknown') as species_key,
             case when c.age_days is null then 'unknown'
                  when c.age_days < 8 then '0-7 d'
                  when c.age_days < 22 then '8-21 d'
                  when c.age_days < 43 then '22-42 d'
                  when c.age_days < 140 then '43-139 d'
                  else '140+ d' end as age_band,
             case when c.flock_size is null then 'unknown'
                  when c.flock_size < 100 then '<100'
                  when c.flock_size < 1000 then '100-999'
                  when c.flock_size < 5000 then '1000-4999'
                  else '5000+' end as flock_band
        from public.dx_case_rows(coalesce(p_days, 90), 'all') c
       where c.district is not null
         and (wanted is null or lower(c.district) = any (wanted))
    ) b
   group by b.wk, lower(b.district), b.source, b.species_key, b.age_band, b.flock_band, b.disease_slug, b.match_level
  having count(distinct b.user_id) >= 3
   order by 1 desc, 2, 7;
end;
$$;
revoke all on function public.dx_research_export(integer, text[]) from public, anon, authenticated;
grant execute on function public.dx_research_export(integer, text[]) to service_role;

-- A research request says which ethics committee allowed the study (or that approval is on its way).
alter table public.data_access_requests add column if not exists ethics_approval text
  check (char_length(ethics_approval) <= 160);

comment on function public.rx_use_summary(integer, text, text) is
  'Medicine-use graphs from app answers, vet prescriptions and verified contributions; people who agreed only, groups below 3 people left out.';
comment on function public.rx_use_export(integer, text[]) is
  'Medicine-use research export, team-only (service role or admin), people who agreed only, k >= 3.';
comment on function public.dx_outbreak_summary(integer, text) is
  'Suspected diseases per district from app diagnoses, vet prescriptions and verified contributions; people who agreed only, k >= 3.';
comment on function public.dx_research_export(integer, text[]) is
  'Disease research export, team-only (service role or admin), people who agreed only, k >= 3.';

notify pgrst, 'reload schema';
