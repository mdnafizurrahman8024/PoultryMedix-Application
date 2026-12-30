// Activity & History hub (footer "History"): the device activity store, aggregation, de-duplication,
// chip filters and the server queries (docs/ROLE_NAVIGATION_SPEC.md "Activity & History hub").
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  ACTIVITY_LIMIT,
  ACTIVITY_STORAGE_KEY,
  activityFromBookContribution,
  activityFromClinicalLog,
  importExistingActivityOnce,
  readActivity,
  recordActivity,
  removeActivity,
  setActivityStorageForTests,
} from '../src/lib/activityStore.js'
import {
  HISTORY_CHIPS,
  HISTORY_CHIP_LABEL_KEYS,
  HISTORY_EMPTY_KEYS,
  batchStatus,
  buildActivityTimeline,
  chipsForRow,
  countByChip,
  fetchServerActivity,
  filterActivity,
  flockLogInsertPayload,
  flockLogItem,
  isFlockLogValid,
  refreshFromClinicalLogs,
  resolveHistoryMode,
  rowsFromBookContributions,
  rowsFromFlockLogs,
  rowsFromPointTransactions,
  rowsFromSubmissions,
  rowsFromVouchers,
  statusTone,
  withdrawalBatchItem,
} from '../src/lib/activityHistory.js'
import { vaccineActivityItem } from '../src/lib/vaccineManager.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const USER = '11111111-2222-4333-8444-555555555555'
const NOW = Date.parse('2026-12-16T12:00:00Z')

function memoryStorage() {
  const map = new Map()
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map }
}

let storage
beforeEach(() => {
  storage = memoryStorage()
  setActivityStorageForTests(storage)
})

const paymentLog = {
  id: 'pay-1', type: 'payment', trxId: 'PMX-TRX-1', amount: 500, method: 'bkash', paymentMethodLabel: 'bKash',
  mfsTransactionId: 'ABC123XYZ', paymentId: 'srv-pay-1', paymentStatus: 'Payment pending', purpose: 'telemedicine',
  doctorName: 'Dr. Rahim', timestamp: '2026-12-15T09:00:00.000Z',
}
const consultLog = { id: 'consult-pay-1', type: 'consultation', trxId: 'PMX-TRX-1', concern: 'Coughing birds', doctorName: 'Dr. Rahim', paymentId: 'srv-pay-1', paymentStatus: 'Payment pending', timestamp: '2026-12-15T09:00:01.000Z' }
const diagnosisLog = { id: 'dx-1', type: 'diagnosis', primaryDisease: 'Newcastle Disease', confidencePercent: 'Strong match', timestamp: '2026-12-14T08:00:00.000Z' }

test('chips: All / Disease & Rx / Payments / Flock & Health / Contributions, EN + BN text', () => {
  assert.deepEqual(HISTORY_CHIPS, ['all', 'dxrx', 'payments', 'flock', 'contrib'])
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  assert.deepEqual(HISTORY_CHIPS.map((c) => en[HISTORY_CHIP_LABEL_KEYS[c]]), ['All', 'Disease & Rx', 'Payments', 'Flock & Health', 'Contributions'])
  assert.deepEqual(HISTORY_CHIPS.map((c) => bn[HISTORY_CHIP_LABEL_KEYS[c]]), ['সব', 'রোগ ও প্রেসক্রিপশন', 'পেমেন্ট', 'ফ্লক ও স্বাস্থ্য', 'অবদান'])
  for (const chip of HISTORY_CHIPS) {
    assert.ok(en[HISTORY_EMPTY_KEYS[chip]]?.length > 20, `en empty state for ${chip}`)
    assert.ok(bn[HISTORY_EMPTY_KEYS[chip]]?.length > 20, `bn empty state for ${chip}`)
  }
  for (const kind of ['diagnosis', 'rxscan', 'consult', 'payment', 'voucher', 'flockLog', 'vaccine', 'withdrawalBatch', 'contribution', 'bookFix', 'points']) {
    assert.equal(typeof en[`historyKind_${kind}`], 'string', kind)
    assert.equal(typeof bn[`historyKind_${kind}`], 'string', kind)
  }
})

