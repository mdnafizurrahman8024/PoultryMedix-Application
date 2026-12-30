# PoultryMedix

A mobile-first poultry health app built with React and Vite.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set the Supabase values, `VITE_OPENWEATHER_API_KEY`, and server-only `GEMINI_API_KEY`. The photo model needs no setting: it is served from `public/models/vision` (see `docs/VISION_MODEL.md`).
3. Start the development server with `npm run dev`.

The Supabase publishable/anon key and the OpenWeather key are used in the browser. The Gemini key is read only by the Node API server and must never use a `VITE_` prefix. Never put a Supabase service-role key in a `VITE_` variable, and restrict the OpenWeather key to the app's allowed origins. Supabase Authentication powers password sign-in, phone OTP, and account registration. The dashboard requests browser geolocation permission to fetch current weather, UV index, and the nearest location.

`npm run dev` starts Vite and the AI gateway (`server/index.js`). In production, build the frontend and run `npm start` with `NODE_ENV=production` to serve the frontend and API from the same Node process.

### AI gateway security

- `GEMINI_API_KEY` lives only on the server and is sent to Google in the `x-goog-api-key` header. It must never use a `VITE_` prefix or be passed to Flutter with `--dart-define` (APK values are extractable). In Google Cloud, restrict the key to the Generative Language API and to the server's IP, and set a budget alert.
- `VERTEX_API_KEY` (optional) is a Google Cloud / Vertex AI key. With both keys set the server asks `GEMINI_API_KEY` (free) first and moves to Vertex (paid) by itself when the free quota is used up, the key is refused, a model is missing or the answer is too slow. `AI_FIRST_KEY=vertex` turns the order round. Book-search vectors always use `GEMINI_API_KEY`. `npm run check:gemini` shows which key and model work, without printing a key. Both apps use this one server, so neither app needs a change or a new key.
- Every AI route (`/api/diagnose`, `/api/chat`, `/api/prescription-scan`) requires `Authorization: Bearer <Supabase access token>` in production (`npm start`). There is no proxy path.
- The AI access level (farmer / vet student / registered vet) is read from the caller's `profiles.role`, not from the request body.
- Each user gets 60 AI requests per Bangladesh day (`public.consume_ai_quota`, migration `202612130001_ai_requests_quota.sql`) plus a 10-per-minute burst limit, to stop bots. Until that migration is applied the server falls back to an in-memory counter and logs a warning.
- **Local Dev Guest (login-free testing):** with `npm run dev` (which sets `NODE_ENV=development`), *Continue as Guest (Dev Mode)* opens the app without signing in and shows the role switcher (Farmer / Vet Student / Intern / Registered Vet). AI calls then send `x-pm-dev-guest: 1`; the gateway accepts it only in development and only from loopback or a private LAN address. Vite strips this code from production builds, and the Flutter equivalent needs a debug build pointed at a local `API_BASE_URL`. Never serve the public site with `npm run dev`.
- **Guest Preview (production):** *Continue as Guest* lets anyone browse the app; diagnosis, prescription scanning, telemedicine booking and Data Hub uploads ask the visitor to sign in or create an account.
- The development role switcher also appears for the admin account on the Vite dev server (`src/lib/devAccess.js`).
- Feature flags live in `src/config/features.js` (Flutter: `lib/core/features.dart`). `ENABLE_AI_DIAGNOSTIC = false` hides the floating AI Diagnostic chat; its code is kept.
- Prescription withdrawal lookup: DGDA-banned drugs (colistin, nitrofurans, chloramphenicol) are always shown as **BANNED (DGDA)**; otherwise the Supabase knowledge base is searched, then free official references (FDA-approved animal drug labels via NLM DailyMed, and PubMed E-utilities) from a fixed host allowlist, shown with an *Online Reference — Pending Vet Verification* badge and a jurisdiction tag; otherwise “No confirmed withdrawal period found”. Set `NCBI_API_KEY` (optional, free) to raise PubMed rate limits.

AI output is informational and not a veterinary diagnosis.

The dashboard includes editable guideline notes/image placeholders, local notice search, a local profile/settings dialog, and an emergency information dialog. Profile preferences, notification toggles, feedback, and the uploaded profile image are stored only in the current browser; notification delivery and feedback submission need a backend integration.

## Knowledge base (Phase 1)

