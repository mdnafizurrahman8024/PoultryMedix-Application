// This device's activity records for the Activity & History hub (footer tab "History").
// Same shape and key as the Android app (docs/ROLE_NAVIGATION_SPEC.md):
//   localStorage 'poultrymedix_activity_v1' = array, newest first, at most 200 items,
//   item = { id, kind, title, detail, at (ISO), status?, data }.
// Kinds: diagnosis, rxscan, consult, payment, voucher, flockLog, vaccine, withdrawalBatch,
// contribution, bookFix, points. Only real records are written here: a result when it is shown, a
// booking / payment when it is saved, a log the user adds. Never sample rows.

export const ACTIVITY_STORAGE_KEY = 'poultrymedix_activity_v1'
export const ACTIVITY_UPDATED_EVENT = 'poultrymedix:activity-updated'
export const ACTIVITY_LIMIT = 200
export const ACTIVITY_KINDS = Object.freeze([
  'diagnosis', 'rxscan', 'consult', 'payment', 'voucher', 'flockLog', 'vaccine', 'withdrawalBatch',
  'contribution', 'bookFix', 'points',
])
const IMPORT_MARKER_KEY = 'poultrymedix_activity_import_v1'

let memoryItems = []
let storageOverride = null

/** Tests: use an in-memory Storage-like object ({ getItem, setItem, removeItem }) or null to reset. */
export function setActivityStorageForTests(storage) {
  storageOverride = storage
  memoryItems = []
}

