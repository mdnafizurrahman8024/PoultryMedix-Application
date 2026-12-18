// Real veterinarian directory: name format, server/bundled merge, badge, cases counted once per booking,
// and the prescription row that carries booking_id. Mocks only, no network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import {
  REAL_VETS,
  applyCompletedCase,
  buildVetPrescriptionInsert,
  fetchVetDirectory,
  formatDoctorName,
  getVetBadgeStatus,
  hasUpcomingBookingWithDoctor,
  isServerNotReadyError,
  mergeVetDirectory,
  vetAvatarKind,
  vetImageCandidates,
  vetInitials,
  vetRowToDoctor,
  writeWithBookingIdFallback,
} from '../src/lib/vetDirectory.js'
import {
  clearMemorySlotStateForTests,
  getDoctorsDirectory,
  incrementDoctorServiceCounter,
  upsertDoctorsDirectory,
} from '../src/lib/doctorsStore.js'

const VET_UUID = '6f1c2f7e-8a8b-4c1e-9f55-0d2b6c1a9e10'
const FARMER_UUID = '0b8e7a52-1c3d-4e5f-8a9b-1c2d3e4f5a6b'

test('formatDoctorName: Dr. prefix, Title Case, Md. with a dot, no duplicates', () => {
  assert.equal(formatDoctorName('MD. NIAMOT ALI'), 'Dr. Md. Niamot Ali')
  assert.equal(formatDoctorName('dr raj kumar kundu'), 'Dr. Raj Kumar Kundu')
  assert.equal(formatDoctorName('Dr. Md. Arafat Hossain'), 'Dr. Md. Arafat Hossain')
  assert.equal(formatDoctorName('Prof. Dr. Kamrul Hasan'), 'Prof. Dr. Kamrul Hasan')
  assert.equal(formatDoctorName('ডাঃ মো. নিয়ামত আলী'), 'ডা. মো. নিয়ামত আলী')
  assert.equal(formatDoctorName(''), '')
  assert.equal(vetInitials('Dr. Md. Niamot Ali'), 'NA')
})

test('bundled directory: exactly the four real doctors, cases start at 0', () => {
  assert.deepEqual(REAL_VETS.map((v) => v.bvc_reg_no), ['10809', '10033', '10036', '10035'])
  for (const vet of REAL_VETS) {
    assert.equal(vet.completed_cases_count, 0)
    assert.equal(vet.field_experience, '')
    assert.equal(formatDoctorName(vet.full_name), vet.full_name)
  }
  // 202612260001: Dr. Mst. Farjana Aktar added; Dr. Raj Kumar Kundu's qualification corrected.
  const farjana = REAL_VETS.find((v) => v.id === 'dr_mst_farjana_aktar')
  assert.equal(farjana.full_name, 'Dr. Mst. Farjana Aktar')
  assert.equal(farjana.full_name_bn, 'ডা. মোছা. ফারজানা আক্তার')
  assert.equal(farjana.qualification, 'DVM (RU), MS in Pharmacology (Fellow)')
  assert.equal(farjana.qualification_bn, 'ডিভিএম (রাবি), এমএস (ফার্মাকোলজি) (ফেলো)')
  assert.equal(farjana.image_key, 'dr_mst_farjana_aktar')
  assert.equal(farjana.gender, 'female')
  const raj = REAL_VETS.find((v) => v.id === 'dr_raj_kumar_kundu')
  assert.equal(raj.qualification, 'MS in Gynaecology (Fellow), DVM (RU)')
  assert.equal(raj.qualification_bn, 'এমএস (গাইনোকোলজি) (ফেলো), ডিভিএম (রাবি)')
  assert.deepEqual(REAL_VETS.map((v) => v.gender), ['male', 'male', 'male', 'female'])
})

