# Role navigation, Home cards and shared tools (web + Android)

One spec for both apps (web `poultry-medix/` and the Flutter app). Ids, order and wording must match.
Rule: **every tool lives in exactly one place** — header, footer or Home grid, never two.

## Header (every screen)

Left: logo emblem + **`PoultryMedix`** wordmark (`Poultry` forest green, `Medix` brand copper/amber)
on Home — never only the emblem on a phone; it may shrink, not disappear. Inner pages show the page
title.

Right side, left → right: **Points pill (Home only)** · Vet Circle (**non-farmer roles only**) · Handbook ·
Light/Dark · Notifications · Menu.

- **Farmer / guest: no Vet Circle button** (the two-bubble icon is gone; Free Seminars is a Home card).
  Vet Student, Intern and Registered Vet see Vet Circle (people/community icon) as soon as the role is
  switched — the header is rebuilt with the role.

- The points pill shows **only on Home**; inner pages keep a clean header without it.
- Free Seminars is **not** in the header or footer — it is a Home card for every role.
- `EN / বাংলা` lives in the 3-bar menu / profile drawer. First run defaults to Bangla for a Bangla/BD
  locale or Bangladesh time (Asia/Dhaka, UTC+06:00); a saved manual choice always wins.

## Footer: exactly 4 tabs per role

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 |
|---|---|---|---|---|
| Farmer (and guests) | Home | Outbreak Map | History | Consult Vet |
| Vet Student | Home | Outbreak Map | Contribute | History |
| Intern Vet | Home | Outbreak Map | Contribute | History |
| Registered Vet | Home | Patient Queue | Outbreak Map | Contribute |

- "Patient Queue" (EN) / "রোগীর সারি" (BN) is the telemedicine screen seen from the vet's side
  (active / waiting consultations). A registered vet never sees "Consult a Vet".
- Farm Blueprint and Free Seminars are no longer footer tabs.
- "History" (EN) / "ইতিহাস" (BN) is the former Clinical Log tab, now the Activity & History hub (below).
- The Registered Vet has no History footer tab, so "Activity & History" is an item in their 3-bar menu
  (no other role gets that menu item: no duplicates).

### Footer look: animated curved cut-out dock

- Same 4 tabs, no extra centre button. The bar has a smooth **curved notch** in its top edge above the
  active tab, and the active tab's icon sits in an **elevated deep-emerald circle `#1E7E53`** (≈52 px,
  white icon, soft shadow) inside that notch. The label stays under it in the bar (bold, emerald).
- Tapping another tab **slides the notch and circle horizontally** to it: ~280 ms, ease-out curve.
- Inactive tabs: outline icon + label in the muted colour. Every label is fully visible (wraps to two
  lines rather than being cut).
- Light and dark mode (bar = surface colour with a hairline top shadow; circle stays `#1E7E53`).
- Bottom safe area: padding = device inset (Android gesture/nav bar, iOS home indicator,
  `env(safe-area-inset-bottom)` on web) so nothing overlaps the labels.

## Home cards (ids shared by both apps)

| Role | Order |
|---|---|
| Farmer / guest | `diagnosis`, `rxscan`, `vaccines`, `sheds`, `withdrawal`, `planner`, `contribute`, `seminars` |
| Vet Student | `diagnosis`, `rxscan`, `quiz`, `formulary`, `errata`, `seminars` |
| Intern Vet | `diagnosis`, `rxscan`, `quiz`, `formulary`, `errata`, `cosign`, `seminars` |
| Registered Vet | `diagnosis`, `rxscan`, `cosign`, `dosecalc`, `sponsor`, `seminars` |

New card: `contribute` — "Contribute Data" / "তথ্য দিন", sub "Photo, sound, book fix, location" /
"ছবি, শব্দ, বইয়ের সংশোধন, অবস্থান". Opens the Contribute screen.

### Card look: one clinical mint-emerald palette

- Same card structure, rounded borders and pills (`AI`, `Live`, `AMR Safe`, due counts). Every card:
  soft mint surface (light `#F2F8F4`, dark `#16251D`), border `#CFE5D7` (dark `#25402F`), title in
  deep forest (`#14532D`, dark `#E3F2E8`), muted subtitle. No coloured card backgrounds.
