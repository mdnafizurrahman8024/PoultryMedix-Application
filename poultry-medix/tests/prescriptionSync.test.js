import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ageInDays,
  buildPatientFlockData,
  fetchMyPrescriptions,
  mergeServerQueue,
  normalizeServerMedication,
  printablePrescription,
  queueItemFromPrescription,
  rowsFromPrescriptions,
  shownAge,
  splitDuration,
  storedAge,
} from '../src/lib/prescriptionSync.js'
import { approveAndCoSignInternRx, clearMemorySupervisedRxForTests, getPendingSupervisorRxList, saveInternPendingPrescription, syncSupervisedRxFromServer } from '../src/lib/supervisedRxStore.js'
import { buildActivityTimeline, filterActivity } from '../src/lib/activityHistory.js'

const VET = '11111111-1111-4111-8111-111111111111'
const INTERN = '22222222-2222-4222-8222-222222222222'
const FARMER = '33333333-3333-4333-8333-333333333333'

const row = (over = {}) => ({
  id: 'x', rx_code: 'RX-PHONE-1', created_by_id: INTERN, creator_role: 'intern_vet', supervisor_id: VET, status: 'pending_approval',
  booking_id: 'PMX-BK-ABC123', diagnosis: 'Coccidiosis', approved_at: null, created_at: '2026-12-24T05:00:00Z',
  patient_flock_data: { farmerName: 'Rahim', birdType: 'Layer', flockSize: '1200', preparedByName: 'Intern A' },
  medications: [{ name: 'Toltrazuril', dose: '7 mg/kg', duration: '2 days' }],
  ...over,
})

/** Minimal supabase stand-in: select returns `rows`; insert / update return `write`. */
function client({ rows = [], write = { data: [{ rx_code: 'x' }], error: null }, log = [] } = {}) {
  return {
    log,
    rpc: async () => ({ data: null, error: { code: 'x' } }),
    from: (table) => ({
      select: () => ({ or: (f) => { log.push(['or', f]); return { order: () => ({ limit: async () => ({ data: rows, error: null }) }) } } }),
      insert: async (value) => { log.push(['insert', table, value]); return write },
      update: (value) => { log.push(['update', table, value]); return { eq: () => ({ select: async () => write }) } },
    }),
  }
}

test('a phone draft keeps its dose and duration on the web', () => {
  const med = normalizeServerMedication({ name: 'Toltrazuril', dose: '7 mg/kg', duration: '2 days' })
  assert.equal(med.dosage, '7 mg/kg')
  assert.deepEqual([med.duration, med.durationType], ['2', 'Days'])
  assert.deepEqual(splitDuration('3 - 5 দিন'), { duration: '3-5', durationType: 'Days' })
  assert.deepEqual(splitDuration('2', 'Weeks'), { duration: '2', durationType: 'Weeks' })
  assert.deepEqual(splitDuration('until recovery'), { duration: 'until recovery', durationType: '' })
  assert.equal(med.withdrawal, '', 'a missing withdrawal period is never filled in')
})

test('older phone drafts with one flock line still show it', () => {
  const item = queueItemFromPrescription(row({ patient_flock_data: { flock: '500 broilers, Shed 2' } }))
  assert.equal(item.prescription.historyNotes, '500 broilers, Shed 2')
  assert.equal(queueItemFromPrescription({}), null)
})

test('server decides the status; device-only drafts stay; drafts given to another vet go', () => {
  const local = [
    { rxCode: 'A', status: 'approved', createdAt: '2026-12-01' },
    { rxCode: 'LOCAL', status: 'pending_approval', createdAt: '2026-12-02' },
    { rxCode: 'GONE', status: 'pending_approval', serverSynced: true, createdAt: '2026-12-03' },
  ]
  const next = mergeServerQueue(local, [row({ rx_code: 'A' }), row()])
  assert.deepEqual(next.map((i) => [i.rxCode, i.status]).sort(), [['A', 'pending_approval'], ['LOCAL', 'pending_approval'], ['RX-PHONE-1', 'pending_approval']])
})

test('only own prescriptions are asked for, and only with a real account', async () => {
  const c = client({ rows: [row()] })
  assert.equal((await fetchMyPrescriptions(c, VET)).length, 1)
  assert.equal(c.log[0][1], `created_by_id.eq.${VET},supervisor_id.eq.${VET},patient_flock_data->>farmer_user_id.eq.${VET}`)
  assert.deepEqual(await fetchMyPrescriptions(c, 'dev-guest'), [])
})

