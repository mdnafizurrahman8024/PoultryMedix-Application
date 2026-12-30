/**
 * Centralized Clinical Logs Store for PoultryMedix AI
 *
 * Persists all Smart Diagnoses, Prescription Scans, and Doctor-issued Digital Prescriptions
 * in localStorage under 'poultrymedix_clinical_logs', structured for future backend sync.
 */

import { getZoonoticInfo, normalizeReporterSource } from './oneHealthSurveillance.js'
import { activityFromClinicalLog, recordActivity } from './activityStore.js'

export const CLINICAL_LOGS_STORAGE_KEY = 'poultrymedix_clinical_logs'
const FULL_RESULT_LIMIT = 60
export const CLINICAL_LOGS_UPDATED_EVENT = 'poultrymedix-clinical-logs-updated'
const DEMO_BOOKINGS_PURGED_MARKER_KEY = 'poultrymedix_demo_bookings_purged_v3'

function isSeededDemoConsultation(item) {
  return typeof item?.id === 'string' && item.id.startsWith('demo-consult-')
}

/**
 * Returns the user's real consultation bookings. Earlier builds seeded two hardcoded demo
 * bookings into localStorage; they are removed once here and never re-created.
 */
export function ensureCleanConsultationBookings() {
  if (typeof window === 'undefined') return []
  try {
    const rawLogs = localStorage.getItem(CLINICAL_LOGS_STORAGE_KEY)
    const parsed = rawLogs ? JSON.parse(rawLogs) : []
    const existingList = Array.isArray(parsed) ? parsed : []
    if (localStorage.getItem(DEMO_BOOKINGS_PURGED_MARKER_KEY) !== 'done') {
      const withoutDemo = existingList.filter((item) => !isSeededDemoConsultation(item))
      if (withoutDemo.length !== existingList.length) {
        localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(withoutDemo))
      }
      localStorage.removeItem('poultrymedix_clean_demo_bookings_v2')
      localStorage.setItem(DEMO_BOOKINGS_PURGED_MARKER_KEY, 'done')
      return withoutDemo.filter((item) => item?.type === 'consultation')
    }
    return existingList.filter((item) => item?.type === 'consultation')
  } catch {
    return []
  }
}

export function cancelConsultationBookingRecord(bookingIdOrTrx) {
  if (!bookingIdOrTrx || typeof window === 'undefined') return false
  try {
    const existing = getClinicalLogs('all')
    const target = String(bookingIdOrTrx)
    const filtered = existing.filter((item) => (
      !(
        (item?.type === 'consultation' || item?.type === 'appointment') &&
        (String(item.id) === target || String(item.trxId) === target || String(item.roomCode) === target)
      )
    ))
    localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(filtered))
    window.dispatchEvent(new CustomEvent(CLINICAL_LOGS_UPDATED_EVENT, { detail: { cancelledId: target } }))
    return true
  } catch {
    return false
  }
}

