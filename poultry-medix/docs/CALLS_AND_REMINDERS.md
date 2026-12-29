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
- The room name comes from the server (`PoultryMedix-<20 hex>`) and is used as-is on both
  apps, so web and Android meet in the same room (see "The call itself").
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

## The call itself (2026-12-29)

Our own call on both apps, not Jitsi: WebRTC, sound and picture go directly between the devices. Web:
`src/lib/peerCall.js` + `src/veterinary/PeerCallStage.jsx`. Android: `lib/features/care/peer_call.dart` +
`peer_call_screen.dart` (`flutter_webrtc`). The two engines are twins: change both together.

- The devices find each other through a Supabase Realtime **broadcast** channel `call-<secret room name>`. The room
  name comes only from the server and only to the people of the booking; nothing about the call is stored.
- Messages (`{v:1, type, from, to}`): `hello`, `hi`, `offer`, `answer`, `ice`, `restart`, `state` (microphone and
  camera), `backup`, `moved`, `bye`. The smaller id offers. At most three people: user, vet, the vet's intern.
- Mute, camera and switching camera change only the track, so the call never has to be made again. When the
  line drops for 3 seconds it is joined again by itself, and again every 6 seconds until it works.
- Phones on some mobile networks cannot reach each other directly. Then the relay is used: Edge Function `turn`
  (`supabase/functions/turn`) gives two-hour keys for Cloudflare's relay, only to a person of a booking whose
  call is open. Secrets: `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`. Without the function or the secrets only the free
  STUN addresses are used, and some calls will not join.
- Not joined after 25 seconds: a button opens the same room on `meet.jit.si` for everyone (the backup).
- Android: while a call is on, the notice "Call with ..." runs as a foreground service (microphone, camera), so the
  call goes on when another app is opened. "Back" makes the call small.
- Dev Guest: two tabs of one browser can call each other; no Supabase call is made.

## What works now

| Situation | Web | Android |
| --- | --- | --- |
| App open, in front | Full-screen ringing screen (Answer / Decline), Web Audio ring + `navigator.vibrate`, stops at `ring_expires_at` → "Missed call" note. Reminders as an in-app toast. | Full-screen ringing screen, looping ring sound + vibration pulses. Reminders as an in-app banner. |
| App open, in the background | Tab still rings (if the browser lets audio play) and shows a system notification "Dr. X is calling" when notification permission was granted. Reminders as system notifications when permitted. | High-priority local notification "Dr. X is calling" that opens the ringing screen. Reminders are scheduled local notifications (inexact, allowed while idle). |
| App closed / killed | **No ringing.** Missed rings show in the call room the next time the app opens. Reminders appear in Notifications when the app next opens. | Rings through Firebase (below), tested on a real phone 2026-12-29: closed app, screen off, about 3 seconds. Scheduled 15 / 5-minute reminders fire either way. |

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

## Ringing when the app is closed (Firebase Cloud Messaging)

The database stays Supabase. Firebase is only the free messenger that can wake a closed Android app.

    call / message / confirmed booking (Supabase tables, triggers of 202701080001)
      -> one-time token -> Edge Function `push` (supabase/functions/push)
      -> Firebase -> the phone: lib/features/care/push_news.dart shows it or rings

- A push carries the kind, the booking number, the other person's name and a time. Never the words of a
  message, the form or the room of a call; the app reads those from Supabase after it is opened.
- `call` rings with the phone's ringtone for at most 60 seconds, `call_end` stops it. `booked` and `times`
  also set, move or clear the 15- and 5-minute alarms, so they are right even when nobody has opened the app.
- A phone is saved in `push_devices` at sign-in and removed at sign-out. The plugin's registration token is
  used (still its default on Android), and the function sends to `token`.
- Without `android/app/google-services.json` the app builds and works as before; without a saved phone the
  database sends nothing; without the secret the function answers 503.

Set up once, by the owner (a secret is never sent in a chat and never committed):

1. console.firebase.google.com: Create a project (Analytics is not needed). Add an Android app with the package
   name `com.poultrymedix.app` and download `google-services.json` into `android/app/` of the phone repository
   (git-ignored).
2. Project settings > Service accounts > Generate new private key. Open the file, copy all of it.
3. Supabase > Edge Functions > Secrets: name `FIREBASE_SERVICE_ACCOUNT`, value: the copied text. Then delete
   the downloaded file.
4. Run migrations 202701070001 and 202701080001, deploy `supabase/functions/push/index.ts` as `push` with
   "Verify JWT" on, put the app's public key in the closed table `push_settings` (`app_key`), build and install the app.

What it cannot do: an app stopped with "Force stop", or put in Samsung's "Deep sleeping apps", gets nothing
until it is opened. Without internet the call does not arrive. Android 7 or newer is needed. A browser cannot
ring like a phone: the web app rings only in an open tab. iPhone would need Apple's own push (PushKit, CallKit).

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
- An incoming call plays the ringtone chosen on the phone (`packages/phone_ring`), follows silent and vibrate mode, and stops after 65 seconds. In the background it rings too, see the last section.
- An app that Android has closed rings through Firebase Cloud Messaging, see above.

## Messages, another time, money back (2026-12-28)

Migration 202701070001. The person who booked and the booked vet can write to each other from the moment the
payment is sent until three days after the consultation; nobody else can read it. The person can move the
booking to another free time of the same vet (three times at most, the payment stays), or cancel it: money
that was paid is then due back within seven working days (Friday and Saturday do not count). The owner gets an
email and the row waits in the admin panel under "Refunds" until a TrxID is entered.

## The sound of a call and of a reminder on Android (2026-12-29)

Samsung plays every notification sound at the notification volume, whatever the channel asks for (tried on an
A53). On a phone where that volume is 0 a call was silent although the ring volume was full. So the app rings
itself: `packages/phone_ring` in the phone repository.

- A call: the notification (channel `consult_calls_own_ring`) is silent; `RingService` keeps the app awake and
  plays the phone's own ringtone at the **ring volume**, with vibration, for 60 seconds at most. Silent and vibrate
  mode are respected. If Android does not allow the service, the older channel `consult_calls_ring` rings instead.
- `CallPushReceiver` starts that ringing by itself the moment the push arrives (0.1 s on the A53). The app's own code
  needs about a second to start, and a phone short of memory closed the app within that second, so nothing rang.
- The call screen is seen over the lock screen and the screen saver, can be answered there, and stays there until the
  call ends (`PhoneRing.inCall`); then the phone is locked as before.
- A reminder: makes the phone's notification sound. Where the notification volume is 0 but the ring volume is not,
  `ChimeReceiver` plays the phone's alarm tone for 6 seconds. After a restart of the phone this extra sound is back
  when the app is opened again; the reminder itself comes either way.