test('the vet sees a phone draft in the web queue and cannot half-approve it', async () => {
  clearMemorySupervisedRxForTests()
  assert.equal(await syncSupervisedRxFromServer(client({ rows: [row()] }), VET), true)
  const pending = getPendingSupervisorRxList({ supervisorId: VET })
  assert.equal(pending.length, 1)
  assert.equal(pending[0].medications[0].dosage, '7 mg/kg')
  const call = (supabaseClient) => approveAndCoSignInternRx({
    supabaseClient,
    role: 'REGISTERED_VET',
    doctorSession: { isAuthenticatedDoctor: true, role: 'REGISTERED_VET', doctorId: 'd', regNo: 'BVC-12345' },
    rxId: 'RX-PHONE-1',
    editedPrescription: { ...pending[0].prescription, bvcRegNo: 'BVC-12345' },
    supervisorProfile: { id: VET, full_name: 'Vet B', bvc_reg_no: 'BVC-12345' },
  })
  await assert.rejects(call(client({ write: { data: [], error: null } })), /rx_server_not_approved/)
  assert.equal(getPendingSupervisorRxList({ supervisorId: VET }).length, 1, 'still pending after the server refused')
  const ok = client()
  await call(ok)
  const sent = ok.log.find((l) => l[0] === 'update')[2]
  assert.equal(sent.status, 'approved')
  assert.match(sent.patient_flock_data.vetName, /Vet B/)
  assert.equal(sent.patient_flock_data.farmerName, 'Rahim')
  assert.equal(getPendingSupervisorRxList({ supervisorId: VET }).length, 0)
})

test('an intern is told when the draft did not reach the server', async () => {
  const save = (supabaseClient, id) => saveInternPendingPrescription({
    supabaseClient, role: 'INTERN_VET', internId: INTERN, internName: 'Intern A',
    supervisorDoctor: { id, name: 'Vet B' }, prescription: { diagnosis: 'ND', farmerName: 'Rahim' }, medications: [{ name: 'Vitamin' }],
  })
  assert.equal((await save(client(), VET)).sync, 'server')
  assert.equal((await save(client({ write: { error: { message: 'rls' } } }), VET)).sync, 'device')
  assert.equal((await save(client(), 'dr_directory_id')).sync, 'device')
})

test('History: a received prescription opens as a document, a draft does not', () => {
  const [final, draft] = rowsFromPrescriptions([
    row({ status: 'approved', approved_at: '2026-12-24T06:00:00Z', patient_flock_data: { farmer_user_id: FARMER, vetName: 'Dr. B', vetRegNo: 'bvc-1' } }),
    row({ rx_code: 'RX-2' }),
  ])
  assert.equal(final.status, 'approved')
  assert.equal(final.data.record.bvcRegNo, 'BVC-1')
  assert.equal(draft.status, 'pending')
  assert.equal(draft.data.record, null)
  const rows = buildActivityTimeline({ server: [final, draft] })
  assert.equal(filterActivity(rows, 'dxrx').length, 2)
  const doc = printablePrescription(final.data.record, 'Not stated')
  assert.equal(doc.district, 'Not stated')
  assert.equal(doc.medications[0].meatWithdrawalDays, 'Not stated')
  assert.equal(doc.medications[0].eggWithdrawalDays, 'Not stated')
  assert.equal(doc.medications[0].duration, '2 Days')
})

test('flock data has the same keys in both apps', () => {
  assert.deepEqual(Object.keys(buildPatientFlockData({})), ['farmerName', 'farmName', 'district', 'upazila', 'birdType', 'flockSize', 'averageWeight', 'age', 'complaints', 'historyNotes', 'clinicalSigns', 'signCodes', 'advice', 'tests', 'followUpDate', 'preparedByName', 'vetName', 'vetDegrees', 'vetRegNo', 'clinicDetails'])
})

test('an age in days reads in either language and is stored one way', () => {
  for (const age of ['24 days', 'Day 24', '২৪ দিন', ' 24 Days ']) {
    assert.equal(ageInDays(age), 24, age)
    assert.equal(storedAge(age), '24 days', age)
    assert.equal(shownAge(age, 'bn', 'দিন'), '২৪ দিন', age)
    assert.equal(shownAge(age, 'en', 'Days'), '24 days', age)
  }
  // Weeks, a bare number and free text are never read as days.
  for (const age of ['5 weeks', '24', 'about 24 days', '']) {
    assert.equal(ageInDays(age), null, age)
    assert.equal(shownAge(age, 'bn', 'দিন'), age)
  }
  assert.equal(buildPatientFlockData({ age: '২৪ দিন' }).age, '24 days')
})
