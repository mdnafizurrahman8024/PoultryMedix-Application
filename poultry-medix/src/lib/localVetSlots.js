/**
 * Dev Guest (local-test bypass) simulation of the slot / booking RPCs of
 * 202612250001_vet_slots_and_consult_bookings.sql, kept in this browser's storage. Same input and
 * output shapes as the server, so every screen can be tested signed-out with zero Supabase calls.
 *
 * - Real directory doctors get no made-up schedule (the app passes no seedVetIds), so they show
 *   Not Available here exactly as in production until a doctor opens slots. seedVetIds remains for tests.
 * - The Dev Guest's own test card (DEV_GUEST_VET_ID) starts empty and is managed in My Availability.
 * - The Dev Guest plays both sides, so "own_slot" is not enforced here.
 */

import {
  HOLD_MINUTES,
  MAX_DATES_PER_ADD,
  MAX_LIVE_HOLDS,
  MAX_SLOTS_PER_ADD,
  VET_DAYS_AHEAD,
  VET_SLOT_INTERVALS,
  addDaysToDateStr,
  dhakaDateStr,
  dhakaLocalToMs,
  hhmmFromMinutes,
  isDateStr,
  minutesFromHHMM,
  validateIntake,
} from './consultBooking.js'
import {
  CALL_WINDOW_AFTER_END_MS,
  CALL_WINDOW_BEFORE_MS,
  REMINDER_MINUTES,
  RING_TTL_MS,
  effectiveCallState,
} from './consultCall.js'
import { RATE_CHANGE_DAYS, RATE_NEW_DAYS, careDay, needsHelp } from './careFollowup.js'
import { consultFee } from './consultFees.js'
import { MAX_MOVES, MESSAGE_MAX, workingDaysFrom } from './consultMessages.js'
import { REAL_VETS } from './vetDirectory.js'

export const LOCAL_VET_SLOTS_KEY = 'poultrymedix_dev_vet_slots_v1'
export const LOCAL_VET_SLOTS_EVENT = 'poultrymedix:dev-vet-slots-changed'
/** BroadcastChannel name: another tab of the Dev Guest updates at once (storage events are a backup). */
export const LOCAL_VET_SLOTS_CHANNEL = 'poultrymedix-dev-vet-slots'
export const DEV_GUEST_VET_ID = 'dev_guest_vet'
/** The Dev Guest in the Intern Doctor role: the only intern of the test card's doctor. */
export const DEV_GUEST_INTERN = Object.freeze({ id: 'dev-guest-intern', name: 'Dev Guest Intern (test)', university: 'Local test account' })

/**
 * The Dev Guest test card exists only while the TEMPORARY local-test bypass is active (a Dev Guest on
 * the Vite dev server with LOCAL_TEST_BYPASS on). Production builds never pass both, so the card can
 * never reach a real user. Callers pass isLocalTestBypassActive() as bypassActive.
 */
export function shouldShowDevGuestVet({ isDevGuest = false, bypassActive = false } = {}) {
  return isDevGuest === true && bypassActive === true
}

/** Directory row of the Dev Guest test card: clearly marked "(test)" and is_test. */
export function buildDevGuestVetRow({ available = true } = {}) {
  return {
    id: DEV_GUEST_VET_ID,
    full_name: 'Dev Guest Vet (test)',
    full_name_bn: 'ডেভ গেস্ট ভেট (টেস্ট)',
    bvc_reg_no: 'TEST-ONLY',
    qualification: 'Dev-only test card, not a real doctor',
    qualification_bn: 'শুধু ডেভ টেস্ট কার্ড, আসল ডাক্তার নন',
    image_key: DEV_GUEST_VET_ID,
    is_available: available !== false,
    completed_cases_count: 0,
    linked: true,
    is_me: true,
    is_test: true,
  }
}

const DEFAULT_SEED = Object.freeze({ start: '10:00', end: '12:30', duration: 15, days: 4 })
const USER_ID = 'dev-guest'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

function defaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // fall through
  }
  return memoryStorage()
}

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `local-${Math.random().toString(16).slice(2)}-${Date.now().toString(16)}`
}

function randomRoom() {
  let hex = ''
  for (let i = 0; i < 20; i += 1) hex += Math.floor(Math.random() * 16).toString(16)
  return `PoultryMedix-${hex}`
}

function broadcastChange() {
  try {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(LOCAL_VET_SLOTS_CHANNEL)
    channel.postMessage({ type: 'changed', at: Date.now() })
    channel.close()
  } catch {
    // another tab still sees the storage event
  }
}

function randomRef() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 6; i += 1) out += chars[Math.floor(Math.random() * chars.length)]
  return `PMX-BK-${out}`
}

class LocalRpcError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

/**
 * @param {object} options
 * @param {Storage} [options.storage]
 * @param {() => number} [options.now]
 * @param {string[]} [options.seedVetIds] doctors that get the default demo schedule
 * @param {(vetId: string) => boolean} [options.isVetAvailable] directory "Taking bookings" switch
 * @param {() => void} [options.notify] called after every change (defaults to a window event)
 */