Migrations `202612140001_phase1_knowledge_base.sql` (schema) and `202612140002_phase1_seed_bd_medicines.sql` (seed) create the single source of truth: `evidence_sources`, `antimicrobials`, `drug_products`, `withdrawal_periods`, `regulatory_status`, `diseases`, `antimicrobial_indications`, `withdrawal_lookup_queue`, `ml_model_registry`, the `antimicrobial_withdrawal_summary` view and structured epidemiological columns on `prescription_analysis_logs` (de-identified CSV export through the `prescription_analysis_export` view). Reference tables are public-read and editable only by `admin` / `dls_officer` accounts.

The seed and the offline snapshots (`src/data/knowledgeBaseSnapshot.json`, Flutter `assets/data/kb_snapshot.json`) are generated together from `Bangladesh_Valid_Poultry_Medicine_List.docx` and `Poultry_Antibiotics_BD_Standard_Corrected.xlsx`:

```
python scripts/build_phase1_seed.py --docx <medicine list .docx> --xlsx <antibiotic standard .xlsx> --flutter <flutter repo>
npx supabase@latest db push --remote
```

Colistin, nitrofurans and chloramphenicol are stored as BANNED (DGDA). Seeded rows have `jurisdiction = 'BD-DGDA/DLS'`, empty `verified_by` and a `review_due` date for veterinary sign-off.

## Prescription OCR, manual drug search & withdrawal audit (Phase 2)

Gateway routes (sign-in required; `server/rxRoutes.js`):

- `POST /api/rx/extract`: prescription image/PDF → Gemini OCR → **deterministic** match of each name against the knowledge base (exact trade name → exact generic/synonym/salt → combination → one unambiguous near-spelling; AI generic suggestions only for unmatched names, flagged) → withdrawal audit.
- `POST /api/rx/withdrawal`: one typed brand or generic name → the same match and audit (no AI call).
- `POST /api/prescription-scan`: legacy alias of `/api/rx/extract` with the flock context optional (older app builds).

Both require the flock context `{ prescribedBy, productionType, targetDisease, location? }`: prescriber type (`registered_vet`, `quack_village_practitioner`, `self_medicated`, `pharmacy_feed_dealer`), disease / signs, bird type (`broiler`, `layer_laying`, `layer_non_laying`, `breeder`, `sonali`, `duck`, `quail`) and an optional location (GPS, map pin, profile, or Upazila Livestock Office / union pick; stored to about 110 m and exported rounded to about 1 km). No veterinarian name or registration number is collected.

Audit tiers: BANNED (DGDA) from `regulatory_status` (plus a name-pattern safety net for colistin, nitrofurans, chloramphenicol) → Bangladesh baseline rows in `withdrawal_periods`, with layer egg rules by production type → Supabase document evidence → free official references (DailyMed / US-FDA labels, PubMed; allowlisted hosts) marked “Online Reference — Pending Vet Verification” → “no confirmed withdrawal period”. Gaps and unknown names are queued in `withdrawal_lookup_queue` in the background. The gateway is the single writer of `prescription_analysis_logs` (with the context and alerts), using the caller's own token under RLS.

The matcher and audit are one pure module, `src/lib/rxAudit.js`, used by the server (live Supabase data, refreshed every 10 minutes, falling back to the bundled snapshot) and by the web app offline (`src/lib/knowledgeBase.js`). The Flutter app has a Dart port (`lib/features/rxscan/rx_audit.dart`); both run the same golden cases (`npm test`, `flutter test`). Replacing the seed data or ML weights needs no code change: regenerate the seed and snapshots with `scripts/build_phase1_seed.py` and push the migration.

The in-app User manual (profile menu) is role-specific (Farmer, Vet student, Intern vet, Registered vet) in English and Bangla; update the `rm_*` keys after every phase.

## Confirmation step & safe-to-sell dates (Phase 3, web)

- `POST /api/rx/extract` with `confirmFirst: true` returns the lines the scan read with a preview of each match, without auditing or logging. The user corrects the names on the confirmation screen, then `POST /api/rx/confirm` audits and logs them (no AI call, so no daily AI quota; sign-in and burst limit still apply, as for `/api/rx/withdrawal`).
- Each row shows the matched brand and its generic (`Matched Brand: Doxivet → Generic: Doxycycline`) or the generic. A brand is never shown as a misspelling of its generic. Unclear or misspelled names get one-tap suggestions from the local database (`suggestMedicines` / `previewMatch` in `src/lib/rxAudit.js`) and, when the name is not in it, from US NLM RxNorm and openFDA (`server/onlineNameLookup.js`, also `POST /api/rx/suggest`). Bangladesh DGDA has no public API. An accepted online brand is audited through its generic with the `online_resolved_name` warning.
- The “When is it safe to sell?” card (`computeWithdrawalDates`) adds the upper end of each BD range to the last dose date and takes the latest date across the prescription; banned / prohibited rows give no date.