test('activity store: key, newest first, upsert by id, cap of 200, unknown kinds dropped', () => {
  assert.equal(ACTIVITY_STORAGE_KEY, 'poultrymedix_activity_v1')
  recordActivity({ id: 'a', kind: 'diagnosis', title: 'Old', at: '2026-12-01T00:00:00Z' })
  recordActivity({ id: 'b', kind: 'rxscan', title: 'New', at: '2026-12-10T00:00:00Z' })
  recordActivity({ id: 'a', kind: 'diagnosis', title: 'Old, updated' })
  assert.equal(recordActivity({ id: 'x', kind: 'demo' }), null)
  const items = readActivity()
  assert.deepEqual(items.map((i) => i.id), ['b', 'a'])
  assert.equal(items[1].title, 'Old, updated')
  assert.equal(items[1].at, '2026-12-01T00:00:00.000Z', 'an update keeps the first time')
  assert.deepEqual(JSON.parse(storage.getItem(ACTIVITY_STORAGE_KEY)).map((i) => i.id), ['b', 'a'])
  for (let i = 0; i < ACTIVITY_LIMIT + 5; i += 1) recordActivity({ id: `n${i}`, kind: 'points', at: new Date(NOW + i * 1000).toISOString() })
  assert.equal(readActivity().length, ACTIVITY_LIMIT)
  removeActivity(`n${ACTIVITY_LIMIT + 4}`)
  assert.equal(readActivity().length, ACTIVITY_LIMIT - 1)
})

test('clinical log records become activity items (chat is not listed)', () => {
  assert.equal(activityFromClinicalLog(diagnosisLog).kind, 'diagnosis')
  assert.equal(activityFromClinicalLog(diagnosisLog).title, 'Newcastle Disease')
  assert.equal(activityFromClinicalLog({ id: 'r', type: 'prescription', source: 'image_scan', medications: [{ inputName: 'Renamycin' }] }).kind, 'rxscan')
  assert.equal(activityFromClinicalLog({ id: 'r2', type: 'prescription', source: 'vet_issued', diagnosis: 'CRD' }).kind, 'consult')
  const pay = activityFromClinicalLog(paymentLog)
  assert.equal(pay.kind, 'payment')
  assert.equal(pay.status, 'pending')
  assert.equal(pay.data.consultation, true)
  assert.match(pay.detail, /ABC123XYZ/)
  assert.equal(activityFromClinicalLog({ id: 'w', type: 'payment', workshopId: 'ws1', amount: 900 }).data.consultation, false)
  assert.equal(activityFromClinicalLog({ id: 's', type: 'surveillance', disease: 'HPAI' }).kind, 'contribution')
  assert.equal(activityFromClinicalLog({ id: 'c', type: 'chat' }), null)
})

test('one-time import of what the device already had', () => {
  const first = importExistingActivityOnce({
    clinicalLogs: [diagnosisLog, paymentLog],
    bookContributions: [{ id: 'bk1', disease_title_en: 'Coccidiosis', status: 'pending', created_at: '2026-12-02T00:00:00Z' }],
  })
  assert.equal(first, true)
  assert.deepEqual(readActivity().map((i) => i.kind).sort(), ['bookFix', 'diagnosis', 'payment'])
  assert.equal(importExistingActivityOnce({ clinicalLogs: [{ id: 'later', type: 'diagnosis' }] }), false, 'runs once')
  assert.equal(readActivity().length, 3)
})

test('a paid consultation shows once, as the receipt, in Payments and in Disease & Rx', () => {
  const local = [activityFromClinicalLog(paymentLog), activityFromClinicalLog(consultLog), activityFromClinicalLog(diagnosisLog)]
  const rows = buildActivityTimeline({ local })
  assert.deepEqual(rows.map((r) => r.kind), ['payment', 'diagnosis'])
  assert.deepEqual(rows[0].chips, ['payments', 'dxrx'])
  assert.deepEqual(filterActivity(rows, 'payments').map((r) => r.kind), ['payment'])
  assert.deepEqual(filterActivity(rows, 'dxrx').map((r) => r.kind), ['payment', 'diagnosis'])
  assert.deepEqual(countByChip(rows), { all: 2, dxrx: 2, payments: 1, flock: 0, contrib: 0 })
})