function getInitialLogs() {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(CLINICAL_LOGS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    }
  } catch (err) {
    console.warn('[clinical-logs] Error reading primary clinical logs store:', err)
  }

  // Backwards compatibility migration: merge existing records from legacy keys
  const migrated = []
  try {
    // 1. From legacy diagnoses
    const legacyDiag = JSON.parse(localStorage.getItem('poultry-history-diagnoses') || '[]')
    if (Array.isArray(legacyDiag)) {
      for (const item of legacyDiag) {
        migrated.push({
          id: item.id || `diag-${item.createdAt || Date.now()}`,
          type: 'diagnosis',
          timestamp: item.createdAt ? new Date(item.createdAt).toISOString() : new Date().toISOString(),
          formattedDate: item.createdAt ? new Date(item.createdAt).toLocaleString() : new Date().toLocaleString(),
          district: item.district || '',
          primaryDisease: item.summary || item.visualResult?.label || 'Clinical Screening',
          confidencePercent: item.confidence || item.visualResult?.confidence || '—',
          inputModalities: item.files?.length ? ['image'] : ['text'],
          guidanceSummary: item.answer || '',
          breakdown: [],
          syncedToCloud: false,
        })
      }
    }

    // 2. From legacy telemedicine prescriptions
    const legacyRx = JSON.parse(localStorage.getItem('poultry-telemedicine-prescriptions') || '[]')
    if (Array.isArray(legacyRx)) {
      for (const item of legacyRx) {
        migrated.push({
          id: item.id || `rx-${Date.now()}`,
          type: 'prescription',
          source: item.source || 'vet_issued',
          timestamp: item.savedAt || new Date().toISOString(),
          formattedDate: item.savedAt ? new Date(item.savedAt).toLocaleString() : new Date().toLocaleString(),
          vetName: item.vetName || 'Registered Veterinarian',
          bvcRegNo: item.bvcRegNo || item.registrationNumber || '',
          clinicDetails: item.clinicDetails || 'Veterinary Clinical Center',
          farmerName: item.farmerName || 'Poultry Farmer',
          district: item.district || '',
          flockType: item.flockType || item.birdType || 'Broiler',
          diagnosis: item.diagnosis || 'Flock Consultation',
          medications: Array.isArray(item.medications) ? item.medications.map((m) => ({
            tradeName: m.tradeName || m.name || 'Prescribed Medicine',
            genericName: m.genericName || m.generic || m.name || '',
            antibioticClass: m.antibioticClass || m.class || '',
            generation: m.generation || '',
            dosage: m.dosage || '',
            meatWithdrawalDays: m.meatWithdrawalDays || m.withdrawal || '',
            eggWithdrawalDays: m.eggWithdrawalDays || '',
          })) : [],
          advice: item.advice || '',
          followUpDate: item.followUpDate || '',
          syncedToCloud: false,
        })
      }
    }

    // 3. From legacy consultation appointments
    const legacyAppts = JSON.parse(localStorage.getItem('poultry-telemedicine-appointments') || '[]')
    if (Array.isArray(legacyAppts)) {
      for (const item of legacyAppts) {
        migrated.push({
          id: item.id || `consult-${item.createdAt || Date.now()}`,
          type: 'consultation',
          timestamp: item.createdAt || new Date().toISOString(),
          formattedDate: item.createdAt ? new Date(item.createdAt).toLocaleString() : new Date().toLocaleString(),
          vetName: item.vetName || '',
          bvcRegNo: item.bvcRegNo || '',
          clinicDetails: item.clinicDetails || 'PoultryMedix Veterinary Consultation',
          farmerName: item.farmerName || 'Registered Farmer',
          farmName: item.farmName || '',
          district: item.district || '',
          bookingDate: item.date || '',
          bookingTime: item.time || '',
          concern: item.concern || 'General Poultry Consultation',
          amount: Number(item.amount) || 500,
          currency: item.currency || 'BDT',
          paymentMethod: item.paymentMethod || 'bkash',
          paymentMethodLabel: item.paymentMethodLabel || item.paymentMethod || 'bKash',
          paymentStatus: item.paymentStatus || 'Confirmed',
          syncedToCloud: false,
        })
      }
    }

    if (migrated.length > 0) {
      localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(migrated.slice(0, 200)))
      return migrated
    }
  } catch (migErr) {
    console.warn('[clinical-logs] Legacy log migration notice:', migErr)
  }

  return []
}

/**
 * Reads all clinical logs from storage.
 */
export function getClinicalLogs(filterType = 'all') {
  if (typeof window !== 'undefined') {
    try {
      if (localStorage.getItem(DEMO_BOOKINGS_PURGED_MARKER_KEY) !== 'done') {
        ensureCleanConsultationBookings()
      }
    } catch {
      // ignore marker check failure
    }
  }
  const all = getInitialLogs()
  if (filterType === 'all' || !filterType) return all
  return all.filter((log) => log.type === filterType)
}

