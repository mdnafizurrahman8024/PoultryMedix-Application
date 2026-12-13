# PoultryMedix

A mobile-first poultry health app built with React and Vite.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set the Supabase values, `VITE_OPENWEATHER_API_KEY`, and server-only `GEMINI_API_KEY`. The Teachable Machine model URL is already configured in the example.
3. Start the development server with `npm run dev`.

The Supabase publishable/anon key, OpenWeather key, and Teachable Machine model URL are used in the browser. The Gemini key is read only by the Node API server and must never use a `VITE_` prefix. Never put a Supabase service-role key in a `VITE_` variable, and restrict the OpenWeather key to the app's allowed origins. Supabase Authentication powers password sign-in, phone OTP, and account registration. The dashboard requests browser geolocation permission to fetch current weather, UV index, and the nearest location.

`npm run dev` starts Vite and the AI gateway (`server/index.js`). In production, build the frontend and run `npm start` with `NODE_ENV=production` to serve the frontend and API from the same Node process.

### AI gateway security

- `GEMINI_API_KEY` lives only on the server and is sent to Google in the `x-goog-api-key` header. It must never use a `VITE_` prefix or be passed to Flutter with `--dart-define` (APK values are extractable). In Google Cloud, restrict the key to the Generative Language API and to the server's IP, and set a budget alert.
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

## Veterinary data features

Apply `supabase/migrations/202610100001_veterinary_data.sql` to the configured Supabase project before using the Data Hub or AMR map. The migration creates the authenticated `clinical_submissions` table, a private `clinical-submissions` Storage bucket, owner/officer RLS policies, and aggregate RPCs. Configure DLS/veterinary officer roles in Supabase **app metadata** (`dls_officer` or `vet_officer`); client-editable user metadata is not used for authorization. New contributions remain pending until an authorized officer changes their status to `verified`. The map only returns rounded location cells with at least five distinct contributors per displayed antimicrobial grouping.

Apply `supabase/migrations/202610100002_clinical_flock_logs.sql` after the veterinary-data migration to enable the separate Clinical Log. It creates private flock records with row-level security limited to the owning authenticated user; these personal treatment records are not research submissions and do not feed the AMR map. The Clinical Log's **Export PDF report** button opens a print-ready report in a new tab; select **Save as PDF** in the browser's print dialog. Pop-ups must be allowed for this action.

The Data Hub accepts the fixed seven clinical topics and stores uploaded media privately. Location is not included unless the contributor explicitly opts in; opted-in coordinates are rounded to two decimal places. The map uses OpenStreetMap tiles, whose service receives map-tile requests. Review and accept the applicable OpenStreetMap tile usage policy before production deployment.

Prescription scanning sends the image or PDF to the authenticated gateway, which reads medicine names with Gemini and returns withdrawal-period text only when it is found in the Supabase reference corpus, with its source. Unknown periods are reported as not found and are never guessed. A structured, vet-reviewed Bangladesh drug database replaces this in Phase 1.

## Language

The app provides a shared `LanguageProvider` with English (`en`) and Bengali (`bn`) translations. Use `useLanguage()` to access the selected language, `setLanguage`, and the `t(key)` translation function. The selected language also updates the document's `lang` attribute.

## Checks

- `npm run lint`
- `npm run build`
