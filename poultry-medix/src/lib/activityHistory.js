// Activity & History hub (footer tab "History"): pure aggregation and filters, shared rules with the
// Android app (docs/ROLE_NAVIGATION_SPEC.md). UI-free and unit-tested (tests/activityHistory.test.js).
//
// Sources, real data only:
//  - this device's activity store (lib/activityStore.js): Disease & Rx results recorded when shown,
//    consultations, payments, vaccine completions, withdrawal batches, flock logs, book fixes;
//  - the points wallet (Dev Guest sandbox: points earned, redeemed vouchers);
//  - signed in: the user's own server rows from clinical_flock_logs, clinical_submissions,
//    book_contributions and point_transactions (negative amounts = redeemed fee-waiver vouchers),
//    and the prescriptions they wrote, co-signed or received (lib/prescriptionSync.js).
// Server smart_diagnosis_logs / prescription_analysis_logs are NOT listed: they would duplicate the
// device records (the diagnosis row is a de-identified research row).

import { fetchMyPrescriptions, rowsFromPrescriptions } from './prescriptionSync.js'

export const HISTORY_CHIPS = Object.freeze(['all', 'dxrx', 'payments', 'flock', 'contrib'])

/** Chip label keys and empty-state keys (locales/{en,bn}/translation.json). */
export const HISTORY_CHIP_LABEL_KEYS = Object.freeze({
  all: 'historyChipAll',
  dxrx: 'historyChipDxRx',
  payments: 'historyChipPayments',
  flock: 'historyChipFlock',
  contrib: 'historyChipContrib',
})
export const HISTORY_EMPTY_KEYS = Object.freeze({
  all: 'historyEmptyAll',
  dxrx: 'historyEmptyDxRx',
  payments: 'historyEmptyPayments',
  flock: 'historyEmptyFlock',
  contrib: 'historyEmptyContrib',
})

/** The chip each kind belongs to (a paid consultation receipt also matches Disease & Rx). */
export const KIND_CHIP = Object.freeze({
  diagnosis: 'dxrx',
  rxscan: 'dxrx',
  consult: 'dxrx',
  prescription: 'dxrx',
  payment: 'payments',
  voucher: 'payments',
  flockLog: 'flock',
  vaccine: 'flock',
  withdrawalBatch: 'flock',
  contribution: 'contrib',
  bookFix: 'contrib',
  points: 'contrib',
})

/** Status → pill tone. Amber ('alert') only for things that need attention. */
export function statusTone(status) {
  switch (status) {
    case 'verified':
    case 'completed':
    case 'approved':
    case 'safe':
    case 'earned':
    case 'redeemed':
      return 'ok'
    case 'pending':
    case 'needs_revision':
    case 'withdrawal':
      return 'alert'
    case 'failed':
    case 'rejected':
      return 'danger'
    default:
      return 'neutral'
  }
}

/** Chips one row matches ('all' is implied). */
export function chipsForRow(row) {
  const chip = KIND_CHIP[row?.kind]
  if (!chip) return []
  if (row.kind === 'payment' && (row.data?.consultation || row.data?.mergedConsult)) return ['payments', 'dxrx']
  return [chip]
}

function timeOf(row) {
  const ms = Date.parse(row?.at || '')
  return Number.isFinite(ms) ? ms : 0
}

function isoDayOnly(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? `${value}T12:00:00.000Z` : value
}

/** A withdrawal batch is amber ("In withdrawal") until its safe-to-sell date, then "Safe to sell". */
export function batchStatus(data, nowMs = Date.now()) {
  const safe = Date.parse(isoDayOnly(data?.safeFrom))
  if (!Number.isFinite(safe)) return 'saved'
  return safe > nowMs ? 'withdrawal' : 'safe'
}

const BOOK_COLUMNS = 'id, contribution_type, description, reference_source, status, admin_feedback, created_at'
const BOOK_STATUS = { pending: 'pending', approved: 'approved', needs_revision: 'needs_revision', rejected: 'rejected' }

// ---------------------------------------------------------------------------------------------------
// Server rows → rows (each function takes the raw select result of one table).