test('a workshop payment is only in Payments; a consult without a payment stays in Disease & Rx', () => {
  const workshop = activityFromClinicalLog({ id: 'w', type: 'payment', trxId: 'T2', workshopId: 'ws1', amount: 900, timestamp: '2026-12-10T00:00:00Z' })
  const call = activityFromClinicalLog({ id: 'call', type: 'consultation_call', callType: 'Video', timestamp: '2026-12-11T00:00:00Z' })
  const rows = buildActivityTimeline({ local: [workshop, call] })
  assert.deepEqual(chipsForRow(rows.find((r) => r.kind === 'payment')), ['payments'])
  assert.deepEqual(filterActivity(rows, 'dxrx').map((r) => r.kind), ['consult'])
})

test('a pending payment takes the live status once it is verified', () => {
  const item = activityFromClinicalLog(paymentLog)
  const [fresh] = refreshFromClinicalLogs([item], [{ ...paymentLog, paymentStatus: 'Verified' }])
  assert.equal(fresh.status, 'verified')
  assert.equal(statusTone('pending'), 'alert')
  assert.equal(statusTone('verified'), 'ok')
  assert.equal(statusTone('failed'), 'danger')
})

test('withdrawal batch: saved from the calculator, amber until the safe-to-sell date', () => {
  const item = withdrawalBatchItem({ medicine: 'Enrofloxacin 10%', birds: 1200, start: '2026-12-10', lastDay: new Date(2026, 11, 14), safeFrom: new Date(2026, 11, 22) })
  assert.equal(item.kind, 'withdrawalBatch')
  assert.deepEqual(item.data, { medicine: 'Enrofloxacin 10%', birds: 1200, start: '2026-12-10', lastDay: '2026-12-14', safeFrom: '2026-12-22', production: 'meat' })
  assert.equal(batchStatus(item.data, NOW), 'withdrawal')
  assert.equal(batchStatus(item.data, Date.parse('2026-12-23T00:00:00Z')), 'safe')
  assert.equal(batchStatus({ safeFrom: '' }, NOW), 'saved', 'no safe date in the data')
  recordActivity(item)
  const rows = buildActivityTimeline({ local: readActivity() }, { nowMs: NOW })
  assert.deepEqual(filterActivity(rows, 'flock').map((r) => r.status), ['withdrawal'])
  const calc = read('../src/veterinary/DoseWithdrawalCalculator.jsx')
  assert.match(calc, /withdrawalBatchItem\(/)
  assert.match(calc, /t\('dwcSaveBatch'\)/)
})

test('flock logs: valid form, device item and the clinical_flock_logs payload', () => {
  assert.equal(isFlockLogValid({ flockLabel: 'Shed A', signs: '' }), false)
  assert.equal(isFlockLogValid({ flockLabel: 'Shed A', signs: 'Coughing' }), true)
  const form = { flockLabel: ' Shed A ', species: 'Broiler', birds: '800', observedOn: '2026-12-15', signs: ' 3 birds coughing ', outcome: 'Isolated' }
  assert.deepEqual(flockLogInsertPayload(USER, form), {
    user_id: USER, flock_label: 'Shed A', species: 'Broiler', bird_count: 800, observed_on: '2026-12-15', signs: '3 birds coughing', outcome: 'Isolated',
  })
  assert.equal(flockLogInsertPayload(USER, { ...form, birds: '0' }).bird_count, null)
  const item = flockLogItem(form)
  assert.equal(item.kind, 'flockLog')
  assert.equal(item.title, 'Shed A')
  assert.equal(item.data.birds, 800)
  assert.deepEqual(chipsForRow(item), ['flock'])
})

test('vaccine completions are Flock & Health items', () => {
  const item = vaccineActivityItem('shed-1__broiler-ibd-1', { completed: true, completedAt: '2026-12-12T05:00:00Z', givenOnDate: '2026-12-12' }, [{ id: 'shed-1', name: 'Shed 1' }])
  assert.equal(item.kind, 'vaccine')
  assert.equal(item.title, 'Gumboro (IBD 1st)')
  assert.equal(item.data.titleBn, 'গামবোরো (আইবিডি ১ম ডোজ)')
  assert.equal(item.data.shedName, 'Shed 1')
  assert.equal(vaccineActivityItem('x__y', { completed: false }), null)
})

test('server rows map to the right chips and statuses', () => {
  const flock = rowsFromFlockLogs([{ id: 'f1', flock_label: 'Shed B', signs: 'Diarrhoea', bird_count: 500, observed_on: '2026-12-13', created_at: '2026-12-13T10:00:00Z' }])
  assert.equal(flock[0].kind, 'flockLog')
  assert.equal(flock[0].status, 'synced')
  const subs = rowsFromSubmissions([{ id: 's1', topic: 'Post-mortem Findings', status: 'verified', created_at: '2026-12-12T00:00:00Z' }, { id: 's2', topic: 'Clinical Signs & Symptoms', status: 'rejected', created_at: '2026-12-11T00:00:00Z' }])
  assert.deepEqual(subs.map((r) => r.status), ['verified', 'rejected'])
  const book = rowsFromBookContributions([{ id: 'b1', status: 'needs_revision', reference_source: 'Saif 14th ed. p. 120', created_at: '2026-12-10T00:00:00Z' }])
  assert.equal(book[0].status, 'needs_revision')
  const pts = rowsFromPointTransactions([
    { id: 'p1', amount: 5, reason: 'verified_outbreak_report', created_at: '2026-12-09T00:00:00Z' },
    { id: 'p2', amount: -100, reason: 'telemedicine_fee_discount', reference_id: 'rw-1', created_at: '2026-12-08T00:00:00Z' },
  ])
  assert.deepEqual(pts.map((r) => [r.kind, r.status]), [['points', 'earned'], ['voucher', 'redeemed']])
  const rows = buildActivityTimeline({ server: [...flock, ...subs, ...book, ...pts] })
  assert.deepEqual(countByChip(rows), { all: 6, dxrx: 0, payments: 1, flock: 1, contrib: 4 })
})

test('no duplicates: a redeemed voucher on this device + its server ledger row; a synced book fix', () => {
  const server = [
    ...rowsFromPointTransactions([{ id: 'p2', amount: -100, reason: 'telemedicine_fee_discount', reference_id: 'rw-1', created_at: '2026-12-08T00:00:00Z' }]),
    ...rowsFromBookContributions([{ id: 'bk1', status: 'approved', reference_source: 'ref', created_at: '2026-12-02T00:00:00Z' }]),
  ]
  const wallet = rowsFromVouchers([{ id: 'rw-1', reason: 'telemedicine_fee_discount', voucherCode: 'PMX-RWD-AB12C', pointsSpent: 100, unlockedAt: '2026-12-08T00:00:00Z' }])
  const local = [activityFromBookContribution({ id: 'bk1', disease_title_en: 'Coccidiosis', disease_title_bn: 'ককসিডিওসিস', status: 'pending', created_at: '2026-12-02T00:00:00Z' })]
  const rows = buildActivityTimeline({ local, server, wallet })
  assert.equal(rows.filter((r) => r.kind === 'voucher').length, 1)
  assert.equal(rows.find((r) => r.kind === 'voucher').data.voucherCode, 'PMX-RWD-AB12C')
  const books = rows.filter((r) => r.kind === 'bookFix')
  assert.equal(books.length, 1)
  assert.equal(books[0].status, 'approved', 'server review status wins')
  assert.equal(books[0].title, 'Coccidiosis', 'device chapter title kept')
})

test('newest first across sources; empty sources give an empty timeline (no demo rows)', () => {
  const rows = buildActivityTimeline({
    local: [activityFromClinicalLog(diagnosisLog)],
    server: rowsFromSubmissions([{ id: 's1', topic: 'Post-mortem Findings', status: 'pending', created_at: '2026-12-15T00:00:00Z' }]),
  })
  assert.deepEqual(rows.map((r) => r.kind), ['contribution', 'diagnosis'])
  assert.deepEqual(buildActivityTimeline({}), [])
  assert.deepEqual(countByChip([]), { all: 0, dxrx: 0, payments: 0, flock: 0, contrib: 0 })
})

test('who sees what: signed in (server), Dev Guest (sandbox), guest (this device + sign-in prompt)', () => {
  assert.equal(resolveHistoryMode({ userId: USER }), 'server')
  assert.equal(resolveHistoryMode({ userId: USER, isDevGuest: true }), 'sandbox')
  assert.equal(resolveHistoryMode({ userId: 'dev-guest', isDevGuest: true }), 'sandbox')
  assert.equal(resolveHistoryMode({ userId: '' }), 'device')
})

test('server queries: own rows only, the five tables, no smart_diagnosis_logs / prescription_analysis_logs', async () => {
  const calls = []
  const client = {
    from(table) {
      const call = { table }
      calls.push(call)
      const q = {
        select(cols) { call.cols = cols; return q },
        eq(col, val) { call.eq = [col, val]; return q },
        or(filter) { call.or = filter; return q },
        order() { return q },
        limit() {
          if (table === 'clinical_submissions') return Promise.resolve({ data: null, error: { message: 'boom' } })
          if (table === 'point_transactions') return Promise.resolve({ data: [{ id: 'p', amount: 5, reason: 'r', created_at: '2026-12-01T00:00:00Z' }], error: null })
          return Promise.resolve({ data: [], error: null })
        },
      }
      return q
    },
  }
  const result = await fetchServerActivity(client, USER)
  assert.deepEqual(calls.map((c) => c.table).sort(), ['book_contributions', 'clinical_flock_logs', 'clinical_submissions', 'point_transactions', 'prescriptions'])
  const rx = calls.find((c) => c.table === 'prescriptions')
  assert.equal(rx.or, `created_by_id.eq.${USER},supervisor_id.eq.${USER},patient_flock_data->>farmer_user_id.eq.${USER}`)
  for (const call of calls.filter((c) => c !== rx)) assert.deepEqual(call.eq, ['user_id', USER], `${call.table} is filtered to the user`)
  assert.deepEqual(result.failed, ['clinical_submissions'])
  assert.equal(result.rows.length, 1)
  assert.deepEqual(await fetchServerActivity(client, 'dev-guest'), { rows: [], failed: [] }, 'no server reads without a real account')
  const hub = read('../src/veterinary/ActivityHistory.jsx') + read('../src/lib/activityHistory.js')
  assert.ok(!/from\('(smart_diagnosis_logs|prescription_analysis_logs)'\)/.test(hub))
})

test('results are recorded when shown: drug check, diagnosis / scan via the clinical log', () => {
  const hub = read('../src/DiagnosisHub.jsx')
  assert.match(hub, /recordDrugCheck\(query, response\.result\)/)
  assert.match(hub, /recordDrugCheck\(query, offline\)/)
  const store = read('../src/lib/clinicalLogsStore.js')
  assert.match(store, /recordActivity\(activityItem\)/)
})

test('only the newest disease checks keep their whole result', async () => {
  const { keepFullResults } = await import('../src/lib/clinicalLogsStore.js')
  const logs = [{ id: 1, dx: {} }, { id: 2, type: 'payment' }, { id: 3, dx: {} }, { id: 4, dx: {}, primaryDisease: 'X' }]
  assert.deepEqual(keepFullResults(logs, 2).map((log) => Boolean(log.dx)), [true, false, true, false])
  assert.equal(keepFullResults(logs, 2)[3].primaryDisease, 'X')
  assert.ok(logs[3].dx, 'the given list is not changed')
})