/** Deletes one record from this device (History > Remove). */
export function removeClinicalLog(id) {
  const all = getInitialLogs()
  const next = all.filter((item) => String(item.id) !== String(id))
  if (next.length === all.length) return
  localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(next))
  window.dispatchEvent(new CustomEvent(CLINICAL_LOGS_UPDATED_EVENT, { detail: { removedId: String(id) } }))
}

/**
 * Appends a new structured log entry and notifies listeners.
 */
export function saveClinicalLog(entry) {
  if (!entry || typeof entry !== 'object') return null

  const id = entry.id || crypto.randomUUID()
  const timestamp = entry.timestamp || new Date().toISOString()
  const formattedDate = entry.formattedDate || new Date(timestamp).toLocaleString()

  const fullRecord = {
    id,
    timestamp,
    formattedDate,
    district: entry.district || '',
    ...entry,
  }

  try {
    const existing = getInitialLogs()
    const existingSameId = existing.find((item) => String(item.id) === String(id))
    if (existingSameId?.type === 'prescription' && existingSameId?.isImmutable === true) {
      throw new Error('Unauthorized: locked prescriptions are immutable and cannot be modified after issue.')
    }
    // Avoid exact duplicate IDs
    const filtered = existing.filter((item) => String(item.id) !== String(id))
    const updated = keepFullResults([fullRecord, ...filtered].slice(0, 300))
    try {
      localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(updated))
    } catch {
      // Fallback: omit heavy inline attachment dataUrls if storage quota is tight
      const compactRecord = Array.isArray(fullRecord.uploadedAttachments)
        ? {
            ...fullRecord,
            uploadedAttachments: fullRecord.uploadedAttachments.map((att) => ({
              ...att,
              dataUrl: '',
            })),
          }
        : fullRecord
      localStorage.setItem(
        CLINICAL_LOGS_STORAGE_KEY,
        JSON.stringify(keepFullResults([compactRecord, ...filtered].slice(0, 200), 10))
      )
    }

    // Activity & History hub (footer "History"): the same record, as one timeline item.
    const activityItem = activityFromClinicalLog(fullRecord)
    if (activityItem) recordActivity(activityItem)

    // Broadcast update event so open tabs/components re-render instantly
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CLINICAL_LOGS_UPDATED_EVENT, { detail: fullRecord }))
      window.dispatchEvent(new CustomEvent('poultrymedix-analytics-updated', { detail: fullRecord }))
    }
  } catch (err) {
    if (String(err?.message || '').includes('immutable')) {
      throw err
    }
    console.error('[clinical-logs] Failed to write log entry:', err)
  }

  return fullRecord
}

/** Only the newest diagnoses keep their whole result; older ones keep the name, level and list. */
export function keepFullResults(logs, limit = FULL_RESULT_LIMIT) {
  let seen = 0
  return logs.map((log) => {
    if (!log?.dx || (seen += 1) <= limit) return log
    const short = { ...log }
    delete short.dx
    return short
  })
}

/**
 * Saves a Smart Diagnosis log entry.
 */
export function saveDiagnosisLog({
  id,
  shedId = '',
  shedName = '',
  primaryDisease = 'Undetermined',
  primaryDiseaseBn = '',
  level = '',
  confidencePercent = '0%',
  inputModalities = ['text'],
  guidanceSummary = '',
  breakdown = [],
  district = '',
  source = 'farmer_ai',
  diseaseSlug = '',
  checkId = '',
  symptoms = '',
  dx = null,
}) {
  const zoonotic = getZoonoticInfo(primaryDisease)
  return saveClinicalLog({
    id: id || crypto.randomUUID(),
    type: 'diagnosis',
    shedId: String(shedId || ''),
    shedName: String(shedName || ''),
    source: normalizeReporterSource(source),
    reporterRole: normalizeReporterSource(source),
    district: district || '',
    primaryDisease,
    primaryDiseaseBn,
    diseaseSlug,
    checkId, // smart_diagnosis_logs.id on the server
    level,
    confidencePercent,
    inputModalities,
    guidanceSummary,
    breakdown,
    symptoms,
    ...(dx ? { dx } : {}), // the whole result, so History can open it again
    isZoonotic: zoonotic.isZoonotic,
    zoonoticSeverity: zoonotic.severity || '',
    syncedToCloud: false,
  })
}

