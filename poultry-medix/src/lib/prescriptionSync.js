// Prescriptions kept on the server (public.prescriptions), one shape for the web and Android apps.
// The web's co-sign queue, notifications and History read them from here, so a draft or a final
// prescription made on a phone is also there on the web. UI-free, unit-tested
// (tests/prescriptionSync.test.js). Android twin: lib/features/more/prescription_data.dart.

import { localDigits } from './plural.js'
import { isServerNotReadyError, isUuid } from './vetDirectory.js'

const text = (value) => (value === null || value === undefined ? '' : String(value).trim())

export const PRESCRIPTION_COLUMNS =
  'id, rx_code, created_by_id, creator_role, supervisor_id, status, booking_id, patient_flock_data, diagnosis, medications, approved_at, created_at'
/** Why the supervising doctor sent a draft back (202612290001); older servers do not have them. */
export const PRESCRIPTION_REVIEW_COLUMNS = 'review_note, returned_at'

/** "24 days", "Day 24" or "২৪ দিন" → 24; null for any other text ("5 weeks" stays as written). */
export function ageInDays(age) {
  const match = text(age).match(/^(?:day\s+([\d০-৯]{1,4})|([\d০-৯]{1,4})\s*(?:days?|দিন))$/i)
  if (!match) return null
  return Number((match[1] || match[2]).replace(/[০-৯]/g, (d) => d.charCodeAt(0) - 0x09e6))
}

/** The one way an age in days is stored, whatever the language of the screen. */
export function storedAge(age) {
  const days = ageInDays(age)
  return days === null ? text(age) : `${days} days`
}

/** The age in the reader's language. `daysLabel` is t('days'). */
export function shownAge(age, language, daysLabel) {
  const days = ageInDays(age)
  return days === null ? text(age) : `${localDigits(days, language)} ${daysLabel.toLowerCase()}`
}

/** patient_flock_data: everything about the farm and the vet's notes. Same keys in both apps. */
export function buildPatientFlockData(rx = {}) {
  const complaints = Array.isArray(rx.complaints) ? rx.complaints.map(text).filter(Boolean) : []
  return {
    farmerName: text(rx.farmerName),
    farmName: text(rx.farmName),
    district: text(rx.district),
    upazila: text(rx.upazila),
    birdType: text(rx.birdType || rx.flockType),
    flockSize: text(rx.flockSize),
    averageWeight: text(rx.averageWeight),
    age: storedAge(rx.age),
    complaints,
    historyNotes: text(rx.historyNotes),
    clinicalSigns: text(rx.clinicalSigns),
    // The signs above as codes (lib/dxSigns.js signCodesOf): the only form that is ever counted.
    signCodes: Array.isArray(rx.signCodes) ? rx.signCodes.map(text).filter(Boolean) : [],
    advice: text(rx.advice),
    tests: text(rx.tests),
    followUpDate: text(rx.followUpDate),
    preparedByName: text(rx.preparedByName),
    // Who signed it: a farmer cannot open the vet's profile, so the prescription carries the name.
    vetName: text(rx.vetName),
    vetDegrees: text(rx.vetDegrees),
    vetRegNo: text(rx.bvcRegNo || rx.registrationNumber),
    clinicDetails: text(rx.clinicDetails),
  }
}

/** "5 Days", "3-5 days", "2 সপ্তাহ" or a bare number → { duration, durationType }; other text is kept. */
export function splitDuration(value, type = '') {
  const raw = text(value)
  const match = raw.match(/^(\d+(?:\s*[-–]\s*\d+)?)\s*(days?|weeks?|দিন|সপ্তাহ)?$/i)
  if (!match) return { duration: raw, durationType: raw ? '' : (type || 'Days') }
  const unit = match[2] || type || 'Days'
  return { duration: match[1].replace(/\s+/g, ''), durationType: /week|সপ্তাহ/i.test(unit) ? 'Weeks' : 'Days' }
}

/** A stored medicine in the web's field names. Older Android rows used `dose` for the dosage. */
export function normalizeServerMedication(row, index = 0) {
  const med = row && typeof row === 'object' ? row : {}
  const name = text(med.tradeName || med.name || med.genericName)
  const withdrawal = text(med.withdrawal || med.meatWithdrawalDays)
  return {
    ...med,
    ...splitDuration(med.duration, text(med.durationType)),
    id: text(med.id) || `srv-med-${index}`,
    name,
    tradeName: text(med.tradeName) || name,
    genericName: text(med.genericName),
    company: text(med.company),
    route: text(med.route || med.formulation),
    formulation: text(med.formulation || med.route),
    dosage: text(med.dosage || med.dose),
    frequency: text(med.frequency),
    withdrawal,
    meatWithdrawalDays: text(med.meatWithdrawalDays) || withdrawal,
    eggWithdrawalDays: text(med.eggWithdrawalDays),
  }
}

function medicationsOf(row) {
  return (Array.isArray(row?.medications) ? row.medications : []).map(normalizeServerMedication).filter((m) => m.name)
}

