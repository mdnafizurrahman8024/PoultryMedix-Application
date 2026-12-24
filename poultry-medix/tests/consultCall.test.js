// Doctor-started calls, call room, ringing and 15 / 5-minute reminders (202612260001).
// Pure rules, the RPC adapter with a mocked Supabase client, the Dev Guest local simulation and
// source checks of the screens. Offline: no network, no DOM.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  CALL_BANNERS,
  RING_TTL_MS,
  callBanner,
  callBannerKey,
  callErrorKey,
  callWindowStatus,
  consultToRxBooking,
  dueReminders,
  effectiveCallState,
  formatHms,
  isBookingRef,
  normalizeCallView,
  normalizeVetConsults,
  reminderKey,
  reminderTimesFor,
  remindersForNotifications,
  ringSecondsLeft,
  safeRoomName,
  slotCountdown,
  userCallActions,
  vetCallActions,
  vetCallBlockReason,
} from '../src/lib/consultCall.js'
import { CONSULT_CALL_SIGNALS_TABLE, createConsultCallApi } from '../src/lib/consultCallApi.js'
import { DEV_GUEST_VET_ID, createLocalVetSlotsStore } from '../src/lib/localVetSlots.js'
import { buildIntakePayload, createInitialIntake, normalizeMyBookings } from '../src/lib/consultBooking.js'
import { buildAppNotifications } from '../src/lib/notificationsEngine.js'
import { RING_PATTERN, startRingtone } from '../src/lib/ringtone.js'

const en = JSON.parse(readFileSync(new URL('../src/locales/en/translation.json', import.meta.url), 'utf8'))
const bn = JSON.parse(readFileSync(new URL('../src/locales/bn/translation.json', import.meta.url), 'utf8'))
const src = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

// 2026-12-18 10:00 in Dhaka (UTC+6).
const NOW = Date.parse('2026-12-18T04:00:00Z')
const MIN = 60_000
const SLOT = '2026-12-18T05:00:00.000Z' // 11:00 Dhaka
const REF = 'PMX-BK-AB12CD'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

function view(extra = {}) {
  return normalizeCallView({
    booking_ref: REF,
    role: 'user',
    status: 'confirmed',
    starts_at: SLOT,
    duration_mins: 30,
    call_state: 'none',
    ...extra,
  })
}

/* ------------------------------------------------------------------ countdown, window, ring */

test('countdown: HH:MM:SS to the slot, then time since it started', () => {
  assert.equal(formatHms(0), '00:00:00')
  assert.equal(formatHms(3_723_000), '01:02:03')
  assert.deepEqual(slotCountdown(SLOT, NOW), { phase: 'before', text: '01:00:00', ms: 60 * MIN })
  assert.equal(slotCountdown(SLOT, NOW + 59 * MIN + 59_500).text, '00:00:01')
  const started = slotCountdown(SLOT, NOW + 62 * MIN)
  assert.equal(started.phase, 'started')
  assert.equal(started.text, '00:02:00')
  assert.equal(slotCountdown('not a date', NOW).phase, 'unknown')
})

test('call window: 10 minutes before the slot … 45 minutes after it ends', () => {
  const at = (ms) => callWindowStatus({ startsAt: SLOT, durationMins: 30, now: ms })
  const st = Date.parse(SLOT)
  assert.equal(at(st - 10 * MIN - 1000), 'too_early')
  assert.equal(at(st - 10 * MIN), 'open')
  assert.equal(at(st + 75 * MIN), 'open')
  assert.equal(at(st + 75 * MIN + 1000), 'too_late')
})

test('ring: 60 seconds, then the call shows as missed', () => {
  const expires = new Date(NOW + RING_TTL_MS).toISOString()
  assert.equal(RING_TTL_MS, 60_000)
  assert.equal(effectiveCallState('ringing', expires, NOW), 'ringing')
  assert.equal(ringSecondsLeft(expires, NOW + 15_000), 45)
  assert.equal(effectiveCallState('ringing', expires, NOW + RING_TTL_MS + 1), 'missed')
  assert.equal(ringSecondsLeft(expires, NOW + RING_TTL_MS + 1), 0)
  assert.equal(effectiveCallState('weird', null, NOW), 'none')
})

