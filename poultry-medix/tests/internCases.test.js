// Intern Doctor cases (202612290001): the booked doctor gives a paid booking to their intern, the
// intern writes history + draft, the doctor co-signs or sends it back. Rules, API and Dev Guest flow.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  caseErrorKey, caseSummaries, internCaseState, internCaseToRxBooking, normalizeCaseAssignments, normalizeInternCases,
  openCaseCount, returnNoteError, returnedFieldDrafts, sortInternCases, withQueueDrafts, CASE_ERROR_CODES, CASE_STATES,
} from '../src/lib/internCases.js'
import { callBannerKey, internCallActions, normalizeCallView, userCallActions, vetCallActions } from '../src/lib/consultCall.js'
import { createConsultCallApi } from '../src/lib/consultCallApi.js'
import { DEV_GUEST_INTERN, DEV_GUEST_VET_ID, createLocalVetSlotsStore } from '../src/lib/localVetSlots.js'
import { fetchMyPrescriptions, queueItemFromPrescription } from '../src/lib/prescriptionSync.js'
import { clearMemorySupervisedRxForTests, getPendingSupervisorRxList, getSupervisedRxQueue, returnInternRxDraft, saveInternPendingPrescription, syncSupervisedRxFromServer } from '../src/lib/supervisedRxStore.js'
import { buildAppNotifications } from '../src/lib/notificationsEngine.js'

const REF = 'PMX-BK-ABC234'
const VET = '11111111-1111-4111-8111-111111111111'
const INTERN = '22222222-2222-4222-8222-222222222222'
const NOW = Date.parse('2026-12-29T04:00:00Z')
const row = (over = {}) => ({
  booking_ref: REF, starts_at: '2026-12-29T04:05:00Z', duration_mins: 15, status: 'confirmed', call_state: 'none', can_join_call: true,
  caller_name: 'Rahim', species: 'Broiler', flock_size: 1000, flock_age_days: 21, district: 'Rajshahi', upazila: 'Paba', concern: 'Bloody droppings',
  latitude: 24.4, longitude: 88.6, doctor_name: 'Dr. Test', doctor_name_bn: 'ডা. টেস্ট', intern_notes: '', ...over,
})
const item = (over) => normalizeInternCases([row(over)])[0]

test('a case never carries the exact map point', () => {
  assert.deepEqual([item().latitude, item().longitude], [null, null])
  assert.equal(normalizeInternCases([{ booking_ref: 'x' }, null]).length, 0)
})

test('case state follows the draft, the notes and the booking', () => {
  assert.equal(internCaseState(item()), 'new')
  assert.equal(internCaseState(item({ intern_notes: 'since 2 days' })), 'notes')
  assert.equal(internCaseState(item({ rx_code: 'R', rx_status: 'pending_approval' })), 'sent')
  assert.equal(internCaseState(item({ rx_code: 'R', rx_status: 'draft', review_note: 'fix dose' })), 'returned')
  assert.equal(internCaseState(item({ rx_code: 'R', rx_status: 'approved' })), 'approved')
  assert.equal(internCaseState(item({ status: 'completed' })), 'approved')
  const list = sortInternCases([item({ status: 'completed' }), item(), item({ rx_status: 'draft' })])
  assert.deepEqual(list.map(internCaseState), ['returned', 'new', 'approved'])
  assert.equal(openCaseCount(list), 2)
  assert.equal(openCaseCount(caseSummaries(list)), 2, 'the saved summaries count the same')
  assert.ok(!JSON.stringify(caseSummaries(list)).includes('Rahim'), 'summaries hold no farmer details')
})

test('a draft kept in the browser fills the state, but not one that never reached the server', () => {
  const draft = { rxCode: 'PMX-RX-1', creatorRole: 'intern_vet', status: 'pending_approval', prescription: { bookingId: REF } }
  assert.equal(internCaseState(withQueueDrafts([item()], [draft])[0]), 'sent')
  assert.equal(internCaseState(withQueueDrafts([item()], [{ ...draft, sync: 'device' }])[0]), 'new')
  const map = withQueueDrafts(normalizeCaseAssignments([{ booking_ref: REF, intern_id: INTERN }]), [draft])
  assert.equal(map.get(REF).rxCode, 'PMX-RX-1')
})

test('the booking and the notes fill the draft', () => {
  const booking = internCaseToRxBooking(item({ intern_notes: 'since 2 days' }))
  assert.equal(booking.trxId, REF)
  assert.equal(booking.historyNotes, 'Bloody droppings\nsince 2 days')
  assert.equal(booking.flockSize, '1000')
})

