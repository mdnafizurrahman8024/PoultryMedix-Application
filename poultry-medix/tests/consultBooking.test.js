// Consult Vet booking form + vet time-slot manager (202612250001): intake autofill and validation,
// the Bangladesh location cascade, slot chips, RPC error messages, the hold → checkout hand-off,
// repeat-daily dates and the add-slots preview, per-slot locks, the Dev Guest local simulation and
// the RPC adapter. Supabase is always a recording mock: no network, no database writes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  BOOKING_AUDIO_LIMITS,
  BOOKING_ERROR_CODES,
  SHED_OTHER,
  VET_SLOT_ERROR_CODES,
  applyGeoPoint,
  applyLocationChange,
  applyPrefillToIntake,
  applyShedToIntake,
  bookingAttachmentCount,
  bookingAudioErrorKey,
  bookingErrorKey,
  buildIntakePayload,
  checkBookingAudioFile,
  checkoutFromHold,
  createInitialIntake,
  dhakaDateStr,
  dhakaDayList,
  dhakaLocalToIso,
  dhakaTimeHHMM,
  dhakaWeekday,
  emptyIntake,
  extractRpcErrorCode,
  fillIntakeFromProfile,
  generateRepeatDates,
  getDistrictsForDivision,
  hasFreeSlot,
  holdRemaining,
  isBookingAudioFile,
  isBookingCancellable,
  locationFromProfile,
  normalizeBookResult,
  normalizeMyBookings,
  normalizeSlotRows,
  pickInitialSlotDay,
  previewSlotCount,
  recordingFileName,
  setUnionManual,
  slotChipState,
  slotsForDay,
  toggleDateSelection,
  validateIntake,
  vetDayToggleState,
  vetSlotErrorKey,
  vetSlotLocks,
  vetSlotState,
} from '../src/lib/consultBooking.js'
import { DEV_GUEST_VET_ID, buildDevGuestVetRow, createLocalVetSlotsStore, shouldShowDevGuestVet } from '../src/lib/localVetSlots.js'
import { createConsultSlotsApi } from '../src/lib/consultSlotsApi.js'
import { badgeFromDirectoryRow, fetchVetDirectory, mergeVetDirectory, vetRowToDoctor } from '../src/lib/vetDirectory.js'
import { normalizeAvgWeightG } from '../src/lib/shedManager.js'

// 2026-12-18 10:00 in Dhaka (UTC+6) — a Friday.
const NOW = Date.parse('2026-12-18T04:00:00Z')
const TODAY = '2026-12-18'
const DAY_MS = 86_400_000

const en = JSON.parse(readFileSync(new URL('../src/locales/en/translation.json', import.meta.url), 'utf8'))
const bn = JSON.parse(readFileSync(new URL('../src/locales/bn/translation.json', import.meta.url), 'utf8'))

function validIntake(extra = {}) {
  return {
    ...emptyIntake(),
    callerName: 'Rahim Uddin',
    species: 'Broiler',
    district: 'Rajshahi',
    upazila: 'Bagha',
    division: 'Rajshahi',
    locationSource: 'manual',
    concern: 'Birds are coughing since two days',
    flockSize: '800',
    ...extra,
  }
}

/** A Supabase stand-in that records every call and answers from a table of canned results. */
function mockClient(answers = {}) {
  const calls = []
  const channels = []
  return {
    calls,
    channels,
    async rpc(name, params) {
      calls.push({ name, params })
      const answer = answers[name]
      if (typeof answer === 'function') return answer(params)
      return answer || { data: null, error: null }
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        subscribed: false,
        on(type, filter, cb) {
          this.handlers.push({ type, filter, cb })
          return this
        },
        subscribe() {
          this.subscribed = true
          return this
        },
      }
      calls.push({ name: 'channel', params: name })
      channels.push(ch)
      return ch
    },
    removeChannel(ch) {
      calls.push({ name: 'removeChannel', params: ch.name })
      ch.removed = true
    },
  }
}

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

/* ------------------------------------------------------------------ Dhaka time helpers */

test('Dhaka time helpers: date / time of an instant, local → ISO, day list, hold countdown', () => {
  assert.equal(dhakaDateStr('2026-12-17T19:30:00Z'), '2026-12-18')
  assert.equal(dhakaTimeHHMM('2026-12-17T19:30:00Z'), '01:30')
  assert.equal(dhakaLocalToIso('2026-12-18', '10:00'), '2026-12-18T04:00:00.000Z')
  assert.equal(dhakaLocalToIso('2026-02-30', '10:00'), '')
  assert.equal(dhakaWeekday(TODAY), 5)
  const days = dhakaDayList(7, NOW)
  assert.equal(days.length, 7)
  assert.equal(days[0], TODAY)
  assert.equal(days[6], '2026-12-24')
  const left = holdRemaining(new Date(NOW + 90_000).toISOString(), NOW)
  assert.deepEqual([left.expired, left.minutes, left.seconds, left.clock], [false, 1, 30, '01:30'])
  assert.equal(holdRemaining(new Date(NOW - 1).toISOString(), NOW).expired, true)
})

/* ------------------------------------------------------------------ shed → intake */