- **Icon badge only**: each tool's rounded-square badge (white icon, soft shadow) has its own muted
  semantic fill (web `TOOL_BADGE_COLORS`, Android `ToolAccents`): `diagnosis` `#137A5A`, `rxscan`
  `#3B5B92`, `vaccines` `#B44C62`, `sheds` `#C2642D`, `withdrawal` / `dosecalc` `#2F7D3E`, `planner`
  `#7A5B3E`, `contribute` `#1A7585`, `seminars` `#634B8A`, `quiz` `#A0527A`, `formulary` `#2D6F8F`,
  `errata` `#9A7428`, `cosign` `#8A4F3A`, `sponsor` `#B44C62`. No two cards of one role share a colour.
  Dark mode lifts the fill slightly. A ~10 px gap separates the subtitle from the `→` arrow.
- Pills: `AI` and `AMR Safe` in emerald/teal tint. **Warm amber (`#B45309` on `#FEF3C7`) only for
  alerts**: vaccines due/overdue, a heat-stress level, `Live` (live weather / a seminar that is live
  now). Nothing else is orange, pink, purple or blue.
- Columns: **2 on phone (< 600 px), 3 on tablet (600–1023 px), 4 on desktop (≥ 1024 px)**.
- `diagnosis` (#1) and `rxscan` (#2) are always first, for every role.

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

Three steps, same on web and Android:

1. **Photo, sound or book fix** — any one, or all three in one report.
   - Photos: camera or gallery (several at once), shown as thumbnails with × to remove (max 4 files,
     8 MB each, 15 MB total).
   - Flock sound: in-app recorder (record / pause / resume / stop, max 3 min on Android), playback
     preview, delete or record again; or upload an audio file. The microphone permission
     (`RECORD_AUDIO` on Android, `getUserMedia` / `MediaRecorder` on web) is asked only when Record
     is tapped.
   - Book reference & errata (book title + corrected text required together; edition, page). Shown
     first for Vet Student / Intern / Registered Vet. Web also has an "Other files" fold (PDF, video).
2. **Flock & signs** — topic, flock details, signs, antimicrobial fields (required for antibiotic
   topics). A flock name is needed only for a text-only report (no photo, sound or book fix).
3. **Location & submit** — **optional** description / clinical notes, and a **mandatory location**
   (District + Upazila, or a GPS / map pin); Submit stays off until it is set.

Files go to the private `clinical-submissions` Supabase bucket under `<user id>/…` (owner-folder
insert / read / delete policies; DLS and vet officers can read), with the row in
`clinical_submissions` (status pending → verified). Coordinates are rounded to 2 decimals.

## Vaccine schedule

Calendar view (month grid with dots: upcoming / due today / overdue / completed; tap a day to list its
vaccines) with a List ⇄ Calendar toggle, on web, phone and tablet.

## Activity & History hub (footer tab "History")

One screen that lists the user's **real** activity, newest first, with filter chips at the top:

| Chip | EN / BN | Contains |
|---|---|---|
| `all` | All / সব | everything below, one timeline |
| `dxrx` | Disease & Rx / রোগ ও প্রেসক্রিপশন | AI Disease Check results, Prescription Check analyses, telemedicine consultations / prescriptions issued or co-signed |
| `payments` | Payments / পেমেন্ট | MFS payments (status, TrxID, amount, method), fee-waiver vouchers; tap → the watermarked receipt |
| `flock` | Flock & Health / ফ্লক ও স্বাস্থ্য | manual flock logs, vaccine completions, withdrawal batch logs; a compact **`+ Add Flock Log`** button |
| `contrib` | Contributions / অবদান | Contribute submissions (status pending/verified/rejected), book reference / errata fixes, points earned (`point_transactions`) |

- Sources only — never sample rows: this device's records (diagnosis and Rx results recorded when they
  are shown, vaccine completions, withdrawal batches, payment receipts) plus, when signed in, the
  user's own server rows (`smart_diagnosis_logs`, `prescription_analysis_logs`, `clinical_flock_logs`,
  `clinical_submissions`, `book_contributions`, `point_transactions`, payments). Dev Guest uses the
  sandbox. Each row: icon, title, one-line detail, date, status pill; tap opens the detail / receipt.
- Empty state per chip says what will appear there.
- The **Dose & Withdrawal Calculator** gets a **"Save as batch log"** button that stores medicine,
  birds, start, last treatment day and safe-to-sell date as a Flock & Health entry.
- Guests (not signed in, not Dev Guest) see this device's records plus a sign-in prompt for synced
  records.