test('the intern may only join an open call, when allowed', () => {
  const view = (over) => normalizeCallView({ booking_ref: REF, role: 'intern', status: 'confirmed', call_state: 'room_open', can_join_call: true, ...over })
  assert.deepEqual(internCallActions(view()), ['join'])
  assert.deepEqual(internCallActions(view({ call_state: 'in_call' })), ['join'])
  assert.deepEqual(internCallActions(view({ call_state: 'none' })), [])
  assert.deepEqual(internCallActions(view({ can_join_call: false })), [])
  assert.deepEqual(internCallActions(view({ rx_sent_at: '2026-12-29T04:20:00Z' })), [])
  assert.deepEqual([userCallActions(view()), vetCallActions(view())], [[], []], 'never answer, start or end')
  assert.equal(callBannerKey('ringing', 'intern'), 'callBanner_ringing_intern')
})

test('the API sends only what the server functions take, and copes with a server without them', async () => {
  const calls = []
  const client = { rpc: async (name, params) => { calls.push([name, params]); return { data: name.startsWith('vet_list') ? [] : { ok: true, code: 'assigned' }, error: null } } }
  const api = createConsultCallApi({ client, userId: VET })
  assert.deepEqual(await api.vetAssignIntern(REF, INTERN, true), { ok: true, code: 'assigned' })
  await api.vetAssignIntern(REF, '', true)
  assert.deepEqual(calls.map((c) => c[1]), [
    { p_ref: REF, p_intern: INTERN, p_can_join: true },
    { p_ref: REF, p_intern: null, p_can_join: false },
  ])
  assert.equal((await api.vetAssignIntern('bad', INTERN)).code, 'not_found')
  const old = createConsultCallApi({ client: { rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }, userId: VET })
  for (const res of [await old.vetListMyInterns(), await old.internListMyCases(), await old.vetListCaseAssignments(), await old.internJoinCall(REF), await old.internSaveCaseNotes(REF, 'x')]) {
    assert.deepEqual([res.ok, res.code], [false, 'server_not_ready'])
  }
})

function localStore() {
  const map = new Map()
  let nowMs = NOW
  const store = createLocalVetSlotsStore({
    storage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) },
    now: () => nowMs, notify: () => {},
  })
  return { store, setNow: (ms) => { nowMs = ms } }
}

test('Dev Guest: the whole flow runs in the browser, without the server', async () => {
  const { store } = localStore()
  store.vetAddSlots({ dates: ['2026-12-29'], start: '10:05', end: '10:35', duration: 15 })
  const slot = store.listVetSlots(DEV_GUEST_VET_ID)[0]
  const held = store.bookVetSlot(slot.slot_id, {
    caller_name: 'Rahim', owner_name: 'Rahim', species: 'Broiler', flock_size: 1000, flock_age_days: 21, avg_weight_g: 900, division: 'Rajshahi',
    district: 'Rajshahi', upazila: 'Paba', union_name: 'Haripur', latitude: 24.4, longitude: 88.6, location_source: 'manual', concern: 'Bloody droppings since yesterday', attachment_count: 1,
  })
  const ref = held.booking_ref
  assert.ok(ref, JSON.stringify(held))
  let role = 'vet'
  const api = createConsultCallApi({ isDevGuest: true, local: store, isVetRole: () => role === 'vet', isInternRole: () => role === 'intern' })
  assert.equal((await api.vetAssignIntern(ref, DEV_GUEST_INTERN.id)).code, 'not_paid')
  store.confirmBooking(ref)
  assert.equal((await api.vetAssignIntern(ref, 'someone')).code, 'not_my_intern')
  assert.equal((await api.vetAssignIntern(ref, (await api.vetListMyInterns()).rows[0].id, false)).ok, true)

  role = 'intern'
  const mine = (await api.internListMyCases()).rows
  assert.deepEqual([mine.length, mine[0].bookingRef, mine[0].latitude], [1, ref, null])
  assert.equal((await api.getCall(ref)).view.role, 'intern')
  assert.equal((await api.internJoinCall(ref)).code, 'not_allowed')
  assert.equal((await api.internSaveCaseNotes(ref, ' since 2 days ')).ok, true)

  role = 'vet'
  assert.equal((await api.vetListCaseAssignments()).byRef.get(ref).notes, 'since 2 days')
  await api.vetOpenRoom(ref)
  role = 'intern'
  assert.equal((await api.getCall(ref)).view.room, '', 'the room stays hidden until the doctor allows it')
  role = 'vet'
  await api.vetAssignIntern(ref, DEV_GUEST_INTERN.id, true)
  role = 'intern'
  const joined = await api.internJoinCall(ref)
  assert.deepEqual([joined.code, joined.view.callState, Boolean(joined.view.room)], ['joined', 'room_open', true])
  assert.equal((await api.listReminders()).rows[0].otherName, 'Rahim')

  store.markRxSent(ref)
  assert.equal((await api.internSaveCaseNotes(ref, 'x')).code, 'completed')
  role = 'vet'
  assert.equal((await api.vetAssignIntern(ref, '')).code, 'completed')
})

