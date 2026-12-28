# Role navigation, Home cards and shared tools (web + Android)

One spec for both apps (web `poultry-medix/` and the Flutter app). Ids, order and wording must match.
Rule: **every tool lives in exactly one place** — header, footer or Home grid, never two.

## Header (every screen)

Left: logo emblem + **`PoultryMedix`** wordmark (`Poultry` forest green, `Medix` brand copper/amber)
on Home — never only the emblem on a phone; it may shrink, not disappear. Inner pages show the page
title.

Right side, left → right: **Points pill (Home only)** · Vet Circle (**non-farmer roles only**) · PoultryMedix Handbook (book icon) ·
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
| Farmer / guest | `diagnosis`, `rxscan`, `vaccines`, `sheds`, `withdrawal`, `planner`, `contribute`, `seminars`, `formulary`, `errata` |
| Vet Student | `diagnosis`, `rxscan`, `quiz`, `formulary`, `dosecalc`, `errata`, `seminars`, `vaccines`, `sheds`, `planner` |
| Intern Vet | `diagnosis`, `rxscan`, `cases`, `cosign`, `dosecalc`, `formulary`, `quiz`, `errata`, `seminars`, `vaccines`, `sheds`, `planner` |
| Registered Vet | `diagnosis`, `rxscan`, `cosign`, `dosecalc`, `formulary`, `vaccines`, `sheds`, `planner`, `seminars`, `quiz`, `sponsor`, `errata` |