/* ------------------------------------------------------------------ banner priority */

test('banner: one status in priority order', () => {
  const st = Date.parse(SLOT)
  const b = (extra, now = st) => callBanner({ status: 'confirmed', callState: 'none', startsAt: SLOT, durationMins: 30, now, ...extra })
  assert.equal(b({ rxSentAt: '2026-12-18T05:20:00Z', callState: 'ringing' }), 'prescription_sent')
  assert.equal(b({ status: 'completed' }), 'prescription_sent')
  assert.equal(b({ callState: 'ended' }), 'call_completed')
  assert.equal(b({ callState: 'ringing', ringExpiresAt: new Date(st + 30_000).toISOString() }), 'ringing')
  assert.equal(b({ callState: 'ringing', ringExpiresAt: new Date(st - 1000).toISOString() }), 'missed')
  assert.equal(b({ callState: 'in_call' }), 'in_call')
  assert.equal(b({ callState: 'room_open' }), 'room_open')
  assert.equal(b({ callState: 'declined' }), 'declined')
  assert.equal(b({}), 'waiting')
  assert.equal(b({}, NOW), 'scheduled')
  assert.equal(b({ status: 'held' }), 'unpaid')
  assert.equal(b({}, st + 3 * 60 * MIN), 'closed')
  assert.equal(b({ status: 'cancelled' }), 'closed')
  // Every banner has EN + BN text, and the doctor's variants too.
  for (const banner of CALL_BANNERS) {
    for (const role of ['user', 'vet']) {
      const key = callBannerKey(banner, role)
      assert.ok(en[key] && bn[key], key)
    }
  }
  assert.equal(en.callBanner_waiting, 'Payment Verified • Waiting for Doctor')
  assert.equal(en.callBanner_ringing, 'Doctor is Calling...')
  assert.equal(en.callBanner_scheduled, 'Doctor will call at scheduled time')
})

/* ------------------------------------------------------------------ who may do what */

test('actions: the user only answers / declines / joins; only the doctor opens or calls', () => {
  const st = Date.parse(SLOT)
  assert.deepEqual(userCallActions(view(), st), [])
  assert.deepEqual(userCallActions(view({ call_state: 'ringing', ring_expires_at: new Date(st + 30_000).toISOString() }), st), ['answer', 'decline'])
  assert.deepEqual(userCallActions(view({ call_state: 'room_open' }), st), ['join'])
  assert.deepEqual(userCallActions(view({ call_state: 'in_call' }), st), ['rejoin', 'end'])
  for (const state of ['none', 'room_open', 'ringing', 'missed', 'declined', 'in_call', 'ended']) {
    const actions = userCallActions(view({ call_state: state, ring_expires_at: new Date(st + 30_000).toISOString() }), st)
    assert.ok(!actions.some((a) => ['open_room', 'call_audio', 'call_video'].includes(a)), state)
  }
  // A vet view never gives user actions and vice versa.
  assert.deepEqual(userCallActions(view({ role: 'vet' }), st), [])
  assert.deepEqual(vetCallActions(view(), st), [])

  const vet = (extra) => view({ role: 'vet', ...extra })
  assert.deepEqual(vetCallActions(vet(), st), ['open_room', 'call_audio', 'call_video', 'send_prescription'])
  assert.deepEqual(vetCallActions(vet({ call_state: 'room_open' }), st), ['open_room', 'call_audio', 'call_video', 'end', 'send_prescription'])
  assert.deepEqual(vetCallActions(vet({ call_state: 'in_call' }), st), ['rejoin', 'end', 'send_prescription'])
  assert.deepEqual(vetCallActions(vet({ status: 'completed', rx_sent_at: SLOT }), st), ['send_prescription'])
  // Outside the window the buttons stay but are disabled with a reason.
  assert.equal(vetCallBlockReason(vet(), NOW), 'too_early')
  assert.equal(vetCallBlockReason(vet(), st), '')
  assert.equal(vetCallBlockReason(vet(), st + 3 * 60 * MIN), 'too_late')
  assert.equal(vetCallBlockReason(vet({ status: 'held' }), st), 'not_paid')
  assert.equal(vetCallBlockReason(vet({ rx_sent_at: SLOT }), st), 'completed')
  for (const code of ['too_early', 'too_late', 'not_paid', 'completed', 'server_not_ready', 'not_linked_vet', 'network', 'whatever']) {
    const key = callErrorKey(code)
    assert.ok(en[key] && bn[key], key)
  }
})

