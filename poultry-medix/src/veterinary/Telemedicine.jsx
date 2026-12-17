import { useEffect, useMemo, useRef, useState } from 'react'
import { GripHorizontal, GripVertical, Lock, Maximize2, Minimize2 } from 'lucide-react'
import Icon from '../components/Icon.jsx'
import { saveHistoryEntry, saveUnifiedLog } from './historyStore.js'
import { notifyPrescriptionDataChanged, prescriptionStorageKeys } from './prescriptionAnalytics.js'
import {
  cancelConsultationBookingRecord,
  ensureCleanConsultationBookings,
  getClinicalLogs,
  saveCallSessionLog,
  saveConsultationLog,
  savePaymentLog,
  savePrescriptionLog,
  updatePaymentRecordsByPaymentId,
  CLINICAL_LOGS_UPDATED_EVENT,
} from '../lib/clinicalLogsStore.js'
import {
  consumeTelemedicinePrefill,
  POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT,
} from '../lib/uloDirectory.js'
import {
  POULTRYMEDIX_DOCTORS_CHANNEL,
  POULTRYMEDIX_DOCTORS_UPDATED_EVENT,
  POULTRYMEDIX_SLOTS_UPDATED_EVENT,
  assertDoctorOwnership,
  filterBookingsForDoctorSession,
  findDoctorProfile,
  formatSlotTimeDisplay,
  formatVetHeaderDisplay,
  getAuthenticatedDoctorSession,
  getDoctorAvailabilitySummary,
  getDoctorLocalizedFields,
  countOpenUpcomingSlots,
  getDoctorsDirectory,
  getSlotsForDoctorDate,
  incrementDoctorContributionCount,
  incrementDoctorServiceCounter,
  lockDoctorTimeSlot,
  markSlotSessionStarted,
  releaseDoctorTimeSlot,
  resolveSelfDoctor,
  setAuthenticatedDoctorSession,
  syncVerifiedDoctorsDirectory,
  toLocaleDigits,
  upsertDoctorsDirectory,
  DEV_GUEST_DOCTOR,
} from '../lib/doctorsStore.js'
import {
  POULTRYMEDIX_POINTS_UPDATED_EVENT,
  awardVerifiedRolePoints,
  calculatePointDiscountForConsultation,
  getPointsWalletState,
  redeemRoleSyncedPoints,
} from '../lib/pointsStore.js'
import {
  getAllMasterMedicineEntries,
  getMedicineCategories,
  mapFormulationToRxSelect,
} from '../lib/poultryMedicinesStore.js'
import {
  CONSULTATION_FEE_BDT,
  PAYMENT_METHODS,
  PAYMENT_MODE,
  VETERINARY_DOCTORS,
  consumePendingCheckoutContext,
  createCallRoomCode,
  pollGatewayPaymentSession,
  processConsultationPayment,
  resolveBookingWithSandboxDefaults,
  sanitizePaymentInput,
} from '../lib/paymentAdapter.js'
import {
  POULTRYMEDIX_ROOMS_UPDATED_EVENT,
  TELEHEALTH_SIGNAL_CHANNEL,
  broadcastLivePrescription,
  dispatchDoctorBookingNotifications,
  evaluateConsultationScheduleWindow,
  getActiveRoomCalls,
  getLocalTodayDateStr,
  markRoomCallCompleted,
  openDoctorCallRoom,
} from '../lib/telehealthNotifier.js'
import { getSheds, POULTRYMEDIX_SHEDS_UPDATED_EVENT } from '../lib/shedManager.js'
import DocWatermark from '../components/DocWatermark.jsx'
import {
  BOOKING_TARGET_MODES,
  MANUAL_BIRD_TYPES,
  MAX_ATTACHMENT_COUNT,
  buildBookingFlockPayload,
  formatBytesReadable,
  getShedLinkedDiagnoses,
  getShedLinkedPrescriptions,
  normalizeBirdSpecies,
  readAttachmentAsDataUrl,
  validateHistoryAttachmentFile,
} from '../lib/bookingContextHelper.js'
import {
  DEFAULT_SPLIT_LEFT_PCT,
  clampPipPosition,
  clampSplitLeftPct,
} from '../lib/consultMediaHelper.js'
import {
  RX_MANDATORY_REGULATORY_BN,
  RX_MANDATORY_REGULATORY_EN,
  assertDoctorPrescriptionAuthority,
  assertInternPrescriptionSubmissionAuthority,
  buildImmutableRxLockFields,
  formatDualAttributionLines,
  formatManualSupervisorDraftStamp,
  isWithdrawalRequiredMedication,
} from '../lib/rxSecurityHelper.js'
import {
  POULTRYMEDIX_HANDBOOK_RX_SYNC_EVENT,
  POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT,
  SUPERVISED_RX_CHANNEL,
  approveAndCoSignInternRx,
  buildRxVerificationId,
  calculateFlockMedicationTotals,
  consumeHandbookRxSync,
  getPendingSupervisorRxList,
  saveInternPendingPrescription,
} from '../lib/supervisedRxStore.js'
import { supabase } from '../lib/supabase.js'
import { useUser } from '../context/user-context.js'
import { useLanguage } from '../context/useLanguage.js'
import {
  REAL_VETS,
  VET_DIRECTORY_REFRESH_MS,
  buildVetPrescriptionInsert,
  claimVetDirectoryEntry,
  fetchVetDirectory,
  formatDoctorName,
  getVetBadgeStatus,
  hasUpcomingBookingWithDoctor,
  isUuid,
  isValidBookingId,
  mergeVetDirectory,
  readCachedVetDirectory,
  setMyVetAvailability,
  vetRowToDoctor,
  writeWithBookingIdFallback,
} from '../lib/vetDirectory.js'
// Personal MFS / bank checkout (docs/MFS_PAYMENTS.md). The gateway checkout (PaymentCheckoutModal)
// stays in the repo, unused here, until a gateway is plugged back in.
import MfsCheckoutModal from './MfsCheckoutModal.jsx'
import {
  PAYMENT_STATUS_PENDING,
  PAYMENT_STATUS_VERIFIED,
  createBookingReference,
  isPaymentSettled,
  maskSenderNumber,
  paymentStatusKey,
  recheckMfsPayment,
  syncPendingMfsPayments,
  toMfsMethodId,
  verifiedRecordPatch,
} from '../lib/mfsPaymentsApp.js'
import { requestSignIn } from '../lib/devAccess.js'
import DigitalReceiptModal from './DigitalReceiptModal.jsx'
import ConsultationCallRoom from './ConsultationCallRoom.jsx'
import DoctorDetailsModal from './DoctorDetailsModal.jsx'
import VetDirectoryCard from './VetDirectoryCard.jsx'
import DoctorScheduleManager from './DoctorScheduleManager.jsx'
import HybridMedicationRow from './HybridMedicationRow.jsx'
import RxReviewModal from './RxReviewModal.jsx'
import { OptionalFold, StepHeader, StepNav } from '../components/StepFlow.jsx'
import './Telemedicine.css'

const VET_DIRECTORY_REFRESH_EVENT = 'poultrymedix:vet-directory-refresh'

const BANGLADESH_DISTRICTS = [
  'Rajshahi',
  'Bogura',
  'Gazipur',
  'Mymensingh',
  'Cumilla',
  'Dhaka',
  'Chattogram',
  'Sylhet',
  'Khulna',
  'Rangpur',
  'Barishal',
]

const birdTypes = ['Broiler', 'Layer', 'Sonali', 'Duck', 'Native', 'Breeder', 'Pigeon', 'Other']

const emptyPrescription = {
  vetId: VETERINARY_DOCTORS[0].id,
  vetName: VETERINARY_DOCTORS[0].name,
  vetDegrees: VETERINARY_DOCTORS[0].degrees,
  registrationNumber: VETERINARY_DOCTORS[0].regNo,
  bvcRegNo: VETERINARY_DOCTORS[0].regNo,
  clinicDetails: VETERINARY_DOCTORS[0].clinic,
  digitalSignature: `${VETERINARY_DOCTORS[0].name} (${VETERINARY_DOCTORS[0].regNo})`,
  farmerName: '',
  farmName: '',
  district: 'Rajshahi',
  upazila: '',
  age: '',
  flockSize: '',
  averageWeight: '',
  birdType: 'Broiler',
  complaints: [],
  historyNotes: '',
  clinicalSigns: '',
  diagnosis: '',
  tests: '',
  advice: '',
  followUpDate: '',
}

const emptyMedication = () => ({
  id: crypto.randomUUID(),
  categoryId: '',
  masterKey: '',
  name: '',
  tradeName: '',
  genericName: '',
  company: '',
  packSize: '',
  packSizesAvailable: [],
  approxMrpBdt: '',
  antibioticClass: 'Veterinary Antimicrobial',
  requiresRegisteredVetRx: false,
  generation: '2nd Gen',
  whoAwareCategory: 'Watch',
  route: 'Drinking Water',
  formulation: 'Drinking Water',
  dosage: '',
  suggestedDose: '',
  frequency: 'Once daily',
  duration: '',
  durationType: 'Days',
  withdrawal: '',
  meatWithdrawalDays: '',
  eggWithdrawalDays: '',
})

function Field({ label, children, className = '' }) {
  return <label className={`telemedicine-field dark:text-gray-100 ${className}`}><span>{label}</span>{children}</label>
}

function FormSection({ title, icon, children }) {
  return (
    <section className="telemedicine-form-section dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
      <h3><span className="telemedicine-section-icon"><Icon name={icon} size={17} /></span>{title}</h3>
      {children}
    </section>
  )
}