export function rowsFromFlockLogs(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r?.id).map((r) => ({
    id: `srv-flock-${r.id}`,
    kind: 'flockLog',
    title: String(r.flock_label || ''),
    detail: String(r.signs || ''),
    at: r.observed_on && r.created_at && String(r.created_at).slice(0, 10) === r.observed_on ? r.created_at : (isoDayOnly(r.observed_on) || r.created_at),
    status: 'synced',
    source: 'server',
    data: { species: r.species || '', birds: r.bird_count ?? null, observedOn: r.observed_on || '', outcome: r.outcome || '', notes: r.veterinarian_notes || '' },
  }))
}

export function rowsFromSubmissions(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r?.id).map((r) => ({
    id: `srv-sub-${r.id}`,
    kind: 'contribution',
    title: String(r.topic || ''),
    detail: String(r.notes || ''),
    at: r.created_at,
    status: ['pending', 'verified', 'rejected'].includes(r.status) ? r.status : 'pending',
    source: 'server',
    data: { attachments: Array.isArray(r.attachment_paths) ? r.attachment_paths.length : 0 },
  }))
}

export function rowsFromBookContributions(list, { source = 'server' } = {}) {
  return (Array.isArray(list) ? list : []).filter((r) => r?.id).map((r) => ({
    id: `book-${r.id}`,
    kind: 'bookFix',
    title: String(r.chapter_title || r.disease_title_en || r.reference_source || ''),
    detail: String(r.suggested_text || r.description || ''),
    at: r.created_at || r.createdAt,
    status: BOOK_STATUS[r.status] || 'pending',
    source,
    data: {
      contributionId: String(r.id),
      titleBn: r.disease_title_bn || '',
      entryType: r.entry_type || r.contribution_type || 'correction',
      feedback: r.admin_feedback || '',
      sectionLabel: r.section_label || '',
      passage: r.passage_text || '',
      citation: r.reference_source || '',
    },
  }))
}

/**
 * Point ledger rows (server point_transactions or the sandbox wallet): positive = points earned
 * (Contributions), negative = a redeemed fee-waiver voucher (Payments).
 */
export function rowsFromPointTransactions(list, { source = 'server' } = {}) {
  return (Array.isArray(list) ? list : []).filter((r) => r && Number(r.amount ?? r.points)).map((r, index) => {
    const amount = Number(r.amount ?? r.points) || 0
    const earned = amount > 0
    return {
      id: `pts-${r.id || `${r.reason}-${r.reference_id}-${r.created_at || r.createdAt || index}`}`,
      kind: earned ? 'points' : 'voucher',
      title: String(r.title || r.reason || ''),
      detail: String(r.voucherCode || r.reference_id || r.detail || ''),
      at: r.created_at || r.createdAt,
      status: earned ? 'earned' : 'redeemed',
      source,
      data: { amount, reason: String(r.reason || ''), referenceId: String(r.reference_id || ''), voucherCode: String(r.voucherCode || '') },
    }
  })
}

/** Vouchers unlocked on this device (wallet.unlockedRewards). */
export function rowsFromVouchers(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r?.id || r?.voucherCode).map((r) => ({
    id: `voucher-${r.voucherCode || r.id}`,
    kind: 'voucher',
    title: String(r.title || r.reason || ''),
    detail: String(r.voucherCode || ''),
    at: r.unlockedAt,
    status: 'redeemed',
    source: 'device',
    data: { amount: -(Number(r.pointsSpent) || 0), reason: String(r.reason || ''), referenceId: String(r.id || ''), voucherCode: String(r.voucherCode || '') },
  }))
}

// ---------------------------------------------------------------------------------------------------

/**
 * Device items whose Clinical Log record changed since they were recorded (a pending payment that
 * was verified later) take the live status.
 */
export function refreshFromClinicalLogs(items, clinicalLogs) {
  const byId = new Map((Array.isArray(clinicalLogs) ? clinicalLogs : []).map((log) => [String(log?.id), log]))
  return (Array.isArray(items) ? items : []).map((item) => {
    const log = item?.data?.logId ? byId.get(String(item.data.logId)) : null
    if (!log || !(item.kind === 'payment' || (item.kind === 'consult' && (log.paymentId || log.paymentStatus)))) return item
    const raw = String(log.paymentStatus || log.status || '').toLowerCase()
    const status = raw.includes('pending') ? 'pending' : (raw.includes('fail') || raw.includes('reject')) ? 'failed' : 'verified'
    return status === item.status ? item : { ...item, status }
  })
}

