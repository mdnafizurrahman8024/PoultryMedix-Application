/**
 * Doctor-started consultation calls, the call room / waiting room and the 15- and 5-minute reminders
 * (supabase/migrations/202612260001_vet_calls_and_reminders.sql). Pure rules, UI-free and unit-tested
 * (tests/consultCall.test.js). Keep in step with the Flutter app.
 *
 * - Only the booked Registered Vet opens the room or calls; the user can only answer, decline or
 *   join a room the doctor opened. The room name comes from the server answer only.
 * - Calls are allowed from 10 minutes before the slot until 45 minutes after it ends, for a paid
 *   (confirmed) booking. A ring lasts 60 seconds, then reads "missed".
 */

export const CALL_WINDOW_BEFORE_MS = 10 * 60_000
export const CALL_WINDOW_AFTER_END_MS = 45 * 60_000
export const RING_TTL_MS = 60_000
export const CALL_POLL_MS = 15_000
export const REMINDER_POLL_MS = 60_000
/** How often an open app asks the server: near a call, with a booking, without one. */
export const POLL_BY_PACE = Object.freeze({ near: CALL_POLL_MS, live: REMINDER_POLL_MS, idle: 300_000 })
/** The three days of care after a consultation, and the evening of the last one. */
const AFTER_CALL_MS = 4 * 86_400_000
export const REMINDER_MINUTES = Object.freeze([15, 5])
/** Slot length assumed when a reminder row carries none (the longest slot doctors can open). */
export const DEFAULT_SLOT_MINUTES = 30

export const CALL_STATES = Object.freeze(['none', 'room_open', 'ringing', 'missed', 'declined', 'in_call', 'ended'])
export const CALL_TYPES = Object.freeze(['audio', 'video'])
export const CALL_ERROR_CODES = Object.freeze([
  'not_linked_vet',
  'not_found',
  'completed',
  'not_paid',
  'too_early',
  'too_late',
  'invalid_call_type',
  'not_calling',
  'not_signed_in',
  'not_allowed',
])

/** Banner ids, in priority order (data-call-banner). */
export const CALL_BANNERS = Object.freeze([
  'prescription_sent',
  'call_completed',
  'ringing',
  'in_call',
  'room_open',
  'missed',
  'declined',
  'waiting',
  'scheduled',
  'unpaid',
  'closed',
])

export const BOOKING_REF_RE = /^PMX-BK-[A-Z0-9]{6}$/
const ROOM_RE = /^PoultryMedix-[a-f0-9]{20}$/

function toMs(value) {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim()) return Date.parse(value)
  return NaN
}