test('room name: the server name is used as-is when safe, never invented', () => {
  assert.equal(safeRoomName('PoultryMedix-0123456789abcdef0123'), 'PoultryMedix-0123456789abcdef0123')
  assert.equal(safeRoomName('PoultryMedix-<script>'), '')
  assert.equal(safeRoomName(''), '')
  assert.equal(view({ room: 'PoultryMedix-0123456789abcdef0123' }).room, 'PoultryMedix-0123456789abcdef0123')
  assert.equal(view({ room: 'evil room' }).room, '')
  assert.equal(normalizeCallView({ booking_ref: 'nope' }), null)
  assert.equal(isBookingRef(REF), true)
  assert.equal(isBookingRef('PMX-TRX-1'), false)
})

test('vet consult rows → call view and a prefilled prescription booking (bookingId = booking_ref)', () => {
  const [row] = normalizeVetConsults([{
    booking_ref: REF, starts_at: SLOT, duration_mins: 30, status: 'confirmed', call_state: 'none',
    caller_name: 'Rahim', shed_name: 'Shed A', species: 'Broiler', flock_size: 1200, flock_age_days: 21,
    avg_weight_g: 850, district: 'Rajshahi', upazila: 'Bagha', concern: 'Coughing for two days', attachment_count: 2,
  }, { booking_ref: 'bad' }])
  assert.equal(row.bookingRef, REF)
  const rx = consultToRxBooking(row)
  assert.equal(rx.id, REF)
  assert.equal(rx.trxId, REF)
  assert.equal(rx.farmerName, 'Rahim')
  assert.equal(rx.age, '21 days')
  assert.equal(rx.averageWeight, '0.85', 'kilograms, as the prescription form shows it')
  assert.equal(rx.concern, 'Coughing for two days')
  assert.deepEqual(normalizeMyBookings([{ booking_ref: REF, vet_directory_id: 'x', starts_at: SLOT, duration_mins: 30, status: 'confirmed', call_state: 'ringing', call_type: 'audio', rx_sent_at: null }])
    .map((b) => [b.callState, b.callType, b.rxSentAt]), [['ringing', 'audio', '']])
})

/* ------------------------------------------------------------------ reminders */

function reminderRows(extra = {}) {
  const st = Date.parse(SLOT)
  return [15, 5].map((m) => ({
    booking_ref: REF, role: 'user', minutes_before: m, fire_at: new Date(st - m * MIN).toISOString(),
    starts_at: SLOT, duration_mins: 30, other_name: 'Dr. Md. Niamot Ali', other_name_bn: 'ডা. মো. নিয়ামত আলী', fired_at: null, ...extra,
  }))
}

