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

export const LOCAL_VET_SLOTS_KEY = 'poultrymedix_dev_vet_slots_v1'
export const LOCAL_VET_SLOTS_EVENT = 'poultrymedix:dev-vet-slots-changed'
export const DEV_GUEST_VET_ID = 'dev_guest_vet'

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
  })

  function read() {
    try {
      const parsed = JSON.parse(storage.getItem(LOCAL_VET_SLOTS_KEY) || 'null')
      if (parsed && Array.isArray(parsed.slots) && Array.isArray(parsed.bookings)) {
        return { seededThrough: {}, ...parsed }
      }
    } catch {
      // corrupt → start over
    }
    return { slots: [], bookings: [], seededThrough: {} }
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
      return { open_slots: free.length, next_free_at: free[0]?.startsAt || null, my_upcoming_booking: mine }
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

    /** list_my_bookings */
    listMyBookings() {
      const state = load()
      const nowMs = now()
      return state.bookings
        .filter((b) => b.userId === USER_ID)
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
  }
}