/** Server row → item of the supervised queue (lib/supervisedRxStore.js). */
export function queueItemFromPrescription(row) {
  const flock = row?.patient_flock_data && typeof row.patient_flock_data === 'object' ? row.patient_flock_data : {}
  const rxCode = text(row?.rx_code)
  if (!rxCode) return null
  const at = row.created_at || new Date(0).toISOString()
  // Older Android drafts described the flock in one line.
  const historyNotes = text(flock.historyNotes) || text(flock.flock)
  return {
    id: rxCode,
    rxCode,
    serverSynced: true,
    createdById: text(row.created_by_id),
    creatorRole: text(row.creator_role),
    preparedByName: text(flock.preparedByName),
    preparedByTitle: text(flock.preparedByName),
    supervisorId: row.supervisor_id || null,
    supervisorName: text(flock.vetName),
    supervisorDegrees: text(flock.vetDegrees),
    supervisorRegNo: text(flock.vetRegNo).toUpperCase(),
    supervisorClinic: text(flock.clinicDetails),
    status: text(row.status),
    isImmutable: row.status === 'approved',
    approvedAt: row.approved_at || '',
    reviewNote: text(row.review_note),
    returnedAt: row.returned_at || '',
    createdAt: at,
    timestamp: at,
    prescription: {
      rxCode,
      farmerName: text(flock.farmerName),
      farmName: text(flock.farmName),
      district: text(flock.district),
      upazila: text(flock.upazila),
      birdType: text(flock.birdType),
      flockSize: text(flock.flockSize),
      averageWeight: text(flock.averageWeight),
      age: text(flock.age),
      complaints: Array.isArray(flock.complaints) ? flock.complaints : [],
      historyNotes,
      clinicalSigns: text(flock.clinicalSigns),
      advice: text(flock.advice),
      tests: text(flock.tests),
      followUpDate: text(flock.followUpDate),
      preparedByName: text(flock.preparedByName),
      diagnosis: text(row.diagnosis),
      bookingId: text(row.booking_id),
      farmerUserId: text(flock.farmer_user_id),
    },
    medications: medicationsOf(row),
  }
}

/**
 * The queue after a server read. The server decides the status of every draft it knows; a synced
 * draft it no longer lists (for example given to another supervisor) goes; drafts that only exist
 * on this device stay.
 */
export function mergeServerQueue(localQueue, serverRows) {
  const incoming = (Array.isArray(serverRows) ? serverRows : []).map(queueItemFromPrescription).filter(Boolean)
  const byCode = new Map(incoming.map((item) => [item.rxCode, item]))
  const kept = []
  for (const item of Array.isArray(localQueue) ? localQueue : []) {
    const fresh = byCode.get(item.rxCode)
    if (fresh) {
      byCode.delete(item.rxCode)
      kept.push(item.status === 'approved' && fresh.status === 'approved' ? { ...item, serverSynced: true } : { ...item, ...fresh })
    } else if (!item.serverSynced || item.status === 'approved') {
      kept.push(item)
    }
  }
  return [...byCode.values(), ...kept].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
}

/** The signed-in user's prescriptions: written, co-signed or received. RLS enforces the same rule. */
export async function fetchMyPrescriptions(client, userId, { limit = 60 } = {}) {
  if (!client || !isUuid(userId)) return []
  const read = (columns) => client
    .from('prescriptions')
    .select(columns)
    .or(`created_by_id.eq.${userId},supervisor_id.eq.${userId},patient_flock_data->>farmer_user_id.eq.${userId}`)
    .order('created_at', { ascending: false })
    .limit(limit)
  let { data, error } = await read(`${PRESCRIPTION_COLUMNS}, ${PRESCRIPTION_REVIEW_COLUMNS}`)
  if (error && isServerNotReadyError(error)) ({ data, error } = await read(PRESCRIPTION_COLUMNS))
  if (error) throw error
  return data || []
}

/** Prescriptions → History rows. A final one opens as the full document; a draft shows its status. */
export function rowsFromPrescriptions(list) {
  return (Array.isArray(list) ? list : []).map(queueItemFromPrescription).filter(Boolean).map((item) => {
    const approved = item.status === 'approved'
    const at = (approved && item.approvedAt) || item.createdAt
    return {
      id: `rx-${item.rxCode}`,
      kind: 'prescription',
      title: item.prescription.diagnosis,
      detail: item.medications.map((m) => m.name).join(', '),
      at,
      status: approved ? 'approved' : 'pending',
      source: 'server',
      data: {
        rxCode: item.rxCode,
        bookingId: item.prescription.bookingId,
        preparedByName: item.preparedByName,
        medications: item.medications,
        record: approved
          ? {
              ...item.prescription,
              id: item.rxCode,
              type: 'prescription',
              source: 'vet_issued',
              status: 'approved',
              vetName: item.supervisorName,
              vetDegrees: item.supervisorDegrees,
              bvcRegNo: item.supervisorRegNo,
              clinicDetails: item.supervisorClinic,
              flockType: item.prescription.birdType,
              medications: item.medications,
              timestamp: at,
            }
          : null,
      },
    }
  })
}

/** Fills what the prescription does not say with "Not stated", so no screen or print shows a default. */
export function printablePrescription(record, notStated) {
  if (!record) return null
  const say = (value) => text(value) || notStated
  return {
    ...record,
    district: say(record.district),
    flockType: say(record.flockType),
    birdType: say(record.birdType),
    farmerName: say(record.farmerName),
    advice: say(record.advice),
    medications: record.medications.map((m) => ({
      ...m,
      dosage: say(m.dosage),
      frequency: say(m.frequency),
      antibioticClass: text(m.antibioticClass) || '—',
      duration: m.duration ? [m.duration, m.durationType].filter(Boolean).join(' ') : notStated,
      withdrawal: say(m.withdrawal),
      meatWithdrawalDays: say(m.meatWithdrawalDays),
      eggWithdrawalDays: say(m.eggWithdrawalDays),
    })),
  }
}