test('reminders: 15 then 5 minutes; both past → only the 5-minute one shows, both are marked', () => {
  const st = Date.parse(SLOT)
  assert.equal(reminderKey(REF, 15), `${REF}:15`)
  assert.deepEqual(reminderTimesFor(SLOT).map((r) => [r.minutesBefore, r.fireAt]), [[15, '2026-12-18T04:45:00.000Z'], [5, '2026-12-18T04:55:00.000Z']])
  assert.deepEqual(dueReminders(reminderRows(), { now: st - 20 * MIN }).show, [])
  const first = dueReminders(reminderRows(), { now: st - 14 * MIN })
  assert.deepEqual(first.show.map((r) => r.key), [`${REF}:15`])
  // Opened late: both are due → only the 5-minute one is shown, both are marked fired.
  const late = dueReminders(reminderRows(), { now: st - 2 * MIN })
  assert.deepEqual(late.show.map((r) => r.key), [`${REF}:5`])
  assert.deepEqual(late.mark.map((r) => r.key).sort(), [`${REF}:15`, `${REF}:5`])
  // Never twice: locally fired keys and server fired_at are both respected.
  assert.deepEqual(dueReminders(reminderRows(), { now: st - 2 * MIN, firedKeys: [`${REF}:15`, `${REF}:5`] }).show, [])
  assert.deepEqual(dueReminders(reminderRows({ fired_at: SLOT }), { now: st - 2 * MIN }).show, [])
  // After the slot has ended nothing pops up.
  assert.deepEqual(dueReminders(reminderRows(), { now: st + 31 * MIN }).show, [])
  // The Notifications list keeps the ones whose time has come (fire_at <= now), once each.
  assert.deepEqual(remindersForNotifications(reminderRows(), st - 10 * MIN).map((r) => r.key), [`${REF}:15`])
})

test('reminders in Notifications: one item per booking and interval, tap opens the call room', () => {
  const st = Date.parse(SLOT)
  const rows = remindersForNotifications([...reminderRows(), ...reminderRows()], st - 2 * MIN)
  const items = buildAppNotifications({ language: 'en', consultReminders: rows, freeSeminars: [], govtNotices: [] })
    .filter((n) => String(n.id).startsWith('consult-reminder-'))
  assert.deepEqual(items.map((n) => n.id).sort(), [`consult-reminder-${REF}:15`, `consult-reminder-${REF}:5`])
  for (const item of items) {
    assert.equal(item.callRoomRef, REF)
    assert.equal(item.targetView, 'telemedicine')
    assert.match(item.body, /11:00/)
  }
  const bnItems = buildAppNotifications({ language: 'bn', consultReminders: rows, freeSeminars: [], govtNotices: [] })
    .filter((n) => String(n.id).startsWith('consult-reminder-'))
  assert.match(bnItems[0].title, /মিনিট পর পরামর্শ/)
})

/* ------------------------------------------------------------------ RPC adapter (mocked Supabase) */

function mockClient(handler) {
  const calls = []
  return {
    calls,
    async rpc(name, params) {
      calls.push([name, params])
      return handler(name, params)
    },
  }
}

const serverView = (extra = {}) => ({
  ok: true, code: 'ok', booking_ref: REF, role: 'user', status: 'confirmed', starts_at: SLOT, duration_mins: 30,
  call_state: 'none', room: null, doctor_name: 'Dr. Md. Niamot Ali', ...extra,
})

test('RPC adapter: right function names and parameters', async () => {
  const client = mockClient((name) => {
    if (name === 'vet_list_my_consults' || name === 'list_my_consult_reminders') return { data: [], error: null }
    if (name === 'mark_consult_reminder_fired') return { data: true, error: null }
    return { data: serverView(), error: null }
  })
  const api = createConsultCallApi({ client, userId: '6f1c2f7e-8a8b-4c1e-9f55-0d2b6c1a9e10' })
  const got = await api.getCall(REF.toLowerCase())
  assert.equal(got.ok, true)
  assert.equal(got.view.bookingRef, REF)
  await api.vetOpenRoom(REF)
  await api.vetCallUser(REF, 'audio')
  await api.vetCallUser(REF, 'nonsense')
  await api.answer(REF)
  await api.decline(REF)
  await api.end(REF)
  await api.vetListMyConsults({ from: '2026-12-18', days: 14 })
  await api.listReminders()
  assert.deepEqual(await api.markReminderFired(REF, 5), { ok: true, first: true })
  assert.deepEqual(client.calls, [
    ['get_consult_call', { p_ref: REF }],
    ['vet_open_call_room', { p_ref: REF }],
    ['vet_call_user', { p_ref: REF, p_call_type: 'audio' }],
    ['vet_call_user', { p_ref: REF, p_call_type: 'video' }],
    ['user_answer_call', { p_ref: REF }],
    ['user_decline_call', { p_ref: REF }],
    ['end_consult_call', { p_ref: REF }],
    ['vet_list_my_consults', { p_from: '2026-12-18', p_days: 14 }],
    ['list_my_consult_reminders', {}],
    ['mark_consult_reminder_fired', { p_ref: REF, p_minutes: 5 }],
  ])
  // A bad ref never reaches the server.
  assert.equal((await api.getCall('../x')).code, 'not_found')
  assert.equal(client.calls.length, 10)
  // Server: rxSent is the trigger's job (no extra call).
  assert.deepEqual(api.rxSent(REF), { ok: false, counted: false })
  assert.equal(CONSULT_CALL_SIGNALS_TABLE, 'consult_call_signals')
})