export function createLocalVetSlotsStore({
  storage = defaultStorage(),
  now = () => Date.now(),
  seedVetIds = [],
  isVetAvailable = () => true,
  notify,
} = {}) {
  const emit = notify || (() => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(LOCAL_VET_SLOTS_EVENT))
    }
    broadcastChange()
  })

  function read() {
    try {
      const parsed = JSON.parse(storage.getItem(LOCAL_VET_SLOTS_KEY) || 'null')
      if (parsed && Array.isArray(parsed.slots) && Array.isArray(parsed.bookings)) {
        return { seededThrough: {}, completedCases: {}, reminderFired: {}, ...parsed }
      }
    } catch {
      // corrupt → start over
    }
    return { slots: [], bookings: [], seededThrough: {}, completedCases: {}, reminderFired: {} }
  }

  function write(state, changed = true) {
    try {
      storage.setItem(LOCAL_VET_SLOTS_KEY, JSON.stringify(state))
    } catch {
      // storage full: keep going in memory for this call
    }
    if (changed) emit()
  }

  function isLive(b, nowMs) {
    if (b.status === 'confirmed' || b.status === 'completed') return true
    return b.status === 'held' && Date.parse(b.heldUntil) > nowMs
  }

  function liveBookingFor(state, slotId, nowMs) {
    return state.bookings.find((b) => b.slotId === slotId && isLive(b, nowMs)) || null
  }

  function overlaps(state, vetId, st, duration, exceptId = '') {
    const en = st + duration * 60_000
    return state.slots.some((s) => (
      s.vetId === vetId && s.id !== exceptId
      && Date.parse(s.startsAt) < en && Date.parse(s.startsAt) + s.durationMins * 60_000 > st
    ))
  }

  /** Default demo schedule for the bundled doctors, today … today+3, added once per day. */
  function seed(state) {
    const nowMs = now()
    const today = dhakaDateStr(nowMs)
    let changed = false
    for (const vetId of seedVetIds) {
      const through = state.seededThrough[vetId] || ''
      for (let i = 0; i < DEFAULT_SEED.days; i += 1) {
        const date = addDaysToDateStr(today, i)
        if (through && date <= through) continue
        const startM = minutesFromHHMM(DEFAULT_SEED.start)
        const endM = minutesFromHHMM(DEFAULT_SEED.end)
        for (let m = startM; m + DEFAULT_SEED.duration <= endM; m += DEFAULT_SEED.duration) {
          const st = dhakaLocalToMs(date, hhmmFromMinutes(m))
          if (st <= nowMs || overlaps(state, vetId, st, DEFAULT_SEED.duration)) continue
          state.slots.push({ id: randomId(), vetId, startsAt: new Date(st).toISOString(), durationMins: DEFAULT_SEED.duration, isAvailable: true })
        }
        state.seededThrough[vetId] = date
        changed = true
      }
    }
    return changed
  }

  function load() {
    const state = read()
    if (seed(state)) write(state, false)
    return state
  }

  function range(from, days, maxDays) {
    const start = isDateStr(from) ? from : dhakaDateStr(now())
    const n = Math.max(1, Math.min(maxDays, Math.floor(Number(days) || 1)))
    const lo = dhakaLocalToMs(start, '00:00')
    const hi = dhakaLocalToMs(addDaysToDateStr(start, n), '00:00')
    return [lo, hi]
  }

  function ownSlot(state, slotId) {
    const slot = state.slots.find((s) => s.id === slotId && s.vetId === DEV_GUEST_VET_ID)
    if (!slot) throw new LocalRpcError('slot_not_found')
    return slot
  }

  /** The booking, when this side of the Dev Guest is one of its two parties. */
  function myParty(state, ref, asVet) {
    return state.bookings.find((b) => b.ref === ref && (asVet ? b.vetId === DEV_GUEST_VET_ID : b.userId === USER_ID)) || null
  }

  /** When the consultation ended, or 0 when it never took place (consult_took_place, consult_ended_at). */
  const endedAt = (b) => (['confirmed', 'completed'].includes(b.status) && !b.followupOf && (b.callAnsweredAt || b.rxSentAt) && b.callState !== 'in_call'
    ? Math.max(...[b.callAnsweredAt, b.callEndedAt, b.rxSentAt].filter(Boolean).map(Date.parse)) : 0)

  /** consult_care_open: until the end of day 3, and three days after an answer that asks for help. */
  const careOpen = (b) => Boolean(endedAt(b)) && (careDay(endedAt(b), now()) <= 3
    || Object.values(b.followups || {}).some((f) => needsHelp(f) && Date.parse(f.at) > now() - 3 * 86_400_000))
  const chatOpen = (b) => !b.followupOf && ['confirmed', 'completed'].includes(b.status) && (Date.parse(b.startsAt) > now() - 3 * 86_400_000 || careOpen(b))
  const freeCallOver = (b) => b.followupOf && Date.parse(b.startsAt) <= now() - 2 * 3_600_000

  function say(b, fromVet, kind, body) {
    const list = b.messages || []
    b.messages = [...list, { id: (list.at(-1)?.id || 0) + 1, from_vet: fromVet, kind, body, created_at: new Date(now()).toISOString(), read_at: null }].slice(-200)
  }

  return {
    /** list_vet_slots */
    listVetSlots(vetId, { from, days = 7 } = {}) {
      const state = load()
      const nowMs = now()
      const [lo, hi] = range(from, days, 31)
      const vetOn = isVetAvailable(vetId) !== false
      return state.slots
        .filter((s) => s.vetId === vetId && Date.parse(s.startsAt) > nowMs && Date.parse(s.startsAt) >= lo && Date.parse(s.startsAt) < hi)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map((s) => {
          const live = liveBookingFor(state, s.id, nowMs)
          const mine = Boolean(live && live.userId === USER_ID)
          return {
            slot_id: s.id,
            starts_at: s.startsAt,
            duration_mins: s.durationMins,
            state: live ? 'booked' : (!s.isAvailable || !vetOn ? 'unavailable' : 'free'),
            is_mine: mine,
            booking_ref: mine ? live.ref : null,
          }
        })
    },

    /** Directory slot fields (open_slots, next_free_at, my_upcoming_booking) for one doctor. */
    directoryInfo(vetId) {
      const state = load()
      const nowMs = now()
      const until = nowMs + 14 * 86_400_000
      const vetOn = isVetAvailable(vetId) !== false
      const free = vetOn
        ? state.slots
          .filter((s) => s.vetId === vetId && s.isAvailable && Date.parse(s.startsAt) > nowMs && Date.parse(s.startsAt) < until && !liveBookingFor(state, s.id, nowMs))
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        : []
      const mine = state.bookings.some((b) => (
        b.vetId === vetId && b.userId === USER_ID && isLive(b, nowMs)
        && Date.parse(b.startsAt) + b.durationMins * 60_000 > nowMs
      ))
      const counted = Array.isArray(state.completedCases?.[vetId]) ? state.completedCases[vetId].length : 0
      return {
        open_slots: free.length,
        next_free_at: free[0]?.startsAt || null,
        my_upcoming_booking: mine,
        // Dev Guest only: consultations finished here with a prescription (the server counts its own).
        local_completed_cases: counted,
      }
    },

    /** book_vet_slot */
    bookVetSlot(slotId, intake = {}) {
      const state = load()
      const nowMs = now()
      const slot = state.slots.find((s) => s.id === slotId)
      if (!slot) return { status: 'error', code: 'slot_not_found' }
      if (Date.parse(slot.startsAt) <= nowMs) return { status: 'error', code: 'slot_past' }
      for (const b of state.bookings) {
        if (b.slotId === slotId && b.status === 'held' && Date.parse(b.heldUntil) <= nowMs) b.status = 'expired'
      }
      const live = liveBookingFor(state, slotId, nowMs)
      if (live) {
        if (live.userId === USER_ID) {
          return { status: 'held', code: 'already_mine', booking_ref: live.ref, held_until: live.heldUntil, starts_at: live.startsAt, booking_status: live.status }
        }
        return { status: 'error', code: 'slot_taken' }
      }
      if (!slot.isAvailable || isVetAvailable(slot.vetId) === false) return { status: 'error', code: 'slot_unavailable' }
      const holds = state.bookings.filter((b) => b.userId === USER_ID && b.status === 'held' && Date.parse(b.heldUntil) > nowMs)
      if (holds.length >= MAX_LIVE_HOLDS) return { status: 'error', code: 'too_many_holds' }
      const check = validateIntake({
        callerName: intake.caller_name,
        ownerName: intake.owner_name,
        species: intake.species,
        flockSize: intake.flock_size ?? '',
        flockAgeDays: intake.flock_age_days ?? '',
        avgWeightG: intake.avg_weight_g ?? '',
        division: intake.division,
        district: intake.district,
        upazila: intake.upazila,
        unionName: intake.union_name,
        latitude: intake.latitude ?? '',
        longitude: intake.longitude ?? '',
        locationSource: intake.location_source || '',
        concern: intake.concern,
      }, { attachmentCount: intake.attachment_count })
      if (!check.ok) return { status: 'error', code: 'invalid_intake', detail: check.firstField }
      const heldUntil = new Date(Math.min(nowMs + HOLD_MINUTES * 60_000, Date.parse(slot.startsAt))).toISOString()
      const ref = randomRef()
      state.bookings.push({
        ref,
        slotId,
        vetId: slot.vetId,
        startsAt: slot.startsAt,
        durationMins: slot.durationMins,
        userId: USER_ID,
        status: 'held',
        heldUntil,
        createdAt: new Date(nowMs).toISOString(),
        intake: { ...intake },
      })
      write(state)
      return { status: 'held', code: 'held', booking_ref: ref, held_until: heldUntil, starts_at: slot.startsAt, booking_status: 'held' }
    },

    /** Payment verified for a local booking (what the payments trigger does on the server). */
    confirmBooking(ref) {
      const state = load()
      const b = state.bookings.find((x) => x.ref === ref)
      if (!b || !['held', 'expired'].includes(b.status)) return false
      b.status = 'confirmed'
      b.heldUntil = null
      write(state)
      return true
    },

    /** cancel_my_booking */
    cancelMyBooking(ref) {
      const state = load()
      const b = state.bookings.find((x) => x.ref === ref && x.userId === USER_ID)
      if (!b) return { status: 'error', code: 'not_found' }
      if (!['held', 'confirmed'].includes(b.status)) return { status: 'error', code: 'not_cancellable', booking_status: b.status }
      if (Date.parse(b.startsAt) <= now()) return { status: 'error', code: 'slot_started' }
      b.status = 'cancelled'
      b.heldUntil = null
      write(state)
      return { status: 'cancelled', code: 'cancelled', booking_ref: ref }
    },

    /** send_consult_message */
    sendMessage(ref, body, { asVet = false } = {}) {
      const state = load()
      const b = myParty(state, ref, asVet)
      if (!b) return { ok: false, code: 'not_found' }
      if (!chatOpen(b)) return { ok: false, code: 'closed' }
      const clean = String(body ?? '').trim()
      if (!clean || clean.length > MESSAGE_MAX) return { ok: false, code: 'length' }
      say(b, asVet, 'text', clean)
      write(state)
      return { ok: true }
    },

    /** read_consult_messages */
    readMessages(ref, { asVet = false } = {}) {
      const state = load()
      const b = myParty(state, ref, asVet)
      if (!b) return { ok: false, code: 'not_found' }
      const unread = (b.messages || []).filter((m) => m.from_vet !== asVet && !m.read_at)
      for (const m of unread) m.read_at = new Date(now()).toISOString()
      if (unread.length) write(state)
      return { ok: true, role: asVet ? 'vet' : 'user', open: chatOpen(b), messages: b.messages || [] }
    },

    /** my_unread_consult_messages */
    unreadMessages({ asVet = false } = {}) {
      return load().bookings.filter((b) => (asVet ? b.vetId === DEV_GUEST_VET_ID : b.userId === USER_ID)).map((b) => {
        const rows = (b.messages || []).filter((m) => m.from_vet !== asVet && !m.read_at)
        const last = rows.at(-1)
        const doctor = vetNames(b.vetId)
        return { ref: b.ref, role: asVet ? 'vet' : 'user', count: rows.length, kind: last?.kind, body: last?.body, at: last?.created_at, name: asVet ? b.intake?.caller_name : doctor.name, name_bn: asVet ? b.intake?.caller_name : doctor.nameBn }
      }).filter((r) => r.count > 0)
    },

    /** my_care_followups */
    myCareFollowups() {
      return load().bookings.filter((b) => b.userId === USER_ID && endedAt(b) > now() - RATE_NEW_DAYS * 86_400_000).sort((a, b) => endedAt(b) - endedAt(a)).map((b) => {
        const doctor = vetNames(b.vetId)
        return { ref: b.ref, vet_id: b.vetId, name: doctor.name, name_bn: doctor.nameBn, ended_at: new Date(endedAt(b)).toISOString(), rating: b.rating || null, answers: b.followups || {} }
      })
    },

    /** rate_consult */
    rateConsult(ref, p) {
      const state = load()
      const b = state.bookings.find((x) => x.ref === ref && x.userId === USER_ID)
      if (!b) return { ok: false, code: 'not_found' }
      if (!endedAt(b)) return { ok: false, code: 'not_yet' }
      if (now() > (b.rating ? Date.parse(b.rating.at) + RATE_CHANGE_DAYS * 86_400_000 : endedAt(b) + RATE_NEW_DAYS * 86_400_000)) return { ok: false, code: 'too_late' }
      if (![1, 2, 3, 4, 5].includes(p.stars)) return { ok: false, code: 'invalid' }
      b.rating = { ...p, at: b.rating?.at || new Date(now()).toISOString(), hidden: false }
      write(state)
      return { ok: true }
    },

    /** save_care_followup (an answer to a disease check stays in this browser) */
    saveCareFollowup(p) {
      if (p.source === 'diagnosis') return { ok: true, help: needsHelp(p) }
      const state = load()
      const b = state.bookings.find((x) => x.ref === p.ref && x.userId === USER_ID)
      if (!b) return { ok: false, code: 'not_found' }
      if (!endedAt(b) || careDay(endedAt(b), now()) < p.day) return { ok: false, code: 'not_yet' }
      const line = `${p.day}:${p.state}:${p.deaths || ''}`
      b.followups = { ...b.followups, [p.day]: { state: p.state, deaths: p.deaths, dead: p.dead ?? null, feed: p.feed ?? null, at: new Date(now()).toISOString() } }
      if (needsHelp(p) && !(b.messages || []).some((m) => m.kind === 'followup' && m.body === line)) say(b, false, 'followup', line)
      write(state)
      return { ok: true, help: needsHelp(p) }
    },

    /** my_care_patients */
    myCarePatients() {
      const state = load()
      return state.bookings.filter((b) => b.vetId === DEV_GUEST_VET_ID && careOpen(b)).map((b) => {
        const answers = b.followups || {}
        const help = Math.max(0, ...Object.values(answers).filter(needsHelp).map((f) => Date.parse(f.at)))
        const replies = help ? [...(b.messages || []).filter((m) => m.from_vet && m.kind === 'text').map((m) => m.created_at), ...state.bookings.filter((c) => c.followupOf === b.ref).map((c) => c.createdAt)].filter((at) => Date.parse(at) > help) : []
        const last = answers[Math.max(...Object.keys(answers).map(Number))]
        const waits = help > 0 && !replies.length && needsHelp(last)
        return { waits, rank: { worse: 0, same: 1, better: 3, recovered: 4 }[last?.state] ?? 2, end: endedAt(b), row: { ref: b.ref, name: b.intake?.caller_name, species: b.intake?.species, birds: b.intake?.flock_size, day: careDay(endedAt(b), now()), answers, help_at: help ? new Date(help).toISOString() : null, replied_at: replies[0] || null, unread: (b.messages || []).filter((m) => !m.from_vet && !m.read_at).length } }
      }).sort((a, b) => b.waits - a.waits || a.rank - b.rank || b.end - a.end).map((x) => x.row)
    },

    /** vet_followup_call */
    vetFollowupCall(ref, callType = 'video') {
      const state = load()
      let b = findBooking(state, ref)
      if (b?.followupOf) b = findBooking(state, b.followupOf)
      if (!b || b.vetId !== DEV_GUEST_VET_ID) return { ok: false, code: 'not_found' }
      if (!careOpen(b)) return { ok: false, code: 'too_late' }
      if (!vetCallTarget(state, b.ref).code) return this.vetCallUser(b.ref, callType)
      const free = state.bookings.find((c) => c.followupOf === b.ref && !vetCallTarget(state, c.ref).code)
      if (free) return this.vetCallUser(free.ref, callType)
      const at = new Date(now()).toISOString()
      const call = { ref: randomRef(), followupOf: b.ref, slotId: null, vetId: b.vetId, startsAt: at, durationMins: 15, userId: b.userId, status: 'confirmed', heldUntil: null, createdAt: at, intake: { ...b.intake, attachment_count: 0 } }
      state.bookings.push(call)
      write(state)
      return this.vetCallUser(call.ref, callType)
    },

    /** list_vet_ratings: the same rule, nothing but the number below five */
    listVetRatings() {
      const byVet = {}
      for (const b of load().bookings) if (b.rating) (byVet[b.vetId] ||= []).push(b.rating)
      return Object.entries(byVet).map(([id, list]) => {
        const share = (key, yes) => {
          const all = list.filter((r) => r[key] !== null && r[key] !== undefined)
          return all.length >= 5 ? Math.round((100 * all.filter((r) => r[key] === yes).length) / all.length) : null
        }
        return { id, count: list.length, stars: list.length >= 5 ? Math.round((10 * list.reduce((n, r) => n + r.stars, 0)) / list.length) / 10 : null, on_time: share('on_time', 'yes'), listened: share('listened', true), clear: share('clear', true), again: share('again', true) }
      })
    },

    /** move_my_booking */
    moveMyBooking(ref, slotId) {
      const state = load()
      const nowMs = now()
      const b = state.bookings.find((x) => x.ref === ref && x.userId === USER_ID)
      if (!b) return { ok: false, code: 'not_found' }
      if (b.status !== 'confirmed' || b.callAnsweredAt || b.rxSentAt || nowMs > Date.parse(b.startsAt) + b.durationMins * 60_000 + CALL_WINDOW_AFTER_END_MS) return { ok: false, code: 'not_movable' }
      if ((b.moved || 0) >= MAX_MOVES) return { ok: false, code: 'moved_often' }
      const slot = state.slots.find((s) => s.id === slotId && s.vetId === b.vetId && s.id !== b.slotId)
      if (!slot) return { ok: false, code: 'slot_not_found' }
      if (Date.parse(slot.startsAt) <= nowMs) return { ok: false, code: 'slot_past' }
      if (liveBookingFor(state, slot.id, nowMs)) return { ok: false, code: 'slot_taken' }
      if (!slot.isAvailable || isVetAvailable(slot.vetId) === false) return { ok: false, code: 'slot_unavailable' }
      Object.assign(b, { slotId: slot.id, startsAt: slot.startsAt, durationMins: slot.durationMins, moved: (b.moved || 0) + 1, callState: 'none', callType: null, callRoom: null, ringExpiresAt: null, callEndedAt: null })
      for (const key of Object.keys(state.reminderFired)) if (key.includes(`:${ref}:`)) delete state.reminderFired[key]
      say(b, false, 'moved', slot.startsAt)
      write(state)
      return { ok: true, starts_at: slot.startsAt }
    },

    /** cancel_booking_with_refund */
    cancelWithRefund(ref, reason = '', refundTo = '') {
      const state = load()
      const nowMs = now()
      const b = state.bookings.find((x) => x.ref === ref && x.userId === USER_ID)
      if (!b) return { ok: false, code: 'not_found' }
      if (!['held', 'confirmed'].includes(b.status)) return { ok: false, code: 'not_cancellable' }
      const missed = nowMs > Date.parse(b.startsAt) + b.durationMins * 60_000 + CALL_WINDOW_AFTER_END_MS && !b.callAnsweredAt && !b.rxSentAt && nowMs < Date.parse(b.startsAt) + 7 * 86_400_000
      if (Date.parse(b.startsAt) <= nowMs && !missed) return { ok: false, code: 'slot_started' }
      if (b.status === 'confirmed') b.refund = { state: 'due', dueOn: workingDaysFrom(dhakaDateStr(nowMs)), to: String(refundTo).trim() }
      b.status = 'cancelled'
      b.heldUntil = null
      say(b, false, 'cancelled', String(reason).trim().slice(0, 300))
      write(state)
      return { ok: true, refund: b.refund?.state || '', due_on: b.refund?.dueOn || null }
    },

    /** my_refunds */
    myRefunds() {
      return load().bookings.filter((b) => b.userId === USER_ID && b.refund).map((b) => ({ ref: b.ref, amount: consultFee(b.intake?.flock_size), refund: b.refund.state, due_on: b.refund.dueOn, to: b.refund.to, trx: '' }))
    },

    /** list_my_bookings */
    listMyBookings() {
      const state = load()
      const nowMs = now()
      return state.bookings
        .filter((b) => b.userId === USER_ID && !freeCallOver(b))
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
        .slice(0, 50)
        .map((b) => ({
          booking_ref: b.ref,
          vet_directory_id: b.vetId,
          starts_at: b.startsAt,
          duration_mins: b.durationMins,
          status: b.status === 'held' && Date.parse(b.heldUntil) <= nowMs ? 'expired' : b.status,
          held_until: b.heldUntil,
          created_at: b.createdAt,
          call_state: effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs),
          call_type: b.callType || null,
          rx_sent_at: b.rxSentAt || null,
          followup_of: b.followupOf || null,
        }))
    },

    /** vet_list_my_slots (the Dev Guest's own test card) */
    vetListMySlots({ from, days = 14 } = {}) {
      const state = load()
      const nowMs = now()
      const [lo, hi] = range(from, days, 62)
      return state.slots
        .filter((s) => s.vetId === DEV_GUEST_VET_ID && Date.parse(s.startsAt) >= lo && Date.parse(s.startsAt) < hi)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map((s) => {
          const b = liveBookingFor(state, s.id, nowMs)
          const i = b?.intake || {}
          return {
            slot_id: s.id,
            starts_at: s.startsAt,
            duration_mins: s.durationMins,
            is_available: s.isAvailable,
            booking_ref: b ? b.ref : null,
            booking_status: b ? b.status : null,
            caller_name: i.caller_name ?? null,
            owner_name: i.owner_name ?? null,
            shed_name: i.shed_name ?? null,
            species: i.species ?? null,
            flock_size: i.flock_size ?? null,
            flock_age_days: i.flock_age_days ?? null,
            avg_weight_g: i.avg_weight_g ?? null,
            division: i.division ?? null,
            district: i.district ?? null,
            upazila: i.upazila ?? null,
            union_name: i.union_name ?? null,
            latitude: i.latitude ?? null,
            longitude: i.longitude ?? null,
            concern: i.concern ?? null,
            attachment_count: b ? (i.attachment_count ?? 0) : null,
          }
        })
    },

    /** vet_add_slots → number created. Throws LocalRpcError(code) like the server raises. */
    vetAddSlots({ dates = [], start, end, duration } = {}) {
      const dur = Number(duration)
      if (!VET_SLOT_INTERVALS.includes(dur)) throw new LocalRpcError('invalid_duration')
      const startM = minutesFromHHMM(start)
      const endM = minutesFromHHMM(end)
      if (!Number.isFinite(startM) || !Number.isFinite(endM) || endM <= startM) throw new LocalRpcError('invalid_window')
      const unique = [...new Set((Array.isArray(dates) ? dates : []).filter(isDateStr))].sort()
      if (unique.length < 1 || unique.length > MAX_DATES_PER_ADD) throw new LocalRpcError('invalid_dates')
      const state = load()
      const nowMs = now()
      const today = dhakaDateStr(nowMs)
      const last = addDaysToDateStr(today, VET_DAYS_AHEAD)
      let created = 0
      for (const d of unique) {
        if (d < today || d > last) throw new LocalRpcError('date_out_of_range')
        for (let m = startM; m + dur <= endM; m += dur) {
          const st = dhakaLocalToMs(d, hhmmFromMinutes(m))
          if (st <= nowMs || overlaps(state, DEV_GUEST_VET_ID, st, dur)) continue
          state.slots.push({ id: randomId(), vetId: DEV_GUEST_VET_ID, startsAt: new Date(st).toISOString(), durationMins: dur, isAvailable: true })
          created += 1
          if (created >= MAX_SLOTS_PER_ADD) {
            write(state)
            return created
          }
        }
      }
      write(state)
      return created
    },

    /** vet_update_slot */
    vetUpdateSlot({ slotId, startsAt, duration } = {}) {
      const state = load()
      const nowMs = now()
      const slot = ownSlot(state, slotId)
      if (liveBookingFor(state, slotId, nowMs)) throw new LocalRpcError('slot_booked')
      const dur = Number(duration)
      if (!VET_SLOT_INTERVALS.includes(dur)) throw new LocalRpcError('invalid_duration')
      const st = Date.parse(startsAt)
      if (!Number.isFinite(st) || st <= nowMs || dhakaDateStr(st) > addDaysToDateStr(dhakaDateStr(nowMs), VET_DAYS_AHEAD)) {
        throw new LocalRpcError('date_out_of_range')
      }
      if (overlaps(state, DEV_GUEST_VET_ID, st, dur, slotId)) throw new LocalRpcError('slot_overlap')
      slot.startsAt = new Date(st).toISOString()
      slot.durationMins = dur
      write(state)
    },

    /** vet_set_slot_available */
    vetSetSlotAvailable(slotId, available) {
      const state = load()
      const slot = ownSlot(state, slotId)
      if (!available && liveBookingFor(state, slotId, now())) throw new LocalRpcError('slot_booked')
      slot.isAvailable = Boolean(available)
      write(state)
    },

    /** vet_set_day_available → number changed (booked slots untouched) */
    vetSetDayAvailable(date, available) {
      const state = load()
      const nowMs = now()
      let changed = 0
      for (const s of state.slots) {
        if (s.vetId !== DEV_GUEST_VET_ID || dhakaDateStr(s.startsAt) !== date || Date.parse(s.startsAt) <= nowMs) continue
        if (s.isAvailable === Boolean(available) || liveBookingFor(state, s.id, nowMs)) continue
        s.isAvailable = Boolean(available)
        changed += 1
      }
      if (changed) write(state)
      return changed
    },

    /** vet_delete_slot */
    vetDeleteSlot(slotId) {
      const state = load()
      ownSlot(state, slotId)
      if (liveBookingFor(state, slotId, now())) throw new LocalRpcError('slot_booked')
      state.slots = state.slots.filter((s) => s.id !== slotId)
      write(state)
    },

    /* -------------------------------------------------------------------------------------------
     * Calls, call room and reminders (202612260001). The Dev Guest plays both sides: as the doctor
     * it is the doctor of its own test card (DEV_GUEST_VET_ID) only, as the user it is the booker.
     * Same rules as the server: only the doctor opens / calls, window −10 min … +45 min after the
     * end, a ring lasts 60 s, a prescription for the booking ends it and counts one case once.
     * ----------------------------------------------------------------------------------------- */

    /** get_consult_call. asVet / asIntern: the app is in the Registered Vet / Intern Doctor role. */
    getConsultCall(ref, { asVet = false, asIntern = false } = {}) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b) return { code: 'not_found' }
      if (asVet && b.vetId === DEV_GUEST_VET_ID) return { ...callView(b, true), code: 'ok' }
      if (asIntern && isMyCase(b)) return { ...internCallView(b), code: 'ok' }
      if (!asVet && b.userId === USER_ID) return { ...callView(b, false), code: 'ok' }
      return { code: 'not_found' }
    },

    /** vet_open_call_room */
    vetOpenCallRoom(ref) {
      const state = load()
      const target = vetCallTarget(state, ref)
      if (target.code) return { ok: false, code: target.code }
      const b = target.booking
      const nowMs = now()
      b.callRoom = b.callRoom || randomRoom()
      const eff = effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs)
      if (!['ringing', 'in_call'].includes(eff)) b.callState = 'room_open'
      b.callEndedAt = null
      write(state)
      return { ...callView(b, true), ok: true, code: 'room_open' }
    },

    /** vet_call_user */
    vetCallUser(ref, callType = 'video') {
      const type = callType || 'video'
      if (!['audio', 'video'].includes(type)) return { ok: false, code: 'invalid_call_type' }
      const state = load()
      const target = vetCallTarget(state, ref)
      if (target.code) return { ok: false, code: target.code }
      const b = target.booking
      if (b.callState === 'in_call') return { ...callView(b, true), ok: true, code: 'in_call' }
      const nowMs = now()
      b.callRoom = b.callRoom || randomRoom()
      b.callState = 'ringing'
      b.callType = type
      b.ringExpiresAt = new Date(nowMs + RING_TTL_MS).toISOString()
      b.callEndedAt = null
      write(state)
      return { ...callView(b, true), ok: true, code: 'ringing' }
    },

    /** user_answer_call (ringing or room_open → in_call) */
    userAnswerCall(ref) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b || b.userId !== USER_ID) return { ok: false, code: 'not_found' }
      const nowMs = now()
      const eff = effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs)
      if (eff === 'in_call') return { ...callView(b, false), ok: true, code: 'in_call' }
      if (!['ringing', 'room_open'].includes(eff) || b.status !== 'confirmed') {
        return { ...callView(b, false), ok: false, code: 'not_calling' }
      }
      b.callState = 'in_call'
      b.callAnsweredAt = new Date(nowMs).toISOString()
      b.ringExpiresAt = null
      write(state)
      return { ...callView(b, false), ok: true, code: 'in_call' }
    },

    /** user_decline_call */
    userDeclineCall(ref) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b || b.userId !== USER_ID) return { ok: false, code: 'not_found' }
      if (effectiveCallState(b.callState || 'none', b.ringExpiresAt, now()) !== 'ringing') {
        return { ...callView(b, false), ok: false, code: 'not_calling' }
      }
      b.callState = 'declined'
      b.ringExpiresAt = null
      write(state)
      return { ...callView(b, false), ok: true, code: 'declined' }
    },

    /** end_consult_call (either side) */
    endConsultCall(ref, { asVet = false } = {}) {
      const state = load()
      const b = findBooking(state, ref)
      const mine = b && (asVet ? b.vetId === DEV_GUEST_VET_ID : b.userId === USER_ID)
      if (!mine) return { ok: false, code: 'not_found' }
      if (['room_open', 'ringing', 'in_call'].includes(b.callState)) {
        b.callState = 'ended'
        b.callEndedAt = new Date(now()).toISOString()
        b.ringExpiresAt = null
        write(state)
      }
      return { ...callView(b, asVet), ok: true, code: 'ended' }
    },

    /** vet_list_my_consults: paid bookings of the Dev Guest's own test card, yesterday onward. */
    vetListMyConsults({ from = null, days = 14 } = {}) {
      const state = load()
      const nowMs = now()
      const start = isDateStr(from) ? from : addDaysToDateStr(dhakaDateStr(nowMs), -1)
      const n = Math.max(1, Math.min(62, Math.floor(Number(days) || 14)))
      const lo = dhakaLocalToMs(start, '00:00')
      const hi = dhakaLocalToMs(addDaysToDateStr(start, n), '00:00')
      return state.bookings
        .filter((b) => b.vetId === DEV_GUEST_VET_ID && ['confirmed', 'completed'].includes(b.status) && !freeCallOver(b)
          && Date.parse(b.startsAt) >= lo && Date.parse(b.startsAt) < hi)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map((b) => {
          const i = b.intake || {}
          return {
            booking_ref: b.ref,
            starts_at: b.startsAt,
            duration_mins: b.durationMins,
            status: b.status,
            call_state: effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs),
            call_type: b.callType || null,
            rx_sent_at: b.rxSentAt || null,
            caller_name: i.caller_name ?? null,
            owner_name: i.owner_name ?? null,
            shed_name: i.shed_name ?? null,
            species: i.species ?? null,
            flock_size: i.flock_size ?? null,
            flock_age_days: i.flock_age_days ?? null,
            avg_weight_g: i.avg_weight_g ?? null,
            division: i.division ?? null,
            district: i.district ?? null,
            upazila: i.upazila ?? null,
            union_name: i.union_name ?? null,
            latitude: i.latitude ?? null,
            longitude: i.longitude ?? null,
            concern: i.concern ?? null,
            attachment_count: i.attachment_count ?? 0,
            followup_of: b.followupOf || null,
          }
        })
    },

    /**
     * list_my_consult_reminders for the role the app is in: as the user (other = the doctor) for
     * the Dev Guest's bookings, as the doctor (other = the caller) for its test card's bookings.
     */
    listMyConsultReminders({ asVet = false, asIntern = false } = {}) {
      const state = load()
      const nowMs = now()
      const rows = []
      for (const b of state.bookings) {
        if (b.followupOf || !['confirmed', 'completed'].includes(b.status)) continue
        const st = Date.parse(b.startsAt)
        if (!(st > nowMs - 86_400_000 && st < nowMs + 14 * 86_400_000)) continue
        const mine = asVet ? b.vetId === DEV_GUEST_VET_ID : b.userId === USER_ID
        if (!mine) continue
        // An intern who may not join the call is not reminded of it.
        if (!asVet && asIntern && isMyCase(b) && !b.intern.canJoin) continue
        // The intern of the case sees the farmer's name, as the doctor does.
        const otherIsCaller = asVet || (asIntern && isMyCase(b) && b.intern.canJoin)
        const doctor = vetNames(b.vetId)
        for (const minutes of REMINDER_MINUTES) {
          rows.push({
            booking_ref: b.ref,
            role: otherIsCaller ? 'vet' : 'user',
            minutes_before: minutes,
            fire_at: new Date(st - minutes * 60_000).toISOString(),
            starts_at: b.startsAt,
            duration_mins: b.durationMins,
            other_name: otherIsCaller ? (b.intake?.caller_name || '') : doctor.name,
            other_name_bn: otherIsCaller ? (b.intake?.caller_name || '') : doctor.nameBn,
            fired_at: state.reminderFired?.[`${asVet ? 'vet' : 'user'}:${b.ref}:${minutes}`] || null,
          })
        }
      }
      return rows.sort((a, b) => a.fire_at.localeCompare(b.fire_at) || a.booking_ref.localeCompare(b.booking_ref))
    },

    /** mark_consult_reminder_fired → true only the first time (per role here, per person on the server). */
    markConsultReminderFired(ref, minutes, { asVet = false } = {}) {
      if (!REMINDER_MINUTES.includes(Number(minutes))) return false
      const state = load()
      const b = findBooking(state, ref)
      if (!b) return false
      const key = `${asVet ? 'vet' : 'user'}:${b.ref}:${Number(minutes)}`
      if (state.reminderFired[key]) return false
      state.reminderFired[key] = new Date(now()).toISOString()
      write(state, false)
      return true
    },

    /**
     * A prescription with booking_id = ref was sent by the doctor of the booking (the server
     * trigger): ends the call, stamps rx_sent_at, marks the booking completed and counts one case
     * for that doctor once. Returns { ok, counted }.
     */
    markRxSent(ref) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b || !['confirmed', 'completed'].includes(b.status)) return { ok: false, counted: false }
      const nowIso = new Date(now()).toISOString()
      b.rxSentAt = b.rxSentAt || nowIso
      if (['room_open', 'ringing', 'in_call'].includes(b.callState)) {
        b.callState = 'ended'
        b.callEndedAt = nowIso
      }
      b.ringExpiresAt = null
      b.status = 'completed'
      const list = Array.isArray(state.completedCases[b.vetId]) ? state.completedCases[b.vetId] : []
      const counted = !list.includes(b.ref)
      if (counted) state.completedCases[b.vetId] = [...list, b.ref].slice(-500)
      write(state)
      return { ok: true, counted }
    },

    /* -------------------------------------------------------------------------------------------
     * Intern cases (202612290001). The test card's doctor has one intern: the Dev Guest in the
     * Intern Doctor role. The draft's status is added on the screen from the drafts in this browser.
     * ----------------------------------------------------------------------------------------- */

    /** vet_list_my_interns */
    vetListMyInterns() {
      return [{ intern_id: DEV_GUEST_INTERN.id, full_name: DEV_GUEST_INTERN.name, university_name: DEV_GUEST_INTERN.university }]
    },

    /** vet_assign_intern ('' or null takes the case back; the notes stay for the doctor) */
    vetAssignIntern(ref, internId, canJoin = false) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b || b.vetId !== DEV_GUEST_VET_ID) return { ok: false, code: 'not_found' }
      if (b.status === 'completed' || b.rxSentAt) return { ok: false, code: 'completed' }
      if (!internId) {
        if (b.intern) b.intern = { ...b.intern, id: '', canJoin: false }
        write(state)
        return { ok: true, code: 'taken_back' }
      }
      if (b.status !== 'confirmed') return { ok: false, code: 'not_paid' }
      if (internId !== DEV_GUEST_INTERN.id) return { ok: false, code: 'not_my_intern' }
      const same = b.intern?.id === internId
      b.intern = {
        notes: '',
        notesAt: null,
        ...(b.intern || {}),
        id: internId,
        canJoin: Boolean(canJoin),
        assignedAt: same ? b.intern.assignedAt : new Date(now()).toISOString(),
      }
      write(state)
      return { ok: true, code: 'assigned' }
    },

    /** vet_list_case_assignments */
    vetListCaseAssignments() {
      return load().bookings
        .filter((b) => b.vetId === DEV_GUEST_VET_ID && b.intern)
        .map((b) => ({
          booking_ref: b.ref,
          intern_id: b.intern.id || null,
          intern_name: b.intern.id ? DEV_GUEST_INTERN.name : null,
          can_join_call: b.intern.canJoin,
          intern_notes: b.intern.notes,
          notes_at: b.intern.notesAt,
          assigned_at: b.intern.assignedAt,
          rx_code: null,
          rx_status: null,
        }))
    },

    /** intern_list_my_cases */
    internListMyCases() {
      const nowMs = now()
      return load().bookings.filter(isMyCase).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((b) => {
        const i = b.intake || {}
        const doctor = vetNames(b.vetId)
        return {
          booking_ref: b.ref,
          starts_at: b.startsAt,
          duration_mins: b.durationMins,
          status: b.status,
          call_state: effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs),
          call_type: b.callType || null,
          rx_sent_at: b.rxSentAt || null,
          can_join_call: b.intern.canJoin,
          caller_name: i.caller_name ?? null,
          owner_name: i.owner_name ?? null,
          shed_name: i.shed_name ?? null,
          species: i.species ?? null,
          flock_size: i.flock_size ?? null,
          flock_age_days: i.flock_age_days ?? null,
          avg_weight_g: i.avg_weight_g ?? null,
          division: i.division ?? null,
          district: i.district ?? null,
          upazila: i.upazila ?? null,
          union_name: i.union_name ?? null,
          concern: i.concern ?? null,
          attachment_count: i.attachment_count ?? 0,
          doctor_name: doctor.name,
          doctor_name_bn: doctor.nameBn,
          intern_notes: b.intern.notes,
          notes_at: b.intern.notesAt,
          assigned_at: b.intern.assignedAt,
        }
      })
    },

    /** intern_save_case_notes */
    internSaveCaseNotes(ref, notes) {
      const state = load()
      const b = findBooking(state, ref)
      if (!b || !isMyCase(b)) return { ok: false, code: 'not_found' }
      if (b.status === 'completed' || b.rxSentAt) return { ok: false, code: 'completed' }
      const clean = String(notes || '').trim()
      if (clean.length > 4000) return { ok: false, code: 'too_long' }
      b.intern = { ...b.intern, notes: clean, notesAt: new Date(now()).toISOString() }
      write(state)
      return { ok: true, code: 'saved' }
    },

    /** intern_join_call: changes nothing on the booking */
    internJoinCall(ref) {
      const b = findBooking(load(), ref)
      if (!b || !isMyCase(b)) return { ok: false, code: 'not_found' }
      const view = internCallView(b)
      if (!view.can_join_call) return { ...view, ok: false, code: 'not_allowed' }
      if (view.status !== 'confirmed' || !view.room) return { ...view, ok: false, code: 'not_calling' }
      return { ...view, ok: true, code: 'joined' }
    },

    /** Dev Guest completed-case count of one doctor (consultations finished here). */
    localCompletedCases(vetId) {
      const state = load()
      return Array.isArray(state.completedCases?.[vetId]) ? state.completedCases[vetId].length : 0
    },
  }

  function findBooking(state, ref) {
    const clean = String(ref || '').trim().toUpperCase()
    return state.bookings.find((x) => x.ref === clean) || null
  }

  /** is_case_intern for the Dev Guest: given to the test intern, paid, at most 30 days old. */
  function isMyCase(b) {
    return b.vetId === DEV_GUEST_VET_ID && b.intern?.id === DEV_GUEST_INTERN.id
      && ['confirmed', 'completed'].includes(b.status)
      && Date.parse(b.startsAt) > now() - 30 * 86_400_000
  }

  /** intern_call_view: the room only when the doctor allowed the intern to join. */
  function internCallView(b) {
    const view = callView(b, false)
    const canJoin = Boolean(b.intern?.canJoin)
    return { ...view, role: 'intern', can_join_call: canJoin, room: canJoin ? view.room : null }
  }

  function vetNames(vetId) {
    if (vetId === DEV_GUEST_VET_ID) {
      const row = buildDevGuestVetRow()
      return { name: row.full_name, nameBn: row.full_name_bn }
    }
    const row = REAL_VETS.find((v) => v.id === vetId)
    return { name: row?.full_name || '', nameBn: row?.full_name_bn || '' }
  }

  /** vet_call_target: the Dev Guest's own test card, paid, not finished, inside the call window. */
  function vetCallTarget(state, ref) {
    const b = findBooking(state, ref)
    if (!b || b.vetId !== DEV_GUEST_VET_ID) return { code: 'not_found' }
    if (b.status === 'completed' || b.rxSentAt) return { code: 'completed' }
    if (b.status !== 'confirmed') return { code: 'not_paid' }
    const nowMs = now()
    const st = Date.parse(b.startsAt)
    if (nowMs < st - CALL_WINDOW_BEFORE_MS) return { code: 'too_early' }
    if (nowMs > st + b.durationMins * 60_000 + CALL_WINDOW_AFTER_END_MS) return { code: 'too_late' }
    return { code: '', booking: b }
  }

  /** consult_call_view: the room goes to the doctor, and to the user only while it is usable. */
  function callView(b, asVet) {
    const nowMs = now()
    const st = Date.parse(b.startsAt)
    const eff = effectiveCallState(b.callState || 'none', b.ringExpiresAt, nowMs)
    const doctor = vetNames(b.vetId)
    const status = b.status === 'held' && Date.parse(b.heldUntil) <= nowMs ? 'expired' : b.status
    return {
      booking_ref: b.ref,
      role: asVet ? 'vet' : 'user',
      status,
      starts_at: b.startsAt,
      duration_mins: b.durationMins,
      window_opens_at: new Date(st - CALL_WINDOW_BEFORE_MS).toISOString(),
      window_closes_at: new Date(st + b.durationMins * 60_000 + CALL_WINDOW_AFTER_END_MS).toISOString(),
      call_state: eff,
      call_type: b.callType || null,
      ring_expires_at: b.ringExpiresAt || null,
      call_answered_at: b.callAnsweredAt || null,
      call_ended_at: b.callEndedAt || null,
      rx_sent_at: b.rxSentAt || null,
      room: asVet || ['ringing', 'room_open', 'in_call'].includes(eff) ? (b.callRoom || null) : null,
      vet_directory_id: b.vetId,
      doctor_name: doctor.name,
      doctor_name_bn: doctor.nameBn,
      caller_name: b.intake?.caller_name || '',
      followup_of: b.followupOf || null,
    }
  }
}
