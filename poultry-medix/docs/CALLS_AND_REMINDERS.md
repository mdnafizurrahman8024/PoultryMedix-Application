# Consultation calls and reminders

Server: `supabase/migrations/202612260001_vet_calls_and_reminders.sql`. The same text is kept in
the web repo (`poultry-medix/docs/CALLS_AND_REMINDERS.md`) and the Android repo
(`docs/CALLS_AND_REMINDERS.md`).

## Rules

- A user (farmer, student, intern, anyone who can book) **never starts a call**. Only the Registered
  Vet who owns the paid booking opens the room (`vet_open_call_room`) or rings the user
  (`vet_call_user`, audio or video).
- Calls are allowed from 10 minutes before the slot until 45 minutes after the slot ends, only for a
  paid (confirmed) booking that has no prescription yet.
- A ring lasts 60 seconds (`ring_expires_at`). Not answered → the call shows as missed and the
  doctor may call again. The user can answer (`user_answer_call`) or decline (`user_decline_call`).
- Either side ends the call with `end_consult_call`.
- A prescription the doctor sends with `booking_id = booking_ref` ends the call, stamps
  `rx_sent_at`, marks the booking completed and counts the doctor's completed case once.
- The Jitsi room name comes from the server (`PoultryMedix-<20 hex>`) and is used as-is on both
  apps, so web and Android meet in the same room.
- Reminders 15 and 5 minutes before every paid slot, for the user and for the doctor
  (`list_my_consult_reminders`, `mark_consult_reminder_fired`). Each one is shown once per person;
  if both are already past when the app first sees them, only the 5-minute one is shown and both
  are marked.

## The intern of the case (migration 202612290001)

- The booked doctor can give a paid consultation to one of **their own** interns (profiles whose
  `supervisor_id` is that doctor): `vet_assign_intern(ref, intern, can_join)`; a null intern takes the
  case back. The intern sees it with `intern_list_my_cases` (no exact map point) and writes history
  notes with `intern_save_case_notes`.
- The intern **never** opens, starts, answers, declines or ends a call. When the doctor allowed it,
  `intern_join_call` gives the room only while the call is ringing, open or running.
- The intern's draft is a prescription with `booking_id = booking_ref` and status `pending_approval`;
  it goes only to the booked doctor and does not end the call or finish the booking. The doctor
  co-signs it, or returns it with a note (`vet_return_intern_rx`); the intern sends it again under the
  same code.
- Access ends when the doctor takes the case back, the intern changes supervisor, or 30 days after
  the slot. Until the migration is on the server both apps hide the option (`server_not_ready`).

## What works now

| Situation | Web | Android |
| --- | --- | --- |
| App open, in front | Full-screen ringing screen (Answer / Decline), Web Audio ring + `navigator.vibrate`, stops at `ring_expires_at` → "Missed call" note. Reminders as an in-app toast. | Full-screen ringing screen, looping ring sound + vibration pulses. Reminders as an in-app banner. |
| App open, in the background | Tab still rings (if the browser lets audio play) and shows a system notification "Dr. X is calling" when notification permission was granted. Reminders as system notifications when permitted. | High-priority local notification "Dr. X is calling" that opens the ringing screen. Reminders are scheduled local notifications (inexact, allowed while idle). |
| App closed / killed | **No ringing.** Missed rings show in the call room the next time the app opens. Reminders appear in Notifications when the app next opens. | **No ringing.** Scheduled 15 / 5-minute reminders still fire (local notifications). |

How the apps notice a change while open:

- Realtime (Supabase `postgres_changes`) on `public.consult_call_signals`, filtered by
  `user_id=eq.<me>` (as the booker) and `vet_profile_id=eq.<me>` (as the doctor). RLS lets only those
  two people read the row; it holds state only (no intake, no room).
- A poll every 15 s while a booking's call window is open (60 s otherwise), and on focus / resume.
- Reminders are checked on start, resume / focus and every 60 s.
- Dev Guest (local test bypass): the same rules run on a local simulation (localStorage on web,
  in-memory / shared preferences on Android); on web two tabs see each other's changes through a
  BroadcastChannel and the storage event. No Supabase call is made.

Until the migration is live, every call RPC answers "server not ready": the apps keep working
(bookings, payments, prescriptions) and simply show no call controls that need the server.

## What production needs for ringing when the app is closed

Ringing a phone whose app is killed cannot be done from the app itself; it needs a push from the
server and native call UI:

1. **Server push.** A trigger (or a Supabase Database Webhook calling an Edge Function) on
   `public.consult_call_signals` when `call_state` turns `ringing`: look up the user's device tokens
   and send the push. Payload: `booking_ref`, `call_type`, doctor name, `ring_expires_at` — never
   the intake or the room name (the app fetches the room with `get_consult_call` after answering).
   Device tokens need a small table (`user_id`, `platform`, `token`, `updated_at`) with RLS so each
   user writes only their own rows. Secrets (FCM service account, APNs key) stay in the Edge
   Function's environment, never in the apps.
2. **Android:** Firebase Cloud Messaging **high-priority data messages** (not notification
   messages) so the app's messaging service runs even when killed; then either a
   `ConnectionService` / self-managed `Telecom` call or a notification with a **full-screen intent**
   (`USE_FULL_SCREEN_INTENT`, Android 14 asks the user to allow it) and the `CATEGORY_CALL` style.
   Stop ringing at `ring_expires_at` or when a second push says the call was answered / ended.
3. **iOS:** APNs **VoIP pushes** (PushKit) that must be reported to **CallKit** immediately; normal
   alert pushes cannot ring.
4. **Web:** a service worker with Web Push (VAPID) can show a notification when the browser is
   running, but a browser cannot ring like a phone call; the web app keeps the in-tab ringing.

Reminders for a killed app on the web would also need Web Push; on Android they already work as
scheduled local notifications.

## Stable selectors (web)

`data-call-room="<ref>"`, `data-call-countdown`, `data-call-banner="<state>"`,
`data-action="open-call-room"`, `vet-open-room`, `vet-call-audio`, `vet-call-video`, `end-call`,
`send-prescription`, `data-incoming-call="<ref>"`, `answer-call`, `decline-call`,
`data-call-reminders`, `data-reminder="<ref>:<minutes>"`, `enable-reminders`, `dev-mark-paid`,
`data-vet-avatar="female-default"`, `data-intern-cases`, `data-intern-case="<ref>"`,
`data-case-state`, `data-case-intern`, `give-to-intern`, `review-intern-draft`, `return-draft`,
`write-draft`, `correct-draft`, `intern-join-call`.

## Reminders one at a time, and the phone's own ringtone (2026-12-28)

- Android: each reminder is set with `exactAllowWhileIdle` when "Alarms & reminders" is allowed (asked together with the notification permission); without it Android may gather both and bring them together. The 15-minute one leaves the tray after 10 minutes. Lists show only the latest reminder of a booking.
- An incoming call plays the ringtone chosen on the phone (`MainActivity.kt`, channel `poultrymedix/ringtone`), follows silent and vibrate mode, and stops after 65 seconds. In the background the notification channel `consult_calls_ring` rings with the same ringtone, full screen.
- An app that Android has closed cannot ring: that needs Firebase Cloud Messaging (free), see above.