test('RPC adapter: missing function / 404 → server_not_ready, error codes passed through, never throws', async () => {
  for (const error of [
    { code: 'PGRST202', message: 'Could not find the function public.get_consult_call' },
    { code: '42883', message: 'function get_consult_call does not exist' },
    { status: 404, message: 'Not Found' },
  ]) {
    const api = createConsultCallApi({ client: mockClient(() => ({ data: null, error })) })
    assert.deepEqual(await api.getCall(REF), { ok: false, code: 'server_not_ready', view: null })
    assert.equal((await api.vetListMyConsults()).code, 'server_not_ready')
    assert.deepEqual((await api.listReminders()).rows, [])
    assert.deepEqual(await api.markReminderFired(REF, 15), { ok: false, first: false })
  }
  const tooEarly = createConsultCallApi({ client: mockClient(() => ({ data: null, error: { code: 'P0001', message: 'too_early' } })) })
  assert.equal((await tooEarly.vetCallUser(REF, 'video')).code, 'too_early')
  const throwing = createConsultCallApi({ client: { rpc: async () => { throw new Error('offline') } } })
  assert.equal((await throwing.answer(REF)).code, 'network')
  const noClient = createConsultCallApi({})
  assert.equal((await noClient.getCall(REF)).code, 'server_not_ready')
  // Answer shape { ok: false, code } from the function itself.
  const refused = createConsultCallApi({ client: mockClient(() => ({ data: { ok: false, code: 'not_paid' }, error: null })) })
  assert.deepEqual(await refused.vetOpenRoom(REF), { ok: false, code: 'not_paid', view: null })
})

/* ------------------------------------------------------------------ Dev Guest simulation */