test('merge: server rows win by id, bundled doctors the server did not return are kept', () => {
  const server = [{ ...REAL_VETS[1], completed_cases_count: 7, is_available: false, is_me: true }]
  const merged = mergeVetDirectory(server)
  assert.equal(merged.length, 4)
  assert.equal(merged[0].id, 'dr_md_niamot_ali')
  assert.equal(merged[0].completed_cases_count, 7)
  assert.equal(merged[0].is_available, false)
  assert.equal(merged[0].is_me, true)
  assert.deepEqual(mergeVetDirectory(null).map((r) => r.id), REAL_VETS.map((r) => r.id))
  // Duplicates and rows without a name are dropped.
  assert.equal(mergeVetDirectory([server[0], server[0], { id: 'x_1', full_name: '' }]).length, 4)
  // A server row without the gender column (before 202612260001) keeps the bundled gender.
  const noGender = { ...REAL_VETS[3], gender: undefined }
  assert.equal(mergeVetDirectory([noGender]).find((r) => r.id === 'dr_mst_farjana_aktar').gender, 'female')
  assert.equal(vetRowToDoctor(REAL_VETS[3]).gender, 'female')
  const doctor = vetRowToDoctor(merged[0])
  assert.equal(doctor.regNo, '10033')
  assert.equal(doctor.completedCasesCount, 7)
  assert.equal(doctor.isAvailable, false)
})

test('photo: only files known to exist are requested; female without a photo gets the default avatar', () => {
  assert.deepEqual(vetImageCandidates('dr_raj_kumar_kundu', '/'), ['/images/doctors/dr_raj_kumar_kundu.jpg'])
  // No photo file for Dr. Mst. Farjana Aktar: no request at all (no 404s).
  assert.deepEqual(vetImageCandidates('dr_mst_farjana_aktar', '/'), [])
  assert.deepEqual(vetImageCandidates('../etc', '/'), [])
  assert.equal(vetAvatarKind({ imageKey: 'dr_mst_farjana_aktar', gender: 'female' }), 'female-default')
  assert.equal(vetAvatarKind({ imageKey: 'dr_raj_kumar_kundu', gender: 'male' }), 'photo')
  assert.equal(vetAvatarKind({ imageKey: 'someone_new', gender: 'male' }), 'male-default')
  assert.equal(vetAvatarKind({ imageKey: 'someone_new', gender: '' }), 'initials')
  // Every known photo file is in public/images/doctors.
  for (const vet of REAL_VETS) {
    for (const url of vetImageCandidates(vet.image_key, '/')) {
      assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), url)
    }
  }
  // A doctor without a photo gets the original default doctor avatar for their gender (both SVGs
  // ship in public/images/doctors), never initials.
  const card = readFileSync(new URL('../src/veterinary/VetDirectoryCard.jsx', import.meta.url), 'utf8')
  assert.match(card, /default-doctor-\$\{kind\}\.svg/)
  assert.match(card, /data-vet-avatar=\{`\$\{kind\}-default`\}/)
  for (const g of ['female', 'male']) {
    const svg = readFileSync(new URL(`../public/images/doctors/default-doctor-${g}.svg`, import.meta.url), 'utf8')
    assert.match(svg, /^<svg [^>]*viewBox=/)
    assert.doesNotMatch(svg, /<script|href="http/i)
  }
})

test('badge: Not Available (off or no open slot) > Slot Booked > Free Slot', () => {
  assert.equal(getVetBadgeStatus({ isAvailable: true, openSlots: 3 }), 'free')
  assert.equal(getVetBadgeStatus({ isAvailable: true, openSlots: 0 }), 'unavailable')
  assert.equal(getVetBadgeStatus({ isAvailable: false, openSlots: 3 }), 'unavailable')
  assert.equal(getVetBadgeStatus({ isAvailable: false, openSlots: 0, hasUpcomingBooking: true }), 'unavailable')
  assert.equal(getVetBadgeStatus({ isAvailable: true, openSlots: 0, hasUpcomingBooking: true }), 'unavailable')
  assert.equal(getVetBadgeStatus({ isAvailable: true, openSlots: 2, hasUpcomingBooking: true }), 'booked')
  const bookings = [
    { doctorId: 'dr_md_arafat_hossain', bookingDate: '2026-12-20', paymentStatus: 'verified' },
    { doctorId: 'dr_raj_kumar_kundu', bookingDate: '2026-12-01', paymentStatus: 'verified' },
    { doctorId: 'dr_md_niamot_ali', bookingDate: '2026-12-20', paymentStatus: 'cancelled' },
  ]
  assert.equal(hasUpcomingBookingWithDoctor(bookings, 'dr_md_arafat_hossain', '2026-12-17'), true)
  assert.equal(hasUpcomingBookingWithDoctor(bookings, 'dr_raj_kumar_kundu', '2026-12-17'), false)
  assert.equal(hasUpcomingBookingWithDoctor(bookings, 'dr_md_niamot_ali', '2026-12-17'), false)
})

