# Three days of care, vet ratings, results and removing history

Server: `supabase/migrations/202701090001_ratings_followups_history.sql` and `202701090002_data_requests_in_panel.sql`. The same text is kept in the web repo
(`poultry-medix/docs/`) and the Android repo (`docs/`). The rules live twice, change both together: web
`src/lib/careFollowup.js` + `src/lib/historyRemoval.js`, Android `lib/features/care/care_followup.dart` +
`lib/features/history/history_removal.dart`. Until the migration is live every call answers "not ready": ratings,
vet totals and consultation questions stay away, the rest works on the device.

## Rating a vet

- Only the person who booked, only when the call was answered or a prescription was sent, one per booking. Asked
  from day 4 for 7 days (card on Home, line in Notifications), see below. New until 30 days, can be changed
  for 7 days. It can always be skipped.
- Ticks only: 1 to 5 stars (required), called on time (`yes` / `late` / `no`), listened, explained clearly, would ask
  this vet again (yes / no). An optional note (300 characters) is read by the administrator only.
- Never asked: whether the birds recovered. That is not in the vet's hands alone, so it is not part of the stars.
- `list_vet_ratings()`: totals per vet for everybody. `stars` and each percentage are null below five answers; then
  the card says there are not enough ratings yet. The vet sees the same totals, never who gave which.
- The administrator sees each one (`list_admin_ratings`) and can hide a false one with a reason
  (`hide_consult_rating`); it is written in the change record.

## Three days of care after a consultation

- **Days** are whole calendar days in Bangladesh since the consultation ended (`my_care_followups.ended_at`): 0 is the
  same day, 1 the next morning. Question of the day: day 1, day 2, day 3 (still asked until day 6 when nobody
  answered on day 3), day 7 (until day 20). A missed day stays empty.
- **The person who booked** has one card on Home from day 0 to the end of day 3 (`cvTitle`), whatever they answered:
  the vet's name, three steps (Day 1, Day 2, Day 3; the step of today says "Today"; colour of the answer, grey when
  empty), "How are the birds today?" and three big buttons Good (`better`) / Same (`same`) / Worse (`worse`). One tap
  sends it. After Same or Worse there are optional details, each sent at once with the whole answer: deaths (`none` /
  `few` / `many`); after few or many a small number box (`cvHowMany`, `dead` 1 to 999999, sent with "Save"); eating and
  drinking (`cvFeed`, `feed` = `normal` / `less` / `none`). Going back to Good clears them. Below, one line says what
  happened (`cvSaved`, `cvSavedLast` on day 3, `cvTold`), and "Write to the vet" opens the messages.
- **Emergency box** (red), only after Worse or many deaths: `cvUrgent`, plus `cvUrgentMany` when
  many died, and two buttons: `cvUrgentCall` (tel:16358) and `cvUrgentPlaces` (the nearest hospitals page).
- **"How it works"** (`cvRules`, a small info button in the head of the card) opens a window with four small cards, icon +
  title + one line: `cvRule1..4` for the person who booked, `cpRule1..4` in "My patients". It says plainly that a free call is
  the vet's own decision, so nobody expects calls without end. Nothing of this stands on the card itself.
- The answer of today can be changed. Day 0 says `cvStart`.
  With several consultations: one card each, the newest first, at most three.
- Day 7 and the late day 3 use the ordinary follow-up card below.
- **Help is needed** when the answer is `same` or `worse`, or deaths are `many`. Then the vet gets a line in the
  messages (kind `followup`, body `day:state:deaths`). Good news makes no message; it stands in the vet's list.