function parseShedSnapshot(shedSummary = '') {
  const text = String(shedSummary || '')
  const countMatch = text.match(/([\d,]+)\s*(?:birds|পাখি)/i)
  const speciesMatch = text.match(/\((Broiler|Layer|Sonali|Duck|Native|Desi \/ Native|Breeder|Pigeon|Other)\b/i)
  const ageMatch = text.match(/(?:Day|Week|দিন|সপ্তাহ)\s*\d+|\d+\s*(?:days?|weeks?)/i)
  return {
    flockSize: countMatch ? countMatch[1].replace(/,/g, '') : '',
    birdType: speciesMatch ? normalizeBirdSpecies(speciesMatch[1]) : '',
    age: ageMatch ? ageMatch[0] : '',
  }
}

function loadConsultationBookings() {
  ensureCleanConsultationBookings()
  const fromStore = getClinicalLogs('consultation')
  const seen = new Set()
  return fromStore.filter((item) => {
    if (!item?.id) return false
    const dedupeKey = item.roomCode || item.trxId || item.id
    if (seen.has(dedupeKey)) return false
    seen.add(dedupeKey)
    return true
  })
}

/** Tells the booked vet about a booking whose MFS payment was verified after it was held. */
async function notifyDoctorForMfsBooking(record) {
  try {
    const doc = findDoctorProfile({ id: record.doctorId, name: record.doctorName || record.vetName, regNo: record.bvcRegNo }, getDoctorsDirectory())
      || { id: record.doctorId || '', name: record.doctorName || record.vetName || '', regNo: record.bvcRegNo || '' }
    await dispatchDoctorBookingNotifications({
      receipt: record,
      doctor: doc,
      roomCode: record.roomCode,
      shedSummary: record.shedSummary,
      aiDiagnosisSummary: record.aiDiagnosisSummary,
    })
  } catch (error) {
    console.warn('[mfs] Doctor notification not sent.', error?.message || error)
  }
}

function getOrCreateFarmerClientId() {
  if (typeof window === 'undefined') return 'farmer-client'
  try {
    const key = 'poultrymedix_farmer_client_id_v1'
    const existing = localStorage.getItem(key)
    if (existing) return existing
    const fresh = `farmer-${crypto.randomUUID().slice(0, 8)}`
    localStorage.setItem(key, fresh)
    return fresh
  } catch {
    return 'farmer-client'
  }
}

export default function Telemedicine() {
  const { role, profile, isGuestPreview, isDevGuest } = useUser()
  const { t, language } = useLanguage()
  const [rxStep, setRxStep] = useState(0)
  const rxSteps = [
    { id: 'patient', label: t('rxStepPatient') },
    { id: 'diagnosis', label: t('rxStepDiagnosis') },
    { id: 'medicines', label: t('rxStepMedicines') },
    { id: 'advice', label: t('rxStepAdvice') },
    { id: 'review', label: t('rxStepReview') },
  ]
  function goToRxStep(index) {
    setRxStep(Math.max(0, Math.min(rxSteps.length - 1, index)))
    document.getElementById('prescription-builder-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const isRegisteredVet = role === 'REGISTERED_VET'
  const isInternVet = role === 'INTERN_VET'
  const canAccessRxBuilder = isRegisteredVet || isInternVet
  // The vet acting here is the signed-in vet (or the Dev Guest test identity), never a sample doctor.
  const selfDoctor = useMemo(
    () => (isRegisteredVet ? resolveSelfDoctor(profile, { isDevGuest }) : null),
    [isRegisteredVet, profile, isDevGuest]
  )
  const [initialPrefill] = useState(() => consumeTelemedicinePrefill())
  const [initialHandbookSync] = useState(() => consumeHandbookRxSync())
  const [importedGuideTitle, setImportedGuideTitle] = useState(() => initialHandbookSync?.importedFromTitle || '')
  const [prefillNotice, setPrefillNotice] = useState(() => Boolean(initialPrefill?.concern))
  const [registeredSheds, setRegisteredSheds] = useState(() => getSheds())
  const [bookingMode, setBookingMode] = useState(() => {
    const shedsNow = getSheds()
    if (initialPrefill?.shedId && shedsNow.some((s) => s.id === initialPrefill.shedId)) {
      return BOOKING_TARGET_MODES.REGISTERED_SHED
    }
    if (initialPrefill?.flockCount || initialPrefill?.birdAgeDays || shedsNow.length === 0) {
      return BOOKING_TARGET_MODES.MANUAL_FARM
    }
    return BOOKING_TARGET_MODES.REGISTERED_SHED
  })
  const [selectedShedId, setSelectedShedId] = useState(() => (
    initialPrefill?.shedId && getSheds().some((s) => s.id === initialPrefill.shedId)
      ? initialPrefill.shedId
      : (getSheds()[0]?.id || '')
  ))
  const [allDiagnosisLogs, setAllDiagnosisLogs] = useState(() => getClinicalLogs('diagnosis'))
  const [allPrescriptionLogs, setAllPrescriptionLogs] = useState(() => getClinicalLogs('prescription'))
  const [selectedHistoryRxIds, setSelectedHistoryRxIds] = useState(() => {
    const firstShed = getSheds()[0]
    if (!firstShed) return []
    return getShedLinkedPrescriptions(firstShed, getClinicalLogs('prescription')).slice(0, 3).map((rx) => rx.id)
  })
  const [uploadedAttachments, setUploadedAttachments] = useState(() => (
    Array.isArray(initialPrefill?.photos) ? initialPrefill.photos : []
  ))
  const [attachmentError, setAttachmentError] = useState('')
  const [booking, setBooking] = useState(() => {
    const today = getLocalTodayDateStr()
    const firstOpen = getDoctorAvailabilitySummary(REAL_VETS[0].id, today).todaySlots.find((s) => s.status === 'AVAILABLE')
    return {
      vetId: REAL_VETS[0].id,
      district: initialPrefill?.district && BANGLADESH_DISTRICTS.includes(initialPrefill.district)
        ? initialPrefill.district
        : 'Rajshahi',
      upazila: initialPrefill?.upazila || '',
      farmer: '',
      farm: initialPrefill?.shedName || '',
      manualBirdType: initialPrefill?.birdType ? normalizeBirdSpecies(initialPrefill.birdType) : 'Broiler',
      manualTotalBirds: initialPrefill?.flockCount || '',
      manualAgeDays: initialPrefill?.birdAgeDays || '',
      concern: initialPrefill?.concern || '',
      date: today,
      time: firstOpen?.time || '10:00',
      payment: 'bkash',
    }
  })
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [slotError, setSlotError] = useState('')
  const [clockMs, setClockMs] = useState(() => Date.now())
  const [activeRooms, setActiveRooms] = useState(() => getActiveRoomCalls())
  const [bookingMessage, setBookingMessage] = useState('')
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [checkoutBooking, setCheckoutBooking] = useState(null)
  const [checkoutBookingRef, setCheckoutBookingRef] = useState('')
  const [verifiedReceipt, setVerifiedReceipt] = useState(null)
  // Booking held while its MFS payment waits for the payment SMS (not yet a paid booking).
  const [pendingReceipt, setPendingReceipt] = useState(null)
  const [recheckingPaymentId, setRecheckingPaymentId] = useState('')
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [devVerifyBusy, setDevVerifyBusy] = useState(false)
  const [callSessionNotice, setCallSessionNotice] = useState('')
  const [vetRoomCode, setVetRoomCode] = useState('')
  const [activeVetPatient, setActiveVetPatient] = useState(null)
  const [doctorsList, setDoctorsList] = useState(() => getDoctorsDirectory())
  // The doctors farmers book: the real veterinarian directory (list_vet_directory), bundled list
  // offline / for the Dev Guest. doctorsList above stays for the vet's own profile and supervisors.
  const [vetDirectoryRows, setVetDirectoryRows] = useState(() => mergeVetDirectory(isDevGuest ? [] : readCachedVetDirectory()))
  const directoryDoctors = useMemo(() => vetDirectoryRows.map(vetRowToDoctor).filter(Boolean), [vetDirectoryRows])
  const myDirectoryEntry = useMemo(() => directoryDoctors.find((doc) => doc.isMe) || null, [directoryDoctors])
  const [availabilityBusy, setAvailabilityBusy] = useState(false)
  const [availabilityError, setAvailabilityError] = useState('')
  const [slotVersion, setSlotVersion] = useState(0)
  const [pointsRev, setPointsRev] = useState(0)
  const [, setUsePointsDiscount] = useState(false)
  const [detailsModalDoctorId, setDetailsModalDoctorId] = useState('')
  const [recentBookings, setRecentBookings] = useState(() => loadConsultationBookings())
  const [callMode, setCallMode] = useState('')
  const [splitLeftPct, setSplitLeftPct] = useState(DEFAULT_SPLIT_LEFT_PCT)
  const [isResizingSplit, setIsResizingSplit] = useState(false)
  const [isFullscreenRx, setIsFullscreenRx] = useState(false)
  const [pipPos, setPipPos] = useState(null)
  const splitWorkspaceRef = useRef(null)
  const pipPaneRef = useRef(null)
  const [prescription, setPrescription] = useState(() => {
    const activeDoc = selfDoctor || VETERINARY_DOCTORS[0]
    const isInternManualInit = role === 'INTERN_VET' && Boolean(profile?.manual_supervisor)
    return {
      ...emptyPrescription,
      rxCode: buildRxVerificationId(),
      vetId: isInternManualInit ? 'manual-supervisor' : activeDoc.id,
      vetName: isInternManualInit ? (profile?.manual_supervisor_name || activeDoc.name) : activeDoc.name,
      vetDegrees: isInternManualInit ? (profile?.manual_supervisor_designation_org || '') : activeDoc.degrees,
      registrationNumber: isInternManualInit ? (profile?.manual_supervisor_bvc_no || 'PHYSICAL-SIGNATURE-REQUIRED') : activeDoc.regNo,
      bvcRegNo: isInternManualInit ? (profile?.manual_supervisor_bvc_no || 'PHYSICAL-SIGNATURE-REQUIRED') : activeDoc.regNo,
      clinicDetails: isInternManualInit ? (profile?.manual_supervisor_designation_org || '') : activeDoc.clinic,
      digitalSignature: isInternManualInit ? '' : `${activeDoc.name} (${activeDoc.regNo})`,
      manualSupervisor: isInternManualInit,
      manualSupervisorName: isInternManualInit ? (profile?.manual_supervisor_name || '') : '',
      manualSupervisorDesignationOrg: isInternManualInit ? (profile?.manual_supervisor_designation_org || '') : '',
      manualSupervisorBvcNo: isInternManualInit ? (profile?.manual_supervisor_bvc_no || '') : '',
      district: initialPrefill?.district && BANGLADESH_DISTRICTS.includes(initialPrefill.district)
        ? initialPrefill.district
        : emptyPrescription.district,
      complaints: initialPrefill?.concern ? [initialPrefill.concern] : [],
      historyNotes: initialPrefill?.concern || '',
      diagnosis: initialHandbookSync?.diagnosis || '',
      clinicalSigns: initialHandbookSync?.clinicalSigns || '',
      advice: initialHandbookSync?.advice || '',
      preparedByName: role === 'INTERN_VET' ? (profile?.full_name || 'Intern Veterinarian') : '',
    }
  })
  const [medications, setMedications] = useState(() => (
    initialHandbookSync?.medications?.length > 0
      ? initialHandbookSync.medications
      : [emptyMedication()]
  ))
  const filledMedicineCount = medications.filter((medication) => (medication.name || medication.tradeName || medication.genericName || '').trim()).length
  const [selectedSupervisorDocId, setSelectedSupervisorDocId] = useState(() => (
    profile?.supervisor_id || VETERINARY_DOCTORS[0].id
  ))
  const [useManualSupervisor, setUseManualSupervisor] = useState(() => Boolean(profile?.manual_supervisor))
  const [manualSupName, setManualSupName] = useState(() => profile?.manual_supervisor_name || '')
  const [manualSupDesigOrg, setManualSupDesigOrg] = useState(() => profile?.manual_supervisor_designation_org || '')
  const [manualSupBvcNo, setManualSupBvcNo] = useState(() => profile?.manual_supervisor_bvc_no || '')
  const [manualSupContact, setManualSupContact] = useState(() => profile?.manual_supervisor_contact || '')
  const [editingPendingInternRx, setEditingPendingInternRx] = useState(null)
  const [supervisedRxRev, setSupervisedRxRev] = useState(0)
  const [complaintDraft, setComplaintDraft] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [rxReviewOpen, setRxReviewOpen] = useState(false)
  const [rxDeliveredRecord, setRxDeliveredRecord] = useState(null)
  const [rxSubmitting, setRxSubmitting] = useState(false)

  const selectedVet = directoryDoctors.find((doc) => doc.id === booking.vetId) || directoryDoctors[0] || VETERINARY_DOCTORS[0]
  const hasBookableVet = Boolean(selectedVet?.id)
  const detailsModalDoctor = detailsModalDoctorId
    ? (directoryDoctors.find((doc) => doc.id === detailsModalDoctorId) || null)
    : null
  // Directory doctors first, then the local profiles list, for looking up the doctor of a booking.
  const bookingDoctorPool = useMemo(() => {
    const ids = new Set(directoryDoctors.map((doc) => doc.id))
    return [...directoryDoctors, ...doctorsList.filter((doc) => !ids.has(doc.id))]
  }, [directoryDoctors, doctorsList])
  const vetBadgeById = useMemo(() => {
    void slotVersion
    void clockMs
    const today = getLocalTodayDateStr()
    const map = {}
    for (const doc of directoryDoctors) {
      map[doc.id] = getVetBadgeStatus({
        isAvailable: doc.isAvailable,
        openSlots: countOpenUpcomingSlots(doc.id),
        hasUpcomingBooking: hasUpcomingBookingWithDoctor(recentBookings, doc.id, today),
      })
    }
    return map
  }, [directoryDoctors, recentBookings, slotVersion, clockMs])

  // RBAC: Logged-in doctor strictly scoped to their own identity, schedule & queue
  const doctorSession = useMemo(() => (isRegisteredVet
    ? Object.freeze({
        isAuthenticatedDoctor: Boolean(selfDoctor),
        role: 'REGISTERED_VET',
        doctorId: selfDoctor?.id || null,
        regNo: selfDoctor?.regNo || '',
      })
    : getAuthenticatedDoctorSession(role)), [isRegisteredVet, selfDoctor, role])
  const myDoctorProfile = useMemo(
    () => (isRegisteredVet
      ? (findDoctorProfile({ id: doctorSession.doctorId, regNo: doctorSession.regNo }, doctorsList) || selfDoctor)
      : null),
    [isRegisteredVet, doctorSession, doctorsList, selfDoctor]
  )
  const myPersonalBookings = useMemo(
    () => (isRegisteredVet ? filterBookingsForDoctorSession(recentBookings, doctorSession) : []),
    [isRegisteredVet, recentBookings, doctorSession]
  )
  const activeSupervisorDoctor = useMemo(() => {
    if (isInternVet && useManualSupervisor) {
      return {
        id: 'manual-supervisor',
        name: manualSupName.trim() || 'Supervising Veterinarian',
        degrees: manualSupDesigOrg.trim() || 'Supervising Academic / Clinical Vet',
        regNo: manualSupBvcNo.trim().toUpperCase() || 'PHYSICAL-SIGNATURE-REQUIRED',
        clinic: manualSupDesigOrg.trim() || 'External / University Clinic',
      }
    }
    const matched = doctorsList.find((d) => d.id === selectedSupervisorDocId)
    return matched || doctorsList[0] || VETERINARY_DOCTORS[0]
  }, [isInternVet, useManualSupervisor, manualSupName, manualSupDesigOrg, manualSupBvcNo, doctorsList, selectedSupervisorDocId])

  const internDraftBannerStamp = useMemo(() => {
    if (isInternVet && useManualSupervisor) {
      return formatManualSupervisorDraftStamp({
        internName: profile?.full_name || prescription.preparedByName,
        manualSupervisorName: manualSupName || activeSupervisorDoctor?.name,
      })
    }
    return 'DRAFT — PENDING REGISTERED VET VERIFICATION'
  }, [isInternVet, useManualSupervisor, profile?.full_name, prescription.preparedByName, manualSupName, activeSupervisorDoctor?.name])
  const myPendingInternRxList = useMemo(() => {
    void supervisedRxRev
    if (!isRegisteredVet) return []
    return getPendingSupervisorRxList({
      supervisorId: profile?.id || myDoctorProfile?.id || '',
      supervisorRegNo: profile?.bvc_reg_no || myDoctorProfile?.regNo || '',
    })
  }, [supervisedRxRev, isRegisteredVet, profile?.id, profile?.bvc_reg_no, myDoctorProfile?.id, myDoctorProfile?.regNo])

  const selectedShed = useMemo(
    () => registeredSheds.find((s) => s.id === selectedShedId) || null,
    [registeredSheds, selectedShedId]
  )
  const linkedShedDiagnoses = useMemo(
    () => (bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED && selectedShed
      ? getShedLinkedDiagnoses(selectedShed, allDiagnosisLogs)
      : []),
    [bookingMode, selectedShed, allDiagnosisLogs]
  )
  const shedMatchedRxIdSet = useMemo(() => {
    if (!selectedShed) return new Set()
    return new Set(getShedLinkedPrescriptions(selectedShed, allPrescriptionLogs).map((r) => String(r.id)))
  }, [selectedShed, allPrescriptionLogs])
  const sortedPrescriptionsForPicker = useMemo(() => {
    const list = allPrescriptionLogs.slice(0, 15)
    if (bookingMode !== BOOKING_TARGET_MODES.REGISTERED_SHED || !selectedShed) return list
    return [...list].sort((a, b) => {
      const aMatch = shedMatchedRxIdSet.has(String(a.id)) ? 0 : 1
      const bMatch = shedMatchedRxIdSet.has(String(b.id)) ? 0 : 1
      return aMatch - bMatch
    })
  }, [allPrescriptionLogs, bookingMode, selectedShed, shedMatchedRxIdSet])

  const currentFlockPayload = useMemo(() => buildBookingFlockPayload({
    mode: bookingMode,
    selectedShed,
    manualInput: {
      upazila: booking.upazila,
      farmName: booking.farm,
      birdType: booking.manualBirdType,
      totalBirds: booking.manualTotalBirds,
      ageDays: booking.manualAgeDays,
    },
    attachedRxIds: selectedHistoryRxIds,
    uploadedFiles: uploadedAttachments,
    allDiagnoses: allDiagnosisLogs,
    allPrescriptions: allPrescriptionLogs,
    language,
  }), [
    bookingMode,
    selectedShed,
    booking.upazila,
    booking.farm,
    booking.manualBirdType,
    booking.manualTotalBirds,
    booking.manualAgeDays,
    selectedHistoryRxIds,
    uploadedAttachments,
    allDiagnosisLogs,
    allPrescriptionLogs,
    language,
  ])

  const medicineCategories = useMemo(() => getMedicineCategories(), [])
  const masterMedicineIndex = useMemo(() => {
    const map = new Map()
    getAllMasterMedicineEntries().forEach((entry) => map.set(entry.key, entry))
    return map
  }, [])

  const activePaidBooking = useMemo(() => {
    if (verifiedReceipt) return verifiedReceipt
    return recentBookings.find((item) => item?.trxId && item?.roomCode && isPaymentSettled(item?.paymentStatus)) || null
  }, [verifiedReceipt, recentBookings])

  const activeRoomCode = activePaidBooking?.roomCode || createCallRoomCode(activePaidBooking?.trxId || '')
  const activeBookingDoctor = useMemo(() => {
    const docName = activePaidBooking?.doctorName || activePaidBooking?.vetName
    return findDoctorProfile({ id: activePaidBooking?.doctorId, name: docName, regNo: activePaidBooking?.bvcRegNo }, bookingDoctorPool) || selectedVet
  }, [activePaidBooking, bookingDoctorPool, selectedVet])

  const scheduleStatus = useMemo(
    () => evaluateConsultationScheduleWindow(activePaidBooking?.bookingDate, activePaidBooking?.bookingTime, clockMs),
    [activePaidBooking?.bookingDate, activePaidBooking?.bookingTime, clockMs]
  )
  const farmerRoomSignal = activeRooms[activeRoomCode] || null
  const isDoctorCallingFarmer = farmerRoomSignal?.status === 'DOCTOR_CALLING'
  const isRoomCompleted = farmerRoomSignal?.status === 'COMPLETED'
  const farmerPointsBalance = useMemo(() => {
    void pointsRev
    return getPointsWalletState({ userId: profile?.id || '', role }).total
  }, [pointsRev, profile?.id, role])

  const pointDiscountQuote = useMemo(() => calculatePointDiscountForConsultation({
    pointsBalance: farmerPointsBalance,
    feeBdt: CONSULTATION_FEE_BDT,
    // The MFS checkout charges the fee the server expects, so the points discount is off for now.
    enabled: false,
  }), [farmerPointsBalance])
  const farmerCanJoinCall = Boolean(
    activePaidBooking &&
    scheduleStatus.isWithinWindow &&
    isDoctorCallingFarmer &&
    !isRoomCompleted
  )
  const canStartCall = isRegisteredVet ? Boolean(vetRoomCode || myPersonalBookings[0]?.roomCode) : farmerCanJoinCall

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [])

  // Real doctor directory: verified registered vets from Supabase, plus the signed-in vet's own
  // row (or the Dev Guest test vet on the local dev server). No sample doctors.
  useEffect(() => {
    let active = true
    const localDoctor = selfDoctor || (isDevGuest ? DEV_GUEST_DOCTOR : null)
    if (localDoctor) {
      upsertDoctorsDirectory([localDoctor])
      if (selfDoctor) {
        try {
          setAuthenticatedDoctorSession({ doctorId: selfDoctor.id, regNo: selfDoctor.regNo })
        } catch {
          // Session stays unset; this screen uses selfDoctor directly
        }
      }
    }
    syncVerifiedDoctorsDirectory(supabase).then((list) => {
      if (active) setDoctorsList(list)
    })
    return () => { active = false }
  }, [selfDoctor, isDevGuest])

  // Veterinarian directory: on open, on window focus / tab return, and every 60 s while visible.
  useEffect(() => {
    let cancelled = false
    async function refresh() {
      const { rows } = await fetchVetDirectory(supabase, { isDevGuest })
      if (!cancelled) setVetDirectoryRows(rows)
    }
    function onVisible() {
      if (document.visibilityState === 'visible') refresh()
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(VET_DIRECTORY_REFRESH_EVENT, refresh)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') refresh()
    }, VET_DIRECTORY_REFRESH_MS)
    return () => {
      cancelled = true
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(VET_DIRECTORY_REFRESH_EVENT, refresh)
      window.clearInterval(timer)
    }
  }, [isDevGuest])

  // A verified registered vet links their directory card once per session (by BVC number).
  useEffect(() => {
    if (!isRegisteredVet || isDevGuest || !isUuid(profile?.id) || !profile?.is_verified) return
    const flagKey = `poultrymedix_vet_claim_${profile.id}`
    try {
      if (window.sessionStorage.getItem(flagKey)) return
      window.sessionStorage.setItem(flagKey, '1')
    } catch {
      // sessionStorage unavailable: claim anyway (the RPC is idempotent)
    }
    claimVetDirectoryEntry(supabase).then((claimedId) => {
      if (claimedId) window.dispatchEvent(new CustomEvent(VET_DIRECTORY_REFRESH_EVENT))
    })
  }, [isRegisteredVet, isDevGuest, profile?.id, profile?.is_verified])

  useEffect(() => {
    function syncDoctorsOnly() {
      setDoctorsList(getDoctorsDirectory())
      setSlotVersion((v) => v + 1)
    }
    function syncSlotsOnly() {
      setSlotVersion((v) => v + 1)
    }
    function syncPointsOnly() {
      setPointsRev((r) => r + 1)
    }
    function syncShedsOnly() {
      const nextSheds = getSheds()
      setRegisteredSheds(nextSheds)
      setSelectedShedId((prev) => (prev && nextSheds.some((s) => s.id === prev) ? prev : (nextSheds[0]?.id || '')))
    }
    function syncBookings() {
      setRecentBookings(loadConsultationBookings())
      setAllDiagnosisLogs(getClinicalLogs('diagnosis'))
      setAllPrescriptionLogs(getClinicalLogs('prescription'))
      setActiveRooms(getActiveRoomCalls())
      syncShedsOnly()
      syncDoctorsOnly()
    }
    function syncRoomsOnly() {
      setActiveRooms(getActiveRoomCalls())
    }
    function handlePrefillReferral(event) {
      const detail = event?.detail || consumeTelemedicinePrefill()
      if (!detail) return
      const nextConcern = String(detail.concern || '').trim()
      const nextDistrict = detail.district && BANGLADESH_DISTRICTS.includes(detail.district) ? detail.district : ''
      const nextUpazila = String(detail.upazila || '').trim()
      const nextPhotos = Array.isArray(detail.photos) ? detail.photos : []
      if (detail.shedId) {
        const shedsNow = getSheds()
        if (shedsNow.some((s) => s.id === detail.shedId)) {
          setBookingMode(BOOKING_TARGET_MODES.REGISTERED_SHED)
          setSelectedShedId(detail.shedId)
        }
      } else if (detail.flockCount || detail.birdAgeDays || detail.birdType) {
        setBookingMode(BOOKING_TARGET_MODES.MANUAL_FARM)
      }
      if (nextPhotos.length > 0) {
        setUploadedAttachments((prev) => {
          const existingIds = new Set(prev.map((p) => p.id))
          return [...nextPhotos.filter((p) => !existingIds.has(p.id)), ...prev].slice(0, MAX_ATTACHMENT_COUNT)
        })
      }
      if (nextConcern || nextDistrict || nextUpazila || detail.flockCount || detail.birdAgeDays || detail.birdType) {
        setBooking((prev) => ({
          ...prev,
          ...(nextConcern ? { concern: nextConcern } : {}),
          ...(nextDistrict ? { district: nextDistrict } : {}),
          ...(nextUpazila ? { upazila: nextUpazila } : {}),
          ...(detail.birdType ? { manualBirdType: normalizeBirdSpecies(detail.birdType) } : {}),
          ...(detail.flockCount ? { manualTotalBirds: String(detail.flockCount) } : {}),
          ...(detail.birdAgeDays ? { manualAgeDays: String(detail.birdAgeDays) } : {}),
        }))
        setPrescription((prev) => ({
          ...prev,
          ...(nextDistrict ? { district: nextDistrict } : {}),
          ...(detail.diagnosis ? { diagnosis: detail.diagnosis } : {}),
          ...(detail.symptoms ? { clinicalSigns: detail.symptoms } : {}),
          ...(detail.flockCount ? { flockSize: String(detail.flockCount) } : {}),
          ...(detail.birdAgeDays ? { age: `Day ${detail.birdAgeDays}` } : {}),
          complaints: nextConcern && !prev.complaints.includes(nextConcern)
            ? [nextConcern, ...prev.complaints]
            : prev.complaints,
        }))
        if (nextConcern) setPrefillNotice(true)
      }
    }
    function handleHandbookRxSync(event) {
      const payload = event?.detail || consumeHandbookRxSync()
      if (!payload) return
      setRxDeliveredRecord(null)
      setEditingPendingInternRx(null)
      setRxStep(2)
      setImportedGuideTitle(payload.importedFromTitle || '')
      setPrescription((prev) => ({
        ...prev,
        rxCode: prev.rxCode || buildRxVerificationId(),
        diagnosis: payload.diagnosis || prev.diagnosis,
        clinicalSigns: payload.clinicalSigns || prev.clinicalSigns,
        advice: payload.advice || prev.advice,
      }))
      if (Array.isArray(payload.medications) && payload.medications.length > 0) {
        setMedications(payload.medications)
      }
      setSaveMessage('')
      setSaveError('')
    }
    function syncSupervisedQueue() {
      setSupervisedRxRev((rev) => rev + 1)
    }

    let bc = null
    let docsBc = null
    let supRxBc = null
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(TELEHEALTH_SIGNAL_CHANNEL)
      bc.onmessage = (event) => {
        if (event.data?.type === 'booking-alert' && event.data.roomCode) {
          setVetRoomCode(event.data.roomCode)
          syncBookings()
        } else if (event.data?.type === 'doctor-room-status') {
          syncRoomsOnly()
        }
      }
      docsBc = new BroadcastChannel(POULTRYMEDIX_DOCTORS_CHANNEL)
      docsBc.onmessage = syncDoctorsOnly
      supRxBc = new BroadcastChannel(SUPERVISED_RX_CHANNEL)
      supRxBc.onmessage = syncSupervisedQueue
    }

    window.addEventListener(CLINICAL_LOGS_UPDATED_EVENT, syncBookings)
    window.addEventListener(POULTRYMEDIX_ROOMS_UPDATED_EVENT, syncRoomsOnly)
    window.addEventListener(POULTRYMEDIX_DOCTORS_UPDATED_EVENT, syncDoctorsOnly)
    window.addEventListener(POULTRYMEDIX_SLOTS_UPDATED_EVENT, syncSlotsOnly)
    window.addEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncShedsOnly)
    window.addEventListener('storage', syncBookings)
    window.addEventListener(POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT, handlePrefillReferral)
    window.addEventListener(POULTRYMEDIX_HANDBOOK_RX_SYNC_EVENT, handleHandbookRxSync)
    window.addEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, syncSupervisedQueue)
    window.addEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, syncPointsOnly)
    return () => {
      if (bc) bc.close()
      if (docsBc) docsBc.close()
      if (supRxBc) supRxBc.close()
      window.removeEventListener(CLINICAL_LOGS_UPDATED_EVENT, syncBookings)
      window.removeEventListener(POULTRYMEDIX_ROOMS_UPDATED_EVENT, syncRoomsOnly)
      window.removeEventListener(POULTRYMEDIX_DOCTORS_UPDATED_EVENT, syncDoctorsOnly)
      window.removeEventListener(POULTRYMEDIX_SLOTS_UPDATED_EVENT, syncSlotsOnly)
      window.removeEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncShedsOnly)
      window.removeEventListener('storage', syncBookings)
      window.removeEventListener(POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT, handlePrefillReferral)
      window.removeEventListener(POULTRYMEDIX_HANDBOOK_RX_SYNC_EVENT, handleHandbookRxSync)
      window.removeEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, syncSupervisedQueue)
      window.removeEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, syncPointsOnly)
    }
  }, [])

  // Keep "Payment pending" bookings in step with the server: the payment SMS can arrive after the
  // checkout was closed. Also tells the vet about bookings verified elsewhere (Clinical Log re-check).
  useEffect(() => {
    let cancelled = false
    async function syncPendingPayments() {
      const verifiedIds = await syncPendingMfsPayments()
      if (cancelled) return
      const toNotify = getClinicalLogs('consultation').filter((item) => (
        item?.paymentId && isPaymentSettled(item.paymentStatus) && item.doctorNotified === false
      ))
      for (const record of toNotify) {
        updatePaymentRecordsByPaymentId(record.paymentId, { doctorNotified: true })
        await notifyDoctorForMfsBooking(record)
      }
      if (cancelled || (!verifiedIds.length && !toNotify.length)) return
      setRecentBookings(loadConsultationBookings())
      setPendingReceipt((current) => (current && verifiedIds.includes(String(current.paymentId)) ? null : current))
      setBookingMessage(t('mfsBackgroundVerified'))
    }
    syncPendingPayments()
    window.addEventListener('focus', syncPendingPayments)
    const timer = window.setInterval(syncPendingPayments, 60_000)
    return () => {
      cancelled = true
      window.removeEventListener('focus', syncPendingPayments)
      window.clearInterval(timer)
    }
  }, [t])

  // Auto-sync when returning to app from a same-tab external gateway / wallet redirect
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const returnedSessionId = url.searchParams.get('pmx_session')
    if (!returnedSessionId) return

    const pending = consumePendingCheckoutContext()
    if (pending?.returnView === 'blueprint') return

    url.searchParams.delete('pmx_session')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)

    let cancelled = false
    pollGatewayPaymentSession({
      sessionId: returnedSessionId,
      isLocalFallback: Boolean(pending?.isLocalFallback),
    }).then((poll) => {
      if (cancelled) return
      if (poll.ok && poll.status === 'COMPLETED' && poll.receipt) {
        const roomCode = poll.receipt.roomCode || createCallRoomCode(poll.receipt.trxId)
        const shedsSnapshot = getSheds()
        const returnedMode = pending?.bookingMode || (shedsSnapshot.length > 0 ? BOOKING_TARGET_MODES.REGISTERED_SHED : BOOKING_TARGET_MODES.MANUAL_FARM)
        const returnedShed = shedsSnapshot.find((s) => s.id === pending?.shedId) || shedsSnapshot[0] || null
        const flockSnap = buildBookingFlockPayload({
          mode: returnedMode,
          selectedShed: returnedMode === BOOKING_TARGET_MODES.REGISTERED_SHED ? returnedShed : null,
          manualInput: pending?.manualInput || {},
          attachedRxIds: pending?.attachedRxIds || [],
          uploadedFiles: pending?.uploadedFiles || [],
          allDiagnoses: getClinicalLogs('diagnosis'),
          allPrescriptions: getClinicalLogs('prescription'),
          language,
        })
        const enriched = {
          ...poll.receipt,
          roomCode,
          roomId: roomCode,
          bookingMode: flockSnap.bookingMode,
          shedId: flockSnap.shedId,
          shedName: flockSnap.shedName,
          upazila: flockSnap.upazila,
          birdType: flockSnap.birdType,
          age: flockSnap.age,
          flockSize: flockSnap.flockSize,
          shedSummary: flockSnap.shedSummary,
          aiDiagnosisSummary: flockSnap.aiDiagnosisSummary,
          linkedDiagnoses: flockSnap.linkedDiagnoses,
          attachedPrescriptions: flockSnap.attachedPrescriptions,
          uploadedAttachments: flockSnap.uploadedAttachments,
        }
        setVerifiedReceipt(enriched)
        savePaymentLog({ ...enriched, status: 'Completed' })
        saveConsultationLog({
          id: `consult-${enriched.id}`,
          ...enriched,
          currency: 'BDT',
          paymentStatus: 'Completed',
        })
        setBookingMessage(language === 'bn'
          ? `${enriched.doctorName}-এর সাথে পেমেন্ট (${enriched.trxId}) সিঙ্ক ও সম্পন্ন হয়েছে!`
          : `Payment synced & verified (${enriched.trxId}) with ${enriched.doctorName}!`)
        setReceiptModalOpen(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [language])

  function updateBooking(field, value) {
    setBooking((current) => ({ ...current, [field]: value }))
    setSlotError('')
    setBookingMessage('')
    setVerifiedReceipt(null)
    setCallSessionNotice('')
  }

  function updatePrescription(field, value) {
    if (rxDeliveredRecord?.isImmutable) return
    setPrescription((current) => ({ ...current, [field]: value }))
  }

  function patchMedication(id, patchObj) {
    if (rxDeliveredRecord?.isImmutable) return
    setMedications((current) => current.map((medication) => (
      medication.id === id ? { ...medication, ...patchObj } : medication
    )))
  }

  function applyMasterMedicineToRow(id, entryKey) {
    if (rxDeliveredRecord?.isImmutable) return
    const entry = masterMedicineIndex.get(entryKey)
    if (!entry) return
    const mappedRoute = mapFormulationToRxSelect(entry.formulation)
    setMedications((current) => current.map((medication) => (
      medication.id === id
        ? {
            ...medication,
            categoryId: entry.categoryId || medication.categoryId,
            masterKey: entryKey,
            name: entry.tradeName,
            tradeName: entry.tradeName,
            genericName: entry.genericName,
            antibioticClass: entry.category,
            requiresRegisteredVetRx: Boolean(entry.requiresRegisteredVetRx),
            whoAwareCategory: entry.whoAwareCategory,
            route: mappedRoute === 'Drops' ? 'Oral Drop' : (mappedRoute === 'Feed premix' ? 'Feed Mix' : 'Drinking Water'),
            formulation: entry.formulation || mappedRoute,
            dosage: entry.standardDose,
            suggestedDose: entry.standardDose,
            withdrawal: entry.withdrawalPeriod || '0 days',
            meatWithdrawalDays: entry.withdrawalPeriod || '0 days',
            company: entry.company,
            packSize: Array.isArray(entry.packSizes) ? (entry.packSizes[0] || '') : '',
            packSizesAvailable: Array.isArray(entry.packSizes) ? entry.packSizes : [],
            approxMrpBdt: entry.approxMrpBdt,
          }
        : medication
    )))
  }

  function addComplaint() {
    const complaint = complaintDraft.trim()
    if (!complaint || prescription.complaints.some((item) => item.toLocaleLowerCase() === complaint.toLocaleLowerCase())) return
    updatePrescription('complaints', [...prescription.complaints, complaint])
    setComplaintDraft('')
  }

  function scrollToUnifiedWorkspace(targetId = 'pmx-unified-vet-workspace') {
    window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  function handleSwitchBookingMode(nextMode) {
    setBookingMode(nextMode)
    setSlotError('')
    setBookingMessage('')
    if (nextMode === BOOKING_TARGET_MODES.REGISTERED_SHED) {
      const targetShed = registeredSheds.find((s) => s.id === selectedShedId) || registeredSheds[0] || null
      if (targetShed) {
        setSelectedShedId(targetShed.id)
        setSelectedHistoryRxIds(
          getShedLinkedPrescriptions(targetShed, allPrescriptionLogs).slice(0, 3).map((r) => r.id)
        )
      }
    } else {
      setSelectedHistoryRxIds([])
    }
  }

  function handleSelectRegisteredShed(nextShedId) {
    setSelectedShedId(nextShedId)
    setSlotError('')
    setBookingMessage('')
    const targetShed = registeredSheds.find((s) => s.id === nextShedId) || null
    if (targetShed) {
      setSelectedHistoryRxIds(
        getShedLinkedPrescriptions(targetShed, allPrescriptionLogs).slice(0, 3).map((r) => r.id)
      )
    } else {
      setSelectedHistoryRxIds([])
    }
  }

  function toggleHistoryRx(rxId) {
    const key = String(rxId)
    setSelectedHistoryRxIds((prev) => (
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key].slice(0, 5)
    ))
  }

  async function handleHistoryAttachmentUpload(event) {
    setAttachmentError('')
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return

    let currentCount = uploadedAttachments.length
    const accepted = []
    for (const file of files) {
      if (currentCount >= MAX_ATTACHMENT_COUNT) {
        setAttachmentError(t('bookingAttachmentLimitError', { max: MAX_ATTACHMENT_COUNT }))
        break
      }
      const validation = validateHistoryAttachmentFile(file, language)
      if (!validation.ok) {
        setAttachmentError(validation.error)
        continue
      }
      try {
        const dataUrl = await readAttachmentAsDataUrl(file)
        accepted.push({
          id: crypto.randomUUID(),
          fileName: validation.cleanName,
          mimeType: validation.mimeType,
          sizeBytes: validation.sizeBytes,
          dataUrl,
        })
        currentCount += 1
      } catch {
        setAttachmentError(t('bookingAttachmentReadError'))
      }
    }
    if (accepted.length > 0) {
      setUploadedAttachments((prev) => [...prev, ...accepted].slice(0, MAX_ATTACHMENT_COUNT))
    }
  }

  function resolveBookingPayloadWithTarget(rawBooking) {
    const farmOverride = bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED && selectedShed
      ? sanitizePaymentInput(selectedShed.name, 120)
      : sanitizePaymentInput(rawBooking.farm, 120) || (
        sanitizePaymentInput(rawBooking.upazila, 80)
          ? `${sanitizePaymentInput(rawBooking.upazila, 80)} Farm`
          : (PAYMENT_MODE === 'sandbox' ? '' : (language === 'bn' ? 'অনিবন্ধিত খামার' : 'Unregistered Farm'))
      )
    const prepared = {
      ...rawBooking,
      farm: farmOverride,
    }
    return resolveBookingWithSandboxDefaults(prepared)
  }

  function loadBookingIntoPrescription(appt, callTypeToStart = '') {
    if (!doctorSession.isAuthenticatedDoctor) return
    const matchedDoc = myDoctorProfile || findDoctorProfile(
      { id: doctorSession.doctorId, regNo: doctorSession.regNo },
      doctorsList
    ) || VETERINARY_DOCTORS[0]
    assertDoctorOwnership(doctorSession, matchedDoc.id)

    const parsedShed = parseShedSnapshot(appt.shedSummary)
    const resolvedRoom = appt.roomCode || appt.roomId || createCallRoomCode(appt.trxId || appt.id)
    const candidateBird = normalizeBirdSpecies(appt.birdType || parsedShed.birdType || 'Broiler')
    const resolvedBirdType = birdTypes.includes(candidateBird) ? candidateBird : 'Broiler'

    setVetRoomCode(resolvedRoom)
    setActiveVetPatient({ ...appt, roomCode: resolvedRoom })
    setRxDeliveredRecord(null)
    setSaveError('')
    setPrescription((current) => ({
      ...current,
      vetId: matchedDoc.id,
      vetName: matchedDoc.name,
      vetDegrees: matchedDoc.degrees,
      registrationNumber: matchedDoc.regNo,
      bvcRegNo: matchedDoc.regNo,
      clinicDetails: matchedDoc.clinic,
      digitalSignature: `${matchedDoc.name} (${matchedDoc.regNo})`,
      bookingId: isValidBookingId(appt.trxId) ? appt.trxId : '',
      farmerUserId: isUuid(appt.farmerUserId) ? appt.farmerUserId : '',
      farmerName: appt.farmerName || '',
      farmName: appt.farmName || appt.shedName || '',
      district: appt.district || 'Rajshahi',
      upazila: appt.upazila || '',
      birdType: resolvedBirdType,
      age: appt.age || parsedShed.age || '',
      flockSize: appt.flockSize || parsedShed.flockSize || '',
      averageWeight: appt.averageWeight || '',
      complaints: appt.concern ? [appt.concern] : [],
      historyNotes: appt.historyNotes || appt.concern || '',
      clinicalSigns: appt.clinicalSigns || appt.aiDiagnosisSummary || appt.concern || '',
      diagnosis: appt.diagnosis || '',
    }))
    if (callTypeToStart) {
      markSlotSessionStarted({
        doctorId: matchedDoc.id,
        date: appt.bookingDate,
        time: appt.bookingTime,
        doctorSession,
      })
      const normalizedType = callTypeToStart === 'audio' ? 'audio' : 'video'
      openDoctorCallRoom({ roomCode: resolvedRoom, doctor: matchedDoc, callType: normalizedType })
      setActiveRooms(getActiveRoomCalls())
      setCallMode(normalizedType)
      scrollToUnifiedWorkspace('pmx-unified-vet-workspace')
    } else {
      scrollToUnifiedWorkspace('prescription-builder-heading')
    }
    setSaveMessage(language === 'bn'
      ? `রোগীর পূর্ণ তথ্য ও ডাক্তার প্রোফাইল লোড হয়েছে: ${appt.farmerName || 'Farmer'} (${resolvedRoom})`
      : `Loaded consultation & auto-filled Dx/Flock info: ${appt.farmerName || 'Farmer'} (${resolvedRoom})`)
  }

  function validateBookingFormReady({ skipConsent = false, skipManualRequired = false } = {}) {
    if (!hasBookableVet) {
      setSlotError(t('emptyVetDirectory'))
      return false
    }
    if (selectedVet.isAvailable === false) {
      setSlotError(t('vetNotTakingBookingsNote'))
      return false
    }
    if (!skipConsent && !consentAccepted) {
      setSlotError(t('telemedicineConsentRequiredError'))
      return false
    }
    if (bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED && !selectedShed) {
      setSlotError(t('bookingNoRegisteredShedError'))
      return false
    }
    if (!skipManualRequired && PAYMENT_MODE === 'live' && bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM) {
      const birdCountNum = Number(booking.manualTotalBirds)
      if (!sanitizePaymentInput(booking.farmer, 120) || !sanitizePaymentInput(booking.concern, 300) || !Number.isFinite(birdCountNum) || birdCountNum <= 0) {
        setSlotError(t('bookingManualRequiredError'))
        return false
      }
    }
    const todayStr = getLocalTodayDateStr()
    if (!booking.date || booking.date < todayStr) {
      setSlotError(t('bookingPastSlotError'))
      return false
    }
    const slots = getSlotsForDoctorDate(booking.vetId, booking.date, todayStr)
    const targetSlot = slots.find((s) => s.time === booking.time)
    if (!targetSlot || targetSlot.status !== 'AVAILABLE') {
      setSlotError(t('slotAlreadyLockedError'))
      return false
    }
    setSlotError('')
    return true
  }

  function openCheckoutModal(event) {
    event.preventDefault()
    if (isGuestPreview) {
      requestSignIn('telemedicine')
      return
    }
    if (!validateBookingFormReady()) return
    const resolved = resolveBookingPayloadWithTarget(booking)
    const cleanFarmer = sanitizePaymentInput(resolved.farmer, 120)
    const cleanFarm = sanitizePaymentInput(resolved.farm, 120)
    const cleanConcern = sanitizePaymentInput(resolved.concern, 300)
    if (!cleanFarmer || !cleanFarm || !cleanConcern) return
    setCallMode('')
    setCheckoutBooking(resolved)
    setCheckoutBookingRef(createBookingReference())
    setPendingReceipt(null)
    setCheckoutOpen(true)
  }

  /** Receipt record for a personal MFS / bank payment (same fields as the gateway receipt). */
  function buildMfsReceipt(payment, status) {
    const resolved = checkoutBooking || resolveBookingPayloadWithTarget(booking)
    const ref = payment?.bookingId || checkoutBookingRef || createBookingReference()
    const methodId = toMfsMethodId(payment?.method) || 'bkash'
    const createdIso = payment?.createdAt || new Date().toISOString()
    const roomCode = createCallRoomCode(ref)
    return {
      id: ref,
      trxId: ref,
      roomCode,
      roomId: roomCode,
      timestamp: createdIso,
      formattedDate: new Date(createdIso).toLocaleString(language === 'bn' ? 'bn-BD' : 'en-BD'),
      method: methodId,
      paymentMethod: methodId,
      paymentMethodLabel: t(`mfsMethod_${methodId}`),
      accountMask: maskSenderNumber(payment?.senderNumber, methodId),
      senderNumber: payment?.senderNumber || '',
      mfsTransactionId: payment?.transactionId || '',
      paymentId: payment?.id || '',
      amount: payment?.amountBdt || CONSULTATION_FEE_BDT,
      currency: 'BDT',
      doctorId: selectedVet.id,
      doctorName: selectedVet.name,
      vetName: selectedVet.name,
      bvcRegNo: selectedVet.regNo,
      clinicDetails: selectedVet.clinic,
      farmerName: sanitizePaymentInput(resolved.farmer, 120),
      farmName: sanitizePaymentInput(resolved.farm, 120),
      district: sanitizePaymentInput(resolved.district, 60),
      bookingDate: resolved.date,
      bookingTime: resolved.time,
      concern: sanitizePaymentInput(resolved.concern, 300),
      paymentMode: 'mfs',
      provider: 'personal-mfs',
      purpose: 'telemedicine',
      verifiedAt: payment?.verifiedAt || null,
      status,
      paymentStatus: status,
    }
  }

  function handleMfsPending(payment) {
    handlePaymentVerified(buildMfsReceipt(payment, PAYMENT_STATUS_PENDING), { openReceiptModal: false })
  }

  function handleMfsVerified(payment, { wasPending = false } = {}) {
    if (wasPending && payment?.id) {
      promotePendingBooking(payment, { openReceiptModal: true })
      return
    }
    handlePaymentVerified(buildMfsReceipt(payment, PAYMENT_STATUS_VERIFIED), { openReceiptModal: true })
  }

  /** A held booking whose payment is now verified: update the stored records and tell the vet. */
  async function promotePendingBooking(payment, { openReceiptModal = false } = {}) {
    const paymentId = String(payment?.id || '')
    if (!paymentId) return
    const updated = updatePaymentRecordsByPaymentId(paymentId, { ...verifiedRecordPatch(payment), doctorNotified: true })
    const consult = updated.find((item) => item.type === 'consultation')
    const base = pendingReceipt?.paymentId === paymentId ? pendingReceipt : (consult || updated[0] || null)
    setRecentBookings(loadConsultationBookings())
    if (!base) return
    const verified = {
      ...base,
      ...verifiedRecordPatch(payment),
      status: PAYMENT_STATUS_VERIFIED,
      paymentStatus: PAYMENT_STATUS_VERIFIED,
      paymentMethodLabel: base.paymentMethodLabel,
    }
    if (pendingReceipt?.paymentId === paymentId) setPendingReceipt(null)
    setCheckoutOpen(false)
    setVerifiedReceipt(verified)
    setBookingMessage(t('mfsBookingNowVerified', { ref: verified.trxId, doctor: verified.doctorName || verified.vetName }))
    if (openReceiptModal) setReceiptModalOpen(true)
    if (consult) await notifyDoctorForMfsBooking(consult)
  }

  async function handleRecheckPendingBooking(item) {
    if (!item?.paymentId || recheckingPaymentId) return
    setRecheckingPaymentId(item.paymentId)
    try {
      const outcome = await recheckMfsPayment(item.paymentId)
      if (outcome.state === 'verified') {
        await promotePendingBooking(outcome.payment || { id: item.paymentId }, { openReceiptModal: false })
      } else {
        setBookingMessage(outcome.state === 'pending' ? t('mfsStillPending', { ref: item.trxId }) : t('mfsRecheckFailedNote', { ref: item.trxId }))
      }
    } finally {
      setRecheckingPaymentId('')
    }
  }

  async function handleQuickDevVerifyAndOpen() {
    if (PAYMENT_MODE !== 'sandbox' || devVerifyBusy) return
    if (!validateBookingFormReady({ skipConsent: true, skipManualRequired: true })) return
    setSlotError('')
    setDevVerifyBusy(true)
    try {
      const resolved = resolveBookingPayloadWithTarget(booking)
      const methodMeta = PAYMENT_METHODS.find((m) => m.id === resolved.payment) || PAYMENT_METHODS[0]
      const result = await processConsultationPayment({
        booking: resolved,
        doctor: selectedVet,
        methodLabel: t(methodMeta.labelKey),
        amountBdt: pointDiscountQuote.finalFeeBdt,
        isQuickSandbox: true,
        language,
        fields: {},
      })
      if (result.ok) {
        await handlePaymentVerified(result.receipt, {
          openReceiptModal: true,
        })
      }
    } finally {
      setDevVerifyBusy(false)
    }
  }

  async function handlePaymentVerified(receipt, options = { openReceiptModal: true }) {
    const roomCode = receipt.roomCode || createCallRoomCode(receipt.trxId)
    const flockSnap = currentFlockPayload
    const {
      bookingMode: snapMode,
      shedId,
      shedName,
      upazila,
      birdType,
      age,
      flockSize,
      shedSummary,
      aiDiagnosisSummary,
      linkedDiagnoses,
      attachedPrescriptions,
      uploadedAttachments: snapAttachments,
    } = flockSnap
    const matchedDoc = findDoctorProfile({ id: selectedVet.id, name: receipt.doctorName, regNo: receipt.bvcRegNo }, bookingDoctorPool) || selectedVet
    const farmerClientId = getOrCreateFarmerClientId()

    const lockResult = lockDoctorTimeSlot({
      doctorId: matchedDoc.id,
      date: receipt.bookingDate || booking.date,
      time: receipt.bookingTime || booking.time,
      farmerId: farmerClientId,
      farmerUserId: isUuid(profile?.id) ? profile.id : '',
      farmerName: receipt.farmerName,
      bookingId: receipt.trxId,
    })

    if (!lockResult.ok) {
      setCheckoutOpen(false)
      setSlotError(lockResult.error || t('slotAlreadyLockedError'))
      return
    }
    const paymentStatus = receipt.paymentStatus || 'Completed'
    const isPaymentPending = paymentStatus === PAYMENT_STATUS_PENDING
    setSlotVersion((v) => v + 1)

    let redeemedPointsCount = 0
    let appliedDiscountBdt = 0
    if (pointDiscountQuote.applied && pointDiscountQuote.pointsToRedeem > 0) {
      try {
        await redeemRoleSyncedPoints({
          supabaseClient: supabase,
          userId: profile?.id || '',
          role: 'FARMER',
          amount: pointDiscountQuote.pointsToRedeem,
          reason: 'telemedicine_fee_discount',
          referenceId: receipt.trxId,
          title: `Telemedicine Fee Discount · ${matchedDoc?.name || receipt.doctorName}`,
          detail: `-৳ ${pointDiscountQuote.discountBdt} on ${receipt.trxId}`,
          language,
        })
        redeemedPointsCount = pointDiscountQuote.pointsToRedeem
        appliedDiscountBdt = pointDiscountQuote.discountBdt
        setUsePointsDiscount(false)
      } catch {
        // Keep base receipt safely if balance shifted before checkout finished
      }
    }

    const enrichedReceipt = {
      ...receipt,
      amount: receipt.amount ?? pointDiscountQuote.finalFeeBdt,
      originalAmount: pointDiscountQuote.originalFeeBdt,
      pointsRedeemed: redeemedPointsCount,
      discountAppliedBdt: appliedDiscountBdt,
      doctorId: matchedDoc?.id || selectedVet.id,
      farmerId: farmerClientId,
      farmerUserId: isUuid(profile?.id) ? profile.id : '',
      vetDegrees: matchedDoc?.degrees || selectedVet.degrees,
      roomCode,
      roomId: roomCode,
      bookingMode: snapMode,
      shedId,
      shedName,
      farmName: shedName || receipt.farmName || flockSnap.farmName,
      upazila,
      birdType,
      age,
      flockSize,
      historyNotes: receipt.concern,
      clinicalSigns: aiDiagnosisSummary || receipt.concern,
      shedSummary,
      aiDiagnosisSummary,
      linkedDiagnoses,
      attachedPrescriptions,
      uploadedAttachments: snapAttachments,
    }
    if (isPaymentPending) {
      // The checkout stays open on "Waiting for the payment SMS"; the slot is held meanwhile.
      setPendingReceipt(enrichedReceipt)
    } else {
      setCheckoutOpen(false)
      setVerifiedReceipt(enrichedReceipt)
    }
    setCallSessionNotice('')

    try {
      savePaymentLog({
        id: enrichedReceipt.id,
        trxId: enrichedReceipt.trxId,
        gatewayTrxRef: enrichedReceipt.gatewayTrxRef,
        timestamp: enrichedReceipt.timestamp,
        method: enrichedReceipt.method,
        paymentMethodLabel: enrichedReceipt.paymentMethodLabel,
        accountMask: enrichedReceipt.accountMask,
        amount: enrichedReceipt.amount,
        doctorName: enrichedReceipt.doctorName,
        bvcRegNo: enrichedReceipt.bvcRegNo,
        clinicDetails: enrichedReceipt.clinicDetails,
        farmerName: enrichedReceipt.farmerName,
        farmName: enrichedReceipt.farmName,
        district: enrichedReceipt.district,
        upazila,
        bookingDate: enrichedReceipt.bookingDate,
        bookingTime: enrichedReceipt.bookingTime,
        concern: enrichedReceipt.concern,
        paymentMode: enrichedReceipt.paymentMode,
        roomCode,
        status: paymentStatus,
        paymentId: enrichedReceipt.paymentId || '',
        mfsTransactionId: enrichedReceipt.mfsTransactionId || '',
        senderNumber: enrichedReceipt.senderNumber || '',
        purpose: 'telemedicine',
        verifiedAt: enrichedReceipt.verifiedAt || null,
      })

      saveConsultationLog({
        id: `consult-${enrichedReceipt.id}`,
        trxId: enrichedReceipt.trxId,
        roomId: roomCode,
        roomCode,
        doctorId: matchedDoc?.id || selectedVet.id,
        farmerId: farmerClientId,
        farmerUserId: isUuid(profile?.id) ? profile.id : '',
        doctorName: enrichedReceipt.doctorName,
        vetName: enrichedReceipt.doctorName,
        vetDegrees: matchedDoc?.degrees || selectedVet.degrees,
        bvcRegNo: enrichedReceipt.bvcRegNo,
        clinicDetails: enrichedReceipt.clinicDetails,
        bookingMode: snapMode,
        shedId,
        shedName,
        farmerName: enrichedReceipt.farmerName,
        farmName: enrichedReceipt.farmName,
        district: enrichedReceipt.district,
        upazila,
        birdType,
        age,
        flockSize,
        bookingDate: enrichedReceipt.bookingDate,
        bookingTime: enrichedReceipt.bookingTime,
        concern: enrichedReceipt.concern,
        historyNotes: enrichedReceipt.concern,
        clinicalSigns: aiDiagnosisSummary || enrichedReceipt.concern,
        shedSummary,
        aiDiagnosisSummary,
        linkedDiagnoses,
        attachedPrescriptions,
        uploadedAttachments: snapAttachments,
        amount: enrichedReceipt.amount,
        currency: 'BDT',
        paymentMethod: enrichedReceipt.method,
        paymentMethodLabel: enrichedReceipt.paymentMethodLabel,
        paymentStatus,
        paymentId: enrichedReceipt.paymentId || '',
        mfsTransactionId: enrichedReceipt.mfsTransactionId || '',
        accountMask: enrichedReceipt.accountMask || '',
        doctorNotified: !isPaymentPending,
      })

      saveHistoryEntry('appointment', {
        id: `consult-${enrichedReceipt.id}`,
        trxId: enrichedReceipt.trxId,
        roomCode,
        createdAt: enrichedReceipt.timestamp,
        date: enrichedReceipt.bookingDate,
        time: enrichedReceipt.bookingTime,
        vetName: enrichedReceipt.doctorName,
        doctorName: enrichedReceipt.doctorName,
        bvcRegNo: enrichedReceipt.bvcRegNo,
        clinicDetails: enrichedReceipt.clinicDetails,
        farmerName: enrichedReceipt.farmerName,
        farmName: enrichedReceipt.farmName,
        district: enrichedReceipt.district,
        upazila,
        concern: enrichedReceipt.concern,
        shedSummary,
        aiDiagnosisSummary,
        amount: enrichedReceipt.amount,
        currency: 'BDT',
        paymentMethod: enrichedReceipt.method,
        paymentMethodLabel: enrichedReceipt.paymentMethodLabel,
        paymentStatusKey: isPaymentPending ? 'mfsStatusPending' : 'historyBookingConfirmed',
      })
      setRecentBookings(loadConsultationBookings())

      setUploadedAttachments([])
      if (isPaymentPending) {
        setBookingMessage(t('mfsBookingHeldPending', { ref: enrichedReceipt.trxId, doctor: enrichedReceipt.doctorName }))
        return
      }

      await dispatchDoctorBookingNotifications({
        receipt: enrichedReceipt,
        doctor: selectedVet,
        roomCode,
        shedSummary,
        aiDiagnosisSummary,
      })

      setBookingMessage(language === 'bn'
        ? `${enrichedReceipt.doctorName}-এর সাথে বুকিং ও পেমেন্ট (${enrichedReceipt.trxId}) নিশ্চিত হয়েছে! নির্ধারিত সময়ে (${enrichedReceipt.bookingDate} · ${enrichedReceipt.bookingTime}) চিকিৎসক রুম ${roomCode}-এ কল শুরু করবেন।`
        : `Payment verified (${enrichedReceipt.trxId}) with ${enrichedReceipt.doctorName}. Wait in Room ${roomCode} at your scheduled slot (${enrichedReceipt.bookingDate} · ${enrichedReceipt.bookingTime}); the veterinarian will initiate the call.`)
      if (options.openReceiptModal !== false) {
        setReceiptModalOpen(true)
      }
    } catch (error) {
      console.error('Unable to save verified booking to clinical logs.', error)
      setBookingMessage(t('mockBookingSaveFailed', { payment: receipt.paymentMethodLabel }))
    }
  }

  function handleFarmerCancelBooking(item) {
    const roomSignal = activeRooms[item.roomCode]
    const sessionStarted = Boolean(roomSignal?.status === 'DOCTOR_CALLING' || roomSignal?.status === 'COMPLETED')
    const docMatch = findDoctorProfile({ id: item.doctorId, name: item.doctorName || item.vetName, regNo: item.bvcRegNo }, bookingDoctorPool) || { id: item.doctorId || '' }
    const release = releaseDoctorTimeSlot({
      doctorId: docMatch.id,
      date: item.bookingDate,
      time: item.bookingTime,
      actorId: item.farmerId || getOrCreateFarmerClientId(),
      actorRole: 'FARMER',
      sessionStartedOverride: sessionStarted,
    })
    if (!release.ok && release.code === 'SESSION_ALREADY_STARTED') {
      setSlotError(release.error)
      return
    }
    cancelConsultationBookingRecord(item.id)
    setRecentBookings(loadConsultationBookings())
    setSlotVersion((v) => v + 1)
    if (verifiedReceipt?.id === item.id || verifiedReceipt?.trxId === item.trxId) {
      setVerifiedReceipt(null)
    }
    setBookingMessage(
      language === 'bn'
        ? `বুকিং বাতিল করা হয়েছে এবং স্লট (${item.bookingDate} • ${item.bookingTime}) পুনরায় উন্মুক্ত হয়েছে।`
        : `Booking cancelled and time slot (${item.bookingDate} • ${item.bookingTime}) released for other farmers.`
    )
  }

  function handleVetInitiateDirectCall(mode) {
    if (!doctorSession.isAuthenticatedDoctor) return
    const targetAppt = activeVetPatient || myPersonalBookings[0]
    if (!targetAppt) return
    const matchedDoc = myDoctorProfile || findDoctorProfile(
      { id: doctorSession.doctorId, regNo: doctorSession.regNo },
      doctorsList
    ) || VETERINARY_DOCTORS[0]
    assertDoctorOwnership(doctorSession, matchedDoc.id)

    const targetRoom = vetRoomCode || targetAppt.roomCode || 'PMX-ROOM-LIVE'
    markSlotSessionStarted({
      doctorId: matchedDoc.id,
      date: targetAppt.bookingDate,
      time: targetAppt.bookingTime,
      doctorSession,
    })
    setVetRoomCode(targetRoom)
    openDoctorCallRoom({ roomCode: targetRoom, doctor: matchedDoc, callType: mode })
    setActiveRooms(getActiveRoomCalls())
    setCallMode(mode)
    scrollToUnifiedWorkspace('pmx-unified-vet-workspace')
  }

  useEffect(() => {
    if (!isFullscreenRx || !pipPos) return undefined
    function handleWindowResize() {
      const rect = pipPaneRef.current?.getBoundingClientRect()
      setPipPos((prev) => (prev
        ? clampPipPosition({
            x: prev.x,
            y: prev.y,
            width: rect?.width || 330,
            height: rect?.height || 250,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          })
        : null))
    }
    window.addEventListener('resize', handleWindowResize)
    return () => window.removeEventListener('resize', handleWindowResize)
  }, [isFullscreenRx, pipPos])

  function handleSplitDragStart(event) {
    if (event.button && event.button !== 0) return
    event.preventDefault()
    const container = splitWorkspaceRef.current
    if (!container) return
    setIsResizingSplit(true)

    function onPointerMove(moveEvent) {
      const rect = container.getBoundingClientRect()
      if (!rect.width) return
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100
      setSplitLeftPct(clampSplitLeftPct(pct))
    }

    function onPointerUp() {
      setIsResizingSplit(false)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }

  function handleSplitKeyDown(event) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSplitLeftPct((prev) => clampSplitLeftPct(prev - 2))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setSplitLeftPct((prev) => clampSplitLeftPct(prev + 2))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setSplitLeftPct(DEFAULT_SPLIT_LEFT_PCT)
    }
  }

  function handlePipDragStart(event) {
    if (event.button && event.button !== 0) return
    event.preventDefault()
    const pane = pipPaneRef.current
    if (!pane) return
    const rect = pane.getBoundingClientRect()
    const offsetX = event.clientX - rect.left
    const offsetY = event.clientY - rect.top

    function onPointerMove(moveEvent) {
      setPipPos(clampPipPosition({
        x: moveEvent.clientX - offsetX,
        y: moveEvent.clientY - offsetY,
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }))
    }

    function onPointerUp() {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }

  function handleEndCall(sessionInfo) {
    setCallMode('')
    setIsFullscreenRx(false)
    setPipPos(null)
    const doctorForSession = isRegisteredVet
      ? findDoctorProfile(
          { id: prescription.vetId, name: prescription.vetName, regNo: prescription.bvcRegNo || prescription.registrationNumber },
          doctorsList
        )
      : activeBookingDoctor

    const resolvedDoctorObj = {
      id: doctorForSession?.id || VETERINARY_DOCTORS[0].id,
      name: (isRegisteredVet ? prescription.vetName : doctorForSession?.name) || VETERINARY_DOCTORS[0].name,
      regNo: (isRegisteredVet ? (prescription.bvcRegNo || prescription.registrationNumber) : doctorForSession?.regNo) || VETERINARY_DOCTORS[0].regNo,
      clinic: (isRegisteredVet ? prescription.clinicDetails : doctorForSession?.clinic) || VETERINARY_DOCTORS[0].clinic,
    }

    const resolvedRoomId =
      sessionInfo.roomId ||
      sessionInfo.roomCode ||
      verifiedReceipt?.roomCode ||
      activePaidBooking?.roomCode ||
      vetRoomCode ||
      activeVetPatient?.roomCode ||
      'PMX-ROOM-LIVE'

    if (isRegisteredVet && resolvedRoomId !== 'PMX-ROOM-LIVE') {
      markRoomCallCompleted(resolvedRoomId)
      setActiveRooms(getActiveRoomCalls())
    }

    // Ending a call does not count a case: a case is counted once, when the final prescription of the
    // booking is sent (persistFinalizedPrescription / server trigger).

    if (isRegisteredVet) {
      awardVerifiedRolePoints({
        supabaseClient: supabase,
        userId: profile?.id || '',
        role: 'REGISTERED_VET',
        reason: 'telemedicine_consultation_completed',
        referenceId: activeVetPatient?.trxId || resolvedRoomId,
        title: `Completed Telemedicine Consult · ${resolvedRoomId}`,
        detail: `${resolvedDoctorObj.name} · ${sessionInfo.duration}`,
        language,
      }).catch(() => {})
      setDoctorsList(incrementDoctorContributionCount({
        doctorId: resolvedDoctorObj.id,
        doctorName: resolvedDoctorObj.name,
        bvcRegNo: resolvedDoctorObj.regNo,
      }))
    }

    saveCallSessionLog({
      bookingId: verifiedReceipt?.trxId || activePaidBooking?.trxId || activeVetPatient?.trxId || resolvedRoomId,
      roomId: resolvedRoomId,
      roomCode: resolvedRoomId,
      doctorName: resolvedDoctorObj.name,
      bvcRegNo: resolvedDoctorObj.regNo,
      clinicDetails: resolvedDoctorObj.clinic,
      callType: sessionInfo.callType,
      duration: sessionInfo.duration,
      durationSeconds: sessionInfo.durationSeconds,
      timestamp: sessionInfo.timestamp,
      farmerName: verifiedReceipt?.farmerName || activePaidBooking?.farmerName || activeVetPatient?.farmerName || sanitizePaymentInput(booking.farmer, 120) || prescription.farmerName || 'Registered Farmer',
      farmName: verifiedReceipt?.farmName || activePaidBooking?.farmName || activeVetPatient?.farmName || sanitizePaymentInput(booking.farm, 120) || prescription.farmName,
      district: booking.district || prescription.district || 'Rajshahi',
      concern: verifiedReceipt?.concern || activePaidBooking?.concern || activeVetPatient?.concern || sanitizePaymentInput(booking.concern, 300) || prescription.diagnosis || 'Flock Consultation',
    })

    setCallSessionNotice(language === 'bn'
      ? `${resolvedDoctorObj.name} (${resolvedDoctorObj.regNo})-এর সাথে ${sessionInfo.callType === 'Video' ? 'ভিডিও' : 'অডিও'} কল [${resolvedRoomId}] (${sessionInfo.duration}) সম্পন্ন ও লগ করা হয়েছে।`
      : `${sessionInfo.callType} consultation with ${resolvedDoctorObj.name} [${resolvedRoomId}] (${sessionInfo.duration}) logged.`)
  }

  async function handleToggleMyAvailability(nextAvailable) {
    if (!myDirectoryEntry || availabilityBusy) return
    setAvailabilityBusy(true)
    setAvailabilityError('')
    // Show the change at once; the refetch below brings the server value.
    setVetDirectoryRows((rows) => rows.map((row) => (row.id === myDirectoryEntry.id ? { ...row, is_available: nextAvailable } : row)))
    const result = await setMyVetAvailability(supabase, nextAvailable)
    if (!result.ok) setAvailabilityError(t('vetAvailabilitySaveError'))
    window.dispatchEvent(new CustomEvent(VET_DIRECTORY_REFRESH_EVENT))
    setAvailabilityBusy(false)
  }

  function printPrescription() {
    document.body.dataset.printPrescription = 'true'
    const cleanPrintState = () => {
      delete document.body.dataset.printPrescription
      window.removeEventListener('afterprint', cleanPrintState)
    }
    window.addEventListener('afterprint', cleanPrintState)
    window.print()
    window.setTimeout(cleanPrintState, 2000)
  }

  function handleOpenRxReview() {
    setSaveMessage('')
    setSaveError('')
    try {
      if (isInternVet) {
        assertInternPrescriptionSubmissionAuthority({
          role,
          supervisorId: activeSupervisorDoctor?.id,
          internName: profile?.full_name || prescription.preparedByName || prescription.vetName,
          manualSupervisor: useManualSupervisor,
          manualSupervisorName: manualSupName,
        })
      } else {
        assertDoctorPrescriptionAuthority({
          role,
          doctorSession,
          bvcRegNo: prescription.bvcRegNo || prescription.registrationNumber,
        })
      }
    } catch (authErr) {
      setSaveError(authErr.message)
      return
    }
    const hasMedicineEntry = medications.some((m) => (
      String(m.name || m.tradeName || m.genericName || '').trim().length > 0
    ))
    if (!hasMedicineEntry) {
      setSaveError(t('rxNeedOneMedicationError'))
      return
    }
    setRxReviewOpen(true)
  }

  function loadPendingInternRxIntoBuilder(item) {
    if (!item) return
    setEditingPendingInternRx(item)
    setRxDeliveredRecord(null)
    setRxStep(4)
    setImportedGuideTitle('')
    setSaveMessage('')
    setSaveError('')
    const activeDoc = myDoctorProfile || VETERINARY_DOCTORS[0]
    setPrescription({
      ...emptyPrescription,
      ...(item.prescription || {}),
      rxCode: item.rxCode,
      preparedByName: item.preparedByName,
      vetId: activeDoc.id,
      vetName: profile?.full_name || activeDoc.name,
      vetDegrees: activeDoc.degrees,
      registrationNumber: profile?.bvc_reg_no || activeDoc.regNo,
      bvcRegNo: profile?.bvc_reg_no || activeDoc.regNo,
      clinicDetails: profile?.clinic_details || activeDoc.clinic,
    })
    if (Array.isArray(item.medications) && item.medications.length > 0) {
      setMedications(item.medications.map((m) => ({ ...m })))
    }
    scrollToUnifiedWorkspace('pmx-rx-right-pane')
  }

  function handleResetForNewRx() {
    const activeDoc = myDoctorProfile || VETERINARY_DOCTORS[0]
    setRxDeliveredRecord(null)
    setRxStep(0)
    setEditingPendingInternRx(null)
    setImportedGuideTitle('')
    setRxReviewOpen(false)
    setSaveMessage('')
    setSaveError('')
    setMedications([emptyMedication()])
    setPrescription({
      ...emptyPrescription,
      rxCode: buildRxVerificationId(),
      vetId: activeDoc.id,
      vetName: isInternVet ? (activeSupervisorDoctor?.name || activeDoc.name) : activeDoc.name,
      vetDegrees: isInternVet ? (activeSupervisorDoctor?.degrees || activeDoc.degrees) : activeDoc.degrees,
      registrationNumber: isInternVet ? (activeSupervisorDoctor?.regNo || activeDoc.regNo) : activeDoc.regNo,
      bvcRegNo: isInternVet ? (activeSupervisorDoctor?.regNo || activeDoc.regNo) : activeDoc.regNo,
      clinicDetails: isInternVet ? (activeSupervisorDoctor?.clinic || activeDoc.clinic) : activeDoc.clinic,
      digitalSignature: `${activeDoc.name} (${activeDoc.regNo})`,
      bookingId: '',
      farmerUserId: '',
      preparedByName: isInternVet ? (profile?.full_name || 'Intern Veterinarian') : '',
    })
  }

  async function persistFinalizedPrescription(structuredPrescription, formattedMeds, { insertOnServer = false } = {}) {
    const nowIso = structuredPrescription.timestamp || new Date().toISOString()
    const activeRoom = vetRoomCode || activeVetPatient?.roomCode || ''
    const matchedDoc = findDoctorProfile(
      { id: prescription.vetId, name: structuredPrescription.vetName, regNo: structuredPrescription.bvcRegNo },
      doctorsList
    ) || { ...VETERINARY_DOCTORS[0], id: prescription.vetId || '' }
    savePrescriptionLog(structuredPrescription)
    broadcastLivePrescription({ roomCode: activeRoom, prescription: structuredPrescription })
    // Local count (Dev Guest simulation): once per booking id; resending / editing never adds.
    setDoctorsList(incrementDoctorServiceCounter({
      doctorId: matchedDoc.id,
      doctorName: structuredPrescription.vetName,
      bvcRegNo: structuredPrescription.bvcRegNo,
      bookingId: structuredPrescription.bookingId,
    }))

    // Server copy of a registered vet's final prescription. The server counts the booking once
    // (vet_completed_cases); a failure keeps the local flow as it is.
    if (insertOnServer && !isDevGuest) {
      const row = buildVetPrescriptionInsert({
        rxCode: structuredPrescription.rxCode,
        vetUserId: profile?.id,
        bookingId: structuredPrescription.bookingId,
        farmerUserId: structuredPrescription.farmerUserId,
        record: structuredPrescription,
        medications: formattedMeds,
      })
      if (row) {
        try {
          const { error } = await writeWithBookingIdFallback((payload) => supabase.from('prescriptions').insert(payload), row)
          if (error) console.warn('[rx] Prescription kept on this device:', error.message || error)
        } catch {
          // Offline: the local record stands
        }
      }
    }
    window.dispatchEvent(new CustomEvent(VET_DIRECTORY_REFRESH_EVENT))

    const stored = JSON.parse(localStorage.getItem('poultry-telemedicine-prescriptions') || '[]')
    const legacyRecord = { ...structuredPrescription, savedAt: nowIso }
    localStorage.setItem('poultry-telemedicine-prescriptions', JSON.stringify([legacyRecord, ...(Array.isArray(stored) ? stored : [])].slice(0, 100)))
    saveUnifiedLog('FARMER_PRESCRIPTION', legacyRecord)

    const analyticsRecord = {
      ...legacyRecord,
      source: 'consult',
      medications: formattedMeds.map((m) => ({
        ...m,
        generic: m.genericName,
        tradeName: m.tradeName,
        company: m.company || 'Registered Veterinary Pharmaceuticals',
      })),
    }
    const analyticsRecords = JSON.parse(localStorage.getItem(prescriptionStorageKeys.consult) || '[]')
    localStorage.setItem(prescriptionStorageKeys.consult, JSON.stringify([analyticsRecord, ...(Array.isArray(analyticsRecords) ? analyticsRecords : [])].slice(0, 100)))
    notifyPrescriptionDataChanged()
  }

  async function savePrescription() {
    if (rxDeliveredRecord?.isImmutable) {
      setRxReviewOpen(true)
      return
    }
    setSaveMessage('')
    setSaveError('')
    setRxSubmitting(true)
    try {
      if (isInternVet) {
        const pendingRecord = await saveInternPendingPrescription({
          supabaseClient: supabase,
          role,
          internId: profile?.id || 'intern-local',
          internName: profile?.full_name || prescription.preparedByName || 'Intern Veterinarian',
          internUniversity: profile?.university_name || '',
          supervisorDoctor: activeSupervisorDoctor,
          manualSupervisor: useManualSupervisor,
          manualSupervisorDetails: useManualSupervisor
            ? {
                name: manualSupName,
                designationOrg: manualSupDesigOrg,
                bvcNo: manualSupBvcNo,
                contact: manualSupContact,
              }
            : null,
          prescription,
          medications,
        })
        setRxDeliveredRecord(pendingRecord)
        setSupervisedRxRev((rev) => rev + 1)
        setSaveMessage(
          useManualSupervisor
            ? t('rxManualDraftSavedMsg', { supervisor: activeSupervisorDoctor?.name || manualSupName })
            : t('rxSubmittedToSupervisorMsg', { supervisor: activeSupervisorDoctor?.name || prescription.vetName })
        )
        return
      }

      if (editingPendingInternRx) {
        const { lockedRecord } = await approveAndCoSignInternRx({
          supabaseClient: supabase,
          role,
          doctorSession,
          rxId: editingPendingInternRx.rxCode,
          editedPrescription: prescription,
          editedMedications: medications,
          supervisorProfile: profile,
        })
        await persistFinalizedPrescription(lockedRecord, lockedRecord.medications)
        setEditingPendingInternRx(null)
        setSupervisedRxRev((rev) => rev + 1)
        setRxDeliveredRecord(lockedRecord)
        setSaveMessage(t('rxCoSignApprovedMsg'))
        return
      }

      assertDoctorPrescriptionAuthority({
        role,
        doctorSession,
        bvcRegNo: prescription.bvcRegNo || prescription.registrationNumber,
      })

      const recordId = buildRxVerificationId(prescription.rxCode)
      const nowIso = new Date().toISOString()
      const formattedMeds = medications.map((medication) => {
        const requiresWithdrawal = isWithdrawalRequiredMedication(medication)
        const resolvedWithdrawal = medication.withdrawal || medication.meatWithdrawalDays || (requiresWithdrawal ? '7 days' : '0 days')
        return {
          id: medication.id || crypto.randomUUID(),
          name: medication.name || medication.tradeName || medication.genericName || 'Prescribed Drug',
          tradeName: medication.tradeName || medication.name || medication.genericName || 'Prescribed Drug',
          genericName: medication.genericName || medication.generic || medication.name || 'Veterinary Medicine',
          company: medication.company || 'Registered Veterinary Pharmaceuticals',
          packSize: medication.packSize || '',
          approxMrpBdt: medication.approxMrpBdt || '',
          antibioticClass: medication.antibioticClass || medication.class || 'Veterinary Care',
          requiresRegisteredVetRx: requiresWithdrawal,
          generation: medication.generation || '2nd Gen',
          whoAwareCategory: medication.whoAwareCategory || 'Watch',
          route: medication.route || medication.formulation || 'Drinking Water',
          formulation: medication.route || medication.formulation || 'Drinking Water',
          dosage: medication.dosage || 'As directed',
          frequency: medication.frequency || 'Once daily',
          duration: medication.duration ? `${medication.duration} ${medication.durationType || 'Days'}` : '5 Days',
          withdrawal: resolvedWithdrawal,
          meatWithdrawalDays: resolvedWithdrawal,
          eggWithdrawalDays: requiresWithdrawal ? 'Check poultry label' : '0 days',
        }
      })

      const activeRoom = vetRoomCode || activeVetPatient?.roomCode || ''
      const matchedDoc = findDoctorProfile(
        { id: prescription.vetId, name: prescription.vetName, regNo: prescription.bvcRegNo || prescription.registrationNumber },
        doctorsList
      ) || { ...VETERINARY_DOCTORS[0], id: prescription.vetId || '' }
      const baseRecord = {
        id: recordId,
        rxCode: recordId,
        type: 'prescription',
        source: 'vet_issued',
        status: 'approved',
        roomId: activeRoom,
        roomCode: activeRoom,
        bookingId: [prescription.bookingId, activeVetPatient?.trxId].find((id) => isValidBookingId(id)) || '',
        farmerUserId: [prescription.farmerUserId, activeVetPatient?.farmerUserId].find((id) => isUuid(id)) || '',
        shedId: activeVetPatient?.shedId || '',
        shedName: activeVetPatient?.shedName || prescription.farmName || '',
        timestamp: nowIso,
        formattedDate: new Date(nowIso).toLocaleString(),
        vetName: formatDoctorName(prescription.vetName) || matchedDoc.name,
        vetDegrees: prescription.vetDegrees || matchedDoc.degrees,
        bvcRegNo: prescription.bvcRegNo || prescription.registrationNumber || matchedDoc.regNo,
        clinicDetails: prescription.clinicDetails || matchedDoc.clinic,
        digitalSignature: prescription.digitalSignature || `${prescription.vetName || matchedDoc.name} (${prescription.bvcRegNo || matchedDoc.regNo})`,
        farmerName: prescription.farmerName || 'Registered Farmer',
        farmName: prescription.farmName || '',
        district: prescription.district || 'Rajshahi',
        upazila: prescription.upazila || activeVetPatient?.upazila || '',
        flockType: prescription.flockType || prescription.birdType || 'Broiler',
        age: prescription.age || '',
        flockSize: prescription.flockSize || '',
        averageWeight: prescription.averageWeight || '',
        diagnosis: prescription.diagnosis || 'Clinical Diagnosis',
        complaints: prescription.complaints || [],
        historyNotes: prescription.historyNotes || '',
        clinicalSigns: prescription.clinicalSigns || '',
        medications: formattedMeds,
        tests: prescription.tests || '',
        advice: prescription.advice || '',
        followUpDate: prescription.followUpDate || '',
      }

      const structuredPrescription = buildImmutableRxLockFields({
        record: baseRecord,
        doctorSession,
      })

      await persistFinalizedPrescription(structuredPrescription, formattedMeds, { insertOnServer: true })

      awardVerifiedRolePoints({
        supabaseClient: supabase,
        userId: profile?.id || '',
        role: 'REGISTERED_VET',
        reason: 'telemedicine_consultation_completed',
        referenceId: activeVetPatient?.trxId || activeRoom || structuredPrescription.rxCode,
        title: `Telemedicine Rx Issued · ${structuredPrescription.rxCode}`,
        detail: `${structuredPrescription.vetName} · ${structuredPrescription.diagnosis}`,
        language,
      }).catch(() => {})
      setDoctorsList(incrementDoctorContributionCount({
        doctorId: matchedDoc.id,
        doctorName: structuredPrescription.vetName,
        bvcRegNo: structuredPrescription.bvcRegNo,
      }))

      setRxDeliveredRecord(structuredPrescription)
      setSaveMessage(language === 'bn'
        ? 'ডিজিটাল প্রেসক্রিপশনটি অপরিবর্তনীয় (Immutable) হিসেবে লক হয়ে ফার্মারের ক্লিনিক্যাল লগে পাঠানো হয়েছে!'
        : 'Digital Prescription verified, locked as immutable, and delivered directly to the Farmer’s Clinical Log!')
    } catch (error) {
      setSaveError(t('prescriptionSaveError', { message: error.message }))
    } finally {
      setRxSubmitting(false)
    }
  }

  return (
    <main className="veterinary-page telemedicine-page bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      <section className="veterinary-page-heading telemedicine-heading">
        <span className="veterinary-kicker">{t('telemedicineEyebrow')}</span>
        <h1>{t('telemedicineTitle')}</h1>
        <p>{t('telemedicineDescription')}</p>
      </section>

      {prefillNotice && (
        <div
          className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          role="status"
        >
          <span>
            {language === 'bn'
              ? 'রোগ নির্ণয় / AI চ্যাট থেকে আপনার খামারের লক্ষণসমূহ স্বয়ংক্রিয়ভাবে নিচে যুক্ত করা হয়েছে।'
              : 'Flock symptoms have been pre-filled automatically from your Smart Diagnosis / AI Chat session.'}
          </span>
          <button
            type="button"
            onClick={() => setPrefillNotice(false)}
            style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', fontWeight: 800 }}
            aria-label={t('close')}
          >
            ✕
          </button>
        </div>
      )}

      {!canAccessRxBuilder && <section className="telemedicine-booking-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" aria-labelledby="consult-booking-heading">
        <div className="telemedicine-card-heading">
          <span className="telemedicine-hero-icon"><Icon name="stethoscope" size={22} /></span>
          <div><span className="telemedicine-eyebrow">{t('remoteVeterinarySupport')}</span><h2 id="consult-booking-heading">{t('bookVetConsultation')}</h2></div>
        </div>
        <form className="telemedicine-booking-form dark:text-gray-100" onSubmit={openCheckoutModal}>
          <div className="pmx-specialist-section-head">
            <strong>{t('doctorDirectoryTitle')}</strong>
            <small>{t('doctorDirectorySubtitle')}</small>
          </div>
          {directoryDoctors.length === 0 && <p className="pm-empty-state">{t('emptyVetDirectory')}</p>}
          <div className="pmx-vet-grid" data-vet-grid>
            {directoryDoctors.map((doc) => (
              <VetDirectoryCard
                key={doc.id}
                doctor={doc}
                badgeStatus={vetBadgeById[doc.id] || 'unavailable'}
                isSelected={doc.id === selectedVet.id}
                language={language}
                t={t}
                onOpen={(doctorId) => {
                  updateBooking('vetId', doctorId)
                  setDetailsModalDoctorId(doctorId)
                }}
              />
            ))}
          </div>

          <div className="pmx-selected-slot-banner">
            <div>
              <strong>{t('docSelectedSlotBannerLabel')}:</strong>{' '}
              <span>
                {getDoctorLocalizedFields(selectedVet, language).displayName} •{' '}
                {toLocaleDigits(booking.date, language)} •{' '}
                {formatSlotTimeDisplay(booking.time, language)}
              </span>
            </div>
            <button
              type="button"
              className="pmx-secondary-btn dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
              style={{ minHeight: '30px', padding: '0 10px', fontSize: '11px' }}
              onClick={() => setDetailsModalDoctorId(selectedVet.id)}
            >
              {t('docOpenModalBtn')}
            </button>
          </div>

          <div className="pmx-target-mode-panel dark:border-gray-700 dark:bg-gray-900">
            <div className="pmx-target-mode-head">
              <strong>{t('bookingTargetTitle')}</strong>
              <small>{t('bookingTargetSubtitle')}</small>
            </div>
            <div className="pmx-target-mode-toggle" role="radiogroup" aria-label={t('bookingTargetTitle')}>
              <button
                type="button"
                className={`pmx-mode-choice-btn${bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED ? ' is-active' : ''}`}
                aria-pressed={bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED}
                onClick={() => handleSwitchBookingMode(BOOKING_TARGET_MODES.REGISTERED_SHED)}
              >
                <strong>{t('bookingModeRegisteredShed')}</strong>
                <small>{t('bookingModeRegisteredHint')}</small>
              </button>
              <button
                type="button"
                className={`pmx-mode-choice-btn${bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM ? ' is-active' : ''}`}
                aria-pressed={bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM}
                onClick={() => handleSwitchBookingMode(BOOKING_TARGET_MODES.MANUAL_FARM)}
              >
                <strong>{t('bookingModeManualFarm')}</strong>
                <small>{t('bookingModeManualHint')}</small>
              </button>
            </div>

            {bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED ? (
              registeredSheds.length > 0 ? (
                <div className="pmx-shed-selector-body">
                  <Field label={t('bookingSelectShedLabel')}>
                    <select value={selectedShedId} onChange={(event) => handleSelectRegisteredShed(event.target.value)}>
                      {registeredSheds.map((shed) => (
                        <option key={shed.id} value={shed.id}>
                          {shed.name} · {t(`birdTypes.${normalizeBirdSpecies(shed.species)}`, shed.species)} · {toLocaleDigits(shed.birdCount, language)} {t('birdsUnit')} ({language === 'bn' ? `দিন ${toLocaleDigits(shed.currentAgeDays, language)}` : `Day ${shed.currentAgeDays}`})
                        </option>
                      ))}
                    </select>
                  </Field>
                  {selectedShed && (
                    <div className="pmx-shed-autofill-strip">
                      <div className="pmx-shed-autofill-metrics">
                        <span><strong>{t('birdType')}:</strong> {t(`birdTypes.${currentFlockPayload.birdType}`, currentFlockPayload.birdType)}</span>
                        <span><strong>{t('flockSize')}:</strong> {toLocaleDigits(currentFlockPayload.flockSize || '0', language)}</span>
                        <span><strong>{t('age')}:</strong> {currentFlockPayload.age}</span>
                      </div>
                      {linkedShedDiagnoses.length > 0 ? (
                        <div className="pmx-shed-linked-ai-pill">
                          <Icon name="spark" size={14} />
                          <span>
                            {t('bookingLinkedAiScanSummary', {
                              disease: linkedShedDiagnoses[0].primaryDisease,
                              confidence: linkedShedDiagnoses[0].confidencePercent || '',
                            })}
                          </span>
                        </div>
                      ) : (
                        <small className="pmx-shed-no-ai-note">{t('bookingNoShedAiScanNote')}</small>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="pmx-empty-shed-callout">
                  <span>{t('bookingNoShedsFound')}</span>
                  <button
                    type="button"
                    className="pmx-secondary-btn"
                    style={{ minHeight: '30px', padding: '0 10px', fontSize: '11px' }}
                    onClick={() => handleSwitchBookingMode(BOOKING_TARGET_MODES.MANUAL_FARM)}
                  >
                    {t('bookingSwitchToManualBtn')}
                  </button>
                </div>
              )
            ) : (
              <div className="pmx-manual-clinical-banner">
                <Icon name="stethoscope" size={15} />
                <span>{t('bookingManualClinicalNote')}</span>
              </div>
            )}
          </div>

          <Field label={bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM ? t('farmerOwnerName') : t('farmerName')}>
            <input required={PAYMENT_MODE === 'live'} maxLength={120} value={booking.farmer} onChange={(event) => updateBooking('farmer', event.target.value)} placeholder={t('namePlaceholder')} />
          </Field>
          {bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM && (
            <Field label={t('bookingManualFarmOptional')}>
              <input maxLength={120} value={booking.farm} onChange={(event) => updateBooking('farm', event.target.value)} placeholder={t('farmFlockPlaceholder')} />
            </Field>
          )}
          <Field label={t('rxDistrict')}>
            <select value={booking.district} onChange={(event) => updateBooking('district', event.target.value)}>
              {BANGLADESH_DISTRICTS.map((dist) => (
                <option key={dist} value={dist}>{t(`districts.${dist}`, dist)}</option>
              ))}
            </select>
          </Field>
          <Field label={t('bookingUpazilaLabel')}>
            <input maxLength={80} value={booking.upazila} onChange={(event) => updateBooking('upazila', event.target.value)} placeholder={t('bookingUpazilaPlaceholder')} />
          </Field>

          {bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM && (
            <>
              <Field label={t('birdType')}>
                <select value={booking.manualBirdType} onChange={(event) => updateBooking('manualBirdType', event.target.value)}>
                  {MANUAL_BIRD_TYPES.map((species) => (
                    <option key={species} value={species}>{t(`birdTypes.${species}`, species)}</option>
                  ))}
                </select>
              </Field>
              <Field label={t('bookingTotalBirdsLabel')}>
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  required={PAYMENT_MODE === 'live'}
                  value={booking.manualTotalBirds}
                  onChange={(event) => updateBooking('manualTotalBirds', event.target.value)}
                  placeholder="1000"
                />
              </Field>
              <Field label={t('bookingBirdAgeDaysLabel')}>
                <input
                  type="number"
                  min="0"
                  max="2000"
                  value={booking.manualAgeDays}
                  onChange={(event) => updateBooking('manualAgeDays', event.target.value)}
                  placeholder="21"
                />
              </Field>
            </>
          )}

          <Field label={t('mainConcern')} className="pmx-booking-concern-field">
            <input required={PAYMENT_MODE === 'live'} maxLength={300} value={booking.concern} onChange={(event) => updateBooking('concern', event.target.value)} placeholder={t('concernPlaceholder')} />
          </Field>

          <div className="pmx-history-attach-panel dark:border-gray-700 dark:bg-gray-900">
            <div className="pmx-history-attach-head">
              <strong>{t('bookingAttachHistoryTitle')}</strong>
              <small>{t('bookingAttachHistorySubtitle')}</small>
            </div>

            {sortedPrescriptionsForPicker.length > 0 && (
              <div className="pmx-history-rx-picker">
                <span className="pmx-history-sublabel">{t('bookingPastRxPickerLabel')}</span>
                <div className="pmx-history-rx-list">
                  {sortedPrescriptionsForPicker.map((rx) => {
                    const rxId = String(rx.id)
                    const checked = selectedHistoryRxIds.includes(rxId)
                    const isShedMatch = bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED && shedMatchedRxIdSet.has(rxId)
                    return (
                      <label key={rxId} className={`pmx-history-rx-option${checked ? ' is-checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleHistoryRx(rxId)}
                        />
                        <div className="pmx-history-rx-copy">
                          <strong>
                            {rx.diagnosis || t('clinicalHistoryDiagnosis')}
                            {isShedMatch && <span className="pmx-shed-match-tag">{t('bookingMatchesShedTag')}</span>}
                          </strong>
                          <small>
                            {[rx.formattedDate || (rx.timestamp ? rx.timestamp.slice(0, 10) : ''), rx.vetName, rx.flockType].filter(Boolean).join(' · ')}
                          </small>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="pmx-external-upload-zone">
              <div className="pmx-external-upload-row">
                <div>
                  <span className="pmx-history-sublabel">{t('bookingExternalUploadLabel')}</span>
                  <small className="pmx-upload-hint">{t('bookingExternalUploadHint')}</small>
                </div>
                <label className="pmx-upload-file-trigger">
                  <Icon name="upload" size={14} />
                  <span>{t('bookingUploadBtn')}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                    multiple
                    onChange={handleHistoryAttachmentUpload}
                  />
                </label>
              </div>
              {attachmentError && (
                <div className="pmx-checkout-error" role="alert" style={{ marginTop: '6px' }}>
                  <Icon name="alert" size={14} />
                  <span>{attachmentError}</span>
                </div>
              )}
              {uploadedAttachments.length > 0 && (
                <ul className="pmx-uploaded-chips">
                  {uploadedAttachments.map((file) => (
                    <li key={file.id} className="pmx-uploaded-chip">
                      <span>{file.fileName} ({formatBytesReadable(file.sizeBytes)})</span>
                      <button
                        type="button"
                        aria-label={t('removeFile', { name: file.fileName })}
                        onClick={() => setUploadedAttachments((prev) => prev.filter((item) => item.id !== file.id))}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <Field label={t('preferredDate')}><input required type="date" min={getLocalTodayDateStr()} value={booking.date} onChange={(event) => updateBooking('date', event.target.value)} /></Field>
          <Field label={t('preferredTime')}><input required type="time" value={booking.time} onChange={(event) => updateBooking('time', event.target.value)} /></Field>
          <fieldset className="telemedicine-payment-options dark:border-gray-700 dark:text-gray-100">
            <legend>{t('selectPaymentMethod')} (৳ {pointDiscountQuote.finalFeeBdt}{pointDiscountQuote.applied ? ` · -৳${pointDiscountQuote.discountBdt}` : ''})</legend>
            <div className="pmx-points-discount-box dark:bg-gray-800 dark:border-gray-700">
              <label className="pmx-points-discount-toggle">
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  onChange={(event) => setUsePointsDiscount(event.target.checked)}
                />
                <span>
                  <strong>{t('usePointsForDiscountToggle')}</strong>
                  <small>
                    {t('pointsDiscountConversionNote', { balance: farmerPointsBalance })}
                  </small>
                  <small>{t('mfsPointsDiscountUnavailable')}</small>
                </span>
              </label>
              <span className="pmx-points-discount-badge">
                {pointDiscountQuote.applied
                  ? `-৳ ${pointDiscountQuote.discountBdt} (${pointDiscountQuote.pointsToRedeem} pts)`
                  : (pointDiscountQuote.canApply ? `৳ ${CONSULTATION_FEE_BDT} → ৳ ${CONSULTATION_FEE_BDT - 50}+` : t('pointsDiscountMinHint'))}
              </span>
            </div>
            <div className="telemedicine-payment-grid">
              {PAYMENT_METHODS.map((method) => (
                <label className={`telemedicine-payment-option dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700${booking.payment === method.id ? ' selected' : ''}`} key={method.id}>
                  <input type="radio" name="payment-method" value={method.id} checked={booking.payment === method.id} onChange={() => updateBooking('payment', method.id)} />
                  <span className="telemedicine-payment-mark"><Icon name={method.id === 'bank-card' ? 'creditCard' : 'phone'} size={17} /></span>
                  <span><strong>{t(method.labelKey)}</strong><small>{t(method.detailKey)}</small></span>
                </label>
              ))}
            </div>
            <p className="telemedicine-payment-note">
              {t('mfsBookingNotice')}
            </p>
          </fieldset>
          <label className="pmx-telehealth-consent-box dark:bg-gray-900 dark:border-gray-700 dark:text-gray-200">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(event) => {
                setConsentAccepted(event.target.checked)
                if (slotError) setSlotError('')
              }}
            />
            <span>{t('telemedicineConsentLabel')}</span>
          </label>
          {slotError && (
            <div className="pmx-checkout-error" style={{ gridColumn: '1 / -1' }} role="alert">
              <Icon name="alert" size={15} />
              <span>{slotError}</span>
            </div>
          )}
          <div className="pmx-booking-submit-row">
            <button className="telemedicine-primary-button" type="submit"><Icon name="lock" size={16} />{t('confirmBookingBtn')}</button>
            {/* Dev-only shortcut (gateway sandbox); never in a production build, where payments are MFS. */}
            {import.meta.env.DEV && PAYMENT_MODE === 'sandbox' && (
              <button
                type="button"
                className="pmx-dev-quick-btn"
                disabled={devVerifyBusy}
                onClick={() => handleQuickDevVerifyAndOpen()}
              >
                <Icon name="shield" size={16} />
                {devVerifyBusy ? t('checkoutProcessing') : t('devQuickVerifyUnlockBtn')}
              </button>
            )}
          </div>
          {bookingMessage && <p className="telemedicine-status" role="status">{bookingMessage}</p>}
          {callSessionNotice && <p className="telemedicine-status" role="status">{callSessionNotice}</p>}
        </form>

        <div className={`telemedicine-call-actions${farmerCanJoinCall ? ' is-ringing' : ''}`}>
          <div>
            <h3>{t('waitingRoomTitle')} — {activeBookingDoctor.name}</h3>
            {!activePaidBooking ? (
              <p>{t('confirmBookingToCall')}</p>
            ) : isRoomCompleted ? (
              <p>{t('roomCompletedLockedNote', { roomCode: activeRoomCode })}</p>
            ) : !scheduleStatus.isWithinWindow ? (
              <p>
                <strong>{activePaidBooking.bookingDate} · {activePaidBooking.bookingTime}</strong> —{' '}
                {language === 'bn' ? scheduleStatus.countdownBn : scheduleStatus.countdownEn}. {t('doctorOnlyCallsOnScheduleNote')}
              </p>
            ) : isDoctorCallingFarmer ? (
              <p className="pmx-ringing-prompt">
                {t('doctorCallingJoinPrompt', { doctor: activeBookingDoctor.name, roomCode: activeRoomCode })}
              </p>
            ) : (
              <p>{t('waitingForDoctorCallPrompt', { doctor: activeBookingDoctor.name, roomCode: activeRoomCode })}</p>
            )}
          </div>
          <div className="telemedicine-call-buttons">
            <button
              type="button"
              className="telemedicine-audio-button"
              disabled={!farmerCanJoinCall}
              onClick={() => setCallMode('audio')}
            >
              <Icon name="phone" size={17} />
              {t('farmerJoinAudioBtn')}
            </button>
            <button
              type="button"
              className="telemedicine-video-button"
              disabled={!farmerCanJoinCall}
              onClick={() => setCallMode('video')}
            >
              <Icon name="video" size={18} />
              {t('farmerJoinVideoBtn')}
            </button>
          </div>
        </div>

        <div className="pmx-doctor-privacy-card dark:bg-gray-900 dark:border-gray-700">
          <div className="pmx-doctor-privacy-info">
            <span className="pmx-privacy-shield-badge">
              <Icon name="shield" size={13} />
              {t('privacyProtectedCallBadge')}
            </span>
            <strong>{activeBookingDoctor.name}</strong>
            <span>{activeBookingDoctor.degrees} · {activeBookingDoctor.regNo}</span>
            <small>{activeBookingDoctor.specialty}</small>
          </div>
          {activePaidBooking && (
            <div className="pmx-verified-room-actions">
              <span className="pmx-verified-trx-chip">{activePaidBooking.trxId}</span>
              <span className="pmx-room-code-pill">{activeRoomCode}</span>
              <span className={`pmx-schedule-pill is-${isRoomCompleted ? 'completed' : scheduleStatus.phase.toLowerCase()}`}>
                {isRoomCompleted
                  ? t('slotStatusCompleted')
                  : scheduleStatus.isWithinWindow
                    ? (isDoctorCallingFarmer ? t('slotStatusDoctorCalling') : t('slotStatusWindowOpen'))
                    : scheduleStatus.phase === 'EXPIRED'
                      ? t('slotStatusExpired')
                      : t('slotStatusUpcoming')}
              </span>
              {verifiedReceipt && (
                <button
                  type="button"
                  className="pmx-receipt-open-btn dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                  onClick={() => setReceiptModalOpen(true)}
                >
                  <Icon name="file" size={15} />
                  {t('viewDigitalReceipt')}
                </button>
              )}
            </div>
          )}
        </div>

        {callMode && farmerCanJoinCall && (
          <ConsultationCallRoom
            initialCallType={callMode}
            doctor={activeBookingDoctor}
            participantRole="farmer"
            userRole={role}
            bookingContext={{
              trxId: activePaidBooking?.trxId || 'PMX-TRX-DEV',
              roomCode: activeRoomCode,
              bookingMode: activePaidBooking?.bookingMode || currentFlockPayload.bookingMode,
              shedName: activePaidBooking?.shedName || currentFlockPayload.shedName,
              farmerName: activePaidBooking?.farmerName || sanitizePaymentInput(booking.farmer, 120) || 'Registered Farmer',
              farmName: activePaidBooking?.farmName || currentFlockPayload.farmName,
              district: t(`districts.${activePaidBooking?.district || booking.district}`, activePaidBooking?.district || booking.district),
              upazila: activePaidBooking?.upazila ?? currentFlockPayload.upazila,
              birdType: activePaidBooking?.birdType || currentFlockPayload.birdType,
              flockSize: activePaidBooking?.flockSize || currentFlockPayload.flockSize,
              age: activePaidBooking?.age || currentFlockPayload.age,
              bookingDate: activePaidBooking?.bookingDate || booking.date,
              bookingTime: activePaidBooking?.bookingTime || booking.time,
              concern: activePaidBooking?.concern || sanitizePaymentInput(booking.concern, 300),
              shedSummary: activePaidBooking?.shedSummary ?? currentFlockPayload.shedSummary,
              aiDiagnosisSummary: activePaidBooking?.aiDiagnosisSummary ?? currentFlockPayload.aiDiagnosisSummary,
              linkedDiagnoses: activePaidBooking?.linkedDiagnoses ?? currentFlockPayload.linkedDiagnoses,
              attachedPrescriptions: activePaidBooking?.attachedPrescriptions ?? currentFlockPayload.attachedPrescriptions,
              uploadedAttachments: activePaidBooking?.uploadedAttachments ?? currentFlockPayload.uploadedAttachments,
              amount: CONSULTATION_FEE_BDT,
              paymentMethodLabel: activePaidBooking?.paymentMethodLabel || booking.payment,
            }}
            onEndCall={handleEndCall}
          />
        )}

        {recentBookings.length > 0 && (
          <div className="mt-5 border-t border-gray-200 pt-4 dark:border-gray-700">
            <h3 className="mb-2.5 text-sm font-bold text-gray-800 dark:text-gray-100">
              {t('rxScheduledBookings')}
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {recentBookings.slice(0, 6).map((item) => {
                const matchedDoc = findDoctorProfile({ id: item.doctorId, name: item.vetName || item.doctorName, regNo: item.bvcRegNo }, bookingDoctorPool)
                const locDoc = getDoctorLocalizedFields(matchedDoc, language)
                const sessionActiveOrDone = Boolean(activeRooms[item.roomCode]?.status)
                return (
                  <div key={item.id} className="pmx-scheduled-booking-card rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs dark:border-gray-700 dark:bg-gray-900">
                    <div className="pmx-booking-header-row">
                      <strong className="pmx-booking-doc-name text-emerald-800 dark:text-emerald-400">
                        {locDoc.displayName || formatDoctorName(item.vetName || item.doctorName)}
                      </strong>
                      <span className="pmx-booking-slot-pill">
                        {toLocaleDigits(item.bookingDate || t('today'), language)} • {formatSlotTimeDisplay(item.bookingTime, language)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-gray-600 dark:text-gray-300">
                      <strong>{item.farmerName || t('farmer')}</strong>
                      {item.farmName ? ` · ${item.farmName}` : ''} ({[item.upazila, t(`districts.${item.district || 'Rajshahi'}`, item.district || 'Rajshahi')].filter(Boolean).join(', ')}) — {item.concern}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.bookingMode && (
                          <span className={`pmx-booking-mode-pill ${item.bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM ? 'is-manual' : 'is-shed'}`}>
                            {item.bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM ? t('bookingModeManualShort') : t('bookingModeShedShort')}
                          </span>
                        )}
                        {item.roomCode && <span className="pmx-room-code-pill">{item.roomCode}</span>}
                        {item.paymentId && (
                          <span className={`pmx-mfs-status-pill${isPaymentSettled(item.paymentStatus) ? '' : ` is-${String(item.paymentStatus).toLowerCase() === 'failed' ? 'failed' : 'pending'}`}`}>
                            {paymentStatusKey(item.paymentStatus) ? t(paymentStatusKey(item.paymentStatus)) : item.paymentStatus}
                          </span>
                        )}
                        {item.paymentId && item.paymentStatus === PAYMENT_STATUS_PENDING && (
                          <button
                            type="button"
                            className="pmx-cancel-booking-btn"
                            disabled={recheckingPaymentId === item.paymentId}
                            onClick={() => handleRecheckPendingBooking(item)}
                          >
                            {recheckingPaymentId === item.paymentId ? t('mfsVerifying') : t('mfsRecheckBtn')}
                          </button>
                        )}
                        {item.flockSize && (
                          <small className="text-gray-500 dark:text-gray-400">
                            {t(`birdTypes.${normalizeBirdSpecies(item.birdType || 'Broiler')}`, item.birdType || 'Broiler')} · {item.flockSize}{item.age ? ` · ${item.age}` : ''}
                          </small>
                        )}
                      </div>
                      {!sessionActiveOrDone && (
                        <button
                          type="button"
                          className="pmx-cancel-booking-btn"
                          onClick={() => handleFarmerCancelBooking(item)}
                        >
                          {t('cancelBookingReleaseBtn')}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {t('rxDoctorOnlyNote')}
        </p>
      </section>}

      {isRegisteredVet && myDoctorProfile && <section className="telemedicine-booking-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" aria-labelledby="vet-consultation-room-heading">
        {/* Personal Doctor Profile Header — strict RBAC personal view without multi-doctor switchers or debug buttons */}
        {(() => {
          const locDoc = getDoctorLocalizedFields(myDoctorProfile, language)
          return (
            <header className="pmx-doctor-personal-hero">
              <div className="pmx-doctor-personal-left">
                <span className={`pmx-doc-avatar-badge is-${myDoctorProfile.avatarTone || 'emerald'}`} aria-hidden="true">
                  {myDoctorProfile.avatarInitials || 'DR'}
                </span>
                <div>
                  <span className="telemedicine-eyebrow">{t('veterinarianWorkspace')} · {myDoctorProfile.regNo}</span>
                  <h2 id="vet-consultation-room-heading">{locDoc.displayName}</h2>
                  <p>{locDoc.displayDegrees} · {locDoc.displayClinic}</p>
                </div>
              </div>
              <div className="pmx-doctor-personal-metrics">
                {(myDirectoryEntry || isDevGuest) && (
                  <span className="pmx-served-counter-pill" data-vet-my-cases>
                    {t('vetCasesCompletedLine', {
                      count: toLocaleDigits(myDirectoryEntry ? myDirectoryEntry.completedCasesCount : (myDoctorProfile.consultationsServed || 0), language),
                    })}
                  </span>
                )}
                {myDirectoryEntry && (
                  <label className="pmx-vet-availability-switch" data-vet-availability-switch>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={myDirectoryEntry.isAvailable}
                      aria-checked={myDirectoryEntry.isAvailable}
                      disabled={availabilityBusy}
                      onChange={(event) => handleToggleMyAvailability(event.target.checked)}
                    />
                    <span>{t('vetTakingBookingsLabel')}</span>
                  </label>
                )}
                {availabilityError && <small className="pmx-next-available-note" role="alert">{availabilityError}</small>}
              </div>
            </header>
          )
        })()}

        {/* Doctor Personal Schedule & Availability Manager */}
        <DoctorScheduleManager
          key={`sched-${myDoctorProfile.id}`}
          doctorSession={doctorSession}
          doctorId={myDoctorProfile.id}
          slotVersion={slotVersion}
          onScheduleUpdated={() => setSlotVersion((v) => v + 1)}
        />

        {/* Supervisor Pending Intern Prescriptions Queue */}
        {myPendingInternRxList.length > 0 && (
          <section id="pmx-cosign-queue" className="pmx-supervisor-review-queue dark:bg-gray-900 dark:border-gray-700" aria-label={t('rxPendingInternQueueTitle')}>
            <div className="pmx-supervisor-queue-head">
              <strong>{t('rxPendingInternQueueTitle')} ({myPendingInternRxList.length})</strong>
              <small>{t('rxPendingInternQueueSubtitle')}</small>
            </div>
            <div className="pmx-supervisor-queue-grid">
              {myPendingInternRxList.map((draftItem) => (
                <article key={draftItem.rxCode} className="pmx-supervisor-queue-card dark:bg-gray-800 dark:border-gray-700">
                  <div className="pmx-supervisor-card-top">
                    <span className="pmx-room-code-pill">{draftItem.rxCode}</span>
                    <span className="pmx-pending-draft-chip">{t('rxPendingStatusBadge')}</span>
                  </div>
                  <strong>{draftItem.prescription?.diagnosis || t('rxNotEntered')}</strong>
                  <small>
                    {t('rxPreparedByLabel')}: {draftItem.preparedByName} · {draftItem.prescription?.birdType || 'Broiler'} ({draftItem.prescription?.flockSize || '—'})
                  </small>
                  <div className="pmx-supervisor-card-actions">
                    <button
                      type="button"
                      className="pmx-secondary-btn"
                      onClick={() => loadPendingInternRxIntoBuilder(draftItem)}
                    >
                      {t('rxInspectEditBtn')}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <div style={{ marginBottom: '10px' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 800 }}>{t('activePatientQueueTitle')}</h3>
          <small style={{ color: '#64748b' }}>{t('docPersonalDashboardSubtitle')}</small>
        </div>

        {myPersonalBookings.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 mb-4">
            {myPersonalBookings.slice(0, 8).map((appt) => {
              const roomBadge = appt.roomCode || appt.roomId || createCallRoomCode(appt.trxId || appt.id)
              const shedLabel = appt.shedSummary || [appt.birdType, appt.flockSize ? `${appt.flockSize}` : '', appt.age].filter(Boolean).join(' · ') || t('callFlockSnapshotEmpty')
              const aiLabel = appt.aiDiagnosisSummary || t('queueNoAiScanYet')
              const isManualAppt = appt.bookingMode === BOOKING_TARGET_MODES.MANUAL_FARM
              const attachedCount = (Array.isArray(appt.attachedPrescriptions) ? appt.attachedPrescriptions.length : 0) + (Array.isArray(appt.uploadedAttachments) ? appt.uploadedAttachments.length : 0)
              const slotEval = evaluateConsultationScheduleWindow(appt.bookingDate, appt.bookingTime, clockMs)
              const qRoomState = activeRooms[roomBadge]
              const isCompleted = qRoomState?.status === 'COMPLETED'
              return (
                <div key={appt.id} className="pmx-queue-card dark:bg-gray-900 dark:border-gray-700">
                  <div>
                    <div className="pmx-queue-card-top">
                      <strong>{appt.farmerName || t('farmer')}</strong>
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className={`pmx-booking-mode-pill ${isManualAppt ? 'is-manual' : 'is-shed'}`}>
                          {isManualAppt ? t('bookingModeManualShort') : t('bookingModeShedShort')}
                        </span>
                        <span className="pmx-room-code-pill">{roomBadge}</span>
                      </div>
                    </div>
                    <div className="pmx-booking-header-row pmx-queue-doc-row">
                      <span className="pmx-booking-doc-name">
                        {[appt.upazila, t(`districts.${appt.district || 'Rajshahi'}`, appt.district || 'Rajshahi')].filter(Boolean).join(', ')}
                        {appt.farmName ? ` · ${appt.farmName}` : ''}
                      </span>
                      <span className="pmx-booking-slot-pill">
                        {toLocaleDigits(appt.bookingDate || t('today'), language)} • {formatSlotTimeDisplay(appt.bookingTime, language)}
                      </span>
                    </div>
                    <div style={{ margin: '4px 0 6px' }}>
                      <span className={`pmx-schedule-pill is-${isCompleted ? 'completed' : slotEval.phase.toLowerCase()}`}>
                        {isCompleted
                          ? t('slotStatusCompleted')
                          : slotEval.isWithinWindow
                            ? t('slotStatusWindowOpen')
                            : slotEval.phase === 'EXPIRED'
                              ? t('slotStatusExpired')
                              : (language === 'bn' ? slotEval.countdownBn : slotEval.countdownEn)}
                      </span>
                    </div>
                    <p className="pmx-queue-shed"><strong>{t('shedLabelShort')}:</strong> {shedLabel}</p>
                    <p className="pmx-queue-symptom"><strong>{t('symptomsShort')}:</strong> {appt.concern || t('historyNoDetails')}</p>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <div className="pmx-queue-ai-chip">{t('aiDiagnosisBadgeLabel')}: {aiLabel}</div>
                      {attachedCount > 0 && (
                        <span className="pmx-queue-attach-chip">
                          + {toLocaleDigits(attachedCount, language)} {t('queueAttachedFilesBadge')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="pmx-queue-card-actions">
                    <button
                      type="button"
                      disabled={isCompleted || (!slotEval.isWithinWindow && !import.meta.env.DEV)}
                      onClick={() => loadBookingIntoPrescription(appt, 'video')}
                      className="pmx-primary-submit-btn"
                      style={{ flex: 1, minHeight: '34px', fontSize: '11px' }}
                    >
                      <Icon name="video" size={14} />
                      {t('vetRingVideoBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={isCompleted || (!slotEval.isWithinWindow && !import.meta.env.DEV)}
                      onClick={() => loadBookingIntoPrescription(appt, 'audio')}
                      className="pmx-secondary-btn dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                      style={{ minHeight: '34px', fontSize: '11px', padding: '0 9px' }}
                      aria-label={t('vetInitiateAudioBtn')}
                    >
                      <Icon name="phone" size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => loadBookingIntoPrescription(appt, '')}
                      className="pmx-secondary-btn dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                      style={{ minHeight: '34px', fontSize: '11px', padding: '0 10px' }}
                    >
                      {t('rxLoadShort')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="telemedicine-payment-note" style={{ marginBottom: '12px' }}>{t('queueNoPaidBookings')}</p>
        )}

        <div className="telemedicine-call-actions">
          <div>
            <h3>{t('consultationRoom')}</h3>
            <p>{t('vetJoinRoomHint')}</p>
          </div>
          <div className="telemedicine-call-buttons">
            <input
              type="text"
              className="pmx-vet-room-input dark:bg-gray-900 dark:border-gray-700 dark:text-white"
              value={vetRoomCode || myPersonalBookings[0]?.roomCode || ''}
              onChange={(event) => setVetRoomCode(event.target.value.toUpperCase())}
              placeholder={t('roomCodeLabel')}
              aria-label={t('roomCodeLabel')}
            />
            <button type="button" className="telemedicine-audio-button" disabled={!canStartCall} onClick={() => handleVetInitiateDirectCall('audio')}><Icon name="phone" size={17} />{t('vetInitiateAudioBtn')}</button>
            <button type="button" className="telemedicine-video-button" disabled={!canStartCall} onClick={() => handleVetInitiateDirectCall('video')}><Icon name="video" size={18} />{t('vetInitiateVideoBtn')}</button>
          </div>
        </div>
        {callSessionNotice && <p className="telemedicine-status" style={{ marginTop: '10px' }} role="status">{callSessionNotice}</p>}
      </section>}

      {canAccessRxBuilder && <section id="pmx-unified-vet-workspace" className={`telemedicine-prescription-section pmx-unified-vet-workspace${callMode ? ' has-active-call' : ''} bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white`} aria-labelledby="prescription-builder-heading">
        {isInternVet && (
          <div className="pmx-intern-supervisor-banner dark:bg-gray-800 dark:border-gray-700">
            <div style={{ flex: '1 1 260px' }}>
              <span className="telemedicine-eyebrow">{t('rxInternDraftingEyebrow')}</span>
              <strong>
                {profile?.full_name || t('roleInternVet')}
                {profile?.intern_id ? ` · ${profile.intern_id}` : ''}
                {profile?.university_name ? ` (${profile.university_name})` : ''}
              </strong>
              <small>{useManualSupervisor ? t('rxManualSupModeHint') : t('rxInternSupervisionHint')}</small>
              <div className="pmx-hybrid-sup-toggle" style={{ marginTop: '8px', maxWidth: '380px' }} role="tablist" aria-label={t('authSupervisorModeTitle')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!useManualSupervisor}
                  className={`pmx-hybrid-sup-tab${!useManualSupervisor ? ' is-selected' : ''}`}
                  onClick={() => {
                    setUseManualSupervisor(false)
                    const sup = doctorsList.find((d) => d.id === selectedSupervisorDocId) || doctorsList[0]
                    if (sup) {
                      setPrescription((prev) => ({
                        ...prev,
                        manualSupervisor: false,
                        vetId: sup.id,
                        vetName: sup.name,
                        vetDegrees: sup.degrees,
                        registrationNumber: sup.regNo,
                        bvcRegNo: sup.regNo,
                        clinicDetails: sup.clinic,
                      }))
                    }
                  }}
                >
                  {t('authSupOptionAppVet')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={useManualSupervisor}
                  className={`pmx-hybrid-sup-tab${useManualSupervisor ? ' is-selected' : ''}`}
                  onClick={() => {
                    setUseManualSupervisor(true)
                    setPrescription((prev) => ({
                      ...prev,
                      manualSupervisor: true,
                      manualSupervisorName: manualSupName,
                      manualSupervisorDesignationOrg: manualSupDesigOrg,
                      manualSupervisorBvcNo: manualSupBvcNo,
                      vetName: manualSupName || prev.vetName,
                      vetDegrees: manualSupDesigOrg || '',
                      registrationNumber: manualSupBvcNo || 'PHYSICAL-SIGNATURE-REQUIRED',
                      bvcRegNo: manualSupBvcNo || 'PHYSICAL-SIGNATURE-REQUIRED',
                      clinicDetails: manualSupDesigOrg || prev.clinicDetails,
                    }))
                  }}
                >
                  {t('authSupOptionManualToggle')}
                </button>
              </div>
            </div>

            {!useManualSupervisor ? (
              <label className="telemedicine-field dark:text-gray-100" style={{ minWidth: '240px', marginBottom: 0 }}>
                <span>{t('rxAssignedSupervisorLabel')}</span>
                <select
                  value={selectedSupervisorDocId}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setSelectedSupervisorDocId(nextId)
                    const sup = doctorsList.find((d) => d.id === nextId)
                    if (sup) {
                      setPrescription((prev) => ({
                        ...prev,
                        manualSupervisor: false,
                        vetId: sup.id,
                        vetName: sup.name,
                        vetDegrees: sup.degrees,
                        registrationNumber: sup.regNo,
                        bvcRegNo: sup.regNo,
                        clinicDetails: sup.clinic,
                      }))
                    }
                  }}
                >
                  {doctorsList.length === 0 && <option value="">{t('emptyVetDirectory')}</option>}
                  {doctorsList.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.name} ({doc.regNo})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="pmx-rx-manual-sup-grid">
                <label className="telemedicine-field dark:text-gray-100" style={{ marginBottom: 0 }}>
                  <span>{t('authManualSupNameLabel')}</span>
                  <input
                    value={manualSupName}
                    placeholder={t('authManualSupNamePlaceholder')}
                    onChange={(e) => {
                      const val = e.target.value
                      setManualSupName(val)
                      setPrescription((prev) => ({ ...prev, manualSupervisor: true, manualSupervisorName: val, vetName: val || prev.vetName }))
                    }}
                  />
                </label>
                <label className="telemedicine-field dark:text-gray-100" style={{ marginBottom: 0 }}>
                  <span>{t('authManualSupDesigLabel')}</span>
                  <input
                    value={manualSupDesigOrg}
                    placeholder={t('authManualSupDesigPlaceholder')}
                    onChange={(e) => {
                      const val = e.target.value
                      setManualSupDesigOrg(val)
                      setPrescription((prev) => ({ ...prev, manualSupervisorDesignationOrg: val, vetDegrees: val, clinicDetails: val }))
                    }}
                  />
                </label>
                <label className="telemedicine-field dark:text-gray-100" style={{ marginBottom: 0 }}>
                  <span>{t('authManualSupBvcLabel')}</span>
                  <input
                    value={manualSupBvcNo}
                    placeholder={t('authBvcRegPlaceholder')}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase()
                      setManualSupBvcNo(val)
                      setPrescription((prev) => ({ ...prev, manualSupervisorBvcNo: val, registrationNumber: val || 'PHYSICAL-SIGNATURE-REQUIRED', bvcRegNo: val || 'PHYSICAL-SIGNATURE-REQUIRED' }))
                    }}
                  />
                </label>
                <label className="telemedicine-field dark:text-gray-100" style={{ marginBottom: 0 }}>
                  <span>{t('authManualSupContactLabel')}</span>
                  <input
                    value={manualSupContact}
                    placeholder={t('authManualSupContactPlaceholder')}
                    onChange={(e) => setManualSupContact(e.target.value)}
                  />
                </label>
              </div>
            )}
          </div>
        )}
        <div
          ref={splitWorkspaceRef}
          className={`pmx-vet-split-layout${callMode ? ' has-active-call' : ''}${isFullscreenRx ? ' is-fullscreen-rx' : ''}${isResizingSplit ? ' is-dragging' : ''}`}
          style={callMode && !isFullscreenRx ? { '--pmx-split-left': `${splitLeftPct}%` } : undefined}
        >
          {callMode && (
            <div
              ref={pipPaneRef}
              className={`pmx-split-left-pane${isFullscreenRx ? ' is-pip-floating' : ''}`}
              style={isFullscreenRx && pipPos ? { left: `${pipPos.x}px`, top: `${pipPos.y}px`, right: 'auto', bottom: 'auto' } : undefined}
            >
              {isFullscreenRx && (
                <div className="pmx-pip-window-bar" onPointerDown={handlePipDragStart}>
                  <span className="pmx-pip-drag-label">
                    <GripHorizontal size={14} aria-hidden="true" />
                    <span>{activeVetPatient?.farmerName || myPersonalBookings[0]?.farmerName || t('farmer')} · {vetRoomCode || activeVetPatient?.roomCode || 'LIVE'}</span>
                  </span>
                  <button
                    type="button"
                    className="pmx-pip-restore-btn"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setIsFullscreenRx(false)}
                  >
                    {t('rxExitPipShort')}
                  </button>
                </div>
              )}
              <ConsultationCallRoom
                initialCallType={callMode}
                participantRole="vet"
                userRole={role}
                compactPip={isFullscreenRx}
                onToggleMobileRxSheet={() => scrollToUnifiedWorkspace('pmx-rx-right-pane')}
                doctor={{
                  ...myDoctorProfile,
                  name: prescription.vetName || myDoctorProfile.name,
                  degrees: prescription.vetDegrees || myDoctorProfile.degrees,
                  regNo: prescription.bvcRegNo || prescription.registrationNumber || myDoctorProfile.regNo,
                  clinic: prescription.clinicDetails || myDoctorProfile.clinic,
                }}
                bookingContext={(() => {
                  const targetAppt = activeVetPatient || myPersonalBookings[0] || {}
                  return {
                    trxId: targetAppt.trxId || 'VET-DIRECT',
                    roomCode: vetRoomCode || targetAppt.roomCode || 'PMX-ROOM-LIVE',
                    bookingMode: targetAppt.bookingMode || BOOKING_TARGET_MODES.REGISTERED_SHED,
                    shedName: targetAppt.shedName || '',
                    farmerName: prescription.farmerName || targetAppt.farmerName || t('farmer'),
                    farmName: prescription.farmName || targetAppt.farmName || '',
                    district: t(`districts.${prescription.district || targetAppt.district || 'Rajshahi'}`, prescription.district || targetAppt.district || 'Rajshahi'),
                    upazila: prescription.upazila || targetAppt.upazila || '',
                    birdType: prescription.birdType || targetAppt.birdType || '',
                    flockSize: prescription.flockSize || targetAppt.flockSize || '',
                    age: prescription.age || targetAppt.age || '',
                    concern: prescription.historyNotes || prescription.diagnosis || targetAppt.concern || 'Clinical Telemedicine Consultation',
                    shedSummary: targetAppt.shedSummary || '',
                    aiDiagnosisSummary: targetAppt.aiDiagnosisSummary || '',
                    linkedDiagnoses: targetAppt.linkedDiagnoses || [],
                    attachedPrescriptions: targetAppt.attachedPrescriptions || [],
                    uploadedAttachments: targetAppt.uploadedAttachments || [],
                  }
                })()}
                onEndCall={handleEndCall}
              />
              {!isFullscreenRx && (
                <div className="pmx-unified-connection-banner">
                  <Icon name="stethoscope" size={14} />
                  <span>{t('rxUnifiedWorkspaceBanner')}</span>
                </div>
              )}
            </div>
          )}

          {callMode && !isFullscreenRx && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t('consultSplitResizerLabel')}
              aria-valuemin={25}
              aria-valuemax={70}
              aria-valuenow={Math.round(splitLeftPct)}
              className="pmx-split-drag-handle"
              onPointerDown={handleSplitDragStart}
              onDoubleClick={() => setSplitLeftPct(DEFAULT_SPLIT_LEFT_PCT)}
              onKeyDown={handleSplitKeyDown}
              title={t('consultSplitResizerHint')}
            >
              <span className="pmx-split-grip-pill" aria-hidden="true">
                <GripVertical size={13} />
              </span>
            </div>
          )}

          <div id="pmx-rx-right-pane" className={`pmx-split-right-pane${isFullscreenRx ? ' is-fullscreen' : ''}`}>
            <div className="telemedicine-builder-heading">
              <div>
                <span className="telemedicine-eyebrow">{t('veterinarianWorkspace')}</span>
                <h2 id="prescription-builder-heading">{t('digitalPrescriptionBuilder')}</h2>
                <p>{t('prescriptionBuilderDescription')}</p>
                {importedGuideTitle && (
                  <div className="pmx-imported-guide-badge" role="status">
                    <strong>{t('rxImportedFromGuideBadge')}</strong>
                    <span> · {importedGuideTitle}</span>
                  </div>
                )}
                {editingPendingInternRx && !rxDeliveredRecord?.isImmutable && (
                  <div className="pmx-cosign-active-banner" role="status">
                    <span>
                      {t('rxReviewingInternDraftBadge', {
                        intern: editingPendingInternRx.preparedByName,
                        rxCode: editingPendingInternRx.rxCode,
                      })}
                    </span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {callMode && (
                  <button
                    type="button"
                    className={`pmx-fullscreen-rx-btn${isFullscreenRx ? ' is-active' : ''}`}
                    onClick={() => setIsFullscreenRx((prev) => !prev)}
                  >
                    {isFullscreenRx ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                    <span>{isFullscreenRx ? t('rxRestoreSplitBtn') : t('rxExpandFullscreenBtn')}</span>
                  </button>
                )}
                {isInternVet && rxDeliveredRecord?.status !== 'approved' ? (
                  <>
                    <button className="telemedicine-save-button" type="button" onClick={handleOpenRxReview} style={{ padding: '9px 15px', borderRadius: '10px' }}>
                      <Icon name="send" size={17} />
                      {useManualSupervisor
                        ? t('rxSavePrintManualDraftBtn')
                        : rxDeliveredRecord?.status === 'pending_approval'
                          ? t('rxPendingStatusBadge')
                          : t('rxSubmitToSupervisorBtn')}
                    </button>
                    {useManualSupervisor && (
                      <button className="telemedicine-print-button" type="button" onClick={printPrescription} style={{ padding: '9px 15px', borderRadius: '10px' }}>
                        <Icon name="pdf" size={17} />
                        {t('rxPrintWatermarkedDraftBtn')}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button className="telemedicine-save-button" type="button" onClick={handleOpenRxReview} style={{ padding: '9px 15px', borderRadius: '10px' }}>
                      <Icon name="send" size={17} />
                      {rxDeliveredRecord?.isImmutable
                        ? t('rxImmutableLockedBadge')
                        : editingPendingInternRx
                          ? t('rxApproveCoSignBtn')
                          : t('rxReviewAndSendBtn')}
                    </button>
                    <button className="telemedicine-print-button" type="button" onClick={printPrescription} style={{ padding: '9px 15px', borderRadius: '10px' }}>
                      <Icon name="pdf" size={17} />
                      {t('printSavePdf')}
                    </button>
                  </>
                )}
              </div>
            </div>

        {rxDeliveredRecord?.isImmutable && (
          <div className="pmx-rx-sent-banner" style={{ marginBottom: '12px' }} role="status">
            <Lock size={15} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <strong>{t('rxDeliveredSyncedFarmer')} ({rxDeliveredRecord.signatureDigest})</strong>
              <small>{t('rxImmutableFooterHint')}</small>
            </div>
            <button type="button" className="pmx-secondary-btn" onClick={handleResetForNewRx}>
              {t('rxStartNewBtn')}
            </button>
          </div>
        )}

        <div className={`telemedicine-builder-grid${rxStep === rxSteps.length - 1 ? ' is-review-step' : ''} dark:text-gray-100`}>
          <form className="telemedicine-entry-form dark:text-gray-100" onSubmit={(event) => event.preventDefault()}>
            {/* Five short steps instead of one long form (UI/UX redesign step 5). Everything stays in
                one prescription state, so moving between steps loses nothing and the preview keeps up. */}
            <StepHeader steps={rxSteps} current={rxStep} onSelect={goToRxStep} language={language} ariaLabel={t('rxStepsLabel')} />
            {rxStep === 0 && (
              <>
              <FormSection title={t('flockFarmerInformation')} icon="bird">
                <div className="telemedicine-fields-grid">
                  <Field label={t('farmerName')}><input value={prescription.farmerName} onChange={(event) => updatePrescription('farmerName', event.target.value)} /></Field>
                  <Field label={t('farmName')}><input value={prescription.farmName} onChange={(event) => updatePrescription('farmName', event.target.value)} /></Field>
                  <Field label={t('rxDistrict')}>
                    <select value={prescription.district} onChange={(event) => updatePrescription('district', event.target.value)}>
                      {BANGLADESH_DISTRICTS.map((dist) => <option key={dist} value={dist}>{t(`districts.${dist}`, dist)}</option>)}
                    </select>
                  </Field>
                  <Field label={t('age')}><input type="text" value={prescription.age} onChange={(event) => updatePrescription('age', event.target.value)} placeholder={t('agePlaceholder')} /></Field>
                  <Field label={t('flockSize')}><input type="number" min="0" value={prescription.flockSize} onChange={(event) => updatePrescription('flockSize', event.target.value)} /></Field>
                  <Field label={t('averageWeight')}><input type="number" min="0" step="any" value={prescription.averageWeight} onChange={(event) => updatePrescription('averageWeight', event.target.value)} placeholder={t('kg')} /></Field>
                  <Field label={t('birdType')}><select value={prescription.birdType} onChange={(event) => updatePrescription('birdType', event.target.value)}>{birdTypes.map((type) => <option key={type} value={type}>{t(`birdTypes.${type}`, type)}</option>)}</select></Field>
                </div>
              </FormSection>
              <OptionalFold title={t('veterinarianInformation')} hint={t('rxVetInfoHint')}>
                <div className="telemedicine-fields-grid">
                  <Field label={t('vetName')}><input disabled={Boolean(rxDeliveredRecord?.isImmutable)} value={prescription.vetName} onChange={(event) => updatePrescription('vetName', event.target.value)} placeholder={t('veterinarianName')} /></Field>
                  <Field label={t('degrees')}><input disabled={Boolean(rxDeliveredRecord?.isImmutable)} value={prescription.vetDegrees} onChange={(event) => updatePrescription('vetDegrees', event.target.value)} placeholder={t('degreesPlaceholder')} /></Field>
                  <Field label={t('registrationNumber')}><input disabled={Boolean(rxDeliveredRecord?.isImmutable)} value={prescription.registrationNumber} onChange={(event) => { updatePrescription('registrationNumber', event.target.value); updatePrescription('bvcRegNo', event.target.value) }} placeholder={t('registrationId')} /></Field>
                  <Field label={t('clinicDetails')}><input disabled={Boolean(rxDeliveredRecord?.isImmutable)} value={prescription.clinicDetails} onChange={(event) => updatePrescription('clinicDetails', event.target.value)} placeholder={t('clinicDetailsPlaceholder')} /></Field>
                  <Field label={t('rxDigitalSignatureLabel')} className="telemedicine-field--wide"><input disabled={Boolean(rxDeliveredRecord?.isImmutable)} value={prescription.digitalSignature} onChange={(event) => updatePrescription('digitalSignature', event.target.value)} placeholder={t('rxDigitalSignaturePlaceholder')} /></Field>
                </div>
              </OptionalFold>
              </>
            )}
            {rxStep === 1 && (
              <FormSection title={t('clinicalHistoryDiagnosis')} icon="clipboard">
                <Field label={t('rxHistoryLabel')}>
                  <textarea rows="2" value={prescription.historyNotes} onChange={(event) => updatePrescription('historyNotes', event.target.value)} placeholder={t('rxHistoryPlaceholder')} />
                </Field>
                <Field label={t('rxClinicalSignsLabel')}>
                  <textarea rows="2" value={prescription.clinicalSigns} onChange={(event) => updatePrescription('clinicalSigns', event.target.value)} placeholder={t('rxClinicalSignsPlaceholder')} />
                </Field>
                <div className="telemedicine-tag-entry">
                  <Field label={t('chiefComplaints')}><input value={complaintDraft} onChange={(event) => setComplaintDraft(event.target.value)} placeholder={t('symptomPlaceholder')} /></Field>
                  <button type="button" className="telemedicine-add-button" onClick={addComplaint}><Icon name="plus" size={15} />{t('add')}</button>
                </div>
                {prescription.complaints.length > 0 && <div className="telemedicine-tags">{prescription.complaints.map((complaint) => <span key={complaint}>{complaint}<button type="button" aria-label={t('removeFile', { name: complaint })} onClick={() => updatePrescription('complaints', prescription.complaints.filter((item) => item !== complaint))}><Icon name="close" size={13} /></button></span>)}</div>}
                <Field label={t('tentativeDiagnosis')}><input value={prescription.diagnosis} onChange={(event) => updatePrescription('diagnosis', event.target.value)} placeholder={t('diagnosisPlaceholder')} /></Field>
              </FormSection>
            )}
            {rxStep === 2 && (
              <FormSection title={t('medicationDetails')} icon="pill">
                <div className="telemedicine-medication-list">
                  {medications.map((medication, index) => (
                    <HybridMedicationRow
                      key={medication.id}
                      medication={medication}
                      index={index}
                      canRemove={medications.length > 1}
                      medicineCategories={medicineCategories}
                      onPatch={patchMedication}
                      onRemove={(id) => setMedications((current) => current.filter((m) => m.id !== id))}
                      onApplyPreset={applyMasterMedicineToRow}
                      isLocked={Boolean(rxDeliveredRecord?.isImmutable)}
                      flockSize={prescription.flockSize}
                      averageWeight={prescription.averageWeight}
                    />
                  ))}
                </div>
                {!rxDeliveredRecord?.isImmutable && (
                  <button type="button" className="telemedicine-add-medication" onClick={() => setMedications((current) => [...current, emptyMedication()])}><Icon name="plus" size={16} />{t('addAnotherMedicine')}</button>
                )}
              </FormSection>
            )}
            {rxStep === 3 && (
              <FormSection title={t('rxInvestigationsAdvice')} icon="file">
                <Field label={t('rxManagementAdvice')}><textarea rows="4" value={prescription.advice} onChange={(event) => updatePrescription('advice', event.target.value)} placeholder={t('rxManagementAdvicePlaceholder')} /></Field>
                <Field label={t('rxFollowUpDate')}><input type="date" value={prescription.followUpDate} onChange={(event) => updatePrescription('followUpDate', event.target.value)} /></Field>
                <OptionalFold title={t('rxTestsFold')} hint={t('rxTestsFoldHint')} open={Boolean(prescription.tests)}>
                  <Field label={t('rxRecommendedTests')}><input value={prescription.tests} onChange={(event) => updatePrescription('tests', event.target.value)} placeholder={t('rxRecommendedTestsPlaceholder')} /></Field>
                </OptionalFold>
              </FormSection>
            )}
            {rxStep === 4 && (
              <section className="telemedicine-form-section pmx-rx-review-step dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
                <h3><span className="telemedicine-section-icon"><Icon name="file" size={17} /></span>{t('rxStepReview')}</h3>
                <p>{t('rxReviewStepHint')}</p>
                <ul className="pmx-rx-review-list">
                  <li><span>{t('farmerName')}</span><strong>{prescription.farmerName || t('rxNotEntered')}</strong></li>
                  <li><span>{t('tentativeDiagnosis')}</span><strong>{prescription.diagnosis || t('rxNotEntered')}</strong></li>
                  <li><span>{t('medicationDetails')}</span><strong>{t('rxReviewMedicineCount', { count: language === 'bn' ? String(filledMedicineCount).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : filledMedicineCount })}</strong></li>
                  <li><span>{t('rxFollowUpDate')}</span><strong>{prescription.followUpDate || t('rxNotEntered')}</strong></li>
                </ul>
              </section>
            )}
            <StepNav
              current={rxStep}
              total={rxSteps.length}
              onBack={() => goToRxStep(rxStep - 1)}
              onNext={() => goToRxStep(rxStep + 1)}
              backLabel={t('stepBack')}
              nextLabel={t('stepNext')}
              submit={null}
            />
          </form>

          <aside className="telemedicine-preview-column dark:text-gray-100" aria-label={t('rxLivePreview')}>
            <div className="telemedicine-preview-topline"><span><Icon name="file" size={16} />{t('rxLivePreview')}</span><span>{t('rxPreviewBadge')}</span></div>
            <article className="prescription-preview dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
              {/* Centred PoultryMedix emblem watermark (8% opacity, kept in print) */}
              <DocWatermark className="pmx-rx-watermark-bg" layout="stacked" caption="PoultryMedix • Verified Digital Veterinary Rx" />
              {/* Diagonal Banner for Unverified Intern Drafts */}
              {((isInternVet && rxDeliveredRecord?.status !== 'approved') || (editingPendingInternRx && !rxDeliveredRecord?.isImmutable)) && (
                <div className="pmx-rx-draft-diagonal-overlay" aria-label={t('rxDraftPendingDiagBanner')}>
                  {internDraftBannerStamp}
                </div>
              )}
              <header className="prescription-pad-header">
                <div className="prescription-pad-brand"><span className="prescription-pad-logo"><Icon name="stethoscope" size={21} /></span><div><strong>{prescription.clinicDetails || t('rxClinicDefault')}</strong><span>{t('rxPadHeader')}</span></div></div>
                <div className="prescription-pad-vet"><strong>{formatVetHeaderDisplay(formatDoctorName(prescription.vetName), prescription.vetDegrees) || t('rxVetDefault')}</strong><span>{prescription.registrationNumber ? `${t('rxRegPrefix')} ${prescription.registrationNumber}` : t('rxRegDefault')}</span></div>
              </header>
              <div className="prescription-pad-rule" />
              <div className="prescription-preview-title"><span>{t('rxTitleUpper')}</span><time>{new Date().toLocaleDateString(language === 'bn' ? 'bn-BD' : undefined)}</time></div>
              <div className="prescription-info-grid">
                <div><span>{t('rxFarmerUpper')}</span><strong>{prescription.farmerName || '—'}</strong></div>
                <div><span>{t('rxFarmDistrictUpper')}</span><strong>{[prescription.farmName, prescription.upazila, prescription.district ? t(`districts.${prescription.district}`, prescription.district) : ''].filter(Boolean).join(' · ') || '—'}</strong></div>
                <div><span>{t('rxBirdTypeUpper')}</span><strong>{t(`birdTypes.${prescription.birdType}`, prescription.birdType)}</strong></div>
                <div><span>{t('rxAgeUpper')}</span><strong>{prescription.age || '—'}</strong></div>
                <div><span>{t('rxFlockSizeUpper')}</span><strong>{prescription.flockSize || '—'}</strong></div>
                <div><span>{t('rxAvgWeightUpper')}</span><strong>{prescription.averageWeight ? `${prescription.averageWeight} ${t('kg')}` : '—'}</strong></div>
              </div>
              <section className="prescription-preview-block">
                <h3>{t('rxComplaintsHeading')}</h3>
                <p>{[prescription.historyNotes, ...prescription.complaints].filter((v, idx, arr) => v && arr.indexOf(v) === idx).join(' · ') || t('rxNoSymptoms')}</p>
              </section>
              {prescription.clinicalSigns && (
                <section className="prescription-preview-block">
                  <h3>{t('rxClinicalSignsLabel')}</h3>
                  <p>{prescription.clinicalSigns}</p>
                </section>
              )}
              <section className="prescription-preview-block"><h3>{t('rxDiagnosisHeading')}</h3><p>{prescription.diagnosis || t('rxNotEntered')}</p></section>
              <section className="prescription-rx-block">
                <div className="prescription-rx-mark">℞</div>
                {medications.map((medication, index) => {
                  const showWithdrawalWarn = isWithdrawalRequiredMedication(medication)
                  const calcSummary = calculateFlockMedicationTotals({
                    flockSize: prescription.flockSize,
                    averageWeightKg: prescription.averageWeight,
                    doseMgKg: medication.dosage || medication.suggestedDose,
                    duration: medication.duration,
                  })
                  return (
                    <div className="prescription-preview-medication" key={medication.id}>
                      <strong>
                        {index + 1}. {medication.name || medication.tradeName || t('rxMedicineNameDefault')}
                        {medication.genericName ? ` (${medication.genericName})` : ''}
                        {medication.company ? ` · ${medication.company}` : ''}
                      </strong>
                      <span>
                        {[
                          medication.packSize,
                          medication.approxMrpBdt,
                          medication.route || t(`formulations.${medication.formulation}`, medication.formulation),
                          medication.dosage,
                          medication.frequency,
                          medication.duration && `${medication.duration} ${t(medication.durationType === 'Weeks' ? 'weeks' : 'days')}`,
                        ].filter(Boolean).join(' · ')}
                      </span>
                      {calcSummary.hasBiomass && calcSummary.dailyActiveGm != null && (
                        <small style={{ color: '#047857', fontWeight: 700 }}>
                          {t('rxTotalBiomassLabel')}: {calcSummary.biomassKg} kg · {t('rxDailyActiveCalcLabel')}: {calcSummary.dailyActiveGm} g/day ({calcSummary.courseActiveGm} g / {calcSummary.days}d)
                        </small>
                      )}
                      {(medication.withdrawal || showWithdrawalWarn) && (
                        <small className={showWithdrawalWarn ? 'pmx-preview-withdrawal-warn' : ''}>
                          {t('rxWithdrawalPrefix')}: {medication.withdrawal || (language === 'bn' ? 'কমপক্ষে ৫-৭ দিন যাচাই করুন' : 'Mandatory withdrawal period')}
                        </small>
                      )}
                    </div>
                  )
                })}
              </section>

              {(prescription.tests || prescription.advice) && <section className="prescription-preview-block"><h3>{t('rxInvestigationsAdvice')}</h3>{prescription.tests && <p><strong>{t('rxRecommendedTests')}:</strong> {prescription.tests}</p>}{prescription.advice && <p>{prescription.advice}</p>}</section>}
              <div className="prescription-preview-followup"><span>{t('rxFollowUpUpper')}</span><strong>{prescription.followUpDate || t('historyAsAdvised')}</strong></div>
              <p className="pmx-preview-regulatory-footer">
                {language === 'bn' ? RX_MANDATORY_REGULATORY_BN : RX_MANDATORY_REGULATORY_EN}
              </p>
              <footer className="prescription-pad-footer">
                <span>
                  {rxDeliveredRecord?.isImmutable
                    ? `${t('rxImmutableLockedBadge')} · ${rxDeliveredRecord.signatureDigest}`
                    : t('rxDisclaimerFooter')}
                </span>
                <div>
                  <span className="prescription-signature">{prescription.digitalSignature || prescription.vetName || t('rxSignatureDefault')}</span>
                  <small>{prescription.registrationNumber || t('rxSignatureSeal')}</small>
                </div>
              </footer>
              {(() => {
                const preparedBy = rxDeliveredRecord?.preparedByName || editingPendingInternRx?.preparedByName || prescription.preparedByName
                if (!preparedBy) return null
                const dualLines = formatDualAttributionLines({
                  preparedByName: preparedBy,
                  verifiedByName: rxDeliveredRecord?.verifiedByName || prescription.vetName,
                  verifiedByDegrees: rxDeliveredRecord?.verifiedByDegrees || prescription.vetDegrees,
                  verifiedByRegNo: rxDeliveredRecord?.verifiedByRegNo || prescription.bvcRegNo || prescription.registrationNumber,
                })
                return (
                  <div className="pmx-preview-dual-attribution dark:bg-gray-900 dark:border-gray-700">
                    <div><strong>{t('rxPreparedByLabel')}:</strong> {dualLines.preparedByLine}</div>
                    <div><strong>{t('rxVerifiedAuthorizedByLabel')}:</strong> {dualLines.verifiedByLine}</div>
                  </div>
                )
              })()}
              <div className="pmx-rx-verification-footer-strip dark:border-gray-700">
                <span>
                  <strong>{t('rxVerificationIdLabel')}:</strong>{' '}
                  {rxDeliveredRecord?.rxCode || editingPendingInternRx?.rxCode || prescription.rxCode || 'PMX-RX-DRAFT'}
                </span>
                <span>
                  {rxDeliveredRecord?.approvedAt || rxDeliveredRecord?.lockedAt || rxDeliveredRecord?.createdAt || new Date().toLocaleString()}
                </span>
                <span>Generated via PoultryMedix Clinical Stewardship Platform</span>
              </div>
            </article>
            {saveMessage && <p className="telemedicine-status telemedicine-save-status" role="status">{saveMessage}</p>}
            {saveError && <p className="telemedicine-error" role="alert">{saveError}</p>}
            <button className="telemedicine-save-button" type="button" onClick={handleOpenRxReview}>
              <Icon name="send" size={17} />
              {isInternVet && rxDeliveredRecord?.status !== 'approved'
                ? (useManualSupervisor
                    ? t('rxSavePrintManualDraftBtn')
                    : rxDeliveredRecord?.status === 'pending_approval'
                      ? t('rxPendingStatusBadge')
                      : t('rxSubmitToSupervisorBtn'))
                : rxDeliveredRecord?.isImmutable
                  ? t('rxImmutableLockedBadge')
                  : editingPendingInternRx
                    ? t('rxApproveCoSignBtn')
                    : t('rxReviewAndSendBtn')}
            </button>
            {isInternVet && useManualSupervisor && rxDeliveredRecord?.status !== 'approved' && (
              <button className="telemedicine-print-button" type="button" onClick={printPrescription} style={{ width: '100%', justifyContent: 'center', marginTop: '8px' }}>
                <Icon name="pdf" size={17} />
                {t('rxPrintWatermarkedDraftBtn')}
              </button>
            )}
            <p className="telemedicine-preview-note">{t('rxSyncNote')}</p>
          </aside>
        </div>
          </div>
        </div>
      </section>}

      {detailsModalDoctor && (
        <DoctorDetailsModal
          key={detailsModalDoctor.id}
          doctor={detailsModalDoctor}
          badgeStatus={vetBadgeById[detailsModalDoctor.id] || 'unavailable'}
          initialDate={booking.date}
          initialTime={booking.vetId === detailsModalDoctor.id ? booking.time : ''}
          slotVersion={slotVersion}
          onSelectSlotAndContinue={({ doctorId, date, time }) => {
            setBooking((current) => ({ ...current, vetId: doctorId, date, time }))
            setSlotError('')
            setDetailsModalDoctorId('')
          }}
          onClose={() => setDetailsModalDoctorId('')}
        />
      )}

      {checkoutOpen && checkoutBookingRef && (() => {
        const checkoutTarget = checkoutBooking || resolveBookingPayloadWithTarget(booking)
        return (
          <MfsCheckoutModal
            purpose="telemedicine"
            bookingId={checkoutBookingRef}
            doctorId={selectedVet.id}
            amountBdt={pointDiscountQuote.finalFeeBdt}
            preferredMethod={toMfsMethodId(checkoutTarget.payment)}
            summaryRows={[
              { label: t('checkoutDoctorLabel'), value: selectedVet.name },
              { label: t('checkoutSlotLabel'), value: `${checkoutTarget.date} · ${checkoutTarget.time}` },
              {
                label: t('checkoutFarmerLabel'),
                value: `${sanitizePaymentInput(checkoutTarget.farmer, 80) || t('farmer')} · ${t(`districts.${checkoutTarget.district}`, checkoutTarget.district)}`,
              },
              { label: t('mfsBookingRefLabel'), value: checkoutBookingRef },
            ]}
            onClose={() => setCheckoutOpen(false)}
            onPending={handleMfsPending}
            onVerified={handleMfsVerified}
          />
        )
      })()}

      {receiptModalOpen && (verifiedReceipt || pendingReceipt) && (
        <DigitalReceiptModal
          receipt={verifiedReceipt || pendingReceipt}
          onClose={() => setReceiptModalOpen(false)}
        />
      )}

      {rxReviewOpen && (
        <RxReviewModal
          prescription={prescription}
          medications={medications}
          deliveredRecord={rxDeliveredRecord}
          isInternVet={isInternVet}
          isManualSupervisorDraft={Boolean(isInternVet && useManualSupervisor)}
          supervisorDoctor={activeSupervisorDoctor}
          isCoSignMode={Boolean(editingPendingInternRx)}
          isSubmitting={rxSubmitting}
          errorText={saveError}
          onConfirmSend={savePrescription}
          onPrintPdf={printPrescription}
          onClose={() => setRxReviewOpen(false)}
        />
      )}
    </main>
  )
}