test('shed → intake: species, flock size, age, weight, owner; editable; Other clears', () => {
  const profile = { full_name: 'Karim Mia', farm_name: 'Karim Poultry' }
  const shed = { id: 'shed-1', name: 'North Shed', species: 'Layer', birdCount: 1500, placementTimestamp: NOW - 20 * DAY_MS, avgWeightG: 1450 }
  const filled = applyShedToIntake(emptyIntake(), shed, { profile, nowMs: NOW })
  assert.equal(filled.shedId, 'shed-1')
  assert.equal(filled.shedName, 'North Shed')
  assert.equal(filled.species, 'Layer')
  assert.equal(filled.flockSize, '1500')
  assert.equal(filled.flockAgeDays, '21')
  assert.equal(filled.avgWeightG, '1450')
  assert.equal(filled.ownerName, 'Karim Mia')

  // Weight is never invented: a shed without one leaves the field empty.
  const noWeight = applyShedToIntake(emptyIntake(), { ...shed, avgWeightG: null }, { profile, nowMs: NOW })
  assert.equal(noWeight.avgWeightG, '')
  // Owner falls back to the farm name.
  assert.equal(applyShedToIntake(emptyIntake(), shed, { profile: { farm_name: 'Karim Poultry' }, nowMs: NOW }).ownerName, 'Karim Poultry')

  // Fields stay editable: the user's edit is just a new value.
  const edited = { ...filled, flockSize: '1400' }
  assert.equal(buildIntakePayload(edited).flock_size, 1400)

  // "Other / Not in a shed" clears every shed-derived field but keeps the caller, owner and location.
  const other = applyShedToIntake({ ...filled, callerName: 'Rahim', district: 'Rajshahi' }, null)
  assert.equal(other.shedId, SHED_OTHER)
  for (const field of ['shedName', 'species', 'flockSize', 'flockAgeDays', 'avgWeightG']) assert.equal(other[field], '', field)
  assert.equal(other.callerName, 'Rahim')
  assert.equal(other.ownerName, 'Karim Mia')
  assert.equal(other.district, 'Rajshahi')

  // The shed form's optional average weight is stored as an integer 1..20000 or null.
  assert.equal(normalizeAvgWeightG(''), null)
  assert.equal(normalizeAvgWeightG('1450'), 1450)
  assert.equal(normalizeAvgWeightG(0), null)
  assert.equal(normalizeAvgWeightG(20001), null)
})

test('initial intake: caller and owner from the profile, location from the profile, prefill', () => {
  const profile = { full_name: 'Karim Mia', district: 'Rajshahi', upazila: 'Bagha' }
  const intake = createInitialIntake({ profile, prefill: { concern: 'Sudden deaths in the flock', flockCount: '৫০০', birdType: 'Sonali' } })
  assert.equal(intake.callerName, 'Karim Mia')
  assert.equal(intake.ownerName, 'Karim Mia')
  assert.equal(intake.division, 'Rajshahi')
  assert.equal(intake.district, 'Rajshahi')
  assert.equal(intake.upazila, 'Bagha')
  assert.equal(intake.locationSource, 'profile')
  assert.equal(intake.flockSize, '500')
  assert.equal(intake.species, 'Sonali')
  assert.equal(intake.concern, 'Sudden deaths in the flock')

  // Unknown districts in a prefill are ignored (no invented admin names).
  assert.equal(applyPrefillToIntake(emptyIntake(), { district: 'Atlantis' }).district, '')
  // A late profile only fills empty fields.
  const late = fillIntakeFromProfile({ ...emptyIntake(), callerName: 'Typed Name' }, profile)
  assert.equal(late.callerName, 'Typed Name')
  assert.equal(late.ownerName, 'Karim Mia')
  assert.equal(late.district, 'Rajshahi')
  assert.equal(locationFromProfile({ district: 'Nowhere' }).district, '')
})

/* ------------------------------------------------------------------ location cascade */

test('location cascade: division filters districts, a parent change clears children', () => {
  const rajshahiDistricts = getDistrictsForDivision('Rajshahi')
  assert.ok(rajshahiDistricts.length > 0)
  assert.ok(rajshahiDistricts.every((d) => d.divisionId === '2'))
  assert.ok(!rajshahiDistricts.some((d) => d.id === 'Gazipur'))

  let intake = applyLocationChange(emptyIntake(), 'division', 'Rajshahi')
  intake = applyLocationChange(intake, 'district', 'Rajshahi')
  intake = applyLocationChange(intake, 'upazila', 'Bagha')
  intake = applyLocationChange(intake, 'unionName', 'Arani')
  assert.equal(intake.unionName, 'Arani')
  assert.equal(intake.locationSource, 'manual')

  const newUpazila = applyLocationChange(intake, 'upazila', 'Charghat')
  assert.equal(newUpazila.unionName, '')
  const newDistrict = applyLocationChange(intake, 'district', 'Gazipur')
  assert.equal(newDistrict.upazila, '')
  assert.equal(newDistrict.unionName, '')
  assert.equal(newDistrict.division, 'Dhaka', 'choosing a district sets its division')
  const newDivision = applyLocationChange(intake, 'division', 'Khulna')
  assert.deepEqual([newDivision.district, newDivision.upazila, newDivision.unionName], ['', '', ''])
  // Same value again changes nothing below it.
  assert.equal(applyLocationChange(intake, 'district', 'Rajshahi').upazila, 'Bagha')
})

test('location cascade: union manual fallback and GPS / map match fill the cascade', () => {
  const base = validIntake()
  const manual = setUnionManual(base, true, 'Char Majardiar')
  assert.equal(manual.unionManual, true)
  assert.equal(manual.unionName, 'Char Majardiar')
  assert.equal(buildIntakePayload(manual).union_name, 'Char Majardiar')
  assert.equal(setUnionManual(manual, false).unionName, '')

  const gps = applyGeoPoint(emptyIntake(), {
    lat: 24.3745,
    lng: 88.6042,
    source: 'gps',
    match: { ok: true, district: 'Rajshahi', upazila: 'Bagha', unionName: 'Arani' },
  })
  assert.equal(gps.matched, true)
  assert.equal(gps.intake.division, 'Rajshahi')
  assert.equal(gps.intake.district, 'Rajshahi')
  assert.equal(gps.intake.upazila, 'Bagha')
  assert.equal(gps.intake.unionName, 'Arani')
  assert.equal(gps.intake.locationSource, 'gps')

  // Unknown union from the geocoder is not invented; the point alone still satisfies the rule.
  const pin = applyGeoPoint(emptyIntake(), { lat: 24.37, lng: 88.6, source: 'map_pin', match: { ok: true, district: 'Rajshahi', upazila: 'Bagha', unionName: 'Madeup Union' } })
  assert.equal(pin.intake.unionName, '')
  assert.equal(pin.intake.locationSource, 'map_pin')
  const noMatch = applyGeoPoint(emptyIntake(), { lat: 24.37, lng: 88.6, source: 'gps', match: { ok: false } })
  assert.equal(noMatch.matched, false)
  const check = validateIntake({ ...validIntake({ district: '', upazila: '', division: '' }), ...noMatch.intake, callerName: 'Rahim', flockSize: '800', species: 'Broiler', concern: 'Coughing birds since Monday' })
  assert.equal(check.ok, true)
  assert.equal(buildIntakePayload(noMatch.intake).location_source, 'gps')
})