- **The vet** has "My patients" (`my_care_patients()`) above the paid consultations: one row per person, already
  sorted by the server (who waits for help first, then the worst). Row: name, species, birds, the three steps, one
  tag (today's state, red for Worse, "No answer today", or "Consulted today" on day 0), "Waiting for you" when help was asked and
  `replied_at` is empty, deaths when `few` or `many` (the number when it was given), `cpFeed` when `less` or `none`, unread messages. Two buttons: "Write" (opens the call room of `ref`, where
  the messages are) and "Free call". A person stays in the list until the end of day 3, and 3 more days after an
  answer that asks for help. The messages are open for the same time (`consult_chat_open`).
- **Free call**: `vet_followup_call(p_ref, p_call_type)`, answers like `vet_call_user`. While the paid time is open it is
  that call; otherwise it makes a booking of its own with `followup_of` = the consultation, without a slot or payment,
  used again within its hour. Ringing, push, answering and prescriptions work as for any booking. Always go on with
  the `booking_ref` of the answer. `get_consult_call`, `list_my_bookings` and `vet_list_my_consults` carry
  `followup_of`; it is listed for two hours only. Everywhere such a booking is shown it says `cvFreeCall`; it cannot be
  moved, cancelled or rated, and has no reminders. In its room the messages are those of `followup_of`.
- The vet should write or call within 12 hours after help was asked. After that the administrator sees "late".

## Other questions: day 7, and disease checks

- A disease check is counted in full days from the check, kept on the device: day 3 is asked from 3 until 7 days after,
  day 7 from 7 until 21 days after. It is skipped when a newer one was made within 24 hours after it.
- One card at a time, below the care cards: a rating first, then consultations, then disease checks, the newest first.
- **A rating is asked from day 4 on** (after the three days of care) for 7 days. In the call room of a consultation
  that ended the person can give it earlier, behind a button.
- Question 1: Good / Same / Worse (`better`, `same`, `worse`; the server also knows `recovered` from earlier versions).
  For a disease check also "these were not real birds", which is not sent anywhere and ends the questions.
  Question 2: deaths `none` / `few` / `many`. For a disease check question 3: did a vet or laboratory find the same
  disease (`same` / `other` / `no` = not examined).
- The folded card has "Answer now" (`cfAnswer`), for ratings too. "Later" asks again after one day. "Do not ask about
  this" ends it for that record. Settings has one switch for all these questions and the three daily ones; the care
  card then only keeps "Write to the vet". Kept on the device: `poultrymedix_care_prompts_v1` = `{ "<key>": { "until": ISO } | { "done": true } }`,
  keys `rate:<ref>`, `consult:<ref>:<day>`, `diagnosis:<id>:<day>`; switch `poultrymedix_care_followup_v1` = `off`.
- The answer to a disease check is kept in the record itself (`data.followups = { "3": { state, deaths, checked } }`)
  and, when signed in, sent with `save_care_followup`; without internet it is marked `sent: false` and sent later.
  When help is needed the app offers to book a vet. Many deaths: also the livestock office, hotline 16358. The app
  never names a medicine here.
- Android also shows a notification: at 10:00 (local) on day 1, 2 and 3 of a consultation, at 19:00 for day 7 and disease
  checks; the next possible one when it became due later. Not when that day was already answered.

## What users got

- `care_results()` for everybody, visitors too: totals of 12 months without names or places. The demo vet does not
  count. Fields: `consults`, `free_calls`; `good` (percent, from `answered`), `checks_good` (from `checks_answered`),
  `same_disease` (from `examined`), `replied_12h` (from `help`), `stars` (from `ratings`); `from` = 10. A percentage is
  null below ten answers, the stars below five; the app then says how many there are (`rsFewShort`).
- Shown as small tiles, two in a row on a phone: the big number (or `rsFewShort`) and the title. A tap opens a window with
  what it means (`rsGoodHint`, `rsRepliedHint`, `rsChecksHint`, `rsSameHint`, `rsStarsHint`), from how many answers (`rsFrom` or `rsFew`),
  the bar, and `rsNotProof` (not for `rsReplied`: the server measures that one). Under the tiles the two counts and a link `rsWebsite` to https://pranimedix.app/results/
  (`/en/results/` in English).
- Always with `rsIntro`: people answered themselves. It is not a proof that the app made the birds better, so no text
  may say that. Shown at the bottom of the page where a vet is booked and in "About us".
- The administrator has `export_care_outcomes()` for research: without names, and only of people who agreed to share data
  for research.

## Asking for data

- Nobody downloads data by themselves. A request comes from the form in the apps (Outbreak map, see `DATA_ACCESS.md`) or from
  https://pranimedix.app/results/ (`submit_data_request`, no account needed). The owner gets one email and decides in the
  admin panel, tab "Data requests" (`202701090002_data_requests_in_panel.sql`): contacted, approve, refuse with a reason, sent.
- Only after approval the panel gives the files (`data_request_file`): diseases, medicine use, and how the birds were afterwards.
  All are totals of people who agreed to research; a group below 3 people is left out. Every download is in the change record.

## Removing history

| Record | What happens |
| --- | --- |
| Made on this device (disease check, prescription scan, vaccine, batch, own flock log) | Deleted from the device. A disease check with a `logId` also leaves the research table (`forget_my_check`), unless it was reported to the livestock office |
| Own flock log on the server | Deleted from `clinical_flock_logs` |
| Prescription, consultation, payment, contribution, book correction, points | Gone for this person on all their devices, for good (`history_hidden` remembers it); the vet's or office copy stays |
| Payment that waits (for up to 14 days), or a consultation that has not ended yet | Cannot be removed; the app says why in the same dialog |

- Keys, the same on both apps: `sub:<id>`, `book:<id>`, `pts:<id>`, `rx:<rx_code>`, `bk:<booking_ref>`, `pay:<payment id>`.
  Not signed in, or not sent yet: kept on the device (`poultrymedix_history_hidden_v1`, a JSON list), sent and then taken off that list after sign-in.
- What stays in the research tables: a check that was reported, and the medicine list of a scanned prescription.
- "Empty this list" does it for every record of the chosen filter that can be removed. Always asks first, with the
  number (`hdAskClear`; `hdAskClearGone` when no shared paper is among them).
- **One minute to undo.** After "Yes" the records leave the list at once and a bar stays in view above the bottom navigation, wherever the list is scrolled to:
  `hdUndoBar` with the seconds left, and `hdUndo`. Undo brings back everything that is still waiting. After 60 seconds they are really
  removed as in the table, also when the page was left; when the app was closed, at its next start. Kept on the device
  until then: `poultrymedix_history_undo_v1` = `[{ "until": ms, "items": [...] }]`. Without internet it is tried
  again later; the record stays out of the list and undo is over. A record of another account waits for that account.
