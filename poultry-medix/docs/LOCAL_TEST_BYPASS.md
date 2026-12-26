# Temporary local-test bypass (pre-release only)

> **Status: ON for local testing.** It must be switched **off** before any app store or public release.
> It never works in a production build or on a production server, even while the flags below are on.

While PoultryMedix is only running on this PC, you can test the flows that normally need an account
without signing in, as a **Dev Guest** ("Continue as Guest (Dev Mode)"):

| Flow | How it works without sign-in |
| --- | --- |
| Smart Diagnosis → **Mark as reported** (ULO / DLS 16358) | The local gateway saves the result as a test log and returns its id; marking it as reported goes through `/api/local-test/dx-escalate`. |
| **Request research data** (submit, *My requests*, withdraw) | The form shows a yellow "Local test mode" notice and goes through `/api/local-test/data-requests/*`. |
| **MFS / bank payments** (consultation fee, paid course) | Dev Guest payments live in the gateway's memory only (nothing is written to `telemedicine_payments` or `verified_mfs_inbox`) and are gone when the server restarts. "Dev: simulate payment SMS" posts a test SMS to `/api/local-test/mfs-sms`, which goes through the same parser and matching as the real SMS webhook (see `docs/MFS_PAYMENTS.md`). |
| **Every mode in one tap** | Home shows a bar with the four roles (farmer, vet student, intern vet, registered vet), on the web and on the phone. No photo, no approval and no warning. *Settings → My roles* also starts with all four approved. |
| **The real "ask for a role" path** | Withdraw a role under *Settings → Account checks → Approved*; *My roles* then shows the request form, the waiting state and the refusal reason. Nothing is sent to the server. |
| Team script `node scripts/data_access_requests.mjs list` | Always worked without app sign-in (it uses the server key from `.env`); test requests are tagged `[LOCAL TEST]`. |

## When it is active

All of these must be true at the same time:

1. **Server:** `NODE_ENV=development` (`npm run dev`), and `PM_LOCAL_TEST_BYPASS` is not `off` / `0` / `false`.
   A production `npm start` never enables it.
2. **Server:** the caller is a Dev Guest request from this PC or the private LAN (`x-pm-dev-guest: 1`,
   checked against the real network address, not a forwarded header), and `SUPABASE_SERVICE_ROLE_KEY`
   is set. The service key stays on the server and is never sent to the apps.
3. **Web:** `LOCAL_TEST_BYPASS = true` in `src/lib/devAccess.js`, and the page is served by the Vite
   dev server from localhost / LAN (`import.meta.env.DEV`, which is `false` in production builds).
4. **Android:** `DevAccess.localTestBypass = true` in `lib/core/dev_access.dart`, a **debug** build
   or **profile** build (`kReleaseMode` is `false`; it is `true` only in release builds), and `API_BASE_URL` pointing at this PC / LAN.

Signed-in users always use their own session; the bypass only applies to people who are not signed in.

### Android: every feature without sign-in (Dev Guest sandbox)

In the Android app a Dev Guest is never asked to sign in while the bypass is on. Features that save to
the database (add a clinic, Contribute / Data Hub, handbook contributions, profile, Clinical Log, Vet
Circle posts, prescriptions, notices, points, seminars) save to a **sandbox kept on the phone**
(`lib/core/dev_sandbox.dart`) instead: nothing is sent to the server or the database, a toast says
"Dev Mode test: saved on this phone only", and it stays after the app is closed (until the app data is cleared). Sandbox payments go
through the local gateway's sandbox checkout as before. The code paths are marked
`TEMPORARY LOCAL-TEST BYPASS`.

**Fast daily test build.** Dev Guest works in debug **and profile** builds (never in release). A profile
build is compiled ahead of time, so it starts as fast as the store app and shows the launch animation
smoothly; a debug build takes several seconds to start:

```
flutter build apk --profile --dart-define-from-file=<env copy with API_BASE_URL=http://127.0.0.1:8787>
adb install -r build/app/outputs/flutter-apk/app-profile.apk
```

## What is protected

- Every row it creates is flagged `is_local_test = true`, has **no account** (`user_id` is null) and
  carries a local tester key. The database only lets the server's service role create such rows,
  and signed-in users can never set the flag (migration `202612190003_local_test_bypass.sql`).
- App users can't see test rows: the "own rows only" rules never match a row with no account.
- Test rows are **excluded** from the community outbreak map (`dx_outbreak_summary`) and from research
  data (`dx_research_export`). Anonymization, k ≥ 3 and spreadsheet formula neutralization are unchanged.
- The Gemini key and the service key stay on the server.

## Testing on an Android phone

Verified on a Samsung Galaxy A53 (Android 16) on 14 Dec 2026: Dev Guest → Smart Diagnosis → "Find my ULO"
(recorded), dev role → Registered Vet → Outbreak Map → request sent (test-only message) → withdrawn.

1. Phone: turn on USB debugging and connect it; `adb devices` should list it.
2. PC: start the dev gateway (`npm run dev`, or the API alone on a spare port) and forward the port to the
   phone over USB, e.g. `adb reverse tcp:8787 tcp:8787`.
