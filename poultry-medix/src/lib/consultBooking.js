/**
 * Consult Vet booking + doctor-managed time slots: the pure rules shared by the booking form,
 * the vet's "My Availability" manager and the tests. No network, no storage, no React.
 *
 * Server contract: supabase/migrations/202612250001_vet_slots_and_consult_bookings.sql
 * (list_vet_slots, book_vet_slot, cancel_my_booking, list_my_bookings, vet_*). The intake checks
 * below mirror the consult_bookings table checks, so a form that passes here is accepted there.
 * Times are shown and entered in Asia/Dhaka (UTC+6, no daylight saving); dates are Dhaka dates.
 * Keep in step with the Flutter app.
 */

import {
  BD_DIVISIONS,
  getDistrictOptions,
  getUnionOptions,
  normalizeBilingualSearchText,
  resolveDistrictRecord,
  resolveUpazilaRecord,
} from '../data/bangladeshLocations.js'
import { calculateCurrentAgeDays, normalizeAvgWeightG, SHED_SPECIES } from './shedManager.js'

/* ---------------------------------------------------------------------------------------------
 * Asia/Dhaka time
 * ------------------------------------------------------------------------------------------- */

export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000
export const BOOKING_DAYS_AHEAD = 7
export const VET_DAYS_AHEAD = 60
export const VET_DAY_LIST_DAYS = 14
export const VET_SLOT_INTERVALS = Object.freeze([15, 20, 30])
export const MAX_SLOTS_PER_ADD = 400
export const MAX_DATES_PER_ADD = 62
export const MAX_REPEAT_DAYS = 60
export const HOLD_MINUTES = 30
export const MAX_LIVE_HOLDS = 3
export const SLOT_REFRESH_MS = 60_000

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/

function toMs(value) {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim()) return Date.parse(value)
  return NaN
}

/** Dhaka calendar date (YYYY-MM-DD) of an instant (Date, ms or ISO string). '' when invalid. */
export function dhakaDateStr(value = Date.now()) {
  const ms = toMs(value)
  if (!Number.isFinite(ms)) return ''
  return new Date(ms + DHAKA_OFFSET_MS).toISOString().slice(0, 10)
}

/** Dhaka wall-clock time HH:MM of an instant. '' when invalid. */
export function dhakaTimeHHMM(value) {
  const ms = toMs(value)
  if (!Number.isFinite(ms)) return ''
  return new Date(ms + DHAKA_OFFSET_MS).toISOString().slice(11, 16)
}

export function isDateStr(value) {
  const m = DATE_RE.exec(String(value || ''))
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === String(value)
}

/** YYYY-MM-DD plus n calendar days. */
export function addDaysToDateStr(dateStr, days) {
  if (!isDateStr(dateStr)) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + Math.trunc(Number(days) || 0))).toISOString().slice(0, 10)
}

/** 0 = Sunday … 6 = Saturday, for a Dhaka date. -1 when invalid. */
export function dhakaWeekday(dateStr) {
  if (!isDateStr(dateStr)) return -1
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay()
}

/** Today and the next count-1 Dhaka dates. */
export function dhakaDayList(count = BOOKING_DAYS_AHEAD, now = Date.now()) {
  const today = dhakaDateStr(now)
  const n = Math.max(0, Math.floor(Number(count) || 0))
  return Array.from({ length: n }, (_, i) => addDaysToDateStr(today, i))
}

