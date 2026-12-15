# Role navigation, Home cards and shared tools (web + Android)

One spec for both apps (web `poultry-medix/` and the Flutter app). Ids, order and wording must match.
Rule: **every tool lives in exactly one place** — header, footer or Home grid, never two.

## Header (every screen)

Right side, left → right: **Points pill (Home only)** · Vet Circle · Handbook · Light/Dark · Notifications · Menu.

- The points pill shows **only on Home**; inner pages keep a clean header without it.
- Free Seminars is **not** in the header or footer — it is a Home card for every role.
- `EN / বাংলা` lives in the 3-bar menu / profile drawer. First run defaults to Bangla for a Bangla/BD
  locale or Bangladesh time (Asia/Dhaka, UTC+06:00); a saved manual choice always wins.

## Footer: exactly 4 tabs per role

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 |
|---|---|---|---|---|
| Farmer (and guests) | Home | Outbreak Map | Clinical Log | Consult Vet |
| Vet Student | Home | Outbreak Map | Contribute | Clinical Log |
| Intern Vet | Home | Outbreak Map | Contribute | Clinical Log |
| Registered Vet | Home | Patient Queue | Outbreak Map | Contribute |

- "Patient Queue" (EN) / "রোগীর সারি" (BN) is the telemedicine screen seen from the vet's side
  (active / waiting consultations). A registered vet never sees "Consult a Vet".
- Farm Blueprint and Free Seminars are no longer footer tabs.

## Home cards (ids shared by both apps)

| Role | Order |
|---|---|
| Farmer / guest | `diagnosis`, `rxscan`, `vaccines`, `sheds`, `withdrawal`, `planner`, `contribute`, `seminars` |
| Vet Student | `diagnosis`, `rxscan`, `quiz`, `formulary`, `errata`, `seminars` |
| Intern Vet | `diagnosis`, `rxscan`, `quiz`, `formulary`, `errata`, `cosign`, `seminars` |
| Registered Vet | `diagnosis`, `rxscan`, `cosign`, `dosecalc`, `sponsor`, `seminars` |

New card: `contribute` — "Contribute Data" / "তথ্য দিন", sub "Photo, sound, book fix, location" /
"ছবি, শব্দ, বইয়ের সংশোধন, অবস্থান", accent `#0B7285`. Opens the Contribute screen.

Targets: `withdrawal` and `dosecalc` open the **Dose & Withdrawal Calculator** (below), not the
prescription scanner. `planner` → Farm Blueprint. `seminars` → Free Seminars. Others unchanged.

## Role switching

Switching role (dev role switcher / guest mode) must rebuild every screen, footer tab, header action
and Home card for the new role, with no state carried over from the previous role (re-key the shell
by role).

## Dose & Withdrawal Calculator (`dosecalc` / `withdrawal`)

A dedicated screen (title "Dose & Withdrawal Calculator" / "ডোজ ও উইথড্রয়াল ক্যালকুলেটর").
Data: the offline drug knowledge base (antimicrobials: `standard_dose`, `bd_status`, `withdrawal[]`
with `tissue` meat/egg, `status`, `days_min`, `days_max`; products: trade names, `standard_dose`).

Inputs
1. Medicine — search generic or trade name.
2. Number of birds; average body weight (kg); drinking water per bird per day (L, default 0.25).
3. Dose mode: **Label dose in drinking water** (parsed from `standard_dose`, e.g. "1 gm / 3–5 L … for
   3–5 days" → amount per litre range) **or** **mg/kg** (user enters mg per kg body weight).
4. Treatment start date and number of days (default: the label's upper day count, else 5).
5. Production: meat (broiler) / eggs (layer) / both.

Outputs
- Daily drinking water for the flock (L) and the product/active amount per day (range when the label
  gives one); in mg/kg mode: mg/day = dose × birds × avg weight, also in g.
- Last treatment day = start + days − 1.
- Meat withdrawal end and egg withdrawal end = last day + `days_max` (the longer, safer value);
  "Safe to sell from" = the later relevant date. "Not for layers" / no data are shown as warnings.
- DGDA **banned** status → red warning, no dose shown.
- Footer note: guidance only — follow the product label and a registered veterinarian.

## Document watermark

Prescriptions and payment receipts / pay slips carry the full lockup — bird emblem **and** the
PoultryMedix wordmark — at about 8% opacity (6–10%). The emblem must be as visible as the wordmark:
render it as a dark-green monochrome silhouette (not its pale original colours, which vanish at 8%).
Wide, short documents (receipt rows) use the horizontal lockup (emblem left, wordmark right); tall
documents the stacked lockup.

## Points and data: real only

- No hardcoded balances: new users and the Dev Guest start at **0**.
- Signed-in balance = `profiles.total_points`; history = `point_transactions`; redeem via the
  `redeem_user_points` RPC. Points are awarded by database triggers / server functions after
  verification, never by the client.
- No fake notifications, sample posts, seeded outbreak cases or sample prescription statistics in
  dashboards. Empty states explain what will appear once real data exists. Reference content
  (handbook, tips, drug knowledge base, seminar/workshop catalogue) stays.

## Contribute (all roles)

Photo (camera + gallery), audio / flock-sound recording + upload, book reference & errata fields (book
title, edition, page, corrected text — shown first for Vet Student / Intern / Registered Vet), an
**optional** description / clinical notes field, and a **mandatory location** (District + Upazila, or
a GPS / map pin) before submit.

## Vaccine schedule

Calendar view (month grid with dots: upcoming / due today / overdue / completed; tap a day to list its
vaccines) with a List ⇄ Calendar toggle, on web, phone and tablet.