/**
 * One timeline, newest first, without duplicates:
 *  - a consultation booking and its payment receipt (same TrxID) show once, as the receipt, which
 *    matches both Payments and Disease & Rx;
 *  - a server point_transactions redemption and the voucher unlocked on this device show once;
 *  - a book fix synced to the server shows once, with the server status.
 * Rows from the activity store are 'device'; others carry their own source.
 */
export function buildActivityTimeline({ local = [], server = [], wallet = [] } = {}, { nowMs = Date.now() } = {}) {
  const rows = []
  const seen = new Set()
  const push = (row) => {
    if (!row?.id || seen.has(row.id) || !KIND_CHIP[row.kind]) return
    seen.add(row.id)
    rows.push(row)
  }

  const device = (Array.isArray(local) ? local : []).map((item) => ({ ...item, source: item.source || 'device', data: item.data || {} }))
  const paymentTrx = new Set(device.filter((r) => r.kind === 'payment' && r.data.trxId).map((r) => r.data.trxId))
  const mergedTrx = new Set()
  const serverRows = Array.isArray(server) ? server : []
  const serverBookIds = new Set(serverRows.filter((r) => r.kind === 'bookFix').map((r) => r.data?.contributionId))
  const deviceBooks = new Map(device.filter((r) => r.kind === 'bookFix' && r.data.contributionId).map((r) => [r.data.contributionId, r]))

  for (const row of device) {
    if (row.kind === 'consult' && row.data.trxId && paymentTrx.has(row.data.trxId)) {
      mergedTrx.add(row.data.trxId)
      continue
    }
    if (row.kind === 'bookFix' && row.data.contributionId && serverBookIds.has(row.data.contributionId)) continue
    if (row.kind === 'withdrawalBatch') row.status = batchStatus(row.data, nowMs)
    push(row)
  }
  for (const row of rows) {
    if (row.kind === 'payment' && mergedTrx.has(row.data.trxId)) row.data = { ...row.data, mergedConsult: true }
  }

  const walletRows = Array.isArray(wallet) ? wallet : []
  const voucherRefs = new Set(walletRows.filter((r) => r.kind === 'voucher' && r.id.startsWith('voucher-')).map((r) => r.data?.referenceId).filter(Boolean))
  for (const row of [...serverRows, ...walletRows]) {
    if (row.kind === 'voucher' && row.id.startsWith('pts-') && row.data?.referenceId && voucherRefs.has(row.data.referenceId)) continue
    const deviceBook = row.kind === 'bookFix' && row.source === 'server' ? deviceBooks.get(row.data?.contributionId) : null
    // The server has the review status; this device knows the chapter title.
    push(deviceBook ? { ...row, title: deviceBook.title || row.title, data: { ...row.data, titleBn: deviceBook.data.titleBn || row.data.titleBn } } : row)
  }

  for (const row of rows) row.chips = chipsForRow(row)
  return rows.sort((a, b) => timeOf(b) - timeOf(a))
}

export function filterActivity(rows, chip = 'all') {
  const list = Array.isArray(rows) ? rows : []
  if (chip === 'all' || !HISTORY_CHIPS.includes(chip)) return list
  return list.filter((row) => (row.chips || chipsForRow(row)).includes(chip))
}

export function countByChip(rows) {
  const counts = Object.fromEntries(HISTORY_CHIPS.map((chip) => [chip, 0]))
  for (const row of Array.isArray(rows) ? rows : []) {
    counts.all += 1
    for (const chip of row.chips || chipsForRow(row)) counts[chip] += 1
  }
  return counts
}

/**
 * Who sees what: 'server' (signed in: device + own server rows), 'sandbox' (Dev Guest: device +
 * sandbox wallet, nothing from the server), 'device' (guest preview: device records + a sign-in
 * prompt for synced records).
 */
export function resolveHistoryMode({ userId = '', isDevGuest = false } = {}) {
  if (isDevGuest) return 'sandbox'
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(userId || '')) ? 'server' : 'device'
}

/**
 * Signed in only: the user's own rows (always filtered by user_id: some tables also let officers
 * or everyone read approved rows). A table that fails is skipped and named in `failed`.
 */
