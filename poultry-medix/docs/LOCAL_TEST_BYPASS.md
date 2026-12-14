# Temporary local-test bypass (pre-release only)

> **Status: ON for local testing.** It must be switched **off** before any app store or public release.
> It never works in a production build or on a production server, even while the flags below are on.

While PoultryMedix is only running on this PC, you can test the flows that normally need an account
without signing in, as a **Dev Guest** ("Continue as Guest (Dev Mode)"):

| Flow | How it works without sign-in |
| --- | --- |
| Smart Diagnosis → **Mark as reported** (ULO / DLS 16358) | The local gateway saves the result as a test log and returns its id; marking it as reported goes through `/api/local-test/dx-escalate`. |
| **Request research data** (submit, *My requests*, withdraw) | The form shows a yellow "Local test mode" notice and goes through `/api/local-test/data-requests/*`. |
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
   (`kDebugMode`, which is `false` in release builds), and `API_BASE_URL` pointing at this PC / LAN.

Signed-in users always use their own session; the bypass only applies to people who are not signed in.

## What is protected

- Every row it creates is flagged `is_local_test = true`, has **no account** (`user_id` is null) and
  carries a local tester key. The database only lets the server's service role create such rows,
  and signed-in users can never set the flag (migration `202612190003_local_test_bypass.sql`).
- App users can't see test rows: the "own rows only" rules never match a row with no account.
- Test rows are **excluded** from the community outbreak map (`dx_outbreak_summary`) and from research
  data (`dx_research_export`). Anonymization, k ≥ 3 and spreadsheet formula neutralization are unchanged.
- The Gemini key and the service key stay on the server.

## Clearing test data

```
node scripts/data_access_requests.mjs purge-tests        # shows what would be deleted
node scripts/data_access_requests.mjs purge-tests --yes  # deletes only flagged test rows
```

## Before app store release: switch it off

1. Web: set `LOCAL_TEST_BYPASS = false` in `src/lib/devAccess.js`.
2. Android: set `localTestBypass = false` in `lib/core/dev_access.dart`.
3. Server: set `PM_LOCAL_TEST_BYPASS=off` in the dev `.env` (production never enables it anyway).
4. Run `node scripts/data_access_requests.mjs purge-tests --yes`.
5. Optional hardening: add a migration that removes the service-role test branch from
   `prepare_data_access_request()` and adds `check (not is_local_test)` on `smart_diagnosis_logs` and
   `data_access_requests`, so the database itself refuses test rows.
6. Run the tests: `tests/localTestBypass.test.js` lists what is checked.