/* ------------------------------------------------------------------ intake validation */

test('intake validation mirrors the server limits', () => {
  assert.equal(validateIntake(validIntake()).ok, true)
  const bad = (extra, field, key) => {
    const res = validateIntake(validIntake(extra))
    assert.equal(res.ok, false, field)
    assert.equal(res.errors[field], key, field)
  }
  bad({ callerName: 'R' }, 'callerName', 'bkErrCallerName')
  bad({ callerName: 'x'.repeat(81) }, 'callerName', 'bkErrCallerName')
  bad({ ownerName: 'x'.repeat(81) }, 'ownerName', 'bkErrOwnerName')
  bad({ species: 'B' }, 'species', 'bkErrSpecies')
  bad({ species: 'x'.repeat(41) }, 'species', 'bkErrSpecies')
  bad({ flockSize: '' }, 'flockSize', 'bkErrFlockSize') // the fee depends on it
  bad({ flockSize: '0' }, 'flockSize', 'bkErrFlockSize')
  bad({ flockSize: '1000001' }, 'flockSize', 'bkErrFlockSize')
  bad({ flockSize: '12.5' }, 'flockSize', 'bkErrFlockSize')
  bad({ flockAgeDays: '1501' }, 'flockAgeDays', 'bkErrFlockAge')
  bad({ avgWeightG: '0' }, 'avgWeightG', 'bkErrAvgWeight')
  bad({ avgWeightG: '20001' }, 'avgWeightG', 'bkErrAvgWeight')
  bad({ unionName: 'x'.repeat(81) }, 'unionName', 'bkErrUnionName')
  bad({ district: '', upazila: '' }, 'location', 'bkErrLocationRequired')
  bad({ upazila: '' }, 'location', 'bkErrLocationRequired')
  bad({ latitude: '30', longitude: '90' }, 'location', 'bkErrCoordinates')
  bad({ latitude: '23.8', longitude: '' }, 'location', 'bkErrCoordinates')
  bad({ concern: 'too short' }, 'concern', 'bkErrConcernShort')
  bad({ concern: 'x'.repeat(2001) }, 'concern', 'bkErrConcernLong')
  assert.equal(validateIntake(validIntake(), { attachmentCount: 11 }).errors.attachments, 'bkErrAttachments')
  // Edges that are allowed.
  assert.equal(validateIntake(validIntake({ flockSize: '1000000', flockAgeDays: '0', avgWeightG: '20000' })).ok, true)
  assert.equal(validateIntake(validIntake({ flockSize: '১২০০' })).ok, true, 'Bangla digits are accepted')
  // Location: a point alone is enough.
  assert.equal(validateIntake(validIntake({ district: '', upazila: '', latitude: '23.81', longitude: '90.41', locationSource: 'gps' })).ok, true)
  // firstField follows the form order (for focus).
  assert.equal(validateIntake(validIntake({ callerName: '', concern: '' })).firstField, 'callerName')

  const payload = buildIntakePayload(validIntake({ flockSize: '১২০০', avgWeightG: '', ownerName: '  ' }), { attachmentCount: 2 })
  assert.equal(payload.flock_size, 1200)
  assert.equal(payload.avg_weight_g, null)
  assert.equal(payload.owner_name, null)
  assert.equal(payload.attachment_count, 2)
  assert.equal(payload.location_source, 'manual')
  assert.deepEqual(Object.keys(payload).sort(), [
    'attachment_count', 'avg_weight_g', 'caller_name', 'concern', 'district', 'division', 'flock_age_days',
    'flock_size', 'latitude', 'location_source', 'longitude', 'owner_name', 'shed_name', 'species', 'union_name', 'upazila',
  ])
})

/* ------------------------------------------------------------------ slot chips */