test('Dev Guest: vet-only calls, window, ring expiry, answer / decline / end, Rx → completed + one case once', async () => {
  let now = NOW
  const local = createLocalVetSlotsStore({ storage: memoryStorage(), now: () => now, seedVetIds: [], notify: () => {} })
  const client = mockClient(() => ({ data: null, error: null }))
  let vetRole = false
  const api = createConsultCallApi({ client, isDevGuest: true, local, isVetRole: () => vetRole })

  // The Dev Guest's own test card gets a slot at 11:00 Dhaka; the Dev Guest books it as the user.
  assert.equal(local.vetAddSlots({ dates: ['2026-12-18'], start: '11:00', end: '11:30', duration: 30 }), 1)
  const [slot] = local.listVetSlots(DEV_GUEST_VET_ID, { from: '2026-12-18', days: 1 })
  const intake = buildIntakePayload({
    ...createInitialIntake(), callerName: 'Rahim Uddin', species: 'Broiler', district: 'Rajshahi', upazila: 'Bagha',
    division: 'Rajshahi', locationSource: 'manual', concern: 'Birds are coughing since two days',
  })
  const held = local.bookVetSlot(slot.slot_id, intake)
  const ref = held.booking_ref

  vetRole = true
  assert.equal((await api.vetCallUser(ref, 'video')).code, 'not_paid')
  assert.equal(local.confirmBooking(ref), true)
  assert.equal((await api.vetCallUser(ref, 'video')).code, 'too_early')

  // The user can never start: no user RPC opens a room or rings.
  vetRole = false
  assert.equal((await api.answer(ref)).code, 'not_calling')
  const userView = await api.getCall(ref)
  assert.equal(userView.view.role, 'user')
  assert.equal(userView.view.room, '', 'the user does not get the room before the doctor opens it')
  assert.equal(callBanner({ ...userView.view, now }), 'scheduled')

  // 10 minutes before: the doctor may call. The ring lasts 60 s, then it is missed.
  now = Date.parse(SLOT) - 10 * MIN
  vetRole = true
  const consults = await api.vetListMyConsults({ days: 14 })
  assert.deepEqual(consults.rows.map((r) => r.bookingRef), [ref])
  const ringing = await api.vetCallUser(ref, 'audio')
  assert.equal(ringing.ok, true)
  assert.equal(ringing.view.callState, 'ringing')
  assert.match(ringing.view.room, /^PoultryMedix-[a-f0-9]{20}$/)
  now += RING_TTL_MS + 1000
  vetRole = false
  assert.equal((await api.getCall(ref)).view.callState, 'missed')
  assert.equal((await api.answer(ref)).code, 'not_calling')

  // Called again → declined; called again → answered → in call → ended by the doctor.
  vetRole = true
  await api.vetCallUser(ref, 'video')
  vetRole = false
  assert.equal((await api.decline(ref)).view.callState, 'declined')
  vetRole = true
  await api.vetCallUser(ref, 'video')
  vetRole = false
  const answered = await api.answer(ref)
  assert.equal(answered.view.callState, 'in_call')
  assert.equal(answered.view.room, ringing.view.room, 'same room for both sides')
  assert.equal(local.listMyBookings()[0].call_state, 'in_call')
  vetRole = true
  assert.equal((await api.end(ref)).view.callState, 'ended')

  // The doctor opens the room instead of ringing: the user joins.
  await api.vetOpenRoom(ref)
  vetRole = false
  assert.deepEqual(userCallActions((await api.getCall(ref)).view, now), ['join'])
  assert.equal((await api.answer(ref)).view.callState, 'in_call')

  // Prescription sent for the booking → call ended, completed, Prescription Sent, one case once.
  assert.equal(local.localCompletedCases(DEV_GUEST_VET_ID), 0)
  assert.deepEqual(api.rxSent(ref), { ok: true, counted: true })
  assert.deepEqual(api.rxSent(ref), { ok: true, counted: false })
  assert.equal(local.localCompletedCases(DEV_GUEST_VET_ID), 1)
  assert.equal(local.directoryInfo(DEV_GUEST_VET_ID).local_completed_cases, 1)
  const done = (await api.getCall(ref)).view
  assert.equal(done.status, 'completed')
  assert.equal(done.callState, 'ended')
  assert.equal(callBanner({ ...done, now }), 'prescription_sent')
  vetRole = true
  assert.equal((await api.vetCallUser(ref, 'video')).code, 'completed')

  // Too late after the window.
  now = Date.parse(SLOT) + 30 * MIN + 46 * MIN
  assert.equal((await api.vetOpenRoom(ref)).code, 'completed')

  // Reminders for both sides, marked once per role.
  now = Date.parse(SLOT) - 4 * MIN
  vetRole = false
  const userReminders = await api.listReminders()
  assert.deepEqual(userReminders.rows.map((r) => [r.role, r.minutesBefore]), [['user', 15], ['user', 5]])
  vetRole = true
  const vetReminders = await api.listReminders()
  assert.deepEqual(vetReminders.rows.map((r) => [r.role, r.minutesBefore, r.otherName]), [['vet', 15, 'Rahim Uddin'], ['vet', 5, 'Rahim Uddin']])
  assert.deepEqual(await api.markReminderFired(ref, 5), { ok: true, first: true })
  assert.deepEqual(await api.markReminderFired(ref, 5), { ok: true, first: false })
  assert.equal((await api.listReminders()).rows.find((r) => r.minutesBefore === 5).firedAt !== null, true)

  // The Dev Guest never touches Supabase.
  assert.deepEqual(client.calls, [])
})