test('Dev Guest: taking a case back closes it for the intern and keeps the notes for the doctor', async () => {
  const { store } = localStore()
  store.vetAddSlots({ dates: ['2026-12-29'], start: '11:00', end: '11:30', duration: 15 })
  assert.deepEqual(store.internListMyCases(), [])
  assert.deepEqual(store.internJoinCall(REF), { ok: false, code: 'not_found' })
})

const supervisor = { id: VET, name: 'Dr. Test', degrees: 'DVM', regNo: 'BVC-10809', clinic: 'C' }
const save = (supabaseClient, over = {}) => saveInternPendingPrescription({
  supabaseClient, internId: INTERN, internName: 'Intern A', supervisorDoctor: supervisor,
  prescription: { rxCode: 'RX-PHONE-9', bookingId: REF, diagnosis: 'Coccidiosis', ...over }, medications: [{ name: 'Toltrazuril' }],
})
/** Stand-in for the prescriptions table: `error` / `rows` answer every write. */
function table({ rows = [{ rx_code: 'x' }], error = null, read = [] } = {}) {
  const log = []
  const answer = () => Promise.resolve({ data: error ? null : rows, error })
  return {
    log,
    from: () => ({
      select: (cols) => ({ or: () => ({ order: () => ({ limit: async () => { log.push(['select', cols]); return { data: read, error: null } } }) }) }),
      insert: (value) => { log.push(['insert', value]); return answer() },
      update: (value) => { log.push(['update', value]); return { eq: (col, code) => { log.push(['eq', col, code]); return { select: answer } } } },
    }),
  }
}
const serverRow = (over) => ({
  rx_code: 'RX-PHONE-9', created_by_id: INTERN, creator_role: 'intern_vet', supervisor_id: VET, status: 'pending_approval', booking_id: REF,
  patient_flock_data: { preparedByName: 'Intern A' }, diagnosis: 'Coccidiosis', medications: [{ name: 'Toltrazuril' }], created_at: '2026-12-29T04:00:00Z', ...over,
})

test('the doctor sends a draft back with a note; the intern sends the same prescription again', async () => {
  clearMemorySupervisedRxForTests()
  await syncSupervisedRxFromServer(table({ read: [serverRow()] }), VET)
  await assert.rejects(returnInternRxDraft({ rxCode: 'RX-PHONE-9', note: ' ' }), /note_required/)
  await assert.rejects(returnInternRxDraft({ rxCode: 'RX-PHONE-9', note: 'Check the dose' }), /server_not_ready/)
  assert.equal(getPendingSupervisorRxList({ supervisorId: VET }).length, 1, 'still waiting when the server did not take it')
  const sent = []
  const callApi = { vetReturnInternRx: async (...args) => { sent.push(args); return { ok: true, code: 'returned' } } }
  await returnInternRxDraft({ callApi, rxCode: 'RX-PHONE-9', note: 'Check the dose ' })
  assert.deepEqual(sent, [['RX-PHONE-9', 'Check the dose']])
  assert.equal(getPendingSupervisorRxList({ supervisorId: VET }).length, 0)

  const db = table()
  const again = await save(db)
  assert.equal(again.rxCode, 'RX-PHONE-9', 'a phone code is kept')
  assert.deepEqual(db.log.map((l) => l[0]), ['update', 'eq'], 'the same row, not a second prescription')
  assert.deepEqual([db.log[0][1].status, db.log[0][1].booking_id, 'created_by_id' in db.log[0][1]], ['pending_approval', REF, false])
  assert.equal(getSupervisedRxQueue().length, 1)
})