/**
 * Saves a Field / ULO One-Health Surveillance Report.
 */
export function saveSurveillanceLog({
  id,
  district = '',
  upazila = '',
  reporterRole = 'ulo_hospital',
  reporterName = '',
  species = 'Broiler',
  disease = 'Avian Influenza',
  antibioticPrescribed = 'None / Supportive Only',
  mortalityCount = 0,
  flockSize = '',
  notes = '',
  geoPoint = null,
}) {
  const normalizedRole = normalizeReporterSource(reporterRole)
  const cleanGeoPoint = geoPoint && Number.isFinite(Number(geoPoint.lat)) && Number.isFinite(Number(geoPoint.lng))
    ? { lat: Number(geoPoint.lat), lng: Number(geoPoint.lng), jittered: Boolean(geoPoint.jittered) }
    : null
  const zoonotic = getZoonoticInfo(disease)
  const defaultReporters = {
    ulo_hospital: 'Govt. ULO Veterinary Officer',
    bvc_vet: 'BVC Registered Veterinarian',
    farmer_ai: 'Verified Poultry Farmer',
  }

  return saveClinicalLog({
    id: id || crypto.randomUUID(),
    type: 'surveillance',
    source: normalizedRole,
    reporterRole: normalizedRole,
    reporterName: String(reporterName || '').trim() || defaultReporters[normalizedRole],
    district: district || '',
    upazila: String(upazila || '').trim(),
    species: species || 'Broiler',
    disease: disease || 'Avian Influenza',
    primaryDisease: disease || 'Avian Influenza',
    antibioticPrescribed: antibioticPrescribed || 'None / Supportive Only',
    mortalityCount: Math.max(0, Number(mortalityCount) || 0),
    flockSize: flockSize ? Math.max(0, Number(flockSize) || 0) : '',
    isZoonotic: zoonotic.isZoonotic,
    zoonoticSeverity: zoonotic.severity || '',
    notes: String(notes || '').trim(),
    geoPoint: cleanGeoPoint,
    syncedToCloud: false,
  })
}

/**
 * Saves a Prescription log entry (either image scan or doctor-issued).
 */
export function savePrescriptionLog({
  id,
  source = 'image_scan',
  roomId = '',
  roomCode = '',
  shedId = '',
  shedName = '',
  vetName = '',
  vetDegrees = '',
  bvcRegNo = '',
  clinicDetails = '',
  farmerName = '',
  farmName = '',
  district = '',
  upazila = '',
  flockType = 'Broiler',
  age = '',
  flockSize = '',
  averageWeight = '',
  complaints = [],
  historyNotes = '',
  clinicalSigns = '',
  diagnosis = '',
  fileName = '',
  transcription = '',
  medications = [],
  tests = '',
  advice = '',
  followUpDate = '',
  isImmutable = false,
  lockedAt = '',
  digitalSignature = '',
  signatureDigest = '',
  purpose = '',
}) {
  return saveClinicalLog({
    id: id || crypto.randomUUID(),
    type: 'prescription',
    source,
    purpose,
    roomId: roomId || roomCode || '',
    roomCode: roomCode || roomId || '',
    shedId: String(shedId || ''),
    shedName: String(shedName || ''),
    vetName: vetName || (source === 'vet_issued' ? 'Registered Veterinarian' : 'Veterinary Prescription'),
    vetDegrees,
    bvcRegNo: bvcRegNo || (source === 'vet_issued' ? '' : ''),
    clinicDetails: clinicDetails || '',
    farmerName: farmerName || 'Flock Owner',
    farmName,
    district: district || '',
    upazila: String(upazila || ''),
    flockType: flockType || 'Broiler',
    age,
    flockSize,
    averageWeight,
    complaints: Array.isArray(complaints) ? complaints : [],
    historyNotes,
    clinicalSigns,
    diagnosis: diagnosis || (medications[0]?.tradeName ? `Prescription: ${medications[0].tradeName}` : 'Prescription Scan'),
    fileName,
    transcription,
    medications: Array.isArray(medications) ? medications : [],
    tests,
    advice,
    followUpDate,
    isImmutable: Boolean(isImmutable || source === 'vet_issued'),
    lockedAt: lockedAt || (source === 'vet_issued' ? new Date().toISOString() : ''),
    digitalSignature,
    signatureDigest,
    syncedToCloud: false,
  })
}