## Smart Disease Diagnosis (Phase 5, web + Android)

- Image relevance guardrail, strictest first: (1) on-device pixel gate (blank / tiny / document / grayscale photos are refused before any model runs); (2) on-device model guardrail (top result ≥ 80 % and ≥ 15 points ahead, distribution not flat), otherwise no percentages are shown; (3) `POST /api/dx/analyze` asks Gemini whether the photo shows a clear live bird / flock, droppings or a necropsy lesion **before** any diagnostic reasoning. Anything else is refused politely in EN / BN with photo tips and no disease scores.
- Accepted inputs are combined deterministically (`src/lib/dxPipeline.js`): clinical-sign matches, the accepted image result and the AI's support level give differentials limited to the Supabase `diseases` table (Likely / Possible / Less likely; match scores, not probabilities), EN / BN biosecurity alerts (suspected Avian Influenza / Newcastle → isolate and report to ULO / DLS 16358; sudden deaths; nervous signs; zoonotic risk), the Registered-Vet disclaimer and one-tap Telemedicine escalation. Written signs that match the built-in index need no Gemini call.
- Each run writes a de-identified row to `smart_diagnosis_logs` (no photos; owner-only insert / select, no client updates). Audio diagnosis stays behind the temporary training notice.
- Tests use a mocked Gemini (`tests/dxPipeline.golden.test.js`); no live AI calls.

## Grounded disease reference and citations (Phase 6, web + Android)