test('slot chips: free / booked / mine / unavailable; empty → Not Available; day pick', () => {
  assert.equal(slotChipState({ state: 'free' }), 'free')
  assert.equal(slotChipState({ state: 'booked', is_mine: false }), 'booked')
  assert.equal(slotChipState({ state: 'booked', is_mine: true }), 'mine')
  assert.equal(slotChipState({ state: 'unavailable' }), 'unavailable')
  assert.equal(slotChipState({ state: 'weird' }), 'unavailable')

  const rows = [
    { slot_id: 'b', starts_at: '2026-12-19T04:15:00Z', duration_mins: 15, state: 'booked', is_mine: true, booking_ref: 'PMX-BK-ABC234' },
    { slot_id: 'a', starts_at: '2026-12-19T04:00:00Z', duration_mins: 15, state: 'free', is_mine: false, booking_ref: null },
    { slot_id: 'c', starts_at: '2026-12-20T05:00:00Z', duration_mins: 30, state: 'unavailable' },
    { slot_id: '', starts_at: 'bad' },
  ]
  const slots = normalizeSlotRows(rows)
  assert.deepEqual(slots.map((s) => s.slotId), ['a', 'b', 'c'])
  assert.deepEqual(slots.map((s) => s.chipState), ['free', 'mine', 'unavailable'])
  assert.equal(slots[0].day, '2026-12-19')
  assert.equal(slots[0].time, '10:00')
  assert.equal(slotsForDay(slots, '2026-12-19').length, 2)
  assert.equal(hasFreeSlot(slots), true)
  const days = dhakaDayList(7, NOW)
  assert.equal(pickInitialSlotDay(slots, days, ''), '2026-12-19')
  assert.equal(pickInitialSlotDay(slots, days, '2026-12-20'), '2026-12-20')

  // No free slot → the form shows "Not Available — no open slots" (no fake default schedule).
  const none = normalizeSlotRows([{ slot_id: 'x', starts_at: '2026-12-19T04:00:00Z', duration_mins: 15, state: 'booked' }])
  assert.equal(hasFreeSlot(none), false)
  assert.equal(hasFreeSlot(normalizeSlotRows([])), false)
  assert.equal(en.bkSlotsEmpty, 'Not Available — no open slots')
})

test('card badge comes from the directory fields', () => {
  assert.equal(badgeFromDirectoryRow({ is_available: true, open_slots: 3, my_upcoming_booking: false }), 'free')
  assert.equal(badgeFromDirectoryRow({ is_available: true, open_slots: 3, my_upcoming_booking: true }), 'booked')
  assert.equal(badgeFromDirectoryRow({ is_available: true, open_slots: 0, my_upcoming_booking: true }), 'unavailable')
  assert.equal(badgeFromDirectoryRow({ is_available: false, open_slots: 9, my_upcoming_booking: false }), 'unavailable')
  assert.equal(badgeFromDirectoryRow({ isAvailable: true, openSlots: 1, myUpcomingBooking: false }), 'free')
  assert.equal(badgeFromDirectoryRow(null), 'unavailable')
})

/* ------------------------------------------------------------------ errors → messages */

test('every RPC error code maps to an EN and BN message', () => {
  for (const code of BOOKING_ERROR_CODES) {
    const key = bookingErrorKey(code)
    assert.equal(key, `bkErr_${code}`)
    assert.ok(en[key] && bn[key], key)
  }
  for (const code of VET_SLOT_ERROR_CODES) {
    const key = vetSlotErrorKey(code)
    assert.equal(key, `vaErr_${code}`)
    assert.ok(en[key] && bn[key], key)
  }
  assert.equal(bookingErrorKey('something_new'), 'bkErr_generic')
  assert.equal(vetSlotErrorKey('something_new'), 'vaErr_generic')
  assert.ok(en.bkErr_generic && bn.bkErr_generic && en.vaErr_generic && bn.vaErr_generic)
  // Vet RPCs raise an exception whose message is the code.
  assert.equal(extractRpcErrorCode({ message: 'slot_booked' }), 'slot_booked')
  assert.equal(vetSlotErrorKey({ message: 'not_linked_vet', code: 'P0001' }), 'vaErr_not_linked_vet')
  // Every intake validation key and lock reason has both languages.
  for (const key of ['bkErrCallerName', 'bkErrOwnerName', 'bkErrSpecies', 'bkErrFlockSize', 'bkErrFlockAge', 'bkErrAvgWeight',
    'bkErrLocationText', 'bkErrUnionName', 'bkErrCoordinates', 'bkErrLocationRequired', 'bkErrConcernShort', 'bkErrConcernLong',
    'bkErrAttachments', 'vaLockedBooked', 'vaLockedPast']) {
    assert.ok(en[key] && bn[key], key)
  }
  // EN and BN have the same keys.
  assert.deepEqual(Object.keys(en).sort(), Object.keys(bn).sort())
})

/* ------------------------------------------------------------------ hold → checkout */

test('book: the server booking_ref becomes the checkout booking id', () => {
  const hold = normalizeBookResult({
    status: 'held', code: 'held', booking_ref: 'PMX-BK-7KQ2MZ', held_until: '2026-12-18T04:30:00Z',
    starts_at: '2026-12-19T04:00:00Z', booking_status: 'held',
  })
  assert.equal(hold.ok, true)
  const co = checkoutFromHold(hold, { vetId: 'dr_md_arafat_hossain', language: 'bn' })
  assert.equal(co.purpose, 'telemedicine')
  assert.equal(co.bookingId, 'PMX-BK-7KQ2MZ')
  assert.equal(co.doctorId, 'dr_md_arafat_hossain')
  assert.equal(co.bookingDate, '2026-12-19')
  assert.equal(co.bookingTime, '10:00')

  const taken = normalizeBookResult({ status: 'error', code: 'slot_taken' })
  assert.equal(taken.ok, false)
  assert.equal(taken.code, 'slot_taken')
  assert.equal(checkoutFromHold(taken), null)
  assert.equal(normalizeBookResult({ status: 'held', booking_ref: 'not-a-ref' }).ok, false)
  const invalid = normalizeBookResult({ status: 'error', code: 'invalid_intake', detail: 'concern too short' })
  assert.equal(invalid.detail, 'concern too short')
  assert.equal(normalizeBookResult({ status: 'held', code: 'already_mine', booking_ref: 'PMX-BK-7KQ2MZ', booking_status: 'confirmed' }).alreadyMine, true)
})