3. Use a copy of `env.json` whose `API_BASE_URL` is `http://127.0.0.1:8787` (localhost on the phone is
   forwarded to the PC), then either:
   - run the automated check (types into fields directly, so the phone's keyboard language does not matter):
     `flutter test integration_test/local_test_bypass_device_test.dart -d <device id> --dart-define-from-file=<that copy>`
   - or `flutter run -d <device id> --dart-define-from-file=<that copy>` and tap through by hand.
4. Clean up: `adb reverse --remove tcp:8787` and `node scripts/data_access_requests.mjs purge-tests --yes`.

The Android test files are `test/live/local_test_bypass_live_test.dart` (app code against the gateway,
no device; skipped unless `--dart-define=API_BASE_URL=…` is given) and
`integration_test/local_test_bypass_device_test.dart` (the real app on a phone).

## Testing without the PC (phone + online server)

The phone test build can use the online AI server, so no USB cable and no running PC are needed:

1. `D:\A.Technical Skill\PoultryMedix android app\env.tester.json` (never in git) holds the server address and the
   tester code (`pmt-` and random characters). It has **no last day**: it works until it is deleted.
2. The same code is in Render → pranimedix-api → **Environment** as `PM_TESTER_CODE`.
3. Build: `flutter build apk --profile --target-platform android-arm64 --dart-define-from-file=env.json --dart-define-from-file=env.tester.json`

What it opens: the AI and drug-lookup routes only, 100 AI requests a day for all testers together, 10 a minute. The
daily count is kept in the server's memory, so it starts again when the free server has slept. Payments and data
requests stay on the phone (pretend payments, `DevSandbox`), and "Mark as reported" is not recorded.
A release build ignores the code even when it is given. Anyone who has the test APK can use up the daily limit, so do
not hand it out.

## Clearing test data

```
node scripts/data_access_requests.mjs purge-tests        # shows what would be deleted
node scripts/data_access_requests.mjs purge-tests --yes  # deletes only flagged test rows
```

## Messages in local test mode

Only while the bypass is in use, the request form shows two test-only texts; signed-in users never see them:

- the yellow notice `dataReqLocalTest` ("Local test mode (not signed in) …");
- after sending, `dataReqSentLocalTest` ("Test request saved … no account email is linked and the team
  will not reply to it") instead of the normal `dataReqSent` ("… reply to your account email").

The choice is made in `src/veterinary/DataAccessRequest.jsx` (`mode === 'local_test'`) and
`lib/features/outbreak/data_access_section.dart` (`repository.localTest`), both marked
`TEMPORARY LOCAL-TEST BYPASS`. Production messaging stays the normal `dataReqSent`.

## Before app store release: switch it off and restore strict sign-in

Do these in order. Each step is small; together they make sure nobody can use the signed-in features
without an account.

**1. Web app** — `poultry-medix/src/lib/devAccess.js`:

```js
export const LOCAL_TEST_BYPASS = false
```

**2. Android app** — `lib/core/dev_access.dart`:

```dart
static const localTestBypass = false;
```

**3. Server (development `.env` only)** — add this line to `poultry-medix/.env`:

```
PM_LOCAL_TEST_BYPASS=off
```

A production server (`npm start`, `NODE_ENV` not `development`) never enables the bypass, even without this line.

After steps 1–3 the Dev Guest MFS payments are off too: `/api/local-test/mfs-sms` answers 401/403 and
`/api/payments/verify-mfs` refuses Dev Guests (401), because both need the active local-test bypass. Real
payments always need a signed-in user. There is no MFS test data to remove (it was only in server memory).

**Online server:** delete `PM_TESTER_CODE` in Render → Environment, and delete `env.tester.json`.

**4. Remove test data:**

```
node scripts/data_access_requests.mjs purge-tests        # shows what would be deleted
node scripts/data_access_requests.mjs purge-tests --yes  # deletes only flagged test rows
```

**5. Database: strict sign-in (recommended).** Copy `docs/release/strict_sign_in_migration.sql` to
`supabase/migrations/<timestamp>_strict_sign_in.sql` and push it
(`npx --yes supabase@latest db push --remote --yes`). It restores the original "sign in to request data"
rule and makes the database refuse any test row. It fails if test rows are left, so do step 4 first.

**6. Check that it is really off:**

Run these in PowerShell from the `poultry-medix` folder:

```powershell
$env:PM_RELEASE_CHECK = '1'; npm test; Remove-Item Env:PM_RELEASE_CHECK
```

This fails while either app flag is still `true` (it also re-checks that Dev Guest MFS payments and
`/api/local-test/mfs-sms` are refused once the bypass is off).

```powershell
npm run build; Get-ChildItem dist -Recurse -File | Select-String -Pattern 'api/local-test' -List
```

The second part must print nothing (no bypass code in the production bundle).

- Start the server with `npm run dev`: the line `TEMPORARY LOCAL-TEST BYPASS is ON` must **not** appear.
- On Android, `flutter build apk --release --dart-define-from-file=env.json` (release builds never use
  the bypass or the Dev Guest sandbox because `kReleaseMode` is true).
- The bar with the four roles is not on Home (`canSwitchDevRole` is false in a production web build and in a release APK).
  From then on the server decides: a new role needs a photo and an approval (migration `202612300001`).
- Open the app signed out: the request form shows "Sign in to request data", and "Mark as reported" shows
  no "recorded" note.

**7. Optional clean-up later:** once released, you may delete `server/localTestBypass.js`,
`src/lib/localTestApi.js`, the `TEMPORARY LOCAL-TEST BYPASS` blocks marked in the code (including the Dev Guest
memory payments and `/api/local-test/mfs-sms` in `server/mfsRoutes.js`) and this document.