/** "Was the medicine given?" for a scan kept on this device: { status, birds, medicines: [{ index, days }] }. */
export function updatePrescriptionUse(id, use) {
  const log = getClinicalLogs('prescription').find((item) => item.id === id)
  if (!log || log.isImmutable) return null
  return saveClinicalLog({ ...log, medicineUse: use })
}

/**
 * Saves a Vet Consultation Booking log entry (appointment + fee record).
 */
export function saveConsultationLog({
  id,
  trxId = '',
  roomId = '',
  roomCode = '',
  doctorId = '',
  farmerId = '',
  vetName = 'Registered Veterinarian',
  vetDegrees = '',
  doctorName = '',
  bvcRegNo = '',
  clinicDetails = '',
  bookingMode = 'registered_shed',
  shedId = '',
  shedName = '',
  farmerName = 'Registered Farmer',
  farmName = '',
  district = '',
  upazila = '',
  birdType = 'Broiler',
  age = '',
  flockSize = '',
  averageWeight = '',
  bookingDate = '',
  bookingTime = '',
  concern = '',
  historyNotes = '',
  clinicalSigns = '',
  shedSummary = '',
  aiDiagnosisSummary = '',
  linkedDiagnoses = [],
  attachedPrescriptions = [],
  uploadedAttachments = [],
  paymentMethod = 'bkash',
  paymentMethodLabel = 'bKash',
  amount = 500,
  currency = 'BDT',
  paymentStatus = 'Confirmed',
  paymentId = '',
  mfsTransactionId = '',
  accountMask = '',
  doctorNotified = true,
}) {
  const resolvedDoctor = doctorName || vetName || 'Registered Veterinarian'
  const resolvedRoom = roomId || roomCode || ''
  return saveClinicalLog({
    id: id || crypto.randomUUID(),
    trxId,
    roomId: resolvedRoom,
    roomCode: resolvedRoom,
    type: 'consultation',
    doctorId,
    farmerId,
    doctorName: resolvedDoctor,
    vetName: resolvedDoctor,
    vetDegrees,
    bvcRegNo,
    clinicDetails,
    bookingMode: bookingMode === 'manual_farm' ? 'manual_farm' : 'registered_shed',
    shedId: String(shedId || ''),
    shedName: String(shedName || ''),
    farmerName: farmerName || 'Registered Farmer',
    farmName,
    district: district || '',
    upazila: String(upazila || ''),
    birdType,
    age,
    flockSize,
    averageWeight,
    bookingDate,
    bookingTime,
    date: bookingDate,
    time: bookingTime,
    concern: concern || 'Flock Consultation',
    historyNotes,
    clinicalSigns,
    shedSummary,
    aiDiagnosisSummary,
    linkedDiagnoses: Array.isArray(linkedDiagnoses) ? linkedDiagnoses : [],
    attachedPrescriptions: Array.isArray(attachedPrescriptions) ? attachedPrescriptions : [],
    uploadedAttachments: Array.isArray(uploadedAttachments) ? uploadedAttachments : [],
    paymentMethod,
    paymentMethodLabel,
    amount: Number(amount) || 500,
    currency: currency || 'BDT',
    paymentStatus,
    ...(paymentId ? { paymentId: String(paymentId), mfsTransactionId: String(mfsTransactionId || ''), accountMask, doctorNotified: Boolean(doctorNotified) } : {}),
    syncedToCloud: false,
  })
}