test('ringtone: Web Audio bursts and vibration; stop() silences both; no audio support → no crash', () => {
  const started = []
  const vibrations = []
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    createOscillator: () => ({ frequency: { setValueAtTime() {} }, connect() {}, start: () => started.push('osc'), stop() {}, type: '' }),
    createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }),
    close: () => started.push('closed'),
    resume() {},
  }
  const stop = startRingtone({ createContext: () => ctx, nav: { vibrate: (p) => vibrations.push(p) } })
  assert.ok(started.includes('osc'))
  assert.ok(vibrations.length >= 1)
  stop()
  assert.ok(started.includes('closed'))
  assert.deepEqual(vibrations.at(-1), 0)
  assert.ok(RING_PATTERN.length >= 2)
  const silent = startRingtone({ createContext: () => { throw new Error('no audio') }, nav: {} })
  silent()
})

/* ------------------------------------------------------------------ screens (source checks) */

test('screens: no user-side call start anywhere; only the doctor opens / calls', () => {
  const page = src('veterinary/Telemedicine.jsx')
  assert.doesNotMatch(page, /farmerJoinAudioBtn|farmerJoinVideoBtn/)
  assert.doesNotMatch(page, /participantRole="farmer"/)
  assert.doesNotMatch(page, /farmerCanJoinCall|handleVetInitiateDirectCall|vetRingVideoBtn/)
  assert.match(page, /data-action="open-call-room"/)
  assert.match(page, /<VetConsultQueue/)
  assert.match(page, /data-action="dev-mark-paid"/)
  // Mark paid (Dev test) only with the Dev Guest local-test bypass on the dev server.
  assert.match(page, /const devMarkPaidAllowed = Boolean\(import\.meta\.env\.DEV\) && showDevGuestVet/)
  assert.match(page, /callApi\?\.rxSent\(structuredPrescription\.bookingId\)/)

  const panel = src('veterinary/CallRoomPanel.jsx')
  for (const sel of ['data-call-room=', 'data-call-countdown=', 'data-call-banner=', 'data-call-reminders', 'data-reminder=',
    'data-action="vet-open-room"', 'data-action="vet-call-audio"', 'data-action="vet-call-video"', 'data-action="end-call"',
    'data-action="send-prescription"', 'data-action="enable-reminders"', 'data-action="answer-call"', 'data-action="decline-call"']) {
    assert.ok(panel.includes(sel), sel)
  }
  // The user branch ({!isVet && !isIntern && …}) has no vet-call / open-room control.
  const userBranch = panel.slice(panel.indexOf('{!isVet && !isIntern && ('), panel.indexOf('{isVet && ('))
  assert.ok(userBranch.length > 100)
  assert.doesNotMatch(userBranch, /vet-open-room|vet-call-audio|vet-call-video|vetOpenRoom|vetCallUser/)
  assert.match(panel, /const userActions = isVet \|\| isIntern \? \[\] : userCallActions/)
  // The intern of the case only joins or writes the draft: no open / call / answer / end control.
  const internBranch = panel.slice(panel.indexOf('{isIntern && ('), panel.indexOf('{!isVet && !isIntern && ('))
  assert.ok(internBranch.length > 100)
  assert.match(internBranch, /internJoinCall/)
  assert.doesNotMatch(internBranch, /vet-|vetOpenRoom|vetCallUser|answer-call|decline-call|end-call|endCall|userAnswer|userDecline/)
  // Notification permission is only asked on the button click.
  assert.equal((panel.match(/requestPermission\(/g) || []).length, 1)

  const center = src('veterinary/CallCenter.jsx')
  assert.match(center, /data-incoming-call=\{incoming\.bookingRef\}/)
  assert.match(center, /data-action="answer-call"/)
  assert.match(center, /data-action="decline-call"/)
  assert.match(center, /startRingtone/)
  assert.doesNotMatch(center, /requestPermission\(/)
  assert.doesNotMatch(center, /vetCallUser|vetOpenRoom/)

  const queue = src('veterinary/VetConsultQueue.jsx')
  for (const sel of ['vet-open-room', 'vet-call-audio', 'vet-call-video', 'send-prescription', 'open-call-room']) assert.ok(queue.includes(`data-action="${sel}"`), sel)

  const history = src('veterinary/ActivityHistory.jsx')
  assert.match(history, /data-action="open-call-room"/)
  const dash = src('Dashboard.jsx')
  assert.match(dash, /<CallCenter \/>/)
  assert.match(dash, /item\.callRoomRef/)

  // The Jitsi room is the server's name as-is (shared with the Android app).
  const stage = src('veterinary/LiveMediaStage.jsx')
  assert.match(stage, /exactJitsiRoom/)
})

test('strings: every new call / reminder key in EN and BN; role manual and rmUpdated mention the calls', () => {
  const used = new Set()
  for (const file of ['veterinary/CallCenter.jsx', 'veterinary/CallRoomPanel.jsx', 'veterinary/VetConsultQueue.jsx']) {
    for (const m of src(file).matchAll(/\bt\('([A-Za-z_]+)'/g)) used.add(m[1])
  }
  for (const key of ['callRoomOpenBtn', 'callDevMarkPaidBtn', 'callDevMarkPaidDone', 'callUserNoStartNote']) used.add(key)
  for (const key of used) {
    assert.ok(typeof en[key] === 'string' && en[key], `en ${key}`)
    assert.ok(typeof bn[key] === 'string' && bn[key], `bn ${key}`)
  }
  assert.equal(en.callDevMarkPaidBtn, 'Mark paid (Dev test)')
  for (const key of ['rm_telemed_farmer', 'rm_telemed_student', 'rm_telemed_intern']) {
    assert.match(en[key], /you never start a call/)
    assert.match(bn[key], /কখনো কল শুরু করবেন না/)
  }
  assert.match(en.rm_telemed_vet, /only you, the booked doctor, start a call/)
  assert.match(bn.rm_telemed_vet, /কল শুধু আপনি/)
  assert.match(en.rmUpdated, /December 2026/)
  assert.match(bn.rmUpdated, /ডিসেম্বর ২০২৬/)
})

test('reminder rows survive a second normalization (API rows go into dueReminders)', async () => {
  const { normalizeReminderRows, dueReminders, remindersForNotifications } = await import('../src/lib/consultCall.js')
  const startsAt = '2026-12-18T07:01:00.000Z'
  const once = normalizeReminderRows([
    { booking_ref: 'PMX-BK-CF58PZ', role: 'user', minutes_before: 15, fire_at: '2026-12-18T06:46:00.000Z', starts_at: startsAt, duration_mins: 15, other_name: 'Dr. X' },
    { booking_ref: 'PMX-BK-CF58PZ', role: 'user', minutes_before: 5, fire_at: '2026-12-18T06:56:00.000Z', starts_at: startsAt, duration_mins: 15, other_name: 'Dr. X' },
  ])
  assert.deepEqual(normalizeReminderRows(once), once)
  const now = Date.parse('2026-12-18T06:50:00.000Z')
  assert.deepEqual(remindersForNotifications(once, now).map((r) => r.key), ['PMX-BK-CF58PZ:15'])
  const { show, mark } = dueReminders(once, { now, firedKeys: [] })
  assert.deepEqual(show.map((r) => r.key), ['PMX-BK-CF58PZ:15'])
  assert.deepEqual(mark.map((r) => r.key), ['PMX-BK-CF58PZ:15'])
})