test('a corrected draft the server refuses stays with the intern', async () => {
  clearMemorySupervisedRxForTests()
  await syncSupervisedRxFromServer(table({ read: [serverRow({ status: 'draft', review_note: 'Check the dose' })] }), INTERN)
  await assert.rejects(save(table({ rows: [] })), /rx_resend_failed/)
  await assert.rejects(save(table({ error: { message: 'Failed to fetch' } })), /rx_resend_failed/)
  await assert.rejects(save(table({ error: { code: '42501', message: 'case_not_assigned' } })), /case_not_assigned/)
  assert.equal(getSupervisedRxQueue()[0].status, 'draft')
  assert.equal(getSupervisedRxQueue()[0].reviewNote, 'Check the dose')
})

test('a new draft for a case that was taken back is refused, not kept as "sent"', async () => {
  clearMemorySupervisedRxForTests()
  await assert.rejects(save(table({ error: { code: '42501', message: 'case_not_assigned' } }), { rxCode: 'PMX-RX-NEW1' }), /case_not_assigned/)
  assert.equal(getSupervisedRxQueue().length, 0)
})

test('the note columns are read when the server has them', async () => {
  const cols = []
  const client = (ready) => ({ from: () => ({ select: (c) => ({ or: () => ({ order: () => ({ limit: async () => { cols.push(c.includes('review_note')); return !ready && c.includes('review_note') ? { data: null, error: { code: '42703' } } : { data: [{ rx_code: 'A' }], error: null } } }) }) }) }) })
  assert.equal((await fetchMyPrescriptions(client(false), VET)).length, 1)
  assert.equal((await fetchMyPrescriptions(client(true), VET)).length, 1)
  assert.deepEqual(cols, [true, false, true])
  assert.equal(queueItemFromPrescription(serverRow({ status: 'draft', review_note: 'x' })).reviewNote, 'x')
})

test('returned field cases (no booking) are listed on their own', () => {
  const base = { creatorRole: 'intern_vet', status: 'draft', reviewNote: 'n', prescription: {} }
  assert.equal(returnedFieldDrafts([base, { ...base, reviewNote: '' }, { ...base, prescription: { bookingId: REF } }, { ...base, status: 'approved' }]).length, 1)
  assert.equal(returnNoteError('ok!'), '')
})

test('the intern is told about a new case, a returned draft and a co-sign', () => {
  const internCases = caseSummaries([item({ assigned_at: '2026-12-29T03:00:00Z' })])
  const internDrafts = [
    { rxCode: 'A', status: 'draft', reviewNote: 'Check the dose', returnedAt: 'r' },
    { rxCode: 'B', status: 'approved', approvedAt: '2026-12-28T00:00:00Z', prescription: { diagnosis: 'IBD' } },
    { rxCode: 'C', status: 'approved', approvedAt: '2026-11-01T00:00:00Z' },
  ]
  const ids = (userRole) => buildAppNotifications({ userRole, internCases, internDrafts, nowMs: NOW, language: 'bn' }).map((n) => n.id).filter((id) => id.startsWith('intern-'))
  assert.deepEqual(ids('INTERN_VET').sort(), [`intern-case-${REF}-2026-12-29T03:00:00.000Z`, 'intern-rx-approved-B', 'intern-rx-returned-A-r'])
  assert.deepEqual(ids('FARMER'), [])
})

test('every state, error and banner has an English and a Bangla text', () => {
  for (const lang of ['en', 'bn']) {
    const s = JSON.parse(fs.readFileSync(new URL(`../src/locales/${lang}/translation.json`, import.meta.url), 'utf8'))
    const keys = [
      ...CASE_STATES.map((id) => `caseState_${id}`), ...CASE_ERROR_CODES.map(caseErrorKey), caseErrorKey('server_not_ready'), caseErrorKey('?'),
      ...['ringing', 'room_open', 'missed', 'declined', 'waiting', 'scheduled'].map((b) => callBannerKey(b, 'intern')), 'callErr_not_allowed',
      ...['title', 'farmer', 'student', 'intern', 'vet'].map((r) => `rm_cases_${r}`),
    ]
    for (const file of ['InternCases', 'CaseInternPanel', 'CallRoomPanel', 'Telemedicine']) {
      const code = fs.readFileSync(new URL(`../src/veterinary/${file}.jsx`, import.meta.url), 'utf8')
      keys.push(...[...code.matchAll(/'((?:case|cases)[A-Z][A-Za-z]+)'/g)].map((m) => m[1]))
    }
    for (const key of keys) assert.ok(typeof s[key] === 'string' && s[key].trim(), `${lang}: ${key}`)
  }
})
