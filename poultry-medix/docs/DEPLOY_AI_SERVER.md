# AI server online (Render)

`render.yaml` in the repository root starts **only the AI server** (`/api/...`). The web app is not published by it.

## First time
1. Sign in at https://dashboard.render.com with your own account and connect GitHub.
2. **New → Blueprint**, choose the `PoultryMedix-Application` repository.
3. Render asks for three values. Copy them from `poultry-medix/.env` yourself; never put them in git or chat:
   `GEMINI_API_KEY`, `VERTEX_API_KEY` (optional, may stay empty), `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
   The server asks `GEMINI_API_KEY` first and the paid `VERTEX_API_KEY` only when that one cannot answer. To turn the
   order round (for a demo day), add the variable `AI_FIRST_KEY` with the value `vertex`.
4. Press **Apply**. When it is live, open `https://<your-service>.onrender.com/api/health`; it must show `"configured":true`.
5. Android: set `API_BASE_URL` in `env.json` to that address (no `/` at the end) and build the APK again.

## Know this
- A new version goes live only with **Manual Deploy** (automatic deploys are off).
- Free plan: the server sleeps after 15 minutes without requests and needs about a minute to wake.
  The Android "Disease Check" screen wakes it when it opens. A paid plan does not sleep.
- Online, every AI tool needs a real sign-in. The one exception, before release only, is the phone test build
  with a tester code (`PM_TESTER_CODE`, see `LOCAL_TEST_BYPASS.md`, "Testing without the PC").
- `SUPABASE_SERVICE_ROLE_KEY` and the `MFS_*` values are **not** needed for the AI tools. Add them only when
  payments should run online (see `MFS_PAYMENTS.md`). Until then payments answer "not available".
- If the Gemini key is restricted to certain IP addresses in Google Cloud, Render's requests are refused;
  keep the API restriction (Generative Language API) and adjust the IP restriction.
- If a key ever leaks, make a new one in Google AI Studio, change it in Render → Environment, and delete the old one.