test('my bookings: statuses and Cancel only for held / confirmed future bookings', () => {
  const rows = normalizeMyBookings([
    { booking_ref: 'PMX-BK-AAAAAA', vet_directory_id: 'dr_x', starts_at: '2026-12-19T04:00:00Z', duration_mins: 15, status: 'confirmed' },
    { booking_ref: 'PMX-BK-BBBBBB', vet_directory_id: 'dr_x', starts_at: '2026-12-19T05:00:00Z', duration_mins: 15, status: 'held', held_until: '2026-12-18T04:20:00Z' },
    { booking_ref: 'PMX-BK-CCCCCC', vet_directory_id: 'dr_x', starts_at: '2026-12-18T03:00:00Z', duration_mins: 15, status: 'confirmed' },
    { booking_ref: 'PMX-BK-DDDDDD', vet_directory_id: 'dr_x', starts_at: '2026-12-19T06:00:00Z', duration_mins: 15, status: 'cancelled' },
    { booking_ref: 'bad', status: 'held' },
  ])
  assert.equal(rows.length, 4)
  assert.deepEqual(rows.map((b) => isBookingCancellable(b, NOW)), [true, true, false, false])
  assert.equal(isBookingCancellable(rows[1], Date.parse('2026-12-18T04:21:00Z')), false, 'an expired hold is not cancellable')
})

/* ------------------------------------------------------------------ vet manager */

test('repeat daily: weekday filter, 60-day cap, never before today', () => {
  assert.deepEqual(generateRepeatDates({ startDate: TODAY, days: 3, now: NOW }), ['2026-12-18', '2026-12-19', '2026-12-20'])
  // Fridays and Saturdays only over two weeks.
  const weekend = generateRepeatDates({ startDate: TODAY, days: 14, weekdays: [5, 6], now: NOW })
  assert.deepEqual(weekend, ['2026-12-18', '2026-12-19', '2026-12-25', '2026-12-26'])
  // 60-day cap on the count and the today+60 horizon.
  const capped = generateRepeatDates({ startDate: TODAY, days: 500, now: NOW })
  assert.equal(capped.length, 60)
  const late = generateRepeatDates({ startDate: '2027-02-10', days: 60, now: NOW })
  assert.equal(late[late.length - 1], '2027-02-16', 'stops at today+60')
  assert.equal(generateRepeatDates({ startDate: '2026-12-10', days: 10, now: NOW })[0], TODAY)
  // Specific-date picker: toggle, sorted, inside the window.
  let dates = toggleDateSelection([], '2026-12-20', NOW)
  dates = toggleDateSelection(dates, '2026-12-19', NOW)
  assert.deepEqual(dates, ['2026-12-19', '2026-12-20'])
  assert.deepEqual(toggleDateSelection(dates, '2026-12-19', NOW), ['2026-12-20'])
  assert.deepEqual(toggleDateSelection(dates, '2027-06-01', NOW), dates)
})

test('preview count follows the server rule (window / interval, skip past and overlap, cap 400)', () => {
  // 10:00–11:00 at 15 min = 4 per day.
  assert.equal(previewSlotCount({ dates: ['2026-12-19'], start: '10:00', end: '11:00', interval: 15, now: NOW }).count, 4)
  // 10:00–10:50 at 20 min = 2 (10:40 + 20 > 10:50).
  assert.equal(previewSlotCount({ dates: ['2026-12-19'], start: '10:00', end: '10:50', interval: 20, now: NOW }).count, 2)
  // Today at 10:00 Dhaka: 09:00–11:00 at 30 → 09:00, 09:30, 10:00 are past; 10:30 counts.
  const today = previewSlotCount({ dates: [TODAY], start: '09:00', end: '11:00', interval: 30, now: NOW })
  assert.deepEqual([today.count, today.skippedPast], [1, 3])
  // Overlap with an existing slot is skipped.
  const existing = [{ starts_at: '2026-12-19T04:15:00Z', duration_mins: 15 }]
  const overlap = previewSlotCount({ dates: ['2026-12-19'], start: '10:00', end: '11:00', interval: 15, now: NOW, existing })
  assert.deepEqual([overlap.count, overlap.skippedOverlap], [3, 1])
  // Errors like the server.
  assert.equal(previewSlotCount({ dates: ['2026-12-19'], start: '10:00', end: '11:00', interval: 25, now: NOW }).error, 'invalid_duration')
  assert.equal(previewSlotCount({ dates: ['2026-12-19'], start: '11:00', end: '10:00', interval: 15, now: NOW }).error, 'invalid_window')
  assert.equal(previewSlotCount({ dates: [], start: '10:00', end: '11:00', interval: 15, now: NOW }).error, 'invalid_dates')
  assert.equal(previewSlotCount({ dates: ['2027-03-01'], start: '10:00', end: '11:00', interval: 15, now: NOW }).error, 'date_out_of_range')
  // Cap 400.
  const many = generateRepeatDates({ startDate: '2026-12-19', days: 60, now: NOW })
  assert.equal(previewSlotCount({ dates: many, start: '00:00', end: '23:45', interval: 15, now: NOW }).count, 400)
})

test('booked slots cannot be switched off, edited or deleted; day switch skips them', () => {
  const free = { slot_id: 'f', starts_at: '2026-12-19T04:00:00Z', duration_mins: 15, is_available: true, booking_ref: null }
  const off = { ...free, slot_id: 'o', is_available: false }
  const booked = { ...free, slot_id: 'b', booking_ref: 'PMX-BK-ABCDEF', booking_status: 'held' }
  const past = { ...free, slot_id: 'p', starts_at: '2026-12-18T03:00:00Z' }
  assert.deepEqual([vetSlotState(free), vetSlotState(off), vetSlotState(booked)], ['free', 'off', 'booked'])
  assert.deepEqual(vetSlotLocks(booked, NOW), { canToggle: false, canEdit: false, canDelete: false, reasonKey: 'vaLockedBooked' })
  assert.equal(vetSlotLocks(past, NOW).reasonKey, 'vaLockedPast')
  assert.equal(vetSlotLocks(free, NOW).canEdit, true)
  assert.deepEqual(vetDayToggleState([free, booked], NOW), { disabled: false, checked: true, changeable: 1 })
  assert.deepEqual(vetDayToggleState([free, off, booked], NOW), { disabled: false, checked: false, changeable: 2 })
  assert.equal(vetDayToggleState([booked, past], NOW).disabled, true)
})