The tools are the same for every role and only their order differs (owner's decision, 2026-12-28). Bound to a
role: `cases` and `cosign` (their own work queues), `quiz` (vet roles) and `sponsor` (registered vets).
`withdrawal` and `dosecalc` are one calculator; `contribute` is a footer tab for every role but the farmer.

New card: `contribute` — "Contribute Data" / "তথ্য দিন", sub "Flock, photos, sound, location" /
"ফ্লক, ছবি, শব্দ, অবস্থান". Opens the Contribute screen.

### Card look: one clinical mint-emerald palette

- Same card structure, rounded borders and pills (`AI`, `Live`, `AMR Safe`, due counts). Every card:
  soft mint surface (light `#F2F8F4`, dark `#16251D`), border `#CFE5D7` (dark `#25402F`), title in
  deep forest (`#14532D`, dark `#E3F2E8`), muted subtitle. No coloured card backgrounds.
- **Icon badge only**: each tool's rounded-square badge (white icon, soft shadow) has its own muted
  semantic fill (web `TOOL_BADGE_COLORS`, Android `ToolAccents`): `diagnosis` `#137A5A`, `rxscan`
  `#3B5B92`, `vaccines` `#B44C62`, `sheds` `#C2642D`, `withdrawal` / `dosecalc` `#2F7D3E`, `planner`
  `#7A5B3E`, `contribute` `#1A7585`, `seminars` `#634B8A`, `quiz` `#A0527A`, `formulary` `#2D6F8F`,
  `errata` `#9A7428`, `cosign` `#8A4F3A`, `cases` `#5A6B2F`, `sponsor` `#4A5A66`. No two cards of one role share a colour.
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

1. **Flock & signs / ফ্লক ও লক্ষণ** — saved-shed picker first ("Select saved shed" / "সংরক্ষিত শেড বাছাই
   করুন", default "Other / Manual entry" / "অন্যান্য / নিজে লিখুন"). Picking a shed fills the flock
   identifier `<Shed name> - <species> · Day <age>` and species / bird type / age (days) / flock size;
   all stay editable. No sheds → "No saved sheds yet — add one in My Sheds." Then flock identifier,
   topic and the existing flock / signs / antimicrobial fields.
2. **Photos & audio / ছবি ও অডিও** — intro line, then the photo card and the sound card.
   - Photos: camera or gallery, thumbnails with × (max **4**). Counter `{count}/{max} photos · {mb} MB`.
   - Sound: in-app recorder (record / pause / resume / stop) or audio upload; each clip is **appended**
     (max **3**, a toast explains when the cap is reached). Row: `Clip n` · duration `mm:ss` (or "—")
     · size in MB (1 decimal), play / pause (one clip plays at a time) and delete. Counter
     `{count}/{max} clips · {mb} MB`. The microphone is asked for only when Record is tapped.
   - Web keeps the "Other files" fold (PDF, video); those count only in the combined total.
   - 8 MB per file, **15 MB total**.
3. **Location / অবস্থান** — optional description, **mandatory location** (District + Upazila, GPS or
   map pin; Submit stays off until set), the combined line
   `Attached: {photos} photos + {clips} clips · {mb} MB of 15 MB`, and the note
   "+5 points when a reviewer accepts this report."

Rules:

- **Flock rule:** a flock identifier **or** at least one photo / clip. Checked when leaving step 2 and
  at Submit; on failure the form jumps back to step 1 with `clinicalFlockRequired`.
- The book reference / errata card is **gone** from Contribute. Book corrections are made in the
  PoultryMedix Handbook with **Suggest Edit** (below).
- After Submit: "Report submitted — status: Pending review. You can send another report.", then a
  full reset to step 1 (location back to the profile default).
- **Duplicate guard:** a fingerprint of topic + fields + location + file names/sizes; the last 20 per
  user are kept on the device (`poultrymedix_contribute_fingerprints_v1`). Same fingerprint →
  "This exact report was already sent. Change something or send a new one."
- Recent contributions show a status chip: Pending review / পর্যালোচনার অপেক্ষায়, Accepted / গৃহীত
  (DB `verified`, plus a `+5` chip), Rejected / বাতিল.
- **Points are never added by the app** (Dev Guest included). The balance is re-read from the server
  after Submit, when the Points Wallet, History → Contributions or Handbook → My Contributions
  opens, and when the app becomes visible again — no polling.
- Dev Guest (local-test bypass) saves the report on the device only.

Files go to the private `clinical-submissions` Supabase bucket under `<user id>/…` (owner-folder
insert / read / delete policies; DLS and vet officers can read), with the row in
`clinical_submissions` (status pending → verified). Coordinates are rounded to 2 decimals.

## PoultryMedix Handbook (all roles)

Name: **PoultryMedix Handbook** / **পোল্ট্রিমেডিক্স হ্যান্ডবুক** everywhere (short "Handbook" only where
space is tight, e.g. a nav label). Storage keys and identifiers are unchanged.

- **Header order (list and reader):** title (one line, ellipsis) → **Suggest Edit** / সংশোধন প্রস্তাব
  (icon button; badge = passages in the draft) → **Bookmark** (list: show bookmarked chapters only;
  chapter: bookmark it) → **My Contributions** / আমার অবদান. My Highlights, Undo / Redo, language and
  font size come after. No overlap at 360 px, 768 px or desktop.
- The old per-chapter "Suggest correction" button and text-correction modal are gone; "Contribute case
  image" stays.
- **Selection toolbar:** highlight colours, bold, underline, sticky note, delete (existing), plus
  **Copy** (toast "Copied"), **Suggest Edit**, **Undo** and **Redo**. It stays inside the viewport and
  wraps onto more rows at ≤ 360 px.
- **Undo / Redo** (per reader, scoped to the section for the toolbar buttons): every highlight change
  is stored as `{before, after}`; Undo restores the exact record, Redo re-applies it, a new change
  clears Redo. Buttons are disabled (`aria-disabled`) when there is nothing to undo / redo. Toast
  "Undone" / "পূর্বাবস্থায় ফেরানো হয়েছে".
- **Suggest Edit** on a selection captures the text, chapter id + title (current language), section
  key + label, start / end character offsets and language, appends it to the draft and opens the form
  on that passage. The draft is kept per user under `poultrymedix_suggest_edit_draft_v1`.
- **Form:** intro, "+5 points for each accepted passage.", "Use same reference book for all items"
  (shown with ≥ 2 passages, on by default, copies passage 1's book title / author). Each passage
  card: location line `Chapter › Section · characters start–end` (or a chapter picker + optional
  section picker for a manual passage), passage (required), suggested correction (required), reference
  book title (required) + author (recommended) unless shared, Page (required) / Para / Line, Notes
  (optional), one proof photo (optional, JPG / PNG / WEBP ≤ 8 MB). "+ Add another passage", validation
  per passage, "Submit {n} passage(s)", "Discard draft" (with confirm).
- **Submit:** sign-in required (Dev Guest saves on the device). One insert into `book_contributions`,
  **one row per passage**, sharing a `batch_id` (uuid v4); `contribution_type = correction`,
  `status = pending`, with chapter / section / offsets / passage / suggested text / reference fields /
  `reference_source` citation / proof path. Proof photos go to the `book-contributions` bucket under
  `<user id>/<chapter>/…`. If the server is missing the new columns (PGRST204 / 42703 / 23503):
  "The server isn't ready for Suggest Edit yet. Your draft is kept." — the draft is kept on any failure.
- **My Contributions** (Handbook drawer, profile) and **History → Contributions** list each passage:
  chapter › section, passage excerpt (2 lines), suggested text, citation, status chip (Pending review /
  Accepted / Rejected / Needs revision / সংশোধন প্রয়োজন), reviewer feedback, `+5` when accepted or a
  muted "+5 on acceptance" while pending.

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
| `contrib` | Contributions / অবদান | Contribute submissions and Handbook Suggest Edit passages (Pending review / Accepted · +5 / Rejected / Needs revision), points earned (`point_transactions`); opening the chip re-reads statuses and the points balance |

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