function getStorage() {
  if (storageOverride) return storageOverride
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function clean(value, max = 240) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function toIso(value) {
  const date = value ? new Date(value) : new Date()
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

/** A valid item, or null. Unknown kinds and items without an id are dropped. */
export function normalizeActivityItem(item) {
  if (!item || typeof item !== 'object') return null
  const kind = String(item.kind || '')
  if (!ACTIVITY_KINDS.includes(kind)) return null
  const id = clean(item.id, 160)
  if (!id) return null
  const out = {
    id,
    kind,
    title: clean(item.title, 200),
    detail: clean(item.detail, 400),
    at: toIso(item.at),
    data: item.data && typeof item.data === 'object' ? item.data : {},
  }
  if (item.status) out.status = clean(item.status, 40)
  return out
}

export function readActivity() {
  const storage = getStorage()
  if (!storage) return memoryItems
  try {
    const parsed = JSON.parse(storage.getItem(ACTIVITY_STORAGE_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.map(normalizeActivityItem).filter(Boolean) : []
  } catch {
    return []
  }
}

function writeActivity(items) {
  const sorted = [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, ACTIVITY_LIMIT)
  memoryItems = sorted
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(sorted))
    } catch {
      // Storage full: keep the in-memory copy for this session.
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(ACTIVITY_UPDATED_EVENT))
  }
  return sorted
}

/** Adds an item, or replaces the item with the same id (keeps its first `at` unless a new one is given). */
export function recordActivity(item) {
  const next = normalizeActivityItem(item)
  if (!next) return null
  const items = readActivity()
  const previous = items.find((entry) => entry.id === next.id)
  if (previous && !item.at) next.at = previous.at
  writeActivity([next, ...items.filter((entry) => entry.id !== next.id)])
  return next
}

/** Several items at once (one write, one event). */
export function recordActivities(list) {
  const incoming = (Array.isArray(list) ? list : []).map(normalizeActivityItem).filter(Boolean)
  if (!incoming.length) return readActivity()
  const ids = new Set(incoming.map((item) => item.id))
  return writeActivity([...incoming, ...readActivity().filter((entry) => !ids.has(entry.id))])
}

export function removeActivity(id) {
  const items = readActivity()
  const next = items.filter((entry) => entry.id !== String(id))
  if (next.length !== items.length) writeActivity(next)
}

function paymentStatusOf(record) {
  const raw = String(record?.paymentStatus || record?.status || '').toLowerCase()
  if (raw.includes('pending')) return 'pending'
  if (raw.includes('fail') || raw.includes('reject')) return 'failed'
  return 'verified'
}

/**
 * Clinical Log record (lib/clinicalLogsStore.js) → activity item, or null for record types the hub
 * does not list (AI chats). The item keeps the log id so the hub opens the full record / receipt.
 */
export function activityFromClinicalLog(record) {
  if (!record || typeof record !== 'object' || !record.id) return null
  const at = record.timestamp || record.createdAt || undefined
  const logId = String(record.id)
  const base = { id: `cl-${logId}`, at, data: { logId } }
  switch (record.type) {
    case 'diagnosis':
      return {
        ...base,
        kind: 'diagnosis',
        title: record.primaryDisease || 'Disease Check',
        detail: [record.confidencePercent, record.shedName].filter(Boolean).join(' · '),
        status: 'saved',
        data: { ...base.data, ...(record.primaryDiseaseBn ? { titleBn: record.primaryDiseaseBn } : {}), ...(record.diseaseSlug ? { slug: record.diseaseSlug } : {}), ...(record.checkId ? { checkId: record.checkId } : {}) },
      }
    case 'prescription': {
      const meds = (Array.isArray(record.medications) ? record.medications : [])
        .map((m) => m?.inputName || m?.tradeName || m?.name || m?.genericName).filter(Boolean)
      if (record.source === 'vet_issued') {
        return {
          ...base,
          kind: 'consult',
          title: record.diagnosis || 'Prescription',
          detail: [record.vetName, meds.slice(0, 3).join(', ')].filter(Boolean).join(' · '),
          status: 'completed',
          data: { ...base.data, rx: true },
        }
      }
      return {
        ...base,
        kind: 'rxscan',
        title: meds.slice(0, 3).join(', ') || record.fileName || 'Prescription Check',
        detail: record.fileName || '',
        status: 'saved',
        data: { ...base.data, mode: 'scan' },
      }
    }
    case 'consultation':
    case 'appointment':
      return {
        ...base,
        kind: 'consult',
        title: record.concern || 'Vet consultation',
        detail: [record.doctorName || record.vetName, [record.bookingDate, record.bookingTime].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
        status: record.paymentId || record.paymentStatus ? paymentStatusOf(record) : 'saved',
        data: { ...base.data, trxId: String(record.trxId || ''), paymentId: String(record.paymentId || '') },
      }
    case 'consultation_call':
      return {
        ...base,
        kind: 'consult',
        title: record.concern || `${record.callType || 'Audio'} consultation`,
        detail: [record.doctorName || record.vetName, record.duration].filter(Boolean).join(' · '),
        status: 'completed',
        data: { ...base.data, call: record.callType === 'Video' ? 'video' : 'audio' },
      }
    case 'payment': {
      const concern = String(record.concern || '')
      const isWorkshop = Boolean(record.workshopId) || /^\[workshop/i.test(concern) || ['course', 'workshop'].includes(record.purpose)
      return {
        ...base,
        kind: 'payment',
        title: `৳${Number(record.amount) || 0} · ${record.paymentMethodLabel || record.method || ''}`.trim(),
        detail: [record.mfsTransactionId || record.trxId ? `TrxID ${record.mfsTransactionId || record.trxId}` : '', record.doctorName || record.vetName].filter(Boolean).join(' · '),
        status: paymentStatusOf(record),
        data: {
          ...base.data,
          trxId: String(record.trxId || ''),
          paymentId: String(record.paymentId || ''),
          transactionId: String(record.mfsTransactionId || ''),
          amount: Number(record.amount) || 0,
          method: String(record.method || record.paymentMethod || ''),
          consultation: !isWorkshop,
        },
      }
    }
    case 'surveillance':
      return {
        ...base,
        kind: 'contribution',
        title: record.disease || record.primaryDisease || 'Field report',
        detail: [record.district, record.upazila].filter(Boolean).join(', '),
        status: 'saved',
        data: { ...base.data, surveillance: true },
      }
    default:
      return null
  }
}

/** Handbook Suggest Edit passage / case image (lib/bookContributionsStore.js record) → activity item. */
export function activityFromBookContribution(record) {
  if (!record?.id) return null
  return {
    id: `book-${record.id}`,
    kind: 'bookFix',
    title: record.chapter_title || record.disease_title_en || record.reference_source || 'PoultryMedix Handbook',
    detail: record.suggested_text || record.description || '',
    at: record.created_at || undefined,
    status: record.status === 'approved' || record.status === 'rejected' || record.status === 'needs_revision' ? record.status : 'pending',
    data: {
      contributionId: String(record.id),
      titleBn: record.disease_title_bn || '',
      entryType: record.entry_type || record.contribution_type || 'correction',
      sectionLabel: record.section_label || '',
      passage: record.passage_text || '',
      citation: record.reference_source || '',
      feedback: record.admin_feedback || '',
    },
  }
}

/**
 * One-time import of what this device already had before the hub existed (Clinical Log records,
 * completed vaccines, handbook fixes). `vaccineItems` are ready activity items (see lib/vaccineManager.js).
 */
export function importExistingActivityOnce({ clinicalLogs = [], vaccineItems = [], bookContributions = [] } = {}) {
  const storage = getStorage()
  try {
    if (storage?.getItem(IMPORT_MARKER_KEY) === 'done') return false
  } catch {
    return false
  }
  const existing = new Set(readActivity().map((item) => item.id))
  const items = [
    ...(Array.isArray(clinicalLogs) ? clinicalLogs : []).map(activityFromClinicalLog),
    ...(Array.isArray(vaccineItems) ? vaccineItems : []),
    ...(Array.isArray(bookContributions) ? bookContributions : []).map(activityFromBookContribution),
  ].filter((item) => item && !existing.has(item.id))
  if (items.length) recordActivities(items)
  try {
    storage?.setItem(IMPORT_MARKER_KEY, 'done')
  } catch {
    // ignore
  }
  return items.length > 0
}