/* ------------------------------------------------------------------ Dev Guest simulation */

test('Dev Guest local store: seeded slots, hold, slot_taken, cancel, vet add / lock / delete', () => {
  let now = NOW
  const store = createLocalVetSlotsStore({
    storage: memoryStorage(),
    now: () => now,
    seedVetIds: ['dr_md_arafat_hossain'],
    notify: () => {},
  })
  const slots = store.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })
  assert.ok(slots.length > 0)
  assert.ok(slots.every((s) => s.state === 'free'))
  assert.ok(store.directoryInfo('dr_md_arafat_hossain').open_slots > 0)
  assert.equal(store.directoryInfo(DEV_GUEST_VET_ID).open_slots, 0, 'the Dev Guest card starts empty')

  const intake = buildIntakePayload(validIntake())
  const held = store.bookVetSlot(slots[0].slot_id, intake)
  assert.equal(held.status, 'held')
  assert.match(held.booking_ref, /^PMX-BK-[A-Z0-9]{6}$/)
  assert.equal(store.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })[0].state, 'booked')
  assert.equal(store.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })[0].is_mine, true)
  assert.equal(store.directoryInfo('dr_md_arafat_hossain').my_upcoming_booking, true)
  assert.equal(store.bookVetSlot(slots[0].slot_id, intake).code, 'already_mine')
  assert.equal(store.bookVetSlot(slots[1].slot_id, { ...intake, concern: 'short' }).code, 'invalid_intake')
  assert.equal(store.cancelMyBooking(held.booking_ref).status, 'cancelled')
  assert.equal(store.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })[0].state, 'free')

  // Vet side on the Dev Guest card.
  assert.equal(store.vetAddSlots({ dates: ['2026-12-19'], start: '10:00', end: '11:00', duration: 15 }), 4)
  assert.equal(store.vetAddSlots({ dates: ['2026-12-19'], start: '10:00', end: '11:00', duration: 15 }), 0, 'overlaps are skipped')
  assert.throws(() => store.vetAddSlots({ dates: ['2026-12-19'], start: '10:00', end: '11:00', duration: 25 }), /invalid_duration/)
  const mine = store.vetListMySlots({ from: TODAY, days: 14 })
  assert.equal(mine.length, 4)
  const booking = store.bookVetSlot(mine[0].slot_id, intake)
  assert.equal(booking.status, 'held')
  const brief = store.vetListMySlots({ from: TODAY, days: 14 })[0]
  assert.equal(brief.caller_name, 'Rahim Uddin')
  assert.equal(brief.booking_ref, booking.booking_ref)
  assert.throws(() => store.vetDeleteSlot(mine[0].slot_id), /slot_booked/)
  assert.throws(() => store.vetSetSlotAvailable(mine[0].slot_id, false), /slot_booked/)
  assert.equal(store.vetSetDayAvailable('2026-12-19', false), 3, 'booked slot untouched')
  assert.equal(store.listVetSlots(DEV_GUEST_VET_ID, { from: TODAY, days: 7 }).filter((s) => s.state === 'unavailable').length, 3)
  assert.equal(store.confirmBooking(booking.booking_ref), true)
  assert.equal(store.listMyBookings().find((b) => b.booking_ref === booking.booking_ref).status, 'confirmed')

  // A hold expires after 30 minutes.
  const other = store.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })[2]
  const hold2 = store.bookVetSlot(other.slot_id, intake)
  now += 31 * 60_000
  assert.equal(store.listMyBookings().find((b) => b.booking_ref === hold2.booking_ref).status, 'expired')
})

/* ------------------------------------------------------------------ RPC adapter */

test('Dev Guest makes zero Supabase calls (directory, slots, book, vet manager, realtime)', async () => {
  const client = mockClient()
  const local = createLocalVetSlotsStore({ storage: memoryStorage(), now: () => NOW, seedVetIds: ['dr_md_arafat_hossain'], notify: () => {} })
  const api = createConsultSlotsApi({ client, isDevGuest: true, local })
  const listed = await api.listVetSlots('dr_md_arafat_hossain', { from: TODAY, days: 7 })
  assert.equal(listed.ok, true)
  const booked = await api.bookVetSlot(listed.rows[0].slot_id, buildIntakePayload(validIntake()))
  assert.equal(booked.ok, true)
  await api.listMyBookings()
  await api.cancelMyBooking(booked.bookingRef)
  await api.vetAddSlots({ dates: ['2026-12-19'], start: '10:00', end: '11:00', duration: 15 })
  await api.vetListMySlots({ from: TODAY, days: 14 })
  const unsubscribe = api.subscribe(() => {})
  unsubscribe()
  const { rows } = await fetchVetDirectory(client, { isDevGuest: true })
  assert.ok(rows.length > 0)
  assert.deepEqual(client.calls, [])
})

