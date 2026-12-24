/**
 * Handbook -> Rx Builder Sync, Biomass Dose Calculator & Intern Co-Sign Queue Store
 */

import { getAllMasterMedicineEntries, mapFormulationToRxSelect } from './poultryMedicinesStore.js'
import { toDbUserRole } from './roleAccessControl.js'
import {
  assertDoctorPrescriptionAuthority,
  assertInternPrescriptionSubmissionAuthority,
  buildImmutableRxLockFields,
  isWithdrawalRequiredMedication,
} from './rxSecurityHelper.js'
import { awardVerifiedRolePoints } from './pointsStore.js'
import { incrementDoctorContributionCount } from './doctorsStore.js'
import { formatDoctorName, isUuid, isValidBookingId, writeWithBookingIdFallback } from './vetDirectory.js'
import { buildPatientFlockData, fetchMyPrescriptions, mergeServerQueue } from './prescriptionSync.js'
import { RETURN_NOTE_MAX, returnNoteError } from './internCases.js'

export const HANDBOOK_RX_PREFILL_KEY = 'poultrymedix_handbook_rx_prefill_v1'
export const SUPERVISED_RX_QUEUE_KEY = 'poultrymedix_supervised_rx_queue_v1'
export const POULTRYMEDIX_HANDBOOK_RX_SYNC_EVENT = 'poultrymedix:handbook-rx-sync'
export const POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT = 'poultrymedix:supervised-rx-updated'
export const SUPERVISED_RX_CHANNEL = 'poultrymedix_supervised_rx_sync'

let memoryQueue = []

function getLocalStorageSafe() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function getSessionStorageSafe() {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Only Registered Veterinarians (`reg_vet`) and Intern Doctors (`intern_vet`)
 * may sync disease protocols into the Digital Prescription Builder.
 */
export function canSyncHandbookToRx(role = 'FARMER') {
  const dbRole = toDbUserRole(role)
  return dbRole === 'reg_vet' || dbRole === 'intern_vet'
}

export function buildRxVerificationId(existingId = '') {
  const trimmed = String(existingId || '').trim()
  if (/^PMX-RX-[A-Z0-9-]{4,}$/i.test(trimmed)) return trimmed.toUpperCase()
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 6).toUpperCase()
    : Math.random().toString(36).slice(2, 8).toUpperCase()
  return `PMX-RX-${Date.now().toString(36).toUpperCase()}-${rand}`
}

function parseNumericMgKg(doseStr = '') {
  const match = String(doseStr || '').match(/(\d+(?:\.\d+)?)\s*mg\s*\/\s*kg/i)
  return match ? Number(match[1]) : null
}

function parseNumericDurationDays(durationStr = '') {
  const rangeMatch = String(durationStr || '').match(/(\d+)\s*[-–]\s*(\d+)/)
  if (rangeMatch) return Number(rangeMatch[2])
  const singleMatch = String(durationStr || '').match(/(\d+)/)
  return singleMatch ? Number(singleMatch[1]) : 5
}

/**
 * Computes total flock live biomass and active drug required dynamically
 * whenever flock_size or average_weight_kg changes.
 */
export function calculateFlockMedicationTotals({
  flockSize = 0,
  averageWeightKg = 0,
  doseMgKg = '',
  duration = '',
} = {}) {
  const birds = Number(flockSize)
  const avgKg = Number(averageWeightKg)
  const validFlock = Number.isFinite(birds) && birds > 0 && Number.isFinite(avgKg) && avgKg > 0
  const biomassKg = validFlock ? Number((birds * avgKg).toFixed(2)) : 0
  const mgPerKg = typeof doseMgKg === 'number' ? doseMgKg : parseNumericMgKg(doseMgKg)
  const days = typeof duration === 'number' && duration > 0 ? duration : parseNumericDurationDays(duration)

  if (!validFlock || !mgPerKg || mgPerKg <= 0) {
    return {
      hasBiomass: validFlock,
      biomassKg,
      mgPerKg: mgPerKg || null,
      days,
      dailyActiveMg: null,
      dailyActiveGm: null,
      courseActiveGm: null,
    }
  }

  const dailyActiveMg = Number((biomassKg * mgPerKg).toFixed(1))
  const dailyActiveGm = Number((dailyActiveMg / 1000).toFixed(2))
  const courseActiveGm = Number(((dailyActiveMg * days) / 1000).toFixed(2))

  return {
    hasBiomass: true,
    biomassKg,
    mgPerKg,
    days,
    dailyActiveMg,
    dailyActiveGm,
    courseActiveGm,
  }
}