/** Minutes after midnight of 'HH:MM' (seconds ignored). NaN when invalid. */
export function minutesFromHHMM(hhmm) {
  const m = TIME_RE.exec(String(hhmm || '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}

export function hhmmFromMinutes(minutes) {
  const n = Math.floor(Number(minutes))
  if (!Number.isFinite(n) || n < 0 || n >= 24 * 60) return ''
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
}

/** Dhaka date + wall-clock time → epoch ms (UTC). NaN when invalid. */
export function dhakaLocalToMs(dateStr, hhmm) {
  const minutes = minutesFromHHMM(hhmm)
  if (!isDateStr(dateStr) || !Number.isFinite(minutes)) return NaN
  const [y, m, d] = dateStr.split('-').map(Number)
  return Date.UTC(y, m - 1, d, 0, minutes) - DHAKA_OFFSET_MS
}

/** Dhaka date + wall-clock time → ISO timestamp for a timestamptz parameter. '' when invalid. */
export function dhakaLocalToIso(dateStr, hhmm) {
  const ms = dhakaLocalToMs(dateStr, hhmm)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

/** Time left on a hold: { expired, totalSeconds, minutes, seconds, clock 'MM:SS' }. */
export function holdRemaining(heldUntil, now = Date.now()) {
  const end = toMs(heldUntil)
  const left = Number.isFinite(end) ? Math.max(0, Math.floor((end - toMs(now)) / 1000)) : 0
  const minutes = Math.floor(left / 60)
  const seconds = left % 60
  return {
    expired: left <= 0,
    totalSeconds: left,
    minutes,
    seconds,
    clock: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
  }
}

/* ---------------------------------------------------------------------------------------------
 * Intake (book_vet_slot p_intake)
 * ------------------------------------------------------------------------------------------- */

export const SHED_OTHER = 'other'
export const LOCATION_SOURCES = Object.freeze(['gps', 'map_pin', 'manual', 'profile'])

/** Species offered in the form (the saved-shed list + Breeder); free text is allowed too. */
export const BOOKING_SPECIES = Object.freeze([
  ...SHED_SPECIES.map((s) => Object.freeze({ id: s.id, labelEn: s.labelEn, labelBn: s.labelBn })),
  Object.freeze({ id: 'Breeder', labelEn: 'Breeder', labelBn: 'ব্রিডার' }),
])

export const INTAKE_LIMITS = Object.freeze({
  callerName: Object.freeze({ min: 2, max: 80 }),
  ownerName: Object.freeze({ max: 80 }),
  shedName: Object.freeze({ max: 80 }),
  species: Object.freeze({ min: 2, max: 40 }),
  flockSize: Object.freeze({ min: 1, max: 1_000_000 }),
  flockAgeDays: Object.freeze({ min: 0, max: 1500 }),
  avgWeightG: Object.freeze({ min: 1, max: 20000 }),
  division: Object.freeze({ max: 60 }),
  district: Object.freeze({ max: 60 }),
  upazila: Object.freeze({ max: 80 }),
  unionName: Object.freeze({ max: 80 }),
  latitude: Object.freeze({ min: 20, max: 27 }),
  longitude: Object.freeze({ min: 88, max: 93 }),
  concern: Object.freeze({ min: 10, max: 2000 }),
  attachmentCount: Object.freeze({ min: 0, max: 10 }),
})

const BN_DIGITS = '০১২৩৪৫৬৭৮৯'

/** Bangla digits → ASCII, trimmed. */
export function toAsciiDigits(value) {
  return String(value ?? '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).trim()
}

function text(value) {
  return String(value ?? '').trim()
}

function optionalInt(value) {
  const raw = toAsciiDigits(value)
  if (raw === '') return { empty: true, value: null, valid: true }
  if (!/^\d+$/.test(raw)) return { empty: false, value: null, valid: false }
  return { empty: false, value: Number(raw), valid: true }
}

function optionalNumber(value) {
  if (value === null || value === undefined) return { empty: true, value: null, valid: true }
  const raw = toAsciiDigits(value)
  if (raw === '') return { empty: true, value: null, valid: true }
  const n = Number(raw)
  return { empty: false, value: Number.isFinite(n) ? n : null, valid: Number.isFinite(n) }
}

/** Owner / account holder: the profile's full name, else its farm name. */
export function profileOwnerName(profile) {
  return text(profile?.full_name) || text(profile?.farm_name)
}

export function emptyIntake() {
  return {
    shedId: '',
    callerName: '',
    ownerName: '',
    shedName: '',
    species: '',
    flockSize: '',
    flockAgeDays: '',
    avgWeightG: '',
    division: '',
    district: '',
    upazila: '',
    unionName: '',
    unionManual: false,
    latitude: '',
    longitude: '',
    locationSource: '',
    concern: '',
  }
}

/**
 * Fills the shed-derived fields from a saved shed. Every field stays editable afterwards.
 * Weight only when the shed stores one (never invented). Owner ← the profile's name.
 * No shed (or "Other / Not in a shed") clears the shed-derived fields.
 */
export function applyShedToIntake(intake, shed, { profile = null, nowMs = Date.now() } = {}) {
  const base = { ...emptyIntake(), ...(intake || {}) }
  if (!shed || typeof shed !== 'object') {
    return {
      ...base,
      shedId: SHED_OTHER,
      shedName: '',
      species: '',
      flockSize: '',
      flockAgeDays: '',
      avgWeightG: '',
    }
  }
  const count = Math.floor(Number(shed.birdCount))
  const weight = normalizeAvgWeightG(shed.avgWeightG)
  return {
    ...base,
    shedId: String(shed.id || ''),
    shedName: text(shed.name).slice(0, INTAKE_LIMITS.shedName.max),
    species: text(shed.species),
    flockSize: Number.isFinite(count) && count > 0 ? String(count) : '',
    flockAgeDays: String(calculateCurrentAgeDays(shed, nowMs)),
    avgWeightG: weight ? String(weight) : '',
    ownerName: profileOwnerName(profile) || base.ownerName,
  }
}

/* ---------------------------------------------------------------------------------------------
 * Location cascade: Division → District → Upazila → Union (bundled bangladesh-geocode data only)
 * ------------------------------------------------------------------------------------------- */

const LOCATION_ORDER = ['division', 'district', 'upazila', 'unionName']

export function resolveDivisionRecord(value) {
  const key = normalizeBilingualSearchText(value)
  if (!key) return null
  return BD_DIVISIONS.find((d) => (
    d.id === String(value).trim()
    || normalizeBilingualSearchText(d.nameEn) === key
    || normalizeBilingualSearchText(d.nameBn) === key
  )) || null
}

export function getDivisionList() {
  return BD_DIVISIONS
}

/** Division of a district (from the bundled data), or null. */
export function divisionForDistrict(district) {
  const dist = resolveDistrictRecord(district)
  if (!dist) return null
  return BD_DIVISIONS.find((d) => d.id === dist.divisionId) || null
}

/** Districts of one division; every district when no division is chosen. */
export function getDistrictsForDivision(division) {
  const all = getDistrictOptions()
  const div = resolveDivisionRecord(division)
  if (!div) return text(division) ? [] : all
  return all.filter((d) => d.divisionId === div.id)
}

/** Is this union one of the bundled unions of the upazila? */
export function isKnownUnion(district, upazila, unionName) {
  const key = normalizeBilingualSearchText(unionName)
  if (!key) return false
  return getUnionOptions(district, upazila).some((u) => (
    normalizeBilingualSearchText(u.nameEn) === key || normalizeBilingualSearchText(u.nameBn) === key
  ))
}

/**
 * One cascade field changed. A changed parent clears its children; choosing a district also sets its
 * division. A hand-picked place without a GPS / map point is a 'manual' location.
 */
export function applyLocationChange(intake, field, value) {
  const base = { ...emptyIntake(), ...(intake || {}) }
  const idx = LOCATION_ORDER.indexOf(field)
  if (idx < 0) return base
  const nextValue = text(value)
  const next = { ...base, [field]: nextValue }
  if (nextValue !== text(base[field])) {
    for (const child of LOCATION_ORDER.slice(idx + 1)) next[child] = ''
    if (idx < 3) next.unionManual = false
  }
  if (field === 'district' && nextValue) {
    const div = divisionForDistrict(nextValue)
    if (div) next.division = div.nameEn
  }
  if (field === 'unionName') next.unionManual = false
  if (text(next.latitude) === '' || text(next.longitude) === '') next.locationSource = 'manual'
  return next
}

/** "Not in the list? Type it": switch the union to a typed name (or back to the list). */
export function setUnionManual(intake, manual, typedName = '') {
  const base = { ...emptyIntake(), ...(intake || {}) }
  return { ...base, unionManual: Boolean(manual), unionName: manual ? text(typedName) : '' }
}

/**
 * A GPS fix or a map pin. When the reverse-geocode matched a Bangladesh place, the cascade is filled;
 * the point is kept either way (it alone satisfies the location rule).
 */
export function applyGeoPoint(intake, { lat, lng, source = 'gps', match = null } = {}) {
  const base = { ...emptyIntake(), ...(intake || {}) }
  const la = Number(lat)
  const lo = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return { intake: base, matched: false }
  const next = {
    ...base,
    latitude: String(Math.round(la * 1e6) / 1e6),
    longitude: String(Math.round(lo * 1e6) / 1e6),
    locationSource: source === 'map_pin' ? 'map_pin' : 'gps',
  }
  if (!match?.ok || !match.district) return { intake: next, matched: false }
  const dist = resolveDistrictRecord(match.district)
  if (!dist) return { intake: next, matched: false }
  const upz = match.upazila ? resolveUpazilaRecord(dist.id, match.upazila) : null
  const unionName = upz && match.unionName && isKnownUnion(dist.id, upz.nameEn, match.unionName) ? text(match.unionName) : ''
  return {
    intake: {
      ...next,
      division: divisionForDistrict(dist.id)?.nameEn || '',
      district: dist.id,
      upazila: upz ? upz.nameEn : '',
      unionName,
      unionManual: false,
    },
    matched: true,
  }
}

/** Location prefill from the signed-in profile (district, upazila, union, lat/lng). */
export function locationFromProfile(profile) {
  const out = { division: '', district: '', upazila: '', unionName: '', unionManual: false, latitude: '', longitude: '', locationSource: '' }
  if (!profile || typeof profile !== 'object') return out
  const dist = resolveDistrictRecord(profile.district)
  if (dist) {
    out.district = dist.id
    out.division = divisionForDistrict(dist.id)?.nameEn || ''
    const upz = resolveUpazilaRecord(dist.id, profile.upazila)
    out.upazila = upz ? upz.nameEn : text(profile.upazila).slice(0, INTAKE_LIMITS.upazila.max)
    const union = text(profile.union_name)
    if (union) {
      out.unionName = union.slice(0, INTAKE_LIMITS.unionName.max)
      out.unionManual = !isKnownUnion(dist.id, out.upazila, union)
    }
  }
  const la = Number(profile.latitude)
  const lo = Number(profile.longitude)
  if (profile.latitude != null && profile.longitude != null && la >= 20 && la <= 27 && lo >= 88 && lo <= 93) {
    out.latitude = String(la)
    out.longitude = String(lo)
  }
  if (out.district || out.latitude) out.locationSource = 'profile'
  return out
}

/**
 * Values handed over from another screen (AI diagnosis, ULO directory, shed card): concern,
 * species, flock size / age, district + upazila. Only known districts / upazilas are taken.
 */
export function applyPrefillToIntake(intake, prefill) {
  const out = { ...emptyIntake(), ...(intake || {}) }
  if (!prefill || typeof prefill !== 'object') return out
  if (text(prefill.concern)) out.concern = text(prefill.concern).slice(0, INTAKE_LIMITS.concern.max)
  if (text(prefill.birdType)) out.species = text(prefill.birdType).slice(0, INTAKE_LIMITS.species.max)
  if (text(prefill.flockCount)) out.flockSize = toAsciiDigits(prefill.flockCount)
  if (text(prefill.birdAgeDays)) out.flockAgeDays = toAsciiDigits(prefill.birdAgeDays)
  const dist = resolveDistrictRecord(prefill.district)
  if (dist && dist.id !== out.district) {
    Object.assign(out, applyLocationChange(out, 'district', dist.id))
  }
  if (dist && text(prefill.upazila)) {
    const upz = resolveUpazilaRecord(dist.id, prefill.upazila)
    if (upz && upz.nameEn !== out.upazila) Object.assign(out, applyLocationChange(out, 'upazila', upz.nameEn))
  }
  return out
}

/** A new form: caller ← profile full name; owner ← profile; location ← profile; then the prefill. */
export function createInitialIntake({ profile = null, prefill = null } = {}) {
  const intake = {
    ...emptyIntake(),
    callerName: text(profile?.full_name).slice(0, INTAKE_LIMITS.callerName.max),
    ownerName: profileOwnerName(profile).slice(0, INTAKE_LIMITS.ownerName.max),
    ...locationFromProfile(profile),
  }
  return applyPrefillToIntake(intake, prefill)
}

/** Profile arrived after the form opened: fill only the fields the user has not typed in. */
export function fillIntakeFromProfile(intake, profile) {
  const out = { ...emptyIntake(), ...(intake || {}) }
  if (!profile || typeof profile !== 'object') return out
  if (!text(out.callerName)) out.callerName = text(profile.full_name).slice(0, INTAKE_LIMITS.callerName.max)
  if (!text(out.ownerName)) out.ownerName = profileOwnerName(profile).slice(0, INTAKE_LIMITS.ownerName.max)
  const hasLocation = text(out.division) || text(out.district) || text(out.upazila) || text(out.latitude)
  if (!hasLocation) Object.assign(out, locationFromProfile(profile))
  return out
}

/**
 * Client-side copy of the server checks. errors maps a form field to an i18n key; the first
 * invalid field (in form order) is firstField, for focus.
 */
export function validateIntake(intake, { attachmentCount = 0 } = {}) {
  const v = { ...emptyIntake(), ...(intake || {}) }
  const errors = {}
  const L = INTAKE_LIMITS

  const caller = text(v.callerName)
  if (caller.length < L.callerName.min || caller.length > L.callerName.max) errors.callerName = 'bkErrCallerName'
  if (text(v.ownerName).length > L.ownerName.max) errors.ownerName = 'bkErrOwnerName'
  const species = text(v.species)
  if (species.length < L.species.min || species.length > L.species.max) errors.species = 'bkErrSpecies'

  const flock = optionalInt(v.flockSize)
  // The fee depends on it.
  if (!flock.valid || flock.empty || ((flock.value < L.flockSize.min || flock.value > L.flockSize.max))) errors.flockSize = 'bkErrFlockSize'
  const age = optionalInt(v.flockAgeDays)
  if (!age.valid || (!age.empty && (age.value < L.flockAgeDays.min || age.value > L.flockAgeDays.max))) errors.flockAgeDays = 'bkErrFlockAge'
  const weight = optionalInt(v.avgWeightG)
  if (!weight.valid || (!weight.empty && (weight.value < L.avgWeightG.min || weight.value > L.avgWeightG.max))) errors.avgWeightG = 'bkErrAvgWeight'

  if (text(v.division).length > L.division.max || text(v.district).length > L.district.max || text(v.upazila).length > L.upazila.max) {
    errors.location = 'bkErrLocationText'
  }
  if (text(v.unionName).length > L.unionName.max) errors.unionName = 'bkErrUnionName'

  const lat = optionalNumber(v.latitude)
  const lng = optionalNumber(v.longitude)
  const hasPoint = !lat.empty && !lng.empty
  if (lat.empty !== lng.empty || !lat.valid || !lng.valid
    || (hasPoint && (lat.value < L.latitude.min || lat.value > L.latitude.max || lng.value < L.longitude.min || lng.value > L.longitude.max))) {
    errors.location = 'bkErrCoordinates'
  }
  const hasPlace = Boolean(text(v.district)) && Boolean(text(v.upazila))
  if (!errors.location && !hasPlace && !hasPoint) errors.location = 'bkErrLocationRequired'
  if (text(v.locationSource) && !LOCATION_SOURCES.includes(text(v.locationSource))) errors.location = errors.location || 'bkErrLocationRequired'

  const concern = text(v.concern)
  if (concern.length < L.concern.min) errors.concern = 'bkErrConcernShort'
  else if (concern.length > L.concern.max) errors.concern = 'bkErrConcernLong'

  const count = Math.floor(Number(attachmentCount) || 0)
  if (count < L.attachmentCount.min || count > L.attachmentCount.max) errors.attachments = 'bkErrAttachments'

  const order = ['callerName', 'ownerName', 'species', 'flockSize', 'flockAgeDays', 'avgWeightG', 'location', 'unionName', 'concern', 'attachments']
  const firstField = order.find((key) => errors[key]) || ''
  return { ok: !firstField, errors, firstField }
}

/** book_vet_slot p_intake: snake_case, empty → null, numbers as numbers. Validate first. */
export function buildIntakePayload(intake, { attachmentCount = 0 } = {}) {
  const v = { ...emptyIntake(), ...(intake || {}) }
  const orNull = (value, max) => {
    const clean = text(value)
    return clean ? clean.slice(0, max) : null
  }
  const lat = optionalNumber(v.latitude)
  const lng = optionalNumber(v.longitude)
  const hasPoint = lat.valid && lng.valid && !lat.empty && !lng.empty
  const source = text(v.locationSource)
  return {
    caller_name: text(v.callerName).slice(0, 80),
    owner_name: orNull(v.ownerName, 80),
    shed_name: orNull(v.shedName, 80),
    species: text(v.species).slice(0, 40),
    flock_size: optionalInt(v.flockSize).value,
    flock_age_days: optionalInt(v.flockAgeDays).value,
    avg_weight_g: optionalInt(v.avgWeightG).value,
    division: orNull(v.division, 60),
    district: orNull(v.district, 60),
    upazila: orNull(v.upazila, 80),
    union_name: orNull(v.unionName, 80),
    latitude: hasPoint ? Math.round(lat.value * 1e6) / 1e6 : null,
    longitude: hasPoint ? Math.round(lng.value * 1e6) / 1e6 : null,
    location_source: LOCATION_SOURCES.includes(source) ? source : null,
    concern: text(v.concern).slice(0, 2000),
    attachment_count: Math.max(0, Math.min(10, Math.floor(Number(attachmentCount) || 0))),
  }
}

/* ---------------------------------------------------------------------------------------------
 * Slot chips (list_vet_slots rows)
 * ------------------------------------------------------------------------------------------- */

/** free | booked | mine | unavailable. Anything unknown is unavailable (never bookable). */
export function slotChipState(row) {
  const state = String(row?.state || '')
  if (state === 'booked') return row?.is_mine ? 'mine' : 'booked'
  if (state === 'free') return 'free'
  return 'unavailable'
}

/** Valid rows, sorted, with the Dhaka day / time and the chip state. */
export function normalizeSlotRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && row.slot_id && Number.isFinite(toMs(row.starts_at)))
    .map((row) => ({
      slotId: String(row.slot_id),
      startsAt: new Date(toMs(row.starts_at)).toISOString(),
      durationMins: Math.max(1, Math.floor(Number(row.duration_mins) || 0)),
      day: dhakaDateStr(row.starts_at),
      time: dhakaTimeHHMM(row.starts_at),
      chipState: slotChipState(row),
      isMine: Boolean(row.is_mine),
      bookingRef: row.booking_ref ? String(row.booking_ref) : '',
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

export function slotsForDay(slots, day) {
  return (Array.isArray(slots) ? slots : []).filter((s) => s.day === day)
}

export function hasFreeSlot(slots) {
  return (Array.isArray(slots) ? slots : []).some((s) => s.chipState === 'free')
}

/** Day to open first: the chosen one if it still has slots, else the first day with a free slot. */
export function pickInitialSlotDay(slots, days, current = '') {
  const list = Array.isArray(days) ? days : []
  if (current && list.includes(current) && slotsForDay(slots, current).length > 0) return current
  const firstFree = list.find((d) => slotsForDay(slots, d).some((s) => s.chipState === 'free'))
  return firstFree || (list.includes(current) ? current : (list[0] || ''))
}

/* ---------------------------------------------------------------------------------------------
 * Booking results and error codes → i18n keys
 * ------------------------------------------------------------------------------------------- */

export const BOOKING_ERROR_CODES = Object.freeze([
  'not_signed_in', 'slot_not_found', 'slot_past', 'slot_unavailable', 'slot_taken', 'own_slot',
  'too_many_holds', 'invalid_intake', 'not_found', 'not_cancellable', 'slot_started',
  'server_not_ready', 'network',
])

export const VET_SLOT_ERROR_CODES = Object.freeze([
  'not_linked_vet', 'invalid_duration', 'invalid_window', 'invalid_dates', 'date_out_of_range',
  'slot_booked', 'slot_overlap', 'slot_not_found', 'server_not_ready', 'network',
])

/** Friendly message key for a booking / cancel error code. */
export function bookingErrorKey(code) {
  const c = String(code || '')
  return BOOKING_ERROR_CODES.includes(c) ? `bkErr_${c}` : 'bkErr_generic'
}

/** Friendly message key for a vet_* error (code or raised error). */
export function vetSlotErrorKey(codeOrError) {
  const c = typeof codeOrError === 'string' ? codeOrError : extractRpcErrorCode(codeOrError, VET_SLOT_ERROR_CODES)
  return VET_SLOT_ERROR_CODES.includes(c) ? `vaErr_${c}` : 'vaErr_generic'
}

/** The code token inside a raised Postgres error ("not_linked_vet", "slot_booked", …), or ''. */
export function extractRpcErrorCode(error, known = [...BOOKING_ERROR_CODES, ...VET_SLOT_ERROR_CODES]) {
  if (!error) return ''
  const haystack = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase()
  const sorted = [...new Set(known)].sort((a, b) => b.length - a.length)
  return sorted.find((code) => new RegExp(`(^|[^a-z_])${code}([^a-z_]|$)`).test(haystack)) || ''
}

/**
 * book_vet_slot jsonb → { ok, bookingRef, heldUntil, startsAt, bookingStatus, code, alreadyMine }.
 * ok only for status 'held' with a well-formed PMX-BK reference (it becomes the payment booking_id).
 */
export function normalizeBookResult(data) {
  const d = data && typeof data === 'object' ? data : {}
  const ref = String(d.booking_ref || '')
  const ok = d.status === 'held' && /^PMX-BK-[A-Z0-9]{6}$/.test(ref)
  return {
    ok,
    code: String(d.code || (ok ? 'held' : 'network')),
    bookingRef: ok ? ref : '',
    heldUntil: ok && d.held_until ? String(d.held_until) : '',
    startsAt: d.starts_at ? String(d.starts_at) : '',
    bookingStatus: String(d.booking_status || (ok ? 'held' : '')),
    alreadyMine: d.code === 'already_mine',
    detail: d.detail ? String(d.detail) : '',
  }
}

/** Checkout parameters for a held slot: the server booking_ref is the payment booking_id. */
export function checkoutFromHold(hold, { vetId = '', language = 'en' } = {}) {
  if (!hold?.ok || !hold.bookingRef) return null
  return {
    purpose: 'telemedicine',
    bookingId: hold.bookingRef,
    doctorId: vetId,
    bookingDate: dhakaDateStr(hold.startsAt),
    bookingTime: dhakaTimeHHMM(hold.startsAt),
    heldUntil: hold.heldUntil,
    language,
  }
}

/* ---------------------------------------------------------------------------------------------
 * My bookings (list_my_bookings)
 * ------------------------------------------------------------------------------------------- */

export const BOOKING_STATUSES = Object.freeze(['held', 'confirmed', 'cancelled', 'expired', 'completed'])

export function normalizeMyBookings(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && /^PMX-BK-[A-Z0-9]{6}$/.test(String(row.booking_ref || '')))
    .map((row) => ({
      bookingRef: String(row.booking_ref),
      vetId: String(row.vet_directory_id || ''),
      startsAt: row.starts_at ? new Date(toMs(row.starts_at)).toISOString() : '',
      durationMins: Math.max(0, Math.floor(Number(row.duration_mins) || 0)),
      status: BOOKING_STATUSES.includes(row.status) ? row.status : 'expired',
      heldUntil: row.held_until ? String(row.held_until) : '',
      createdAt: row.created_at ? String(row.created_at) : '',
      day: dhakaDateStr(row.starts_at),
      time: dhakaTimeHHMM(row.starts_at),
      // Call fields (202612260001); absent before the migration → no call yet.
      callState: CALL_STATE_VALUES.includes(row.call_state) ? row.call_state : 'none',
      callType: row.call_type === 'audio' || row.call_type === 'video' ? row.call_type : null,
      rxSentAt: row.rx_sent_at ? String(row.rx_sent_at) : '',
      followupOf: String(row.followup_of || ''),
    }))
}

const CALL_STATE_VALUES = Object.freeze(['none', 'room_open', 'ringing', 'missed', 'declined', 'in_call', 'ended'])

/** Cancel is offered for held / confirmed bookings that have not started. */
export function isBookingCancellable(booking, now = Date.now()) {
  if (!booking || !['held', 'confirmed'].includes(booking.status)) return false
  if (booking.status === 'held' && booking.heldUntil && toMs(booking.heldUntil) <= toMs(now)) return false
  return toMs(booking.startsAt) > toMs(now)
}

/* ---------------------------------------------------------------------------------------------
 * Vet manager: add slots (dates or repeat daily), preview, per-slot locks
 * ------------------------------------------------------------------------------------------- */

/** Dates a doctor may add slots to: today … today+60 (Dhaka). */
export function vetBookableDates(now = Date.now()) {
  return dhakaDayList(VET_DAYS_AHEAD + 1, now)
}

/**
 * "Repeat daily": start date + number of days (1–60), optional weekday filter (0 = Sunday).
 * Never before today, never after today+60.
 */
export function generateRepeatDates({ startDate, days, weekdays = [], now = Date.now() } = {}) {
  const today = dhakaDateStr(now)
  const last = addDaysToDateStr(today, VET_DAYS_AHEAD)
  if (!isDateStr(startDate)) return []
  const n = Math.max(1, Math.min(MAX_REPEAT_DAYS, Math.floor(Number(days) || 1)))
  const filter = new Set((Array.isArray(weekdays) ? weekdays : []).map(Number).filter((d) => d >= 0 && d <= 6))
  const out = []
  for (let i = 0; i < n; i += 1) {
    const d = addDaysToDateStr(startDate, i)
    if (d < today) continue
    if (d > last) break
    if (filter.size > 0 && !filter.has(dhakaWeekday(d))) continue
    out.push(d)
  }
  return out
}

/** Specific-date picker toggle: sorted, unique, inside today … today+60, at most 62. */
export function toggleDateSelection(dates, date, now = Date.now()) {
  const today = dhakaDateStr(now)
  const last = addDaysToDateStr(today, VET_DAYS_AHEAD)
  const set = new Set((Array.isArray(dates) ? dates : []).filter((d) => isDateStr(d) && d >= today && d <= last))
  if (set.has(date)) set.delete(date)
  else if (isDateStr(date) && date >= today && date <= last) set.add(date)
  return [...set].sort().slice(0, MAX_DATES_PER_ADD)
}

/**
 * Same rule as vet_add_slots: per date, start at the window start, step by the interval while
 * start + interval ≤ end; skip slots that already started and slots overlapping an existing one.
 * At most 400 created. Returns { count, skippedPast, skippedOverlap, error }.
 */
export function previewSlotCount({ dates = [], start, end, interval, now = Date.now(), existing = [] } = {}) {
  const result = { count: 0, skippedPast: 0, skippedOverlap: 0, error: '' }
  const duration = Number(interval)
  if (!VET_SLOT_INTERVALS.includes(duration)) return { ...result, error: 'invalid_duration' }
  const startM = minutesFromHHMM(start)
  const endM = minutesFromHHMM(end)
  if (!Number.isFinite(startM) || !Number.isFinite(endM) || endM <= startM) return { ...result, error: 'invalid_window' }
  const unique = [...new Set((Array.isArray(dates) ? dates : []).filter(isDateStr))].sort()
  if (unique.length < 1 || unique.length > MAX_DATES_PER_ADD) return { ...result, error: 'invalid_dates' }
  const today = dhakaDateStr(now)
  const last = addDaysToDateStr(today, VET_DAYS_AHEAD)
  if (unique.some((d) => d < today || d > last)) return { ...result, error: 'date_out_of_range' }
  const nowMs = toMs(now)
  const taken = (Array.isArray(existing) ? existing : [])
    .map((s) => {
      const st = toMs(s.starts_at ?? s.startsAt)
      const dur = Number(s.duration_mins ?? s.durationMins) || 0
      return Number.isFinite(st) ? [st, st + dur * 60_000] : null
    })
    .filter(Boolean)
  for (const date of unique) {
    for (let m = startM; m + duration <= endM; m += duration) {
      const st = dhakaLocalToMs(date, hhmmFromMinutes(m))
      const en = st + duration * 60_000
      if (st <= nowMs) {
        result.skippedPast += 1
        continue
      }
      if (taken.some(([a, b]) => a < en && b > st)) {
        result.skippedOverlap += 1
        continue
      }
      taken.push([st, en])
      result.count += 1
      if (result.count >= MAX_SLOTS_PER_ADD) return result
    }
  }
  return result
}

/** booked (a live booking holds it) | off (switched off) | free. */
export function vetSlotState(slot) {
  if (slot?.booking_ref || slot?.bookingRef) return 'booked'
  return (slot?.is_available ?? slot?.isAvailable) === false ? 'off' : 'free'
}

/**
 * What the doctor may do with one slot. A booked slot cannot be switched off, edited or deleted;
 * a slot that already started cannot be changed either.
 */
export function vetSlotLocks(slot, now = Date.now()) {
  const started = toMs(slot?.starts_at ?? slot?.startsAt) <= toMs(now)
  if (vetSlotState(slot) === 'booked') {
    return { canToggle: false, canEdit: false, canDelete: false, reasonKey: 'vaLockedBooked' }
  }
  if (started) return { canToggle: false, canEdit: false, canDelete: false, reasonKey: 'vaLockedPast' }
  return { canToggle: true, canEdit: true, canDelete: true, reasonKey: '' }
}

/** Day header switch: on when every changeable slot of the day is available. */
export function vetDayToggleState(daySlots, now = Date.now()) {
  const changeable = (Array.isArray(daySlots) ? daySlots : []).filter((s) => vetSlotLocks(s, now).canToggle)
  return {
    disabled: changeable.length === 0,
    checked: changeable.length > 0 && changeable.every((s) => vetSlotState(s) === 'free'),
    changeable: changeable.length,
  }
}

/** vet_list_my_slots rows grouped by Dhaka day: { [YYYY-MM-DD]: rows[] } in time order. */
export function groupVetSlotsByDay(rows) {
  const out = {}
  for (const row of (Array.isArray(rows) ? rows : []).slice().sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))) {
    const day = dhakaDateStr(row?.starts_at)
    if (!day) continue
    if (!out[day]) out[day] = []
    out[day].push(row)
  }
  return out
}

/* ---------------------------------------------------------------------------------------------
 * Sound clips in the booking form (cough, breathing). Recorded in the app (VoiceRecorder) or picked
 * as a file; kept in this browser like the photos. Photos + clips together count as attachment_count
 * (server limit 10). Per clip: same 8 MB cap as the recorder and Contribute; at most 3 clips.
 * ------------------------------------------------------------------------------------------- */
export const BOOKING_AUDIO_LIMITS = Object.freeze({ maxClips: 3, maxClipBytes: 8 * 1024 * 1024 })
export const BOOKING_AUDIO_MIME_TYPES = Object.freeze([
  'audio/webm', 'audio/ogg', 'audio/opus', 'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a',
  'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave',
])
export const BOOKING_AUDIO_EXTENSIONS = Object.freeze(['.webm', '.ogg', '.oga', '.opus', '.mp3', '.m4a', '.mp4', '.aac', '.wav'])
export const BOOKING_AUDIO_ACCEPT = 'audio/webm,audio/ogg,audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,.webm,.ogg,.mp3,.m4a,.wav'

function fileExtension(name) {
  const clean = String(name || '').trim().toLowerCase()
  const idx = clean.lastIndexOf('.')
  return idx >= 0 ? clean.slice(idx) : ''
}

/** Base MIME type without parameters ('audio/webm;codecs=opus' → 'audio/webm'). */
export function baseMimeType(type) {
  return String(type || '').split(';')[0].trim().toLowerCase()
}

/** Is this a sound clip the booking form accepts (webm, ogg, mp3, m4a, wav)? */
export function isBookingAudioFile(file) {
  if (!file) return false
  const type = baseMimeType(file.type)
  if (BOOKING_AUDIO_MIME_TYPES.includes(type)) return true
  // Some phones report no type (or a generic one) for picked files: trust a known audio extension.
  if (type === '' || type === 'application/octet-stream') return BOOKING_AUDIO_EXTENSIONS.includes(fileExtension(file.name))
  return false
}

/** Photos / PDFs + sound clips: the number sent as attachment_count. */
export function bookingAttachmentCount(photos = [], clips = []) {
  return (Array.isArray(photos) ? photos.length : 0) + (Array.isArray(clips) ? clips.length : 0)
}

/**
 * Can this clip be added? '' when yes, otherwise the reason:
 * 'unsupported' | 'empty' | 'fileTooLarge' | 'duplicate' | 'maxClips' | 'maxAttachments'.
 */
export function checkBookingAudioFile(clips, file, { photoCount = 0, limits = BOOKING_AUDIO_LIMITS } = {}) {
  const list = Array.isArray(clips) ? clips : []
  if (!isBookingAudioFile(file)) return 'unsupported'
  const size = Math.max(0, Number(file.size) || 0)
  if (size <= 0) return 'empty'
  if (size > limits.maxClipBytes) return 'fileTooLarge'
  if (list.some((clip) => clip.fileName === file.name && Number(clip.sizeBytes) === size)) return 'duplicate'
  if (list.length >= limits.maxClips) return 'maxClips'
  if (Math.max(0, Number(photoCount) || 0) + list.length >= INTAKE_LIMITS.attachmentCount.max) return 'maxAttachments'
  return ''
}

/** Message key of a clip rejection. */
export function bookingAudioErrorKey(reason) {
  return reason ? `bkAudioErr_${reason}` : ''
}

/** File name for an in-app recording, by its MIME type. */
export function recordingFileName(type, nowMs = Date.now()) {
  const base = baseMimeType(type)
  const extension = base.includes('mp4') || base.includes('m4a') ? 'm4a' : base.includes('mpeg') ? 'mp3' : base.includes('ogg') ? 'ogg' : base.includes('wav') ? 'wav' : 'webm'
  return `consult-sound-${nowMs}.${extension}`
}