export async function fetchServerActivity(client, userId, { limit = 60 } = {}) {
  const empty = { rows: [], failed: [] }
  if (!client || resolveHistoryMode({ userId }) !== 'server') return empty
  const queries = [
    ['clinical_flock_logs', 'id, flock_label, species, bird_count, observed_on, signs, outcome, veterinarian_notes, created_at', rowsFromFlockLogs],
    ['clinical_submissions', 'id, topic, notes, attachment_paths, status, created_at', rowsFromSubmissions],
    // Suggest Edit columns (migration 202612220001); the old columns while it isn't live.
    ['book_contributions', `${BOOK_COLUMNS}, chapter_title, section_label, passage_text, suggested_text`, rowsFromBookContributions, BOOK_COLUMNS],
    ['point_transactions', 'id, amount, reason, reference_id, created_at', rowsFromPointTransactions],
  ]
  const run = (table, columns) => client.from(table).select(columns).eq('user_id', userId).order('created_at', { ascending: false }).limit(limit)
  const prescriptions = fetchMyPrescriptions(client, userId, { limit })
    .then((data) => ({ table: 'prescriptions', rows: rowsFromPrescriptions(data) }))
    .catch(() => ({ table: 'prescriptions', rows: [], failed: true }))
  const results = await Promise.all([prescriptions, ...queries.map(async ([table, columns, toRows, fallbackColumns]) => {
    try {
      let { data, error } = await run(table, columns)
      if (error && fallbackColumns && ['PGRST204', '42703'].includes(String(error.code || ''))) {
        ;({ data, error } = await run(table, fallbackColumns))
      }
      if (error) throw error
      return { table, rows: toRows(data || []) }
    } catch {
      return { table, rows: [], failed: true }
    }
  })])
  return {
    rows: results.flatMap((r) => r.rows),
    failed: results.filter((r) => r.failed).map((r) => r.table),
  }
}

/** Manual flock log → clinical_flock_logs insert payload (signed in) — same fields as the device item. */
export function flockLogInsertPayload(userId, form) {
  const birds = Number(form?.birds)
  return {
    user_id: userId,
    flock_label: String(form?.flockLabel || '').trim().slice(0, 120),
    species: String(form?.species || 'Chicken').trim() || 'Chicken',
    bird_count: Number.isInteger(birds) && birds >= 1 && birds <= 1000000 ? birds : null,
    observed_on: /^\d{4}-\d{2}-\d{2}$/.test(String(form?.observedOn || '')) ? form.observedOn : undefined,
    signs: String(form?.signs || '').trim().slice(0, 5000),
    outcome: String(form?.outcome || '').trim().slice(0, 5000),
  }
}

/** True when a manual flock log has what the table requires (a flock label and an observation). */
export function isFlockLogValid(form) {
  return String(form?.flockLabel || '').trim().length > 0 && String(form?.signs || '').trim().length > 0
}

function dayKey(value) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value)
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * Dose & Withdrawal Calculator "Save as batch log" → Flock & Health item (medicine, birds, start,
 * last treatment day, safe-to-sell date). safeFrom null = no safe date in the data (shown as a warning).
 */
export function withdrawalBatchItem({ id, medicine, birds, start, lastDay, safeFrom = null, production = 'meat' } = {}) {
  return {
    id: id || `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'withdrawalBatch',
    title: String(medicine || ''),
    detail: '',
    status: safeFrom ? 'withdrawal' : 'saved',
    data: {
      medicine: String(medicine || ''),
      birds: Math.max(0, Math.round(Number(birds) || 0)),
      start: dayKey(start),
      lastDay: dayKey(lastDay),
      safeFrom: dayKey(safeFrom),
      production,
    },
  }
}

/** Manual flock log kept on this device (guests, Dev Guest, or when the server save fails). */
export function flockLogItem(form, { id } = {}) {
  const birds = Number(form?.birds)
  return {
    id: id || `flock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'flockLog',
    title: String(form?.flockLabel || '').trim(),
    detail: String(form?.signs || '').trim(),
    at: /^\d{4}-\d{2}-\d{2}$/.test(String(form?.observedOn || '')) && form.observedOn !== dayKey(new Date()) ? `${form.observedOn}T12:00:00.000Z` : undefined,
    status: 'saved',
    data: {
      species: String(form?.species || ''),
      birds: Number.isFinite(birds) && birds > 0 ? Math.round(birds) : null,
      observedOn: dayKey(form?.observedOn || new Date()),
      outcome: String(form?.outcome || '').trim(),
    },
  }
}