test('signed-in: RPC names, parameters, result normalization and error codes', async () => {
  const client = mockClient({
    list_vet_slots: { data: [{ slot_id: 's1', starts_at: '2026-12-19T04:00:00Z', duration_mins: 15, state: 'free', is_mine: false, booking_ref: null }], error: null },
    book_vet_slot: { data: { status: 'held', code: 'held', booking_ref: 'PMX-BK-ZX12CV', held_until: '2026-12-18T04:30:00Z', starts_at: '2026-12-19T04:00:00Z', booking_status: 'held' }, error: null },
    cancel_my_booking: { data: { status: 'error', code: 'slot_started' }, error: null },
    vet_add_slots: { data: 12, error: null },
    vet_delete_slot: { data: null, error: { message: 'slot_booked', code: 'P0001' } },
    vet_update_slot: { data: null, error: { message: 'Could not find the function public.vet_update_slot', code: 'PGRST202' } },
    vet_set_day_available: { data: 5, error: null },
  })
  const api = createConsultSlotsApi({ client, isDevGuest: false })
  const listed = await api.listVetSlots('dr_x', { from: TODAY, days: 7 })
  assert.equal(listed.rows.length, 1)
  const hold = await api.bookVetSlot('s1', buildIntakePayload(validIntake()))
  assert.equal(hold.bookingRef, 'PMX-BK-ZX12CV')
  assert.equal(checkoutFromHold(hold, { vetId: 'dr_x' }).bookingId, 'PMX-BK-ZX12CV')
  assert.deepEqual(await api.cancelMyBooking('PMX-BK-ZX12CV'), { ok: false, code: 'slot_started' })
  assert.deepEqual(await api.vetAddSlots({ dates: ['2026-12-19'], start: '10:00', end: '13:00', duration: 15 }), { ok: true, code: '', created: 12 })
  assert.equal((await api.vetDeleteSlot('s1')).code, 'slot_booked')
  assert.equal((await api.vetUpdateSlot({ slotId: 's1', startsAt: '2026-12-19T05:00:00Z', duration: 20 })).code, 'server_not_ready')
  assert.equal((await api.vetSetDayAvailable('2026-12-19', false)).changed, 5)

  const byName = Object.fromEntries(client.calls.map((c) => [c.name, c.params]))
  assert.deepEqual(byName.list_vet_slots, { p_vet: 'dr_x', p_from: TODAY, p_days: 7 })
  assert.equal(byName.book_vet_slot.p_slot, 's1')
  assert.equal(byName.book_vet_slot.p_intake.caller_name, 'Rahim Uddin')
  assert.deepEqual(byName.cancel_my_booking, { p_ref: 'PMX-BK-ZX12CV' })
  assert.deepEqual(byName.vet_add_slots, { p_dates: ['2026-12-19'], p_start: '10:00', p_end: '13:00', p_duration: 15 })
  assert.deepEqual(byName.vet_delete_slot, { p_slot: 's1' })
  assert.deepEqual(byName.vet_update_slot, { p_slot: 's1', p_starts_at: '2026-12-19T05:00:00Z', p_duration: 20 })
  assert.deepEqual(byName.vet_set_day_available, { p_date: '2026-12-19', p_available: false })

  // A network failure is a code, never a throw.
  const broken = createConsultSlotsApi({ client: { rpc: async () => { throw new Error('offline') } } })
  assert.equal((await broken.bookVetSlot('s1', {})).code, 'network')
})

test('realtime: postgres_changes on public.vet_slot_activity, removed on leave', () => {
  const client = mockClient()
  const api = createConsultSlotsApi({ client, isDevGuest: false })
  let fired = 0
  const unsubscribe = api.subscribe(() => { fired += 1 })
  assert.equal(client.channels.length, 1)
  const ch = client.channels[0]
  assert.equal(ch.subscribed, true)
  assert.equal(ch.handlers[0].type, 'postgres_changes')
  assert.deepEqual(ch.handlers[0].filter, { event: '*', schema: 'public', table: 'vet_slot_activity' })
  ch.handlers[0].cb({ eventType: 'INSERT' })
  assert.equal(fired, 1)
  unsubscribe()
  assert.equal(ch.removed, true)
  // No realtime support (or it fails): subscribe still returns a no-op, polling keeps working.
  const noRealtime = createConsultSlotsApi({ client: { rpc: async () => ({ data: [], error: null }) } })
  assert.equal(typeof noRealtime.subscribe(() => {}), 'function')
  const throwing = createConsultSlotsApi({ client: { rpc: async () => ({}), channel: () => { throw new Error('ws blocked') } } })
  assert.doesNotThrow(() => throwing.subscribe(() => {})())
})

/* ------------------------------------------------------------------ sound clips */