- **Local database first.** `diseases` now carries a structured EN / BN reference (cause, spread, signs, post-mortem findings, farm actions, prevention, when to call a vet), similar-looking diseases, `report_urgently`, `zoonotic` and a `review_status` (`draft` → `vet_verified`, with reviewer and due date). It is linked through `disease_sources` (with page numbers) to the curated library in `evidence_sources`: WOAH Terrestrial Manual chapters, MSD Veterinary Manual pages, DLS STG Bangladesh 2022, AAAP Avian Disease Manual, FAO manuals and others listed in `scripts/reference_manifest.json`. Farm actions never name antibiotics or doses. Entries stay labelled **Draft** until a Registered Vet verifies them.
- Rebuild after editing `src/data/diseaseReference.json`: `node scripts/reference_library.mjs coverage` (which pages of which book cover each disease), then `python scripts/build_disease_reference.py` (migration + `src/data/diseaseReferenceSnapshot.json` offline bundle; copy it to the Android app as `assets/data/disease_reference.json`).
- `POST /api/dx/evidence` (signed in, **no AI quota**): reference + numbered sources: library pages, passages from the ingested books (`documents`), and PubMed reviews from NCBI E-utilities whose PMIDs `esummary` confirmed (poultry-disease MeSH, oncology excluded, 24 h cache).
- `POST /api/dx/explain` (AI quota, one Gemini call, EN + BN together, opt-in button): the model may cite only the server's `[n]` evidence; `verifyCitations()` strips any other marker and reports how many were removed (the Android app re-checks too).
- The result report's guidance now comes from the reference (no background Gemini call on every diagnosis).
- **Reference books → vector store:** `node scripts/ingest_reference_library.mjs --dry-run` parses the tier-1/2 PDFs into page-aware chunks (about 2,400 chunks, ~48 batch requests). A real run needs `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in `.env`, uses batched `gemini-embedding-001` (768-d) with pauses and 429 back-off, stores `{source_code, book_name, page}` metadata, skips sources already stored and supports `--source CODE`, `--source-type TYPE` and `--replace` (see the two-tier section below).
- Web of Science is not used (subscription only). Tests: `tests/dxEvidence.golden.test.js` (mocked Gemini and NCBI).

## Two-tier knowledge base and role-adaptive answers

- **Tier 1 — PoultryMedix Reference Book** (`source_type = 'pmedix_ref_book'`, code `PMEDIX-REF-BOOK`): the in-app reference and the primary local source. Until the compiled book file is set in `scripts/reference_manifest.json` (`file`), the structured EN/BN reference (`src/data/diseaseReference.json`) is ingested as its draft edition, one passage per disease and language. It is always evidence `[1]`.
- **Tier 2 — supporting sources** in `evidence_sources` / `documents`: `textbook` (MSD, DLS STG, MAAIF guidelines…), `research_paper` (Bangladesh studies) and `verified_online` (WOAH, WHO, FAO, AAAP, NCBI-confirmed PubMed). `evidence_sources.kb_tier` is a generated column (1 for the book, else 2). Full commercial textbooks are not ingested without a licence, because `documents` is publicly readable.
- Ingest: `node scripts/ingest_reference_library.mjs [--dry-run] [--source CODE,CODE] [--source-type TYPE,TYPE] [--replace] [--limit N]`. `--replace --source-type pmedix_ref_book` re-ingests one tier after a new edition. A real run needs `SUPABASE_SERVICE_ROLE_KEY` in `.env` (server-side only).
- **Role-adaptive answers.** The server decides the mode from the verified profile role: **farmer** mode gives plain EN/BN farm steps, biosecurity and prevention (no drug names, no jargon); **clinical** mode (vet student, intern, Registered Vet) adds pathophysiology, differential diagnosis, post-mortem lesion correlations and confirmatory tests. Every field is citation-checked (Bangla-digit markers included).

## Outbreak map, ULO / DLS 16358 escalation and research export (Phase 7, web + Android)

- Migration `202612180002_phase7_outbreak_escalation_export.sql`: `smart_diagnosis_logs.escalated_at` / `escalation_channel`, and three security-definer functions. Clients never read other users' rows.
  - `dx_outbreak_summary(p_days)` (anon + signed in): suspected diseases (top differential Likely / Possible) by district, returned only when **at least 3 different users** reported them.
  - `mark_dx_escalated(p_log_id, p_channel)` (signed in, owner only, first channel wins): `dls_16358`, `ulo` or `telemedicine`. `/api/dx/analyze` now returns `logId` for this.
  - `dx_research_export(p_days, p_districts)`: weekly counts by district, species, age band and flock band; no ids, free text or photos; k ≥ 3. Since `202612190001` it is **team-only** (service role / admin) and is delivered through data access requests.
- Diagnosis result: **Report this outbreak** bar — call 16358, find the ULO, send an anonymized SMS / share. The report has flock facts, district and suspected diseases only.
- Outbreak map: **Community outbreak reports** layer and list; **Request research data** for vet roles and DLS officers (`data_access_requests`, reviewed and delivered by the team with `scripts/data_access_requests.mjs`; CSV stays RFC 4180, formula-safe, UTF-8 BOM). See [docs/DATA_ACCESS.md](docs/DATA_ACCESS.md), including the citation placeholder.
- **Temporary local-test bypass (pre-release only):** on the local dev server a Dev Guest can mark cases reported and file data requests without signing in; rows are flagged as test data. Switch it off before release: see [docs/LOCAL_TEST_BYPASS.md](docs/LOCAL_TEST_BYPASS.md).
- Tests: `tests/outbreak.golden.test.js`; Android `test/outbreak_report_test.dart`.

## Veterinary data features

Apply `supabase/migrations/202610100001_veterinary_data.sql` to the configured Supabase project before using the Data Hub or AMR map. The migration creates the authenticated `clinical_submissions` table, a private `clinical-submissions` Storage bucket, owner/officer RLS policies, and aggregate RPCs. Configure DLS/veterinary officer roles in Supabase **app metadata** (`dls_officer` or `vet_officer`); client-editable user metadata is not used for authorization. New contributions remain pending until an authorized officer changes their status to `verified`. The map only returns rounded location cells with at least five distinct contributors per displayed antimicrobial grouping.

Apply `supabase/migrations/202610100002_clinical_flock_logs.sql` after the veterinary-data migration to enable the separate Clinical Log. It creates private flock records with row-level security limited to the owning authenticated user; these personal treatment records are not research submissions and do not feed the AMR map. The Clinical Log's **Export PDF report** button opens a print-ready report in a new tab; select **Save as PDF** in the browser's print dialog. Pop-ups must be allowed for this action.

The Data Hub accepts the fixed seven clinical topics and stores uploaded media privately. Location is not included unless the contributor explicitly opts in; opted-in coordinates are rounded to two decimal places. The map uses OpenStreetMap tiles, whose service receives map-tile requests. Review and accept the applicable OpenStreetMap tile usage policy before production deployment.

## Language

The app provides a shared `LanguageProvider` with English (`en`) and Bengali (`bn`) translations. Use `useLanguage()` to access the selected language, `setLanguage`, and the `t(key)` translation function. The selected language also updates the document's `lang` attribute.

## Checks

- `npm run lint`
- `npm run build`
- `npm test` (golden cases: banned drugs, layer restrictions, unknown drugs)