function makeHandbookMedicationRows(protocolRows = []) {
  const masterEntries = getAllMasterMedicineEntries()
  return (Array.isArray(protocolRows) ? protocolRows : []).map((row, idx) => {
    const rawGen = String(row.generic || '').trim()
    const cleanGenLower = rawGen.toLowerCase()
    const masterMatch = masterEntries.find(
      (entry) =>
        entry.genericName.toLowerCase() === cleanGenLower ||
        entry.genericName.toLowerCase().includes(cleanGenLower) ||
        cleanGenLower.includes(entry.genericName.toLowerCase().split('(')[0].trim())
    )

    const mappedRoute = masterMatch
      ? mapFormulationToRxSelect(masterMatch.formulation)
      : (row.route || 'Drinking Water')
    const routeText = mappedRoute === 'Drops'
      ? 'Oral Drop'
      : (mappedRoute === 'Feed premix' ? 'Feed Mix' : (row.route || 'Drinking Water'))
    const days = parseNumericDurationDays(row.duration)

    return {
      id: `hb-med-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      categoryId: masterMatch?.categoryId || '',
      masterKey: masterMatch?.key || '',
      name: masterMatch?.tradeName || rawGen || 'Prescribed Veterinary Medicine',
      tradeName: masterMatch?.tradeName || rawGen || '',
      genericName: masterMatch?.genericName || rawGen,
      company: masterMatch?.company || '',
      packSize: Array.isArray(masterMatch?.packSizes) ? (masterMatch.packSizes[0] || '') : '',
      packSizesAvailable: Array.isArray(masterMatch?.packSizes) ? masterMatch.packSizes : [],
      approxMrpBdt: masterMatch?.approxMrpBdt || '',
      antibioticClass: masterMatch?.category || 'Veterinary Protocol',
      requiresRegisteredVetRx: masterMatch ? Boolean(masterMatch.requiresRegisteredVetRx) : isWithdrawalRequiredMedication({ genericName: rawGen }),
      generation: '2nd Gen',
      whoAwareCategory: masterMatch?.whoAwareCategory || 'Watch',
      route: routeText,
      formulation: masterMatch?.formulation || routeText,
      dosage: row.doseMgKg || masterMatch?.standardDose || '',
      suggestedDose: row.doseMgKg || masterMatch?.standardDose || '',
      frequency: 'Once daily',
      duration: /\d/.test(String(row.duration || '')) ? String(days) : '',
      durationType: 'Days',
      withdrawal: row.withdrawal || masterMatch?.withdrawalPeriod || '',
      meatWithdrawalDays: row.withdrawal || masterMatch?.withdrawalPeriod || '',
      eggWithdrawalDays: 'Check poultry label',
      importedFromHandbook: true,
    }
  })
}

export function buildHandbookRxSyncPayload({ chapter, language = 'en' }) {
  if (!chapter) return null
  const isBn = language === 'bn'
  const diagnosisTitle = isBn ? (chapter.title_bn || chapter.title_en) : chapter.title_en
  const medications = makeHandbookMedicationRows(chapter.clinical_protocol_json)
  return {
    sourceType: 'handbook',
    chapterId: chapter.id,
    chapterCategory: chapter.category || '',
    importedFromTitle: diagnosisTitle,
    diagnosis: diagnosisTitle,
    clinicalSigns: isBn ? (chapter.clinical_signs_bn || chapter.clinical_signs_en) : (chapter.clinical_signs_en || ''),
    advice: isBn ? (chapter.farmer_guidelines_bn || chapter.farmer_guidelines_en) : (chapter.farmer_guidelines_en || ''),
    medications,
    syncedAt: new Date().toISOString(),
  }
}

export function requestHandbookRxSync({ chapter, language = 'en' }) {
  const payload = buildHandbookRxSyncPayload({ chapter, language })
  if (!payload) return null
  const ss = getSessionStorageSafe()
  if (ss) {
    try {
      ss.setItem(HANDBOOK_RX_PREFILL_KEY, JSON.stringify(payload))
    } catch {
      // Ignore quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POULTRYMEDIX_HANDBOOK_RX_SYNC_EVENT, { detail: payload }))
  }
  return payload
}

export function consumeHandbookRxSync() {
  const ss = getSessionStorageSafe()
  if (!ss) return null
  try {
    const raw = ss.getItem(HANDBOOK_RX_PREFILL_KEY)
    if (!raw) return null
    ss.removeItem(HANDBOOK_RX_PREFILL_KEY)
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function readQueueRaw() {
  const storage = getLocalStorageSafe()
  if (!storage) return memoryQueue
  try {
    const raw = storage.getItem(SUPERVISED_RX_QUEUE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return memoryQueue
  }
}

function writeQueueRaw(nextList, detail = {}) {
  const trimmed = (Array.isArray(nextList) ? nextList : []).slice(0, 60)
  memoryQueue = trimmed
  const storage = getLocalStorageSafe()
  if (storage) {
    try {
      storage.setItem(SUPERVISED_RX_QUEUE_KEY, JSON.stringify(trimmed))
    } catch {
      // Keep memory mirror
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, { detail: { queue: trimmed, ...detail } }))
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(SUPERVISED_RX_CHANNEL)
        ch.postMessage({ type: 'supervised-rx-updated', ...detail })
        ch.close()
      } catch {
        // Ignore broadcast unavailability
      }
    }
  }
  return trimmed
}

export function getSupervisedRxQueue({ supervisorId = '', supervisorRegNo = '', creatorId = '' } = {}) {
  const all = readQueueRaw()
  return all.filter((item) => {
    if (creatorId && item.createdById === creatorId) return true
    if (supervisorId && item.supervisorId === supervisorId) return true
    if (supervisorRegNo && String(item.supervisorRegNo || '').toUpperCase() === String(supervisorRegNo).trim().toUpperCase()) return true
    return !creatorId && !supervisorId && !supervisorRegNo
  })
}

export function getPendingSupervisorRxList({ supervisorId = '', supervisorRegNo = '' } = {}) {
  return readQueueRaw().filter((item) => {
    if (item.status !== 'pending_approval') return false
    if (!supervisorId && !supervisorRegNo) return true
    const matchId = supervisorId && item.supervisorId === supervisorId
    const matchReg = supervisorRegNo && String(item.supervisorRegNo || '').toUpperCase() === String(supervisorRegNo).trim().toUpperCase()
    return Boolean(matchId || matchReg)
  })
}

/**
 * Reads the signed-in vet's or intern's prescriptions from the server into the queue, so drafts sent
 * from a phone or another computer show here. Offline or failed: the queue stays as it is.
 */
export async function syncSupervisedRxFromServer(supabaseClient, userId) {
  if (!supabaseClient || !isUuid(userId)) return false
  try {
    const rows = await fetchMyPrescriptions(supabaseClient, userId)
    const before = readQueueRaw()
    const next = mergeServerQueue(before, rows)
    if (JSON.stringify(next) !== JSON.stringify(before)) writeQueueRaw(next, { action: 'synced' })
    return true
  } catch {
    return false
  }
}

export async function saveInternPendingPrescription({
  supabaseClient = null,
  role = 'INTERN_VET',
  internId = '',
  internName = '',
  internUniversity = '',
  supervisorDoctor,
  manualSupervisor = false,
  manualSupervisorDetails = null,
  prescription,
  medications = [],
} = {}) {
  const isManual = Boolean(manualSupervisor)
  const manualName = String(manualSupervisorDetails?.name || supervisorDoctor?.name || '').trim()
  const manualDesig = String(manualSupervisorDetails?.designationOrg || supervisorDoctor?.clinic || '').trim()
  const manualBvc = String(manualSupervisorDetails?.bvcNo || supervisorDoctor?.regNo || '').trim().toUpperCase()
  const manualContact = String(manualSupervisorDetails?.contact || '').trim()

  assertInternPrescriptionSubmissionAuthority({
    role,
    supervisorId: supervisorDoctor?.id,
    internName: internName || prescription?.vetName,
    manualSupervisor: isManual,
    manualSupervisorName: manualName,
  })

  const hasMed = Array.isArray(medications) && medications.some((m) => String(m.name || m.tradeName || m.genericName || '').trim().length > 0)
  if (!hasMed) {
    throw new Error('At least one medication entry is required before submitting to supervisor.')
  }

  const nowIso = new Date().toISOString()
  // A draft the supervisor sent back is corrected and sent again under the same code.
  const returned = readQueueRaw().find((item) => item.status === 'draft' && item.rxCode === String(prescription?.rxCode || '').trim())
  const rxCode = returned?.rxCode || buildRxVerificationId(prescription?.rxCode)
  const resolvedInternName = String(internName || prescription?.vetName || 'Intern Veterinarian').trim()
  const resolvedSupName = isManual ? manualName : (supervisorDoctor?.name || 'Registered Veterinarian')
  const resolvedSupReg = isManual ? (manualBvc || 'PHYSICAL-SIGNATURE-REQUIRED') : String(supervisorDoctor?.regNo || '').trim().toUpperCase()
  const resolvedClinic = isManual ? (manualDesig || 'Manual Supervisor Practice') : (supervisorDoctor?.clinic || '')

  const record = {
    id: rxCode,
    rxCode,
    createdById: internId || 'intern-local-user',
    creatorRole: 'intern_vet',
    preparedByName: resolvedInternName,
    preparedByTitle: internUniversity ? `${resolvedInternName} (${internUniversity})` : resolvedInternName,
    supervisorId: isManual ? null : (supervisorDoctor?.id || null),
    manualSupervisor: isManual,
    manualSupervisorName: isManual ? manualName : '',
    manualSupervisorDesignationOrg: isManual ? manualDesig : '',
    manualSupervisorBvcNo: isManual ? manualBvc : '',
    manualSupervisorContact: isManual ? manualContact : '',
    supervisorName: resolvedSupName,
    supervisorDegrees: isManual ? manualDesig : (supervisorDoctor?.degrees || 'DVM'),
    supervisorRegNo: resolvedSupReg,
    supervisorClinic: resolvedClinic,
    status: isManual ? 'draft_manual_supervisor' : 'pending_approval',
    isImmutable: false,
    createdAt: nowIso,
    timestamp: nowIso,
    prescription: {
      ...prescription,
      rxCode,
      preparedByName: resolvedInternName,
      manualSupervisor: isManual,
      manualSupervisorName: isManual ? manualName : '',
      manualSupervisorDesignationOrg: isManual ? manualDesig : '',
      manualSupervisorBvcNo: isManual ? manualBvc : '',
      vetName: resolvedSupName,
      vetDegrees: isManual ? manualDesig : (supervisorDoctor?.degrees || prescription?.vetDegrees || 'DVM'),
      registrationNumber: resolvedSupReg,
      bvcRegNo: resolvedSupReg,
      clinicDetails: resolvedClinic,
    },
    medications: medications.map((m) => ({ ...m })),
  }

  const cleanUserUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(internId || ''))
  const cleanSupUuid = !isManual && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(supervisorDoctor?.id || ''))

  // Signed in with an in-app supervisor: the draft must reach the server, or the supervisor never
  // sees it. `sync: 'device'` tells the screen that it did not.
  if (supabaseClient && cleanUserUuid && !isManual) record.sync = 'device'
  if (supabaseClient && cleanUserUuid && cleanSupUuid) {
    let refused = ''
    try {
      const write = returned?.serverSynced
        ? (row) => supabaseClient.from('prescriptions').update(row).eq('rx_code', rxCode).select('rx_code')
        : (row) => supabaseClient.from('prescriptions').insert({ rx_code: rxCode, created_by_id: internId, creator_role: 'intern_vet', ...row })
      const { data, error } = await writeWithBookingIdFallback(write, {
        supervisor_id: supervisorDoctor.id,
        status: 'pending_approval',
        ...(isValidBookingId(prescription?.bookingId) ? { booking_id: String(prescription.bookingId).trim() } : {}),
        patient_flock_data: buildPatientFlockData({ ...record.prescription, preparedByName: resolvedInternName }),
        diagnosis: prescription?.diagnosis || 'Clinical Diagnosis',
        medications: record.medications,
      })
      if (/case_not_assigned/.test(String(error?.message || ''))) refused = 'case_not_assigned'
      if (returned?.serverSynced && !error && !(data || []).length) refused = 'rx_resend_failed'
      if (error) {
        console.warn('Supabase intern prescription sync fallback to local queue:', error.message)
      } else {
        record.sync = 'server'
        record.serverSynced = true
      }
    } catch {
      // Offline / fallback to local queue
    }
    // Keep the form open: the case is no longer this intern's, or the corrected draft did not arrive.
    if (refused || (returned?.serverSynced && record.sync !== 'server')) throw new Error(refused || 'rx_resend_failed')
  }

  const next = [record, ...readQueueRaw().filter((item) => item.id !== record.id)]
  writeQueueRaw(next, { action: 'submitted', rxCode })
  return record
}

/**
 * The supervising doctor sends an intern's draft back with a note. The intern then sees the note,
 * corrects the same prescription and sends it again. Throws an error code (lib/internCases.js).
 */
export async function returnInternRxDraft({ callApi = null, rxCode, note = '' } = {}) {
  const invalid = returnNoteError(note)
  if (invalid) throw new Error(invalid)
  const queue = readQueueRaw()
  const target = queue.find((item) => item.rxCode === rxCode)
  if (!target || target.status !== 'pending_approval') throw new Error('not_found')
  const clean = String(note).trim().slice(0, RETURN_NOTE_MAX)
  if (target.serverSynced) {
    const res = callApi ? await callApi.vetReturnInternRx(target.rxCode, clean) : { ok: false, code: 'server_not_ready' }
    if (!res.ok) throw new Error(res.code || 'network')
  }
  const updated = { ...target, status: 'draft', reviewNote: clean, returnedAt: new Date().toISOString() }
  writeQueueRaw(readQueueRaw().map((item) => (item.rxCode === target.rxCode ? updated : item)), { action: 'returned', rxCode })
  return updated
}

export async function approveAndCoSignInternRx({
  supabaseClient = null,
  role = 'REGISTERED_VET',
  doctorSession,
  rxId,
  editedPrescription = null,
  editedMedications = null,
  supervisorProfile = null,
} = {}) {
  const existingList = readQueueRaw()
  const target = existingList.find((item) => item.id === rxId || item.rxCode === rxId)
  if (!target) {
    throw new Error('Pending intern prescription record not found.')
  }
  if (target.status === 'approved') {
    throw new Error('Immutable record: this prescription has already been approved and locked.')
  }

  const supName = formatDoctorName(supervisorProfile?.full_name) || editedPrescription?.vetName || target.supervisorName || 'Registered Veterinarian'
  const supDegrees = editedPrescription?.vetDegrees || target.supervisorDegrees || 'DVM'
  const supRegNo = String(supervisorProfile?.bvc_reg_no || editedPrescription?.bvcRegNo || target.supervisorRegNo || doctorSession?.regNo || '').trim().toUpperCase()

  assertDoctorPrescriptionAuthority({
    role,
    doctorSession,
    bvcRegNo: supRegNo,
  })

  if (supervisorProfile?.id && target.createdById && supervisorProfile.id === target.createdById) {
    throw new Error('Unauthorized: interns cannot approve or co-sign their own prescriptions.')
  }

  const nowIso = new Date().toISOString()
  const finalRxData = {
    ...(target.prescription || {}),
    ...(editedPrescription || {}),
    rxCode: target.rxCode,
    vetName: supName,
    vetDegrees: supDegrees,
    bvcRegNo: supRegNo,
    registrationNumber: supRegNo,
    preparedByName: target.preparedByName,
    verifiedByName: supName,
    verifiedByRegNo: supRegNo,
    digitalSignature: `${supName} (${supRegNo}) · Co-signed over ${target.preparedByName}`,
  }
  const finalMeds = Array.isArray(editedMedications) && editedMedications.length > 0
    ? editedMedications
    : target.medications

  const baseRecord = {
    id: target.rxCode,
    rxCode: target.rxCode,
    type: 'prescription',
    source: 'vet_issued',
    status: 'approved',
    creatorRole: target.creatorRole,
    preparedByName: target.preparedByName,
    supervisorId: supervisorProfile?.id || target.supervisorId,
    bookingId: isValidBookingId(finalRxData.bookingId) ? String(finalRxData.bookingId).trim() : '',
    verifiedByName: supName,
    verifiedByDegrees: supDegrees,
    verifiedByRegNo: supRegNo,
    vetName: supName,
    vetDegrees: supDegrees,
    bvcRegNo: supRegNo,
    clinicDetails: finalRxData.clinicDetails || target.supervisorClinic || '',
    digitalSignature: finalRxData.digitalSignature,
    farmerName: finalRxData.farmerName || 'Registered Farmer',
    farmName: finalRxData.farmName || '',
    district: finalRxData.district || 'Rajshahi',
    upazila: finalRxData.upazila || '',
    flockType: finalRxData.birdType || finalRxData.flockType || 'Broiler',
    birdType: finalRxData.birdType || 'Broiler',
    flockSize: finalRxData.flockSize || '',
    averageWeight: finalRxData.averageWeight || '',
    age: finalRxData.age || '',
    diagnosis: finalRxData.diagnosis || 'Clinical Diagnosis',
    complaints: finalRxData.complaints || [],
    historyNotes: finalRxData.historyNotes || '',
    clinicalSigns: finalRxData.clinicalSigns || '',
    medications: finalMeds,
    tests: finalRxData.tests || '',
    advice: finalRxData.advice || '',
    followUpDate: finalRxData.followUpDate || '',
    timestamp: target.timestamp || nowIso,
    approvedAt: nowIso,
    formattedDate: new Date(nowIso).toLocaleString(),
  }

  const lockedRecord = buildImmutableRxLockFields({
    record: baseRecord,
    doctorSession,
  })

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(supervisorProfile?.id || ''))) {
    let result = null
    try {
      result = await writeWithBookingIdFallback(
        (row) => supabaseClient.from('prescriptions').update(row).eq('rx_code', target.rxCode).select('rx_code'),
        {
          status: 'approved',
          patient_flock_data: {
            ...buildPatientFlockData(finalRxData),
            ...(isUuid(finalRxData.farmerUserId) ? { farmer_user_id: String(finalRxData.farmerUserId) } : {}),
          },
          diagnosis: finalRxData.diagnosis || 'Clinical Diagnosis',
          medications: finalMeds,
          approved_at: nowIso,
          ...(isValidBookingId(finalRxData.bookingId) ? { booking_id: String(finalRxData.bookingId).trim() } : {}),
        },
      )
    } catch {
      // Offline: handled below
    }
    // A draft that lives on the server is approved there or not at all: never show "approved" to the
    // vet while the farmer and the intern still see a draft.
    if (target.serverSynced && (!result || result.error || !(result.data || []).length)) {
      throw new Error('rx_server_not_approved')
    }
  }

  const updatedQueueItem = {
    ...target,
    status: 'approved',
    isImmutable: true,
    approvedAt: nowIso,
    verifiedByName: supName,
    verifiedByDegrees: supDegrees,
    verifiedByRegNo: supRegNo,
    prescription: finalRxData,
    medications: finalMeds,
    lockedRecord,
  }

  const nextList = existingList.map((item) => (item.id === target.id ? updatedQueueItem : item))
  writeQueueRaw(nextList, { action: 'approved', rxCode: target.rxCode })

  // Award +5 Points to both the Intern Doctor (co-signed Rx) & the supervising Registered Vet
  try {
    await awardVerifiedRolePoints({
      supabaseClient,
      userId: target.createdById && !String(target.createdById).startsWith('intern-local') ? target.createdById : '',
      role: 'INTERN_VET',
      reason: 'intern_rx_cosigned',
      referenceId: target.rxCode,
      title: `Co-Signed Intern Rx · ${target.rxCode}`,
      detail: `${finalRxData.diagnosis || 'Clinical Rx'} · Approved by ${supName}`,
    })
  } catch {
    // Ignore local wallet fallback failure
  }

  try {
    await awardVerifiedRolePoints({
      supabaseClient,
      userId: supervisorProfile?.id || '',
      role: 'REGISTERED_VET',
      reason: 'reg_vet_rx_cosign',
      referenceId: target.rxCode,
      title: `Verified Intern Rx Co-Sign · ${target.rxCode}`,
      detail: `${target.preparedByName} · ${finalRxData.diagnosis || 'Clinical Rx'}`,
    })
    incrementDoctorContributionCount({
      doctorId: doctorSession?.doctorId,
      doctorName: supName,
      bvcRegNo: supRegNo,
    })
  } catch {
    // Ignore local wallet fallback failure
  }

  return { queueItem: updatedQueueItem, lockedRecord }
}

export function clearMemorySupervisedRxForTests() {
  memoryQueue = []
}