test('sound clips: audio type filter, 8 MB cap, 3 clips, photos + clips ≤ 10', () => {
  const file = (name, type, size = 1000) => ({ name, type, size })
  for (const [name, type] of [['a.webm', 'audio/webm;codecs=opus'], ['b.ogg', 'audio/ogg'], ['c.mp3', 'audio/mpeg'], ['d.m4a', 'audio/x-m4a'], ['e.m4a', 'audio/mp4'], ['f.wav', 'audio/wav'], ['g.m4a', ''], ['h.mp3', 'application/octet-stream']]) {
    assert.equal(isBookingAudioFile(file(name, type)), true, name)
  }
  for (const [name, type] of [['x.jpg', 'image/jpeg'], ['x.pdf', 'application/pdf'], ['x.mp4', 'video/mp4'], ['x.txt', ''], ['x.exe', 'application/octet-stream'], ['x.midi', 'audio/midi']]) {
    assert.equal(isBookingAudioFile(file(name, type)), false, name)
  }
  assert.equal(checkBookingAudioFile([], file('x.jpg', 'image/jpeg')), 'unsupported')
  assert.equal(checkBookingAudioFile([], file('a.webm', 'audio/webm', 0)), 'empty')
  assert.equal(checkBookingAudioFile([], file('a.webm', 'audio/webm', BOOKING_AUDIO_LIMITS.maxClipBytes + 1)), 'fileTooLarge')
  assert.equal(checkBookingAudioFile([], file('a.webm', 'audio/webm', BOOKING_AUDIO_LIMITS.maxClipBytes)), '')
  const clip = (n) => ({ id: `c${n}`, fileName: `clip-${n}.webm`, sizeBytes: 1000 + n })
  assert.equal(checkBookingAudioFile([clip(1)], file('clip-1.webm', 'audio/webm', 1001)), 'duplicate')
  assert.equal(checkBookingAudioFile([clip(1), clip(2), clip(3)], file('new.ogg', 'audio/ogg')), 'maxClips')
  // Combined limit: 9 photos + 1 clip = 10 → no more clips; 8 + 1 → one more.
  assert.equal(checkBookingAudioFile([clip(1)], file('new.ogg', 'audio/ogg'), { photoCount: 9 }), 'maxAttachments')
  assert.equal(checkBookingAudioFile([clip(1)], file('new.ogg', 'audio/ogg'), { photoCount: 8 }), '')
  assert.equal(bookingAttachmentCount([{}, {}, {}], [clip(1), clip(2)]), 5)
  // The combined count is what the server checks (attachment_count ≤ 10).
  assert.equal(buildIntakePayload(validIntake(), { attachmentCount: bookingAttachmentCount([{}, {}, {}], [clip(1), clip(2)]) }).attachment_count, 5)
  assert.equal(validateIntake(validIntake(), { attachmentCount: bookingAttachmentCount(new Array(8).fill({}), [clip(1), clip(2), clip(3)]) }).errors.attachments, 'bkErrAttachments')
  for (const reason of ['unsupported', 'empty', 'fileTooLarge', 'duplicate', 'maxClips', 'maxAttachments']) {
    const key = bookingAudioErrorKey(reason)
    assert.ok(en[key] && bn[key], key)
  }
  assert.match(recordingFileName('audio/webm;codecs=opus', 1), /^consult-sound-1\.webm$/)
  assert.match(recordingFileName('audio/mp4', 1), /\.m4a$/)
  // Every new audio string has both languages; the role manual mentions sound clips.
  for (const key of ['bkAudioLabel', 'bkAudioHint', 'bkAudioRecord', 'bkAudioPickFile', 'bkAudioClipLabel', 'bkAudioRemove']) assert.ok(en[key] && bn[key], key)
  for (const key of ['rm_telemed_farmer', 'rm_telemed_student', 'rm_telemed_intern']) {
    assert.match(en[key], /sound clip/)
    assert.match(bn[key], /শব্দের ক্লিপ/)
  }
})

test('booking form source: record-audio / pick-audio controls and attachment kinds', () => {
  const form = readFileSync(new URL('../src/veterinary/ConsultBookingForm.jsx', import.meta.url), 'utf8')
  const page = readFileSync(new URL('../src/veterinary/Telemedicine.jsx', import.meta.url), 'utf8')
  assert.match(form, /actionName="record-audio"/)
  assert.match(form, /data-action="pick-audio"/)
  assert.match(form, /data-attachment-kind="audio"/)
  assert.match(page, /data-attachment-kind=\{file\.mimeType === 'application\/pdf' \? 'pdf' : 'image'\}/)
  assert.match(page, /bookingAttachmentCount\(uploadedAttachments, audioClips\)/)
})

/* ------------------------------------------------------------------ Dev Guest test card */

test('Dev Guest Vet card: marked "(test)", only while the local-test bypass is active', () => {
  const row = buildDevGuestVetRow({ available: true })
  assert.equal(row.id, DEV_GUEST_VET_ID)
  assert.match(row.full_name, /\(test\)/)
  assert.match(row.full_name_bn, /টেস্ট/)
  assert.equal(row.bvc_reg_no, 'TEST-ONLY')
  assert.equal(row.is_test, true)
  const doctor = vetRowToDoctor(row)
  assert.equal(doctor.isTest, true)
  assert.match(doctor.name, /\(test\)/i)
  assert.ok(en.vetTestOnlyChip && bn.vetTestOnlyChip)
  // Real rows are never test rows, even if a server row tried to say so with a non-boolean.
  assert.equal(vetRowToDoctor({ id: 'dr_x', full_name: 'Dr. X', is_test: 'yes' }).isTest, false)

  // Shown only for a Dev Guest while the bypass is active; bypass off (release / production) → never.
  assert.equal(shouldShowDevGuestVet({ isDevGuest: true, bypassActive: true }), true)
  assert.equal(shouldShowDevGuestVet({ isDevGuest: true, bypassActive: false }), false)
  assert.equal(shouldShowDevGuestVet({ isDevGuest: false, bypassActive: true }), false)
  assert.equal(shouldShowDevGuestVet({ isDevGuest: 'yes', bypassActive: 1 }), false)
  assert.equal(shouldShowDevGuestVet(), false)
  assert.ok(!mergeVetDirectory([]).some((r) => r.id === DEV_GUEST_VET_ID), 'the bundled directory has no test card')

  // The screen gates the card on the real bypass switch, which is false outside the Vite dev server.
  const page = readFileSync(new URL('../src/veterinary/Telemedicine.jsx', import.meta.url), 'utf8')
  assert.match(page, /shouldShowDevGuestVet\(\{ isDevGuest, bypassActive: isLocalTestBypassActive\(\) \}\)/)
  const uses = page.match(/devGuestDirectoryRow\(\)/g) || []
  const gated = page.match(/showDevGuestVet \? \[(\.\.\.rows, )?devGuestDirectoryRow\(\)\]/g) || []
  assert.equal(uses.length - 1, gated.length, 'every use of the test row (besides its definition) is behind showDevGuestVet')
  assert.match(page, /row\.id !== DEV_GUEST_VET_ID && row\.is_test !== true/)
  const devAccess = readFileSync(new URL('../src/lib/devAccess.js', import.meta.url), 'utf8')
  assert.match(devAccess, /export function isLocalTestBypassActive\(\) \{\n {2}return LOCAL_TEST_BYPASS && isLocalDevGuestAllowed\(\)/)
  assert.match(devAccess, /export function isLocalDevGuestAllowed\(\) \{\n {2}if \(!import\.meta\.env\.DEV\) return false/)
})