/**
 * Saves a verified consultation payment record under Clinical Logs > Payment History.
 */
export function savePaymentLog({
  id,
  trxId,
  gatewayTrxRef = '',
  timestamp,
  method = 'bkash',
  paymentMethodLabel = 'bKash',
  accountMask = '',
  amount = 500,
  currency = 'BDT',
  doctorName = 'Registered Veterinarian',
  bvcRegNo = '',
  clinicDetails = '',
  farmerName = 'Registered Farmer',
  farmName = '',
  district = '',
  bookingDate = '',
  bookingTime = '',
  concern = '',
  paymentMode = 'sandbox',
  status = 'Completed',
  paymentId = '',
  mfsTransactionId = '',
  senderNumber = '',
  purpose = 'telemedicine',
  verifiedAt = null,
  roomCode = '',
  upazila = '',
  workshopId = '',
}) {
  const safeTrxId = trxId || id || `PMX-TRX-${Date.now()}`
  return saveClinicalLog({
    id: id || safeTrxId,
    trxId: safeTrxId,
    gatewayTrxRef,
    type: 'payment',
    timestamp: timestamp || new Date().toISOString(),
    method,
    paymentMethod: method,
    paymentMethodLabel,
    accountMask,
    amount: Number(amount) || 500,
    currency: currency || 'BDT',
    doctorName: doctorName || 'Registered Veterinarian',
    vetName: doctorName || 'Registered Veterinarian',
    bvcRegNo,
    clinicDetails,
    farmerName: farmerName || 'Registered Farmer',
    farmName,
    district: district || '',
    bookingDate,
    bookingTime,
    concern,
    paymentMode,
    status: status || 'Completed',
    paymentStatus: status || 'Completed',
    ...(roomCode ? { roomCode } : {}),
    ...(upazila ? { upazila } : {}),
    // Personal MFS / bank payments (docs/MFS_PAYMENTS.md): server payment id, the payer's TrxID and number.
    ...(paymentId ? {
      paymentId: String(paymentId),
      mfsTransactionId: String(mfsTransactionId || ''),
      senderNumber: String(senderNumber || ''),
      purpose,
      verifiedAt,
      ...(workshopId ? { workshopId: String(workshopId) } : {}),
    } : {}),
    syncedToCloud: false,
  })
}

/** Clinical Log records (payment receipt + booking) that carry a pending MFS payment. */
export function getPendingMfsPaymentRecords() {
  return getClinicalLogs('all').filter((item) => (
    item?.paymentId
    && (item.type === 'payment' || item.type === 'consultation')
    && String(item.paymentStatus || item.status || '').toLowerCase() === 'payment pending'
  ))
}

/**
 * Applies a patch to every stored record of one MFS payment (receipt and booking), e.g. when a
 * re-check verifies it. Returns the updated records.
 */
export function updatePaymentRecordsByPaymentId(paymentId, patch = {}) {
  if (!paymentId || typeof window === 'undefined') return []
  const target = String(paymentId)
  try {
    const existing = getInitialLogs()
    const changed = []
    const next = existing.map((item) => {
      if (String(item?.paymentId || '') !== target) return item
      const updated = { ...item, ...patch }
      if (item.type === 'payment' && patch.paymentStatus) updated.status = patch.paymentStatus
      changed.push(updated)
      return updated
    })
    if (!changed.length) return []
    localStorage.setItem(CLINICAL_LOGS_STORAGE_KEY, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(CLINICAL_LOGS_UPDATED_EVENT, { detail: { paymentId: target } }))
    return changed
  } catch (err) {
    console.error('[clinical-logs] Failed to update payment records:', err)
    return []
  }
}