function isoOrNull(value) {
  const ms = toMs(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

export function isBookingRef(value) {
  return BOOKING_REF_RE.test(String(value || '').trim().toUpperCase())
}

export function normalizeBookingRef(value) {
  const ref = String(value || '').trim().toUpperCase()
  return BOOKING_REF_RE.test(ref) ? ref : ''
}

/** A server-made room name, or '' (anything else is never used to join). */
export function safeRoomName(value) {
  const room = String(value || '').trim()
  return ROOM_RE.test(room) ? room : ''
}

/* ---------------------------------------------------------------------------------------------
 * Countdown
 * ------------------------------------------------------------------------------------------- */

const pad2 = (n) => String(n).padStart(2, '0')

/** Milliseconds → "HH:MM:SS" (hours keep counting past 99). Negative → absolute value. */
export function formatHms(ms) {
  const total = Math.floor(Math.abs(Number(ms) || 0) / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`
}

/**
 * Countdown to the slot start. { phase: 'before' | 'started' | 'unknown', text: 'HH:MM:SS', ms }.
 * After the start, text is the time since the start ("Started HH:MM:SS ago").
 */
export function slotCountdown(startsAt, now = Date.now()) {
  const st = toMs(startsAt)
  const nowMs = toMs(now)
  if (!Number.isFinite(st) || !Number.isFinite(nowMs)) return { phase: 'unknown', text: '--:--:--', ms: 0 }
  const diff = st - nowMs
  if (diff > 0) return { phase: 'before', text: formatHms(Math.ceil(diff / 1000) * 1000), ms: diff }
  return { phase: 'started', text: formatHms(-diff), ms: diff }
}

/* ---------------------------------------------------------------------------------------------
 * Call window and ring expiry
 * ------------------------------------------------------------------------------------------- */

/** { opensAt, closesAt } in ms: 10 min before the slot … 45 min after it ends. */
export function callWindow(startsAt, durationMins = 0) {
  const st = toMs(startsAt)
  if (!Number.isFinite(st)) return { opensAt: NaN, closesAt: NaN }
  const dur = Math.max(0, Number(durationMins) || 0) * 60_000
  return { opensAt: st - CALL_WINDOW_BEFORE_MS, closesAt: st + dur + CALL_WINDOW_AFTER_END_MS }
}

/** 'too_early' | 'open' | 'too_late' (unknown times → 'too_early'). */
export function callWindowStatus({ startsAt, durationMins = 0, now = Date.now() } = {}) {
  const { opensAt, closesAt } = callWindow(startsAt, durationMins)
  const nowMs = toMs(now)
  if (!Number.isFinite(opensAt) || !Number.isFinite(nowMs)) return 'too_early'
  if (nowMs < opensAt) return 'too_early'
  if (nowMs > closesAt) return 'too_late'
  return 'open'
}

/**
 * Whether this person can be called or written to at all: 'near' (within the call window), 'live' (a
 * booking ahead, on hold or in its days of care) or 'idle'. Idle apps ask rarely and hold no live
 * connection, so the server's connections are left to the people who have a booking.
 */
export function callPace(bookings, now = Date.now()) {
  let pace = 'idle'
  for (const b of Array.isArray(bookings) ? bookings : []) {
    const start = toMs(b?.startsAt)
    if (!Number.isFinite(start)) continue
    if (b.status === 'held') {
      if (!b.heldUntil || toMs(b.heldUntil) > now) pace = 'live'
    } else if (b.status === 'confirmed' || b.status === 'completed') {
      if (b.status === 'confirmed' && callWindowStatus({ startsAt: b.startsAt, durationMins: b.durationMins, now }) === 'open') return 'near'
      if (start > now - AFTER_CALL_MS) pace = 'live'
    }
  }
  return pace
}

/** 'ringing' whose 60 seconds are over reads as 'missed' (same rule as the server). */
export function effectiveCallState(state, ringExpiresAt, now = Date.now()) {
  const s = CALL_STATES.includes(state) ? state : 'none'
  if (s !== 'ringing') return s
  const exp = toMs(ringExpiresAt)
  return !Number.isFinite(exp) || exp <= toMs(now) ? 'missed' : 'ringing'
}

/** Seconds left on a ring (0 when over). */
export function ringSecondsLeft(ringExpiresAt, now = Date.now()) {
  const exp = toMs(ringExpiresAt)
  if (!Number.isFinite(exp)) return 0
  return Math.max(0, Math.ceil((exp - toMs(now)) / 1000))
}

/* ---------------------------------------------------------------------------------------------
 * Call view (get_consult_call and the vet_* / user_* answers)
 * ------------------------------------------------------------------------------------------- */

/** get_consult_call jsonb → a safe camelCase view, or null. */
export function normalizeCallView(raw) {
  if (!raw || typeof raw !== 'object') return null
  const ref = normalizeBookingRef(raw.booking_ref)
  if (!ref) return null
  const status = ['held', 'confirmed', 'cancelled', 'expired', 'completed'].includes(raw.status) ? raw.status : 'expired'
  const state = CALL_STATES.includes(raw.call_state) ? raw.call_state : 'none'
  return {
    bookingRef: ref,
    role: ['vet', 'intern'].includes(raw.role) ? raw.role : 'user',
    status,
    startsAt: isoOrNull(raw.starts_at),
    durationMins: Math.max(0, Math.floor(Number(raw.duration_mins) || 0)),
    windowOpensAt: isoOrNull(raw.window_opens_at),
    windowClosesAt: isoOrNull(raw.window_closes_at),
    callState: state,
    callType: CALL_TYPES.includes(raw.call_type) ? raw.call_type : null,
    ringExpiresAt: isoOrNull(raw.ring_expires_at),
    callAnsweredAt: isoOrNull(raw.call_answered_at),
    callEndedAt: isoOrNull(raw.call_ended_at),
    rxSentAt: isoOrNull(raw.rx_sent_at),
    room: safeRoomName(raw.room),
    vetDirectoryId: String(raw.vet_directory_id || ''),
    doctorName: String(raw.doctor_name || ''),
    doctorNameBn: String(raw.doctor_name_bn || ''),
    callerName: String(raw.caller_name || ''),
    // Only for the Intern Doctor of the case: the booked doctor allowed them to join the call.
    canJoinCall: raw.can_join_call === true,
    // A free call within the days of care: the consultation it belongs to.
    followupOf: normalizeBookingRef(raw.followup_of),
  }
}

/** The view with the ring expiry applied at `now` (ringing → missed after 60 s). */
export function viewAt(view, now = Date.now()) {
  if (!view) return null
  const callState = effectiveCallState(view.callState, view.ringExpiresAt, now)
  return callState === view.callState ? view : { ...view, callState }
}

/**
 * The one status banner of the call room (priority order of the spec).
 * Input: { status, callState, rxSentAt, startsAt, durationMins, now }.
 */
export function callBanner({ status, callState, rxSentAt = null, startsAt = null, durationMins = 0, ringExpiresAt = null, now = Date.now() } = {}) {
  if (rxSentAt || status === 'completed') return 'prescription_sent'
  if (status === 'held') return 'unpaid'
  if (status !== 'confirmed') return 'closed'
  const state = effectiveCallState(callState, ringExpiresAt, now)
  if (state === 'ended') return 'call_completed'
  if (state === 'ringing') return 'ringing'
  if (state === 'in_call') return 'in_call'
  if (state === 'room_open') return 'room_open'
  if (state === 'missed') return 'missed'
  if (state === 'declined') return 'declined'
  const win = callWindowStatus({ startsAt, durationMins, now })
  if (win === 'open') return 'waiting'
  if (win === 'too_early') return 'scheduled'
  return 'closed'
}

/** Translation key of a banner. */
export function callBannerKey(banner, role = 'user') {
  const id = CALL_BANNERS.includes(banner) ? banner : 'closed'
  if (role === 'vet' && VET_BANNER_VARIANTS.includes(id)) return `callBanner_${id}_vet`
  if (role === 'intern' && INTERN_BANNER_VARIANTS.includes(id)) return `callBanner_${id}_intern`
  return `callBanner_${id}`
}

const VET_BANNER_VARIANTS = Object.freeze(['ringing', 'room_open', 'missed', 'declined', 'waiting', 'scheduled'])
const INTERN_BANNER_VARIANTS = VET_BANNER_VARIANTS

/** Why the doctor cannot open the room / call now: '' when allowed. Same order as the server. */
export function vetCallBlockReason(view, now = Date.now()) {
  if (!view) return 'not_found'
  if (view.status === 'completed' || view.rxSentAt) return 'completed'
  if (view.status !== 'confirmed') return 'not_paid'
  const win = callWindowStatus({ startsAt: view.startsAt, durationMins: view.durationMins, now })
  return win === 'open' ? '' : win
}

/**
 * What the user may do in the call room. Never a way to start a call: only answer / decline a
 * ringing call, join a room the doctor opened, rejoin / end a call that is on.
 */
export function userCallActions(view, now = Date.now()) {
  const v = viewAt(view, now)
  if (!v || v.role !== 'user' || v.status !== 'confirmed' || v.rxSentAt) return []
  if (v.callState === 'ringing') return ['answer', 'decline']
  if (v.callState === 'room_open') return ['join']
  if (v.callState === 'in_call') return ['rejoin', 'end']
  return []
}

/**
 * The Intern Doctor of the case may only join a call the doctor has opened, and only when the doctor
 * allowed it. They never answer, start or end the call.
 */
export function internCallActions(view, now = Date.now()) {
  const v = viewAt(view, now)
  if (!v || v.role !== 'intern' || !v.canJoinCall || v.status !== 'confirmed' || v.rxSentAt) return []
  return ['room_open', 'ringing', 'in_call'].includes(v.callState) ? ['join'] : []
}

/** What the booked doctor may do in the call room / on the queue card. */
export function vetCallActions(view, now = Date.now()) {
  const v = viewAt(view, now)
  if (!v || v.role !== 'vet') return []
  const actions = []
  if (!v.rxSentAt && v.status !== 'completed') {
    if (v.callState === 'ringing') actions.push('cancel_ring')
    else if (v.callState === 'in_call') actions.push('rejoin', 'end')
    else actions.push('open_room', 'call_audio', 'call_video')
    if (v.callState === 'room_open') actions.push('end')
  }
  if (v.status === 'confirmed' || v.status === 'completed') actions.push('send_prescription')
  return actions
}

/** Translation key for an RPC error code (call errors). */
export function callErrorKey(code) {
  const c = String(code || '')
  if (c === 'server_not_ready') return 'callErr_server_not_ready'
  return CALL_ERROR_CODES.includes(c) ? `callErr_${c}` : 'callErr_network'
}

/* ---------------------------------------------------------------------------------------------
 * Vet consult list (vet_list_my_consults)
 * ------------------------------------------------------------------------------------------- */

export function normalizeVetConsults(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && isBookingRef(row.booking_ref))
    .map((row) => {
      const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
      return {
        bookingRef: normalizeBookingRef(row.booking_ref),
        startsAt: isoOrNull(row.starts_at),
        durationMins: Math.max(0, Math.floor(Number(row.duration_mins) || 0)),
        status: row.status === 'completed' ? 'completed' : 'confirmed',
        callState: CALL_STATES.includes(row.call_state) ? row.call_state : 'none',
        callType: CALL_TYPES.includes(row.call_type) ? row.call_type : null,
        rxSentAt: isoOrNull(row.rx_sent_at),
        callerName: String(row.caller_name || ''),
        ownerName: String(row.owner_name || ''),
        shedName: String(row.shed_name || ''),
        species: String(row.species || ''),
        flockSize: num(row.flock_size),
        flockAgeDays: num(row.flock_age_days),
        avgWeightG: num(row.avg_weight_g),
        division: String(row.division || ''),
        district: String(row.district || ''),
        upazila: String(row.upazila || ''),
        unionName: String(row.union_name || ''),
        latitude: num(row.latitude),
        longitude: num(row.longitude),
        concern: String(row.concern || ''),
        attachmentCount: Math.max(0, Math.floor(Number(row.attachment_count) || 0)),
        followupOf: normalizeBookingRef(row.followup_of),
      }
    })
}

/** A vet consult row as the call view shape (the queue card uses the same banner rules). */
export function consultToView(consult) {
  if (!consult) return null
  return {
    bookingRef: consult.bookingRef,
    role: 'vet',
    status: consult.status,
    startsAt: consult.startsAt,
    durationMins: consult.durationMins,
    callState: consult.callState,
    callType: consult.callType,
    ringExpiresAt: null,
    rxSentAt: consult.rxSentAt,
    room: '',
    callerName: consult.callerName,
  }
}

/** Booking details for the prescription builder (loadBookingIntoPrescription shape). */
export function consultToRxBooking(consult) {
  if (!consult) return null
  return {
    id: consult.bookingRef,
    trxId: consult.bookingRef,
    farmerName: consult.callerName || consult.ownerName,
    farmName: consult.shedName || consult.ownerName,
    shedName: consult.shedName,
    district: consult.district,
    upazila: consult.upazila,
    birdType: consult.species,
    flockSize: consult.flockSize ? String(consult.flockSize) : '',
    age: consult.flockAgeDays !== null && consult.flockAgeDays !== undefined ? `${consult.flockAgeDays} days` : '',
    // The booking form asks for grams; the prescription's weight box and dose totals use kilograms.
    averageWeight: consult.avgWeightG ? String(consult.avgWeightG / 1000) : '',
    concern: consult.concern,
  }
}

/* ---------------------------------------------------------------------------------------------
 * Reminders (list_my_consult_reminders)
 * ------------------------------------------------------------------------------------------- */

export function reminderKey(ref, minutes) {
  return `${normalizeBookingRef(ref) || String(ref || '')}:${Number(minutes)}`
}

export function normalizeReminderRows(rows) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(rows) ? rows : []) {
    // Accepts server rows (snake_case) and rows this function already returned (camelCase), so
    // normalizing twice keeps them.
    const row = raw && raw.bookingRef !== undefined && raw.booking_ref === undefined
      ? {
          booking_ref: raw.bookingRef, role: raw.role, minutes_before: raw.minutesBefore, fire_at: raw.fireAt,
          starts_at: raw.startsAt, duration_mins: raw.durationMins, other_name: raw.otherName,
          other_name_bn: raw.otherNameBn, fired_at: raw.firedAt,
        }
      : raw
    if (!row || !isBookingRef(row.booking_ref)) continue
    const minutes = Number(row.minutes_before)
    if (!REMINDER_MINUTES.includes(minutes)) continue
    const startsAt = isoOrNull(row.starts_at)
    if (!startsAt) continue
    const ref = normalizeBookingRef(row.booking_ref)
    const key = reminderKey(ref, minutes)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      key,
      bookingRef: ref,
      role: row.role === 'vet' ? 'vet' : 'user',
      minutesBefore: minutes,
      fireAt: isoOrNull(row.fire_at) || new Date(Date.parse(startsAt) - minutes * 60_000).toISOString(),
      startsAt,
      durationMins: Math.max(0, Math.floor(Number(row.duration_mins) || 0)) || DEFAULT_SLOT_MINUTES,
      otherName: String(row.other_name || ''),
      otherNameBn: String(row.other_name_bn || ''),
      firedAt: isoOrNull(row.fired_at),
    })
  }
  return out.sort((a, b) => a.fireAt.localeCompare(b.fireAt) || a.key.localeCompare(b.key))
}

/**
 * Which reminders to show now. A reminder is due when fire_at <= now < starts_at + duration and it
 * was not shown on this device (firedKeys) nor marked on the server (firedAt). When both the 15- and
 * the 5-minute reminder of a booking are due at once, only the 5-minute one is shown; both are marked.
 * Returns { show: rows, mark: rows }.
 */
export function dueReminders(rows, { now = Date.now(), firedKeys = [] } = {}) {
  const nowMs = toMs(now)
  const fired = new Set(Array.isArray(firedKeys) ? firedKeys : [...(firedKeys || [])])
  const due = normalizeReminderRows(rows).filter((r) => (
    !r.firedAt && !fired.has(r.key)
    && Date.parse(r.fireAt) <= nowMs
    && nowMs < Date.parse(r.startsAt) + r.durationMins * 60_000
  ))
  const byRef = new Map()
  for (const r of due) {
    const list = byRef.get(r.bookingRef) || []
    list.push(r)
    byRef.set(r.bookingRef, list)
  }
  const show = []
  for (const list of byRef.values()) {
    // Smallest minutes_before (the latest reminder) wins.
    show.push(list.reduce((best, r) => (r.minutesBefore < best.minutesBefore ? r : best)))
  }
  show.sort((a, b) => a.fireAt.localeCompare(b.fireAt))
  return { show, mark: due }
}

/** Reminders that belong in the Notifications list: every row with fire_at <= now (one per key). */
export function remindersForNotifications(rows, now = Date.now()) {
  const nowMs = toMs(now)
  return normalizeReminderRows(rows).filter((r) => Date.parse(r.fireAt) <= nowMs)
}

/** The reminder times of one booking ("10:15" and "10:25" for a 10:30 slot), earliest first. */
export function reminderTimesFor(startsAt) {
  const st = toMs(startsAt)
  if (!Number.isFinite(st)) return []
  return REMINDER_MINUTES.map((m) => ({ minutesBefore: m, fireAt: new Date(st - m * 60_000).toISOString() }))
    .sort((a, b) => a.fireAt.localeCompare(b.fireAt))
}