test('cases completed: one booking counts once; no booking id never counts', () => {
  let state = applyCompletedCase([], 'PMX-BK-1001')
  assert.equal(state.added, true)
  state = applyCompletedCase(state.countedIds, 'PMX-BK-1001')
  assert.equal(state.added, false)
  assert.equal(applyCompletedCase(state.countedIds, '').added, false)

  clearMemorySlotStateForTests()
  upsertDoctorsDirectory([{ id: 'dev-guest-vet', name: 'Dev Guest Vet (test)', regNo: 'BVC-TEST', consultationsServed: 0 }])
  const served = () => getDoctorsDirectory().find((d) => d.id === 'dev-guest-vet')?.consultationsServed
  incrementDoctorServiceCounter({ doctorId: 'dev-guest-vet', bookingId: 'PMX-BK-2001' })
  incrementDoctorServiceCounter({ doctorId: 'dev-guest-vet', bookingId: 'PMX-BK-2001' })
  incrementDoctorServiceCounter({ doctorId: 'dev-guest-vet' })
  assert.equal(served(), 1)
  incrementDoctorServiceCounter({ doctorId: 'dev-guest-vet', bookingId: 'PMX-BK-2002' })
  assert.equal(served(), 2)
  clearMemorySlotStateForTests()
})

test('final prescription row carries booking_id (null without a valid booking)', () => {
  const row = buildVetPrescriptionInsert({
    rxCode: 'RX-2026-0001',
    vetUserId: VET_UUID,
    bookingId: 'PMX-BK-3001',
    farmerUserId: FARMER_UUID,
    record: { farmerName: 'Farmer', diagnosis: 'ND' },
    medications: [{ name: 'X' }],
  })
  assert.equal(row.booking_id, 'PMX-BK-3001')
  assert.equal(row.creator_role, 'reg_vet')
  assert.equal(row.status, 'approved')
  assert.equal(row.created_by_id, VET_UUID)
  assert.equal(row.patient_flock_data.farmer_user_id, FARMER_UUID)
  assert.equal(buildVetPrescriptionInsert({ rxCode: 'RX-1', vetUserId: VET_UUID, bookingId: 'bad id!' })?.booking_id ?? null, null)
  // Dev Guest / local identity: nothing is sent to the server.
  assert.equal(buildVetPrescriptionInsert({ rxCode: 'RX-2026-0002', vetUserId: 'dev-guest-vet', bookingId: 'PMX-BK-3002' }), null)
})

test('server not ready: retried once without booking_id; directory falls back to the bundled list', async () => {
  assert.equal(isServerNotReadyError({ code: 'PGRST204' }), true)
  assert.equal(isServerNotReadyError({ code: '42883' }), true)
  assert.equal(isServerNotReadyError({ code: '23505' }), false)
  const calls = []
  const result = await writeWithBookingIdFallback(async (row) => {
    calls.push(row)
    return 'booking_id' in row ? { error: { code: '42703', message: 'column booking_id does not exist' } } : { error: null }
  }, { rx_code: 'RX-1', booking_id: 'PMX-BK-1' })
  assert.equal(result.error, null)
  assert.equal(calls.length, 2)
  assert.equal('booking_id' in calls[1], false)

  const notReady = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) }
  const fallback = await fetchVetDirectory(notReady)
  assert.deepEqual(mergeVetDirectory(fallback.rows).map((r) => r.bvc_reg_no), ['10809', '10033', '10036', '10035'])

  let rpcCalled = false
  const devGuest = await fetchVetDirectory({ rpc: async () => { rpcCalled = true; return { data: [], error: null } } }, { isDevGuest: true })
  assert.equal(rpcCalled, false)
  assert.ok(Array.isArray(devGuest.rows))
})