/**
 * Saves a completed Audio or Video consultation call session under Clinical Logs > Vet Consultations.
 */
export function saveCallSessionLog({
  id,
  bookingId = '',
  roomId = '',
  roomCode = '',
  doctorName = 'Registered Veterinarian',
  bvcRegNo = '',
  clinicDetails = '',
  callType = 'Audio',
  duration = '00:01',
  durationSeconds = 1,
  timestamp,
  farmerName = 'Registered Farmer',
  farmName = '',
  district = '',
  concern = '',
}) {
  const normalizedType = callType === 'Video' ? 'Video' : 'Audio'
  const resolvedRoomId = roomId || roomCode || bookingId || 'PMX-ROOM-LIVE'
  return saveClinicalLog({
    id: id || `call-${crypto.randomUUID()}`,
    bookingId,
    trxId: bookingId,
    roomId: resolvedRoomId,
    roomCode: resolvedRoomId,
    type: 'consultation_call',
    doctorName: doctorName || 'Registered Veterinarian',
    vetName: doctorName || 'Registered Veterinarian',
    bvcRegNo,
    clinicDetails,
    callType: normalizedType,
    duration: duration || '00:01',
    durationSeconds: Math.max(0, Number(durationSeconds) || 0),
    timestamp: timestamp || new Date().toISOString(),
    farmerName: farmerName || 'Registered Farmer',
    farmName,
    district: district || '',
    concern: concern || `${normalizedType} Telemedicine Consultation`,
    status: 'Completed',
    paymentStatus: 'Completed',
    syncedToCloud: false,
  })
}

/**
 * Exports all logs as a downloadable JSON file.
 */
export function exportLogsAsJson() {
  const logs = getClinicalLogs('all')
  const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `poultrymedix-clinical-logs-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

/**
 * Exports all logs as a downloadable CSV file for researchers and veterinarians.
 */
export function exportLogsAsCsv() {
  const logs = getClinicalLogs('all')
  const headers = [
    'Log ID',
    'Date & Time',
    'Type',
    'Source / Reporter Role',
    'District',
    'Upazila',
    'Species',
    'Primary Condition / Disease',
    'Zoonotic Risk',
    'Mortality Count',
    'Prescribed Antibiotic / Medications',
    'Withdrawal Periods (Meat / Egg)',
    'Notes & Guidance',
  ]

  const rows = logs.map((log) => {
    const meds = Array.isArray(log.medications) ? log.medications : []
    const medList = meds.length
      ? meds.map((m) => `${m.tradeName || m.name} (${m.genericName || ''})`).join('; ')
      : (log.antibioticPrescribed || '')
    const withdrawalList = meds.map((m) => `Meat: ${m.meatWithdrawalDays || '—'}, Eggs: ${m.eggWithdrawalDays || '—'}`).join('; ')
    const disease = log.disease || log.primaryDisease || log.diagnosis || ''
    const isZoonotic = Boolean(log.isZoonotic ?? getZoonoticInfo(disease).isZoonotic)

    return [
      `"${log.id || ''}"`,
      `"${log.formattedDate || log.timestamp || ''}"`,
      `"${log.type || ''}"`,
      `"${log.reporterRole || log.source || ''}"`,
      `"${log.district || 'Unspecified'}"`,
      `"${(log.upazila || '').replace(/"/g, '""')}"`,
      `"${(log.species || log.flockType || '').replace(/"/g, '""')}"`,
      `"${disease.replace(/"/g, '""')}"`,
      `"${isZoonotic ? 'ZOONOTIC RISK' : 'No'}"`,
      Number(log.mortalityCount) || 0,
      `"${medList.replace(/"/g, '""')}"`,
      `"${withdrawalList.replace(/"/g, '""')}"`,
      `"${(log.notes || log.guidanceSummary || log.advice || log.transcription || '').replace(/"/g, '""')}"`,
    ]
  })

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `poultrymedix-clinical-logs-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}
