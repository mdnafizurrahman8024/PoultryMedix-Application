import { useEffect, useMemo, useRef, useState } from 'react'
import { GripHorizontal, GripVertical, Lock, Maximize2, Minimize2 } from 'lucide-react'
import Icon from '../components/Icon.jsx'
import BdPlaceInput from '../components/BdPlaceInput.jsx'
import SuggestInput from '../components/SuggestInput.jsx'
import RxChips from './RxChips.jsx'
import { bdPlaceLabel, resolveDistrictRecord } from '../data/bangladeshLocations.js'
import { RX_FOLLOW_UP_DAYS, RX_SIGN_CODES, followUpDate, recentFarmers, recentMedicines, searchDiseases } from '../lib/rxQuickFill.js'
import { loadIndex } from '../lib/knowledgeBase.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { fetchMyPrescriptions, shownAge } from '../lib/prescriptionSync.js'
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
  getDoctorLocalizedFields,
  getDoctorsDirectory,
  incrementDoctorContributionCount,
  incrementDoctorServiceCounter,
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
} from '../lib/telehealthNotifier.js'
import { getSheds, POULTRYMEDIX_SHEDS_UPDATED_EVENT } from '../lib/shedManager.js'
import DocWatermark from '../components/DocWatermark.jsx'
import {
  BOOKING_TARGET_MODES,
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
  getSupervisedRxQueue,
  returnInternRxDraft,
  syncSupervisedRxFromServer,
} from '../lib/supervisedRxStore.js'
import { supabase } from '../lib/supabase.js'
import { useUser } from '../context/user-context.js'
import { useLanguage } from '../context/useLanguage.js'
import {
  REAL_VETS,
  badgeFromDirectoryRow,
  buildVetPrescriptionInsert,
  claimVetDirectoryEntry,
  fetchVetDirectory,
  formatDoctorName,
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
  useConsultFees,
  toMfsMethodId,
  verifiedRecordPatch,
} from '../lib/mfsPaymentsApp.js'
import { birdCount, consultFee } from '../lib/consultFees.js'
import { isLocalTestBypassActive, requestSignIn } from '../lib/devAccess.js'
import DigitalReceiptModal from './DigitalReceiptModal.jsx'
import ConsultationCallRoom from './ConsultationCallRoom.jsx'
import DoctorDetailsModal from './DoctorDetailsModal.jsx'
import VetDirectoryCard from './VetDirectoryCard.jsx'
import VetAvailabilityManager from './VetAvailabilityManager.jsx'
import {
  BdLocationCascade,
  BookingAudioClips,
  BookingConcernField,
  BookingDoctorSummary,
  BookingFlockFields,
  ConsultFeeTable,
  SlotPicker,
} from './ConsultBookingForm.jsx'
import { useSlotActivityRefresh } from './useSlotActivityRefresh.js'
import {
  BOOKING_AUDIO_LIMITS,
  BOOKING_DAYS_AHEAD,
  INTAKE_LIMITS,
  SHED_OTHER,
  applyPrefillToIntake,
  applyShedToIntake,
  bookingAttachmentCount,
  bookingAudioErrorKey,
  bookingErrorKey,
  buildIntakePayload,
  checkBookingAudioFile,
  checkoutFromHold,
  createInitialIntake,
  dhakaDateStr,
  dhakaDayList,
  dhakaTimeHHMM,
  fillIntakeFromProfile,
  holdRemaining,
  normalizeSlotRows,
  pickInitialSlotDay,
  recordingFileName,
  validateIntake,
} from '../lib/consultBooking.js'
import { createConsultSlotsApi } from '../lib/consultSlotsApi.js'
import { createConsultCallApi } from '../lib/consultCallApi.js'
import { callBanner, callBannerKey, isBookingRef, slotCountdown } from '../lib/consultCall.js'
import { RX_FOR_BOOKING_EVENT, consumeRxForBooking, notifyConsultRxSent, openCallRoom } from '../lib/consultCallEvents.js'
import VetConsultQueue from './VetConsultQueue.jsx'
import { CareResults, MyPatients, MyVetRatings } from './CareFollowup.jsx'
import { useVetRatings } from './useCare.js'
import InternCases from './InternCases.jsx'
import { ReturnDraftForm } from './CaseInternPanel.jsx'
import BookingChange, { RefundLine } from './BookingChange.jsx'
import { EnableRemindersButton } from './CallRoomPanel.jsx'
import { DEV_GUEST_VET_ID, buildDevGuestVetRow, createLocalVetSlotsStore, shouldShowDevGuestVet } from '../lib/localVetSlots.js'
import HybridMedicationRow from './HybridMedicationRow.jsx'
import RxReviewModal from './RxReviewModal.jsx'
import { OptionalFold, StepHeader, StepNav } from '../components/StepFlow.jsx'
import { signCodesOf } from '../lib/dxSigns.js'
import './Telemedicine.css'

const VET_DIRECTORY_REFRESH_EVENT = 'poultrymedix:vet-directory-refresh'
// Dev Guest only: the test vet card's "Taking bookings" switch (no Supabase on the local bypass).
const DEV_GUEST_VET_AVAILABLE_KEY = 'poultrymedix_dev_vet_available_v1'
const SLOT_REFETCH_CODES = new Set(['slot_taken', 'slot_unavailable', 'slot_past', 'slot_not_found'])

function readDevGuestVetAvailable() {
  try {
    return window.localStorage.getItem(DEV_GUEST_VET_AVAILABLE_KEY) !== '0'
  } catch {
    return true
  }
}

function writeDevGuestVetAvailable(available) {
  try {
    window.localStorage.setItem(DEV_GUEST_VET_AVAILABLE_KEY, available ? '1' : '0')
  } catch {
    // storage unavailable: the switch resets on reload
  }
}

/** Dev Guest test card ("(test)", is_test) in the directory, so the vet ↔ farmer slot loop can be tested locally. */
function devGuestDirectoryRow() {
  return buildDevGuestVetRow({ available: readDevGuestVetAvailable() })
}

/** District id from any spelling, or '' when it is not one of the 64. */
const knownDistrict = (value) => resolveDistrictRecord(value)?.id || ''

const birdTypes = ['Broiler', 'Layer', 'Sonali', 'Duck', 'Native', 'Breeder', 'Pigeon', 'Other']

// Nothing is chosen for the vet: what is left empty reads "Not stated" on the prescription.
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
  district: '',
  upazila: '',
  age: '',
  flockSize: '',
  averageWeight: '',
  birdType: '',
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
  generation: '',
  route: '',
  formulation: '',
  dosage: '',
  suggestedDose: '',
  frequency: '',
  duration: '',
  durationType: 'Days',
  withdrawal: '',
  meatWithdrawalDays: '',
  eggWithdrawalDays: '',
})

const toBnDigits = (value) => String(value).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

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
  // The Dev Guest test vet card exists only while the local-test bypass is active (never in production).
  const showDevGuestVet = shouldShowDevGuestVet({ isDevGuest, bypassActive: isLocalTestBypassActive() })
  // "Mark paid (Dev test)": confirms a local Dev Guest booking without any payment call. Only on the
  // Vite dev server with the local-test bypass on (import.meta.env.DEV is false in production builds).
  const devMarkPaidAllowed = Boolean(import.meta.env.DEV) && showDevGuestVet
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
  // Booking intake (book_vet_slot p_intake): shed, caller, flock, location, problem.
  const [intake, setIntake] = useState(() => {
    const base = createInitialIntake({ profile, prefill: initialPrefill })
    const shedsNow = getSheds()
    const prefillShed = initialPrefill?.shedId ? shedsNow.find((s) => s.id === initialPrefill.shedId) : null
    if (prefillShed) return applyPrefillToIntake(applyShedToIntake(base, prefillShed, { profile }), { concern: initialPrefill?.concern })
    if (shedsNow.length === 0 || initialPrefill?.flockCount || initialPrefill?.birdAgeDays || initialPrefill?.birdType) {
      return { ...base, shedId: SHED_OTHER }
    }
    return base
  })
  const [intakeProfileId, setIntakeProfileId] = useState(() => profile?.id || '')
  if ((profile?.id || '') !== intakeProfileId) {
    setIntakeProfileId(profile?.id || '')
    setIntake((prev) => fillIntakeFromProfile(prev, profile))
  }
  const [intakeErrors, setIntakeErrors] = useState({})
  const [slotDay, setSlotDay] = useState('')
  const [selectedSlotId, setSelectedSlotId] = useState('')
  const [vetSlotsState, setVetSlotsState] = useState({ vetId: '', ok: true, rows: [] })
  const [slotsNonce, setSlotsNonce] = useState(0)
  const [hold, setHold] = useState(null)
  const [holdBusy, setHoldBusy] = useState(false)
  const [bookingErrorState, setBookingErrorState] = useState({ key: '', detail: '' })
  const [myBookings, setMyBookings] = useState([])
  const [myRefunds, setMyRefunds] = useState({})
  const [cancellingRef, setCancellingRef] = useState('')
  const [allDiagnosisLogs, setAllDiagnosisLogs] = useState(() => getClinicalLogs('diagnosis'))
  const [allPrescriptionLogs, setAllPrescriptionLogs] = useState(() => getClinicalLogs('prescription'))
  const [selectedHistoryRxIds, setSelectedHistoryRxIds] = useState(() => {
    const firstShed = initialPrefill?.shedId ? getSheds().find((s) => s.id === initialPrefill.shedId) : null
    if (!firstShed) return []
    return getShedLinkedPrescriptions(firstShed, getClinicalLogs('prescription')).slice(0, 3).map((rx) => rx.id)
  })
  const [uploadedAttachments, setUploadedAttachments] = useState(() => (
    Array.isArray(initialPrefill?.photos) ? initialPrefill.photos : []
  ))
  const [attachmentError, setAttachmentError] = useState('')
  // Sound clips (cough, breathing): { id, fileName, mimeType, sizeBytes, seconds, url } kept in this
  // browser (object URLs, never uploaded). Photos + clips = attachment_count.
  const [audioClips, setAudioClips] = useState([])
  const [audioError, setAudioError] = useState('')
  const audioClipsRef = useRef([])
  const [booking, setBooking] = useState(() => {
    const today = getLocalTodayDateStr()
    return {
      vetId: REAL_VETS[0].id,
      district: knownDistrict(initialPrefill?.district),
      upazila: initialPrefill?.upazila || '',
      farmer: '',
      farm: initialPrefill?.shedName || '',
      manualBirdType: initialPrefill?.birdType ? normalizeBirdSpecies(initialPrefill.birdType) : 'Broiler',
      manualTotalBirds: initialPrefill?.flockCount || '',
      manualAgeDays: initialPrefill?.birdAgeDays || '',
      concern: initialPrefill?.concern || '',
      date: today,
      time: '',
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
  const [vetDirectoryRows, setVetDirectoryRows] = useState(() => mergeVetDirectory(showDevGuestVet ? [devGuestDirectoryRow()] : (isDevGuest ? [] : readCachedVetDirectory())))
  const directoryDoctors = useMemo(() => vetDirectoryRows.map(vetRowToDoctor).filter(Boolean), [vetDirectoryRows])
  const vetRatings = useVetRatings({ isDevGuest })
  const myDirectoryEntry = useMemo(() => directoryDoctors.find((doc) => doc.isMe) || null, [directoryDoctors])
  const [availabilityBusy, setAvailabilityBusy] = useState(false)
  const [availabilityError, setAvailabilityError] = useState('')
  const [, setSlotVersion] = useState(0)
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
      digitalSignature: role === 'INTERN_VET' || !activeDoc.name ? '' : `${activeDoc.name} (${activeDoc.regNo})`,
      manualSupervisor: isInternManualInit,
      manualSupervisorName: isInternManualInit ? (profile?.manual_supervisor_name || '') : '',
      manualSupervisorDesignationOrg: isInternManualInit ? (profile?.manual_supervisor_designation_org || '') : '',
      manualSupervisorBvcNo: isInternManualInit ? (profile?.manual_supervisor_bvc_no || '') : '',
      district: knownDistrict(initialPrefill?.district),
      upazila: initialPrefill?.upazila || '',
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
  const [supervisedRxRev, setSupervisedRxRev] = useState(0)
  // Quick fill for busy vets: own earlier prescriptions (server + this device), sign words, disease names.
  const [serverPrescriptions, setServerPrescriptions] = useState([])
  const [rxSigns, setRxSigns] = useState([])
  const [signLexicon, setSignLexicon] = useState(null)
  const [rxDiseases, setRxDiseases] = useState(null)
  const [medicineIndex, setMedicineIndex] = useState(null)
  useEffect(() => {
    if (!canAccessRxBuilder) return undefined
    let active = true
    import('../data/dxSignLexicon.json').then((module) => {
      const lexicon = module.default || module
      const signs = lexicon.signs
      if (active) setSignLexicon(lexicon)
      if (active) setRxSigns(RX_SIGN_CODES.map((code) => signs.find((sign) => sign.code === code)).filter(Boolean))
    }).catch(() => {})
    loadIndex().then((index) => { if (active) setMedicineIndex(index) }).catch(() => {})
    loadReferenceBundle().then((bundle) => { if (active) setRxDiseases(bundle.diseases) }).catch(() => {})
    if (profile?.id && !isDevGuest) {
      fetchMyPrescriptions(supabase, profile.id).then((rows) => { if (active) setServerPrescriptions(rows) }).catch(() => {})
    }
    return () => { active = false }
  }, [canAccessRxBuilder, profile?.id, isDevGuest])
  // Only this vet's own ones: the device log can also hold prescriptions of other people.
  const earlierPrescriptions = useMemo(() => {
    void supervisedRxRev
    const own = isInternVet
      ? getSupervisedRxQueue({ creatorId: profile?.id || 'intern-local' })
      : allPrescriptionLogs.filter((log) => log.bvcRegNo && log.bvcRegNo === selfDoctor?.regNo)
    return [...serverPrescriptions, ...own]
  }, [serverPrescriptions, allPrescriptionLogs, isInternVet, profile?.id, selfDoctor?.regNo, supervisedRxRev])
  const farmerChips = useMemo(() => recentFarmers(earlierPrescriptions), [earlierPrescriptions])
  const medicineChips = useMemo(() => recentMedicines(earlierPrescriptions, { birdType: prescription.birdType }), [earlierPrescriptions, prescription.birdType])
  const filledMedicineCount = medications.filter((medication) => (medication.name || medication.tradeName || medication.genericName || '').trim()).length
  const [selectedSupervisorDocId, setSelectedSupervisorDocId] = useState(() => (
    profile?.supervisor_id || ''
  ))
  const [useManualSupervisor, setUseManualSupervisor] = useState(() => Boolean(profile?.manual_supervisor))
  const [manualSupName, setManualSupName] = useState(() => profile?.manual_supervisor_name || '')
  const [manualSupDesigOrg, setManualSupDesigOrg] = useState(() => profile?.manual_supervisor_designation_org || '')
  const [manualSupBvcNo, setManualSupBvcNo] = useState(() => profile?.manual_supervisor_bvc_no || '')
  const [manualSupContact, setManualSupContact] = useState(() => profile?.manual_supervisor_contact || '')
  const [editingPendingInternRx, setEditingPendingInternRx] = useState(null)
  // Intern Doctor: the draft the supervising doctor sent back, while it is being corrected.
  const [correctingReturnedRx, setCorrectingReturnedRx] = useState(null)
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
  // Card badge from the directory's live slot fields (list_vet_directory; Dev Guest: local store).
  const vetBadgeById = useMemo(() => {
    const map = {}
    for (const doc of directoryDoctors) map[doc.id] = badgeFromDirectoryRow(doc)
    return map
  }, [directoryDoctors])

  // Slot RPCs (202612250001). The Dev Guest gets the local simulation and makes no Supabase call.
  // The real doctors get no made-up schedule: only slots opened in My Availability exist.
  const localSlotsStore = useMemo(() => (isDevGuest
    ? createLocalVetSlotsStore({
        seedVetIds: [],
        isVetAvailable: (vetId) => vetId !== DEV_GUEST_VET_ID || readDevGuestVetAvailable(),
      })
    : null), [isDevGuest])
  const slotsApi = useMemo(
    () => createConsultSlotsApi({ client: supabase, isDevGuest, local: localSlotsStore }),
    [isDevGuest, localSlotsStore]
  )
  // Doctor-started calls (202612260001): the vet's paid consultations and the Rx → booking link.
  const callApi = useMemo(
    () => ((isDevGuest || isUuid(profile?.id))
      ? createConsultCallApi({
          client: supabase,
          isDevGuest,
          local: localSlotsStore,
          isVetRole: () => isRegisteredVet,
          isInternRole: () => isInternVet,
          userId: isUuid(profile?.id) ? profile.id : '',
        })
      : null),
    [isDevGuest, localSlotsStore, isRegisteredVet, isInternVet, profile?.id]
  )
  const showBookingForm = !isRegisteredVet
  const slotDays = useMemo(() => dhakaDayList(BOOKING_DAYS_AHEAD, clockMs), [clockMs])
  const slotsLoading = vetSlotsState.vetId !== selectedVet.id
  const vetSlots = useMemo(() => (slotsLoading ? [] : vetSlotsState.rows), [slotsLoading, vetSlotsState.rows])
  const activeSlotDay = pickInitialSlotDay(vetSlots, slotDays, slotDay)
  const chosenSlot = vetSlots.find((slot) => slot.slotId === selectedSlotId && slot.chipState === 'free') || null
  const holdState = hold?.ok ? holdRemaining(hold.heldUntil, clockMs) : null
  const holdIsLive = Boolean(hold?.ok && (hold.bookingStatus !== 'held' || (holdState && !holdState.expired)))
  const attachmentCount = bookingAttachmentCount(uploadedAttachments, audioClips)

  // Object URLs of the clips are released when a clip goes away and when the screen closes.
  useEffect(() => {
    audioClipsRef.current = audioClips
  }, [audioClips])
  useEffect(() => () => {
    for (const clip of audioClipsRef.current) URL.revokeObjectURL(clip.url)
  }, [])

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
  // Older device-only bookings; slot bookings (PMX-BK-…) are in the paid consultations list.
  const legacyQueueBookings = useMemo(
    () => myPersonalBookings.filter((appt) => !isBookingRef(appt.trxId)),
    [myPersonalBookings]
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
    // An intern's draft goes only to a vet the intern chose, never to the first one in the list.
    return matched || (isInternVet ? null : doctorsList[0] || VETERINARY_DOCTORS[0])
  }, [isInternVet, useManualSupervisor, manualSupName, manualSupDesigOrg, manualSupBvcNo, doctorsList, selectedSupervisorDocId])

  const internDraftBannerStamp = useMemo(() => {
    if (isInternVet && useManualSupervisor) {
      return formatManualSupervisorDraftStamp({
        internName: profile?.full_name || prescription.preparedByName,
        manualSupervisorName: manualSupName || activeSupervisorDoctor?.name,
      })
    }
    return t('rxDraftPendingDiagBanner')
  }, [isInternVet, useManualSupervisor, profile?.full_name, prescription.preparedByName, manualSupName, activeSupervisorDoctor?.name, t])
  // The saved supervisor arrives with the vet directory; the draft then names them (once per vet).
  const [namedSupervisorId, setNamedSupervisorId] = useState('')
  if (isInternVet && !useManualSupervisor && activeSupervisorDoctor && activeSupervisorDoctor.id !== namedSupervisorId) {
    setNamedSupervisorId(activeSupervisorDoctor.id)
    setPrescription((current) => ({
      ...current,
      vetId: activeSupervisorDoctor.id,
      vetName: activeSupervisorDoctor.name,
      vetDegrees: activeSupervisorDoctor.degrees,
      registrationNumber: activeSupervisorDoctor.regNo,
      bvcRegNo: activeSupervisorDoctor.regNo,
      clinicDetails: activeSupervisorDoctor.clinic,
    }))
  }
  const myPendingInternRxList = useMemo(() => {
    void supervisedRxRev
    if (!isRegisteredVet) return []
    return getPendingSupervisorRxList({
      supervisorId: profile?.id || myDoctorProfile?.id || '',
      supervisorRegNo: profile?.bvc_reg_no || myDoctorProfile?.regNo || '',
    })
  }, [supervisedRxRev, isRegisteredVet, profile?.id, profile?.bvc_reg_no, myDoctorProfile?.id, myDoctorProfile?.regNo])

  // Drafts written by or sent to this account, for the case cards of the intern and the doctor.
  const internDrafts = useMemo(() => {
    void supervisedRxRev
    if (isInternVet) return getSupervisedRxQueue({ creatorId: profile?.id || 'intern-local' })
    return isRegisteredVet ? getSupervisedRxQueue({
      supervisorId: profile?.id || myDoctorProfile?.id || '',
      supervisorRegNo: profile?.bvc_reg_no || myDoctorProfile?.regNo || '',
    }) : []
  }, [supervisedRxRev, isInternVet, isRegisteredVet, profile?.id, profile?.bvc_reg_no, myDoctorProfile?.id, myDoctorProfile?.regNo])
  // A draft for a given case goes only to that booking's doctor, so the supervisor is fixed.
  const internCaseRef = isInternVet && isBookingRef(prescription.bookingId) ? prescription.bookingId : ''

  const selectedShedId = intake.shedId && intake.shedId !== SHED_OTHER ? intake.shedId : ''
  const selectedShed = useMemo(
    () => registeredSheds.find((s) => s.id === selectedShedId) || null,
    [registeredSheds, selectedShedId]
  )
  const bookingMode = selectedShed ? BOOKING_TARGET_MODES.REGISTERED_SHED : BOOKING_TARGET_MODES.MANUAL_FARM
  // The saved shed with the farmer's edits in the form (the form values win).
  const bookingShed = useMemo(() => {
    if (!selectedShed) return null
    const ageNum = Number(intake.flockAgeDays)
    return {
      ...selectedShed,
      name: intake.shedName.trim() || selectedShed.name,
      species: intake.species.trim() || selectedShed.species,
      birdCount: Number(intake.flockSize) > 0 ? Number(intake.flockSize) : selectedShed.birdCount,
      currentAgeDays: intake.flockAgeDays !== '' && Number.isFinite(ageNum) ? ageNum : selectedShed.currentAgeDays,
    }
  }, [selectedShed, intake.shedName, intake.species, intake.flockSize, intake.flockAgeDays])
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
    selectedShed: bookingShed,
    manualInput: {
      upazila: intake.upazila,
      farmName: intake.shedName || intake.ownerName,
      birdType: intake.species,
      totalBirds: intake.flockSize,
      ageDays: intake.flockAgeDays,
    },
    attachedRxIds: selectedHistoryRxIds,
    uploadedFiles: uploadedAttachments,
    allDiagnoses: allDiagnosisLogs,
    allPrescriptions: allPrescriptionLogs,
    language,
  }), [
    bookingMode,
    bookingShed,
    intake.upazila,
    intake.shedName,
    intake.ownerName,
    intake.species,
    intake.flockSize,
    intake.flockAgeDays,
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

  const consultFees = useConsultFees()
  const consultationFee = consultFee(intake.flockSize, consultFees)
  const pointDiscountQuote = useMemo(() => calculatePointDiscountForConsultation({
    pointsBalance: farmerPointsBalance,
    feeBdt: consultationFee,
    // The MFS checkout charges the fee the server expects, so the points discount is off for now.
    enabled: false,
  }), [farmerPointsBalance, consultationFee])
  // A user never starts a call: the booked doctor calls (call room / Patient Queue, 202612260001).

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

  // Live data: the veterinarian directory, the open doctor's slots and my slot bookings. Refreshed
  // on open, on every vet_slot_activity realtime event, on focus / tab return and every 60 s.
  async function loadVetDirectoryRows() {
    const { rows: fetched } = await fetchVetDirectory(supabase, { isDevGuest })
    // A test card never comes from the server or the cache, only from the gated Dev Guest row below.
    const rows = fetched.filter((row) => row.id !== DEV_GUEST_VET_ID && row.is_test !== true)
    if (!isDevGuest || !localSlotsStore) return rows
    const withLocal = showDevGuestVet ? [...rows, devGuestDirectoryRow()] : rows
    return withLocal.map((row) => {
      const { local_completed_cases: localCases = 0, ...info } = localSlotsStore.directoryInfo(row.id)
      // Dev Guest: consultations finished here with a prescription count on the card (once each).
      return { ...row, ...info, completed_cases_count: (Number(row.completed_cases_count) || 0) + localCases }
    })
  }
  function refreshVetDirectory() {
    return loadVetDirectoryRows().then((rows) => setVetDirectoryRows(rows))
  }
  async function refreshMyBookings() {
    if (isGuestPreview && !isDevGuest) return
    const res = await slotsApi.listMyBookings()
    if (!res.ok) return
    setMyBookings(res.rows)
    if (res.rows.some((b) => b.status === 'cancelled')) setMyRefunds(await slotsApi.listMyRefunds())
  }
  useSlotActivityRefresh(slotsApi, () => {
    setSlotsNonce((n) => n + 1)
    return refreshMyBookings()
  }, { key: isDevGuest ? 'dev' : (profile?.id || 'anon') })

  // "Send prescription" (doctor) or "Write the draft" (intern of the case) from a call room / the case
  // list: load that booking into the prescription builder (bookingId = booking_ref), also when this
  // screen opens because of it.
  const rxForBookingRef = useRef(null)
  useEffect(() => {
    rxForBookingRef.current = (appt) => (isInternVet ? loadCaseIntoDraft(appt) : loadBookingIntoPrescription(appt))
  })
  useEffect(() => {
    if (!canAccessRxBuilder) return undefined
    const apply = () => {
      const pending = consumeRxForBooking()
      if (pending) window.setTimeout(() => rxForBookingRef.current?.(pending), 80)
    }
    apply()
    window.addEventListener(RX_FOR_BOOKING_EVENT, apply)
    return () => window.removeEventListener(RX_FOR_BOOKING_EVENT, apply)
  }, [canAccessRxBuilder])

  useEffect(() => {
    function onDirectoryRefresh() {
      setSlotsNonce((n) => n + 1)
    }
    window.addEventListener(VET_DIRECTORY_REFRESH_EVENT, onDirectoryRefresh)
    return () => window.removeEventListener(VET_DIRECTORY_REFRESH_EVENT, onDirectoryRefresh)
  }, [])

  // Every nonce bump refetches the directory and the open doctor's real slots (list_vet_slots,
  // next 7 Dhaka days); a doctor change refetches the slots at once.
  const selectedVetId = selectedVet?.id || ''
  useEffect(() => {
    let cancelled = false
    if (showBookingForm && selectedVetId) {
      slotsApi.listVetSlots(selectedVetId, { from: dhakaDateStr(Date.now()), days: BOOKING_DAYS_AHEAD }).then((res) => {
        if (cancelled) return
        setVetSlotsState({ vetId: selectedVetId, ok: res.ok, code: res.code, rows: normalizeSlotRows(res.rows) })
      })
    }
    if (slotsNonce > 0) {
      loadVetDirectoryRows().then((rows) => {
        if (!cancelled) setVetDirectoryRows(rows)
      }).catch(() => {})
    }
    return () => { cancelled = true }
    // loadVetDirectoryRows is recreated every render; the nonce is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotsApi, selectedVetId, slotsNonce, showBookingForm])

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
      const nextDistrict = knownDistrict(detail.district)
      const nextUpazila = String(detail.upazila || '').trim()
      const nextPhotos = Array.isArray(detail.photos) ? detail.photos : []
      const prefillShed = detail.shedId ? getSheds().find((s) => s.id === detail.shedId) : null
      if (prefillShed) {
        setIntake((prev) => applyPrefillToIntake(applyShedToIntake(prev, prefillShed), { concern: detail.concern }))
      } else {
        setIntake((prev) => {
          const next = applyPrefillToIntake(prev, detail)
          return detail.flockCount || detail.birdAgeDays || detail.birdType ? { ...next, shedId: SHED_OTHER } : next
        })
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
          ...(nextDistrict ? { district: nextDistrict, upazila: nextUpazila } : {}),
          ...(detail.diagnosis ? { diagnosis: detail.diagnosis } : {}),
          ...(detail.symptoms ? { clinicalSigns: detail.symptoms } : {}),
          ...(detail.flockCount ? { flockSize: String(detail.flockCount) } : {}),
          ...(detail.birdAgeDays ? { age: `${detail.birdAgeDays} days` } : {}),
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
            route: mappedRoute === 'Drops' ? 'Oral Drop' : (mappedRoute === 'Feed premix' ? 'Feed Mix' : 'Drinking Water'),
            formulation: entry.formulation || mappedRoute,
            dosage: entry.standardDose,
            suggestedDose: entry.standardDose,
            withdrawal: entry.withdrawalPeriod || '',
            meatWithdrawalDays: entry.withdrawalPeriod || '',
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

  /** A sign chip adds its words, or takes them out again. */
  function toggleSign(sign) {
    if (rxDeliveredRecord?.isImmutable) return
    setPrescription((current) => {
      const rest = current.complaints.filter((item) => item !== sign.en && item !== sign.bn)
      return { ...current, complaints: rest.length < current.complaints.length ? rest : [...rest, language === 'bn' ? sign.bn : sign.en] }
    })
  }

  function fillRecentFarmer(farmer) {
    if (rxDeliveredRecord?.isImmutable) return
    setPrescription((current) => ({ ...current, ...farmer, birdType: birdTypes.includes(farmer.birdType) ? farmer.birdType : current.birdType }))
  }

  /** Puts an earlier medicine in the first empty row, or in a new one. */
  function addRecentMedicine({ sameBird, ...medicine }) {
    if (rxDeliveredRecord?.isImmutable) return
    const known = getAllMasterMedicineEntries().find((entry) => entry.tradeName.toLowerCase() === medicine.name.toLowerCase())
    const filled = {
      ...emptyMedication(),
      ...medicine,
      tradeName: medicine.name,
      formulation: medicine.route,
      meatWithdrawalDays: medicine.withdrawal,
      suggestedDose: sameBird ? '' : known?.standardDose || '',
    }
    setMedications((current) => {
      const empty = current.findIndex((row) => !(row.name || row.tradeName || row.genericName || '').trim())
      return empty < 0 ? [...current, filled] : current.map((row, index) => (index === empty ? { ...filled, id: row.id } : row))
    })
  }

  function scrollToUnifiedWorkspace(targetId = 'pmx-unified-vet-workspace') {
    window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  function clearBookingFeedback() {
    setSlotError('')
    setBookingErrorState({ key: '', detail: '' })
    setBookingMessage('')
  }

  /** Saved shed picked (or "Other / Not in a shed"): fill / clear the shed-derived fields. */
  function handleIntakeShedChange(value) {
    const shed = value === SHED_OTHER ? null : (registeredSheds.find((s) => s.id === value) || null)
    setIntake((prev) => applyShedToIntake(prev, shed, { profile }))
    setIntakeErrors({})
    clearBookingFeedback()
    setSelectedHistoryRxIds(shed ? getShedLinkedPrescriptions(shed, allPrescriptionLogs).slice(0, 3).map((r) => r.id) : [])
  }

  function updateIntake(field, value) {
    setIntake((prev) => ({ ...prev, [field]: value }))
    setIntakeErrors((prev) => (prev[field] ? { ...prev, [field]: '' } : prev))
    clearBookingFeedback()
  }

  function updateIntakeLocation(next) {
    setIntake(next)
    setIntakeErrors((prev) => (prev.location || prev.unionName ? { ...prev, location: '', unionName: '' } : prev))
    clearBookingFeedback()
  }

  function selectBookingVet(doctorId) {
    if (doctorId === booking.vetId) return
    setBooking((current) => ({ ...current, vetId: doctorId, date: getLocalTodayDateStr(), time: '' }))
    setSelectedSlotId('')
    setSlotDay('')
    clearBookingFeedback()
    setVerifiedReceipt(null)
    setCallSessionNotice('')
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
      if (currentCount + audioClips.length >= INTAKE_LIMITS.attachmentCount.max) {
        setAttachmentError(t('bkAudioErr_maxAttachments', { total: toLocaleDigits(INTAKE_LIMITS.attachmentCount.max, language) }))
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

  /** Adds sound clips (picked files or one recording) after the type / size / count checks. */
  function addAudioClips(files, { seconds = 0 } = {}) {
    setAudioError('')
    const next = [...audioClips]
    let firstError = ''
    for (const file of files) {
      const reason = checkBookingAudioFile(next, file, { photoCount: uploadedAttachments.length })
      if (reason) {
        if (reason !== 'duplicate') firstError = firstError || reason
        continue
      }
      next.push({
        id: crypto.randomUUID(),
        fileName: sanitizePaymentInput(file.name, 90) || recordingFileName(file.type),
        mimeType: String(file.type || '').split(';')[0] || 'audio/webm',
        sizeBytes: Number(file.size) || 0,
        seconds: Number(seconds) || 0,
        url: URL.createObjectURL(file),
      })
    }
    if (firstError) {
      setAudioError(t(bookingAudioErrorKey(firstError), {
        max: toLocaleDigits(BOOKING_AUDIO_LIMITS.maxClips, language),
        mb: toLocaleDigits(BOOKING_AUDIO_LIMITS.maxClipBytes / (1024 * 1024), language),
        total: toLocaleDigits(INTAKE_LIMITS.attachmentCount.max, language),
      }))
    }
    if (next.length !== audioClips.length) {
      setAudioClips(next)
      clearBookingFeedback()
    }
  }

  function handleRecordedAudio(blob, info) {
    const type = String(blob?.type || 'audio/webm').split(';')[0]
    addAudioClips([new File([blob], recordingFileName(type), { type })], { seconds: info?.seconds })
  }

  function removeAudioClip(id) {
    setAudioError('')
    const clip = audioClips.find((item) => item.id === id)
    if (clip) URL.revokeObjectURL(clip.url)
    setAudioClips((prev) => prev.filter((item) => item.id !== id))
  }

  function clearAudioClips() {
    for (const clip of audioClips) URL.revokeObjectURL(clip.url)
    setAudioClips([])
    setAudioError('')
  }

  function resolveBookingPayloadWithTarget(rawBooking) {
    const farmOverride = sanitizePaymentInput(rawBooking.farm, 120) || (bookingMode === BOOKING_TARGET_MODES.REGISTERED_SHED && selectedShed
      ? sanitizePaymentInput(selectedShed.name, 120)
      : '') || (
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

  function loadBookingIntoPrescription(appt) {
    if (!doctorSession.isAuthenticatedDoctor) return
    const matchedDoc = myDoctorProfile || findDoctorProfile(
      { id: doctorSession.doctorId, regNo: doctorSession.regNo },
      doctorsList
    ) || VETERINARY_DOCTORS[0]
    assertDoctorOwnership(doctorSession, matchedDoc.id)

    const parsedShed = parseShedSnapshot(appt.shedSummary)
    const resolvedRoom = appt.roomCode || appt.roomId || createCallRoomCode(appt.trxId || appt.id)
    const candidateBird = normalizeBirdSpecies(appt.birdType || parsedShed.birdType || '')
    const resolvedBirdType = birdTypes.includes(candidateBird) ? candidateBird : ''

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
      district: appt.district || '',
      upazila: appt.upazila || '',
      birdType: resolvedBirdType,
      age: shownAge(appt.age || parsedShed.age, language, t('days')),
      flockSize: appt.flockSize || parsedShed.flockSize || '',
      averageWeight: appt.averageWeight || '',
      complaints: appt.concern ? [appt.concern] : [],
      historyNotes: appt.historyNotes || appt.concern || '',
      clinicalSigns: appt.clinicalSigns || appt.aiDiagnosisSummary || appt.concern || '',
      diagnosis: appt.diagnosis || '',
    }))
    // Calls start only from the call room / paid consultations (server-made room); this loads the Rx.
    scrollToUnifiedWorkspace('prescription-builder-heading')
    setSaveMessage(language === 'bn'
      ? `রোগীর পূর্ণ তথ্য ও ডাক্তার প্রোফাইল লোড হয়েছে: ${appt.farmerName || 'Farmer'} (${resolvedRoom})`
      : `Loaded consultation & auto-filled Dx/Flock info: ${appt.farmerName || 'Farmer'} (${resolvedRoom})`)
  }

  function showBookingError(key, detail = '') {
    setBookingErrorState({ key, detail })
    setSlotError('')
  }

  /** Checks before payment: a bookable doctor, consent and a live slot hold (book_vet_slot). */
  function validateBookingFormReady({ skipConsent = false } = {}) {
    if (!hasBookableVet) {
      showBookingError('emptyVetDirectory')
      return false
    }
    if (selectedVet.isAvailable === false) {
      showBookingError('vetNotTakingBookingsNote')
      return false
    }
    if (!skipConsent && !consentAccepted) {
      showBookingError('telemedicineConsentRequiredError')
      return false
    }
    if (!holdIsLive || hold.vetId !== selectedVet.id) {
      showBookingError('bkErrHoldFirst')
      return false
    }
    setBookingErrorState({ key: '', detail: '' })
    return true
  }

  function focusIntakeField(field) {
    const selector = {
      callerName: '[data-field="caller-name"]',
      ownerName: '[data-field="owner-name"]',
      species: '[data-field="species"]',
      flockSize: '[data-field="flock-size"]',
      flockAgeDays: '[data-field="flock-age"]',
      avgWeightG: '[data-field="avg-weight"]',
      location: '[data-field="division"] button, [data-action="use-gps"]',
      unionName: '[data-field="union-manual"], [data-field="union"] button',
      concern: '[data-field="concern"]',
    }[field]
    if (!selector) return
    window.setTimeout(() => {
      const el = document.querySelector(`[data-booking-form] ${selector.split(', ').join(', [data-booking-form] ')}`)
      if (el) {
        el.focus()
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 30)
  }

  /** Opens the existing MFS checkout for a held slot; the server booking_ref is the booking id. */
  function openCheckoutForHold(nextHold) {
    const co = checkoutFromHold(nextHold, { vetId: nextHold.vetId, language })
    if (!co) return
    const nextBooking = {
      ...booking,
      vetId: nextHold.vetId,
      farmer: intake.callerName.trim(),
      farm: intake.shedName.trim() || intake.ownerName.trim(),
      district: intake.district,
      upazila: intake.upazila,
      concern: intake.concern.trim(),
      date: co.bookingDate,
      time: co.bookingTime,
    }
    setBooking(nextBooking)
    setCallMode('')
    setCheckoutBooking(resolveBookingPayloadWithTarget(nextBooking))
    setCheckoutBookingRef(co.bookingId)
    setPendingReceipt(null)
    setCheckoutOpen(true)
  }

  /** "Hold slot & pay": validate, hold the slot on the server (30 min), then open the checkout. */
  async function handleHoldAndPay(event) {
    event.preventDefault()
    if (holdBusy) return
    if (isGuestPreview) {
      requestSignIn('telemedicine')
      return
    }
    clearBookingFeedback()
    if (!hasBookableVet) {
      showBookingError('emptyVetDirectory')
      return
    }
    if (selectedVet.isAvailable === false) {
      showBookingError('vetNotTakingBookingsNote')
      return
    }
    const check = validateIntake(intake, { attachmentCount })
    setIntakeErrors(check.errors)
    if (!check.ok) {
      showBookingError('bkErrFixFields')
      focusIntakeField(check.firstField)
      return
    }
    const reuseHold = holdIsLive && hold.vetId === selectedVet.id && hold.bookingStatus === 'held'
      && (!chosenSlot || chosenSlot.slotId === hold.slotId)
    if (!reuseHold && !chosenSlot) {
      showBookingError('bkErrPickSlot')
      return
    }
    if (!consentAccepted) {
      showBookingError('telemedicineConsentRequiredError')
      return
    }
    if (reuseHold) {
      openCheckoutForHold(hold)
      return
    }
    setHoldBusy(true)
    const result = await slotsApi.bookVetSlot(chosenSlot.slotId, buildIntakePayload(intake, { attachmentCount }))
    setHoldBusy(false)
    if (!result.ok) {
      showBookingError(bookingErrorKey(result.code), result.detail)
      if (SLOT_REFETCH_CODES.has(result.code)) {
        // Someone else got there first: show the fresh slots, keep everything typed.
        setSelectedSlotId('')
        setSlotsNonce((n) => n + 1)
      }
      return
    }
    const nextHold = { ...result, vetId: selectedVet.id, slotId: chosenSlot.slotId }
    setHold(nextHold)
    setSlotsNonce((n) => n + 1)
    if (result.bookingStatus === 'confirmed') {
      setBookingMessage(t('bkAlreadyConfirmed', { ref: result.bookingRef }))
      return
    }
    openCheckoutForHold(nextHold)
  }

  /** Releases a time that is held but not paid (cancel_my_booking) and its local record. */
  async function handleCancelSlotBooking(ref) {
    if (!ref || cancellingRef) return
    if (!window.confirm(t('bkCancelConfirm'))) return
    setCancellingRef(ref)
    const res = await slotsApi.cancelMyBooking(ref)
    setCancellingRef('')
    if (!res.ok) {
      showBookingError(bookingErrorKey(res.code))
      setSlotsNonce((n) => n + 1)
      return
    }
    const localRecord = recentBookings.find((item) => item.trxId === ref)
    if (localRecord) cancelConsultationBookingRecord(localRecord.id)
    setRecentBookings(loadConsultationBookings())
    if (hold?.bookingRef === ref) setHold(null)
    if (verifiedReceipt?.trxId === ref) setVerifiedReceipt(null)
    setBookingMessage(t('bkCancelledNote', { ref }))
    setSlotsNonce((n) => n + 1)
    refreshMyBookings().catch(() => {})
  }

  /** A booking was moved or cancelled (BookingChange): the local record, the slots and the list follow. */
  function handleBookingChanged(ref, text) {
    slotsApi.listMyBookings().then((res) => {
      const now = res.rows.find((b) => b.bookingRef === ref)
      if (now?.status !== 'cancelled') return
      const localRecord = recentBookings.find((item) => item.trxId === ref)
      if (localRecord) cancelConsultationBookingRecord(localRecord.id)
      setRecentBookings(loadConsultationBookings())
      if (hold?.bookingRef === ref) setHold(null)
      if (verifiedReceipt?.trxId === ref) setVerifiedReceipt(null)
    }).catch(() => {})
    setBookingMessage(text)
    setSlotsNonce((n) => n + 1)
    refreshMyBookings().catch(() => {})
  }

  /**
   * Dev Guest only ("Mark paid (Dev test)"): the held local booking becomes paid as if its payment
   * were verified (receipt, History and the local booking confirmed); no MFS or payment call.
   */
  async function handleDevMarkPaid(ref) {
    if (!devMarkPaidAllowed || !localSlotsStore || !ref) return
    const nowIso = new Date().toISOString()
    if (hold?.bookingRef === ref && hold.bookingStatus === 'held') {
      await handleMfsVerified({ id: '', bookingId: ref, method: 'bkash', amountBdt: consultationFee, createdAt: nowIso, verifiedAt: nowIso })
    } else {
      localSlotsStore.confirmBooking(ref)
    }
    setBookingMessage(t('callDevMarkPaidDone', { ref }))
    setSlotsNonce((n) => n + 1)
    refreshMyBookings().catch(() => {})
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
      amount: payment?.amountBdt || consultationFee,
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
    if (isDevGuest && localSlotsStore && verified.trxId) localSlotsStore.confirmBooking(verified.trxId)
    if (hold?.bookingRef && hold.bookingRef === verified.trxId) {
      setHold(null)
      setSelectedSlotId('')
    }
    setSlotsNonce((n) => n + 1)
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
    if (!validateBookingFormReady({ skipConsent: true })) return
    setSlotError('')
    setDevVerifyBusy(true)
    try {
      const resolved = checkoutBooking || resolveBookingPayloadWithTarget(booking)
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

    // The slot itself is held by book_vet_slot (server) or the Dev Guest store; the payment
    // trigger confirms it on the server. Dev Guest: confirm the local hold here.
    const paymentStatus = receipt.paymentStatus || 'Completed'
    const isPaymentPending = paymentStatus === PAYMENT_STATUS_PENDING
    if (!isPaymentPending) {
      if (isDevGuest && localSlotsStore && hold?.bookingRef) localSlotsStore.confirmBooking(hold.bookingRef)
      setHold(null)
      setSelectedSlotId('')
    }
    setSlotVersion((v) => v + 1)
    setSlotsNonce((n) => n + 1)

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
      clearAudioClips()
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

  async function handleFarmerCancelBooking(item) {
    if (myBookings.some((b) => b.bookingRef === item.trxId)) {
      await handleCancelSlotBooking(item.trxId)
      return
    }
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
      district: booking.district || prescription.district || '',
      concern: verifiedReceipt?.concern || activePaidBooking?.concern || activeVetPatient?.concern || sanitizePaymentInput(booking.concern, 300) || prescription.diagnosis || 'Flock Consultation',
    })

    setCallSessionNotice(language === 'bn'
      ? `${resolvedDoctorObj.name} (${resolvedDoctorObj.regNo})-এর সাথে ${sessionInfo.callType === 'Video' ? 'ভিডিও' : 'অডিও'} কল [${resolvedRoomId}] (${sessionInfo.duration}) সম্পন্ন ও লগ করা হয়েছে।`
      : `${sessionInfo.callType} consultation with ${resolvedDoctorObj.name} [${resolvedRoomId}] (${sessionInfo.duration}) logged.`)
  }

  async function handleToggleMyAvailability(nextAvailable) {
    if (!myDirectoryEntry || availabilityBusy) return
    if (isDevGuest) {
      writeDevGuestVetAvailable(nextAvailable)
      setSlotsNonce((n) => n + 1)
      return
    }
    setAvailabilityBusy(true)
    setAvailabilityError('')
    // Show the change at once; the refetch below brings the server value.
    setVetDirectoryRows((rows) => rows.map((row) => (row.id === myDirectoryEntry.id ? { ...row, is_available: nextAvailable } : row)))
    const result = await setMyVetAvailability(supabase, nextAvailable)
    if (!result.ok) setAvailabilityError(t('vetAvailabilitySaveError'))
    window.dispatchEvent(new CustomEvent(VET_DIRECTORY_REFRESH_EVENT))
    setAvailabilityBusy(false)
  }

  /** "Link my card": claim_vet_directory_entry (matched by BVC number). */
  async function handleLinkMyCard() {
    if (isDevGuest) return true
    const claimedId = await claimVetDirectoryEntry(supabase)
    await refreshVetDirectory().catch(() => {})
    return Boolean(claimedId)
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

  const rxSendLabel = !isInternVet
    ? t(editingPendingInternRx ? 'rxApproveCoSignBtn' : 'rxReviewAndSendBtn')
    : t(useManualSupervisor ? 'rxSavePrintManualDraftBtn' : 'rxSubmitToSupervisorBtn')
  const rxDraftSubmitted = rxDeliveredRecord?.status === 'pending_approval'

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
    } catch {
      setSaveError(t(isInternVet ? 'rxSupervisorNeeded' : 'rxVetSignInNeeded'))
      return
    }
    if (!prescription.diagnosis.trim()) {
      setSaveError(t('rxDiagnosisRequired'))
      goToRxStep(1)
      return
    }
    const hasMedicineEntry = medications.some((m) => (
      String(m.name || m.tradeName || m.genericName || '').trim().length > 0
    ))
    if (!hasMedicineEntry) {
      setSaveError(t('rxNeedOneMedicationError'))
      goToRxStep(2)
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
      age: shownAge(item.prescription?.age, language, t('days')),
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

  /** The draft from this browser, or from the server when it has not arrived here yet. */
  async function findInternDraft(rxCode, status) {
    const find = () => getSupervisedRxQueue().find((item) => item.rxCode === rxCode && item.status === status) || null
    const here = find()
    if (here || isDevGuest) return here
    await syncSupervisedRxFromServer(supabase, profile?.id)
    return find()
  }

  async function openInternDraftForReview(rxCode) {
    const item = await findInternDraft(rxCode, 'pending_approval')
    if (item) loadPendingInternRxIntoBuilder(item)
    else {
      setSaveError(t('caseDraftNotFound'))
      scrollToUnifiedWorkspace('pmx-rx-right-pane')
    }
  }

  async function handleReturnInternDraft(note) {
    const { rxCode, preparedByName } = editingPendingInternRx
    await returnInternRxDraft({ callApi, rxCode, note })
    handleResetForNewRx()
    setSupervisedRxRev((rev) => rev + 1)
    setSaveMessage(t('caseReturnedMsg', { intern: preparedByName || t('roleInternVet'), rxCode }))
  }

  /** The booked doctor of a case is the intern's supervisor (the server checks it again). */
  function applyCaseSupervisor() {
    const supervisorId = isDevGuest ? DEV_GUEST_DOCTOR.id : (profile?.supervisor_id || '')
    setUseManualSupervisor(false)
    setSelectedSupervisorDocId(supervisorId)
    const sup = doctorsList.find((doc) => doc.id === supervisorId)
    return sup
      ? { manualSupervisor: false, vetId: sup.id, vetName: sup.name, vetDegrees: sup.degrees, registrationNumber: sup.regNo, bvcRegNo: sup.regNo, clinicDetails: sup.clinic }
      : { manualSupervisor: false }
  }

  /** Intern Doctor: a case from "My Cases" → a new draft for that booking. */
  function loadCaseIntoDraft(appt) {
    if (!isInternVet || !isBookingRef(appt?.trxId)) return
    const candidateBird = normalizeBirdSpecies(appt.birdType || '')
    handleResetForNewRx()
    const supervisor = applyCaseSupervisor()
    setPrescription((current) => ({
      ...current,
      ...supervisor,
      bookingId: appt.trxId,
      farmerName: appt.farmerName || '',
      farmName: appt.farmName || '',
      district: appt.district || '',
      upazila: appt.upazila || '',
      birdType: birdTypes.includes(candidateBird) ? candidateBird : '',
      age: shownAge(appt.age, language, t('days')),
      flockSize: appt.flockSize || '',
      averageWeight: appt.averageWeight || '',
      historyNotes: appt.historyNotes || '',
    }))
    setSaveMessage(t('caseDraftLoaded', { ref: appt.trxId }))
    scrollToUnifiedWorkspace('prescription-builder-heading')
  }

  /** Intern Doctor: a draft the doctor sent back, to correct and send again under the same code. */
  async function openReturnedDraft(rxCode) {
    const item = await findInternDraft(rxCode, 'draft')
    if (!item) {
      setSaveError(t('caseDraftNotFound'))
      scrollToUnifiedWorkspace('pmx-rx-right-pane')
      return
    }
    handleResetForNewRx()
    const supervisor = isBookingRef(item.prescription?.bookingId) || !item.supervisorId ? applyCaseSupervisor() : {}
    if (!supervisor.vetId && item.supervisorId) setSelectedSupervisorDocId(item.supervisorId)
    setPrescription((current) => ({ ...current, ...(item.prescription || {}), age: shownAge(item.prescription?.age, language, t('days')), ...supervisor, rxCode: item.rxCode, preparedByName: item.preparedByName || current.preparedByName }))
    if (Array.isArray(item.medications) && item.medications.length > 0) setMedications(item.medications.map((m) => ({ ...m })))
    setCorrectingReturnedRx(item)
    scrollToUnifiedWorkspace('prescription-builder-heading')
  }

  function handleResetForNewRx() {
    const activeDoc = myDoctorProfile || VETERINARY_DOCTORS[0]
    setRxDeliveredRecord(null)
    setRxStep(0)
    setEditingPendingInternRx(null)
    setCorrectingReturnedRx(null)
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
      digitalSignature: isInternVet || !activeDoc.name ? '' : `${activeDoc.name} (${activeDoc.regNo})`,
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
    // A prescription for a consultation booking ends its call and completes it (server trigger;
    // Dev Guest: the local store, which also counts the doctor's case once). Rooms and cards refetch.
    if (isBookingRef(structuredPrescription.bookingId)) {
      callApi?.rxSent(structuredPrescription.bookingId)
      notifyConsultRxSent(structuredPrescription.bookingId)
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
          prescription: { ...prescription, signCodes: signCodesOf(signLexicon, prescription.complaints, prescription.clinicalSigns) },
          medications,
        })
        setRxDeliveredRecord(pendingRecord)
        setCorrectingReturnedRx(null)
        setSupervisedRxRev((rev) => rev + 1)
        if (pendingRecord.sync === 'device') {
          setSaveError(t('rxDraftDeviceOnlyMsg'))
          return
        }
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
          editedPrescription: { ...prescription, signCodes: signCodesOf(signLexicon, prescription.complaints, prescription.clinicalSigns) },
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
        const resolvedWithdrawal = medication.withdrawal || medication.meatWithdrawalDays || ''
        return {
          id: medication.id || crypto.randomUUID(),
          name: medication.name || medication.tradeName || medication.genericName || 'Prescribed Drug',
          tradeName: medication.tradeName || medication.name || medication.genericName || 'Prescribed Drug',
          genericName: medication.genericName || medication.generic || medication.name || 'Veterinary Medicine',
          company: medication.company || '',
          packSize: medication.packSize || '',
          approxMrpBdt: medication.approxMrpBdt || '',
          antibioticClass: medication.antibioticClass || medication.class || 'Veterinary Care',
          requiresRegisteredVetRx: requiresWithdrawal,
          generation: medication.generation || '',
          route: medication.route || medication.formulation || '',
          formulation: medication.route || medication.formulation || '',
          // What the vet left empty stays empty (shown as "Not stated"): never a made-up dose or period.
          dosage: medication.dosage || '',
          frequency: medication.frequency || '',
          duration: medication.duration ? `${medication.duration} ${medication.durationType || 'Days'}` : '',
          withdrawal: resolvedWithdrawal,
          meatWithdrawalDays: resolvedWithdrawal,
          eggWithdrawalDays: medication.eggWithdrawalDays || '',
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
        district: prescription.district || '',
        upazila: prescription.upazila || activeVetPatient?.upazila || '',
        flockType: prescription.flockType || prescription.birdType || '',
        age: prescription.age || '',
        flockSize: prescription.flockSize || '',
        averageWeight: prescription.averageWeight || '',
        diagnosis: prescription.diagnosis || 'Clinical Diagnosis',
        complaints: prescription.complaints || [],
        historyNotes: prescription.historyNotes || '',
        clinicalSigns: prescription.clinicalSigns || '',
        signCodes: signCodesOf(signLexicon, prescription.complaints, prescription.clinicalSigns),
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
      const known = { rx_server_not_approved: 'rxServerNotApprovedMsg', case_not_assigned: 'caseErr_case_not_assigned', rx_resend_failed: 'caseResendFailed' }[error.message]
      setSaveError(known ? t(known) : t('prescriptionSaveError', { message: error.message }))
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

      {isInternVet && (
        <InternCases
          callApi={callApi}
          queue={internDrafts}
          hasSupervisor={isDevGuest || Boolean(profile?.supervisor_id)}
          t={t}
          language={language}
          onWriteDraft={loadCaseIntoDraft}
          onOpenReturned={openReturnedDraft}
        />
      )}

      {showBookingForm && <section className="telemedicine-booking-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" aria-labelledby="consult-booking-heading">
        <div className="telemedicine-card-heading">
          <span className="telemedicine-hero-icon"><Icon name="stethoscope" size={22} /></span>
          <div><span className="telemedicine-eyebrow">{t('remoteVeterinarySupport')}</span><h2 id="consult-booking-heading">{t('bookVetConsultation')}</h2></div>
        </div>
        <form className="telemedicine-booking-form pmx-bk-form dark:text-gray-100" data-booking-form noValidate onSubmit={handleHoldAndPay}>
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
                rating={vetRatings[doc.id]}
                badgeStatus={vetBadgeById[doc.id] || 'unavailable'}
                isSelected={doc.id === selectedVet.id}
                language={language}
                t={t}
                onOpen={(doctorId) => {
                  selectBookingVet(doctorId)
                  setDetailsModalDoctorId(doctorId)
                }}
              />
            ))}
          </div>

          <BookingDoctorSummary
            doctor={hasBookableVet ? selectedVet : null}
            language={language}
            t={t}
            onOpenDetails={() => setDetailsModalDoctorId(selectedVet.id)}
          />

          <div className="pmx-bk-columns">
            <div className="pmx-bk-col">
              <BookingFlockFields
                intake={intake}
                sheds={registeredSheds}
                errors={intakeErrors}
                language={language}
                t={t}
                onShedChange={handleIntakeShedChange}
                onFieldChange={updateIntake}
              />
              {selectedShed && linkedShedDiagnoses.length > 0 && (
                <div className="pmx-shed-linked-ai-pill">
                  <Icon name="spark" size={14} />
                  <span>
                    {t('bookingLinkedAiScanSummary', {
                      disease: linkedShedDiagnoses[0].primaryDisease,
                      confidence: linkedShedDiagnoses[0].confidencePercent || '',
                    })}
                  </span>
                </div>
              )}
              <BdLocationCascade
                intake={intake}
                onChange={updateIntakeLocation}
                error={intakeErrors.location || intakeErrors.unionName || ''}
                language={language}
                t={t}
              />
            </div>
            <div className="pmx-bk-col">
              <BookingConcernField
                value={intake.concern}
                error={intakeErrors.concern || ''}
                language={language}
                t={t}
                onChange={(value) => updateIntake('concern', value)}
              />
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
                      <li key={file.id} className="pmx-uploaded-chip" data-attachment-kind={file.mimeType === 'application/pdf' ? 'pdf' : 'image'} data-attachment-id={file.id}>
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
              <BookingAudioClips
                clips={audioClips}
                photoCount={uploadedAttachments.length}
                error={audioError}
                language={language}
                t={t}
                onAddFiles={(files) => addAudioClips(files)}
                onRecorded={handleRecordedAudio}
                onRemove={removeAudioClip}
              />
            </div>
              {intakeErrors.attachments && <small className="pmx-bk-field-error" role="alert">{t(intakeErrors.attachments)}</small>}
              <SlotPicker
                slots={vetSlots}
                days={slotDays}
                selectedDay={activeSlotDay}
                selectedSlotId={chosenSlot ? chosenSlot.slotId : ''}
                loading={slotsLoading}
                loadError={!slotsLoading && vetSlotsState.ok === false}
                language={language}
                t={t}
                onSelectDay={(day) => {
                  setSlotDay(day)
                  setSelectedSlotId('')
                }}
                onSelectSlot={(slot) => {
                  setSelectedSlotId(slot.slotId)
                  setSlotDay(slot.day)
                  clearBookingFeedback()
                }}
              />
              {hold?.ok && hold.vetId === selectedVet.id && (
                <div className={`pmx-bk-hold${holdIsLive ? '' : ' is-expired'}`} data-booking-hold={hold.bookingRef} role="status">
                  <strong>{toLocaleDigits(dhakaDateStr(hold.startsAt), language)} · {formatSlotTimeDisplay(dhakaTimeHHMM(hold.startsAt), language)}</strong>
                  {hold.bookingStatus === 'held' ? (
                    holdIsLive ? (
                      <span>
                        {t('bkHeldUntil', { time: formatSlotTimeDisplay(dhakaTimeHHMM(hold.heldUntil), language) })}
                        {' · '}
                        {t('bkHeldMinutesLeft', { count: toLocaleDigits(Math.max(1, Math.ceil(holdState.totalSeconds / 60)), language) })}
                      </span>
                    ) : (
                      <span>{t('bkHoldExpired')}</span>
                    )
                  ) : (
                    <span>{t(`bkStatus_${hold.bookingStatus}`, hold.bookingStatus)}</span>
                  )}
                  <small>{t('mfsBookingRefLabel')}: {hold.bookingRef}</small>
                  {devMarkPaidAllowed && holdIsLive && hold.bookingStatus === 'held' && (
                    <button
                      type="button"
                      className="pmx-dev-quick-btn pmx-bk-touch"
                      data-action="dev-mark-paid"
                      onClick={() => handleDevMarkPaid(hold.bookingRef)}
                    >
                      {t('callDevMarkPaidBtn')}
                    </button>
                  )}
                  {holdIsLive && hold.bookingStatus === 'held' && (
                    <button
                      type="button"
                      className="pmx-cancel-booking-btn pmx-bk-touch"
                      data-action="release-hold"
                      disabled={cancellingRef === hold.bookingRef}
                      onClick={() => handleCancelSlotBooking(hold.bookingRef)}
                    >
                      {t('bkReleaseHold')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <fieldset className="telemedicine-payment-options dark:border-gray-700 dark:text-gray-100">
            <legend>{t('selectPaymentMethod')} (৳ {toLocaleDigits(pointDiscountQuote.finalFeeBdt, language)}{pointDiscountQuote.applied ? ` · -৳${pointDiscountQuote.discountBdt}` : ''})</legend>
            <ConsultFeeTable birds={intake.flockSize} fees={consultFees} language={language} t={t} />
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
                  : (pointDiscountQuote.canApply ? `৳ ${consultationFee} → ৳ ${consultationFee - 50}+` : t('pointsDiscountMinHint'))}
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
          {bookingErrorState.key && (
            <div className="pmx-checkout-error" style={{ gridColumn: '1 / -1' }} role="alert" data-booking-error={bookingErrorState.key}>
              <Icon name="alert" size={15} />
              <span>
                {t(bookingErrorState.key)}
                {bookingErrorState.detail ? ` (${bookingErrorState.detail})` : ''}
              </span>
            </div>
          )}
          <div className="pmx-booking-submit-row">
            <button className="telemedicine-primary-button pmx-bk-touch" type="submit" data-action="hold-and-pay" disabled={holdBusy}>
              <Icon name="lock" size={16} />
              {holdBusy ? t('bkHolding') : t('bkHoldAndPay')}
            </button>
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

        {/* Waiting room: the user never starts a call. The booked doctor calls at the slot time; the
            user answers in the call room (or on the ringing screen). */}
        <div className="telemedicine-call-actions" data-user-waiting-room>
          <div>
            <h3>{t('waitingRoomTitle')}</h3>
            <p>{t('callUserNoStartNote')}</p>
          </div>
          <div className="telemedicine-call-buttons">
            {activePaidBooking && isBookingRef(activePaidBooking.trxId) && (
              <button type="button" className="pmx-call-btn is-answer" data-action="open-call-room" onClick={() => openCallRoom(activePaidBooking.trxId)}>
                <Icon name="video" size={17} />
                {t('callRoomOpenBtn')}
              </button>
            )}
            <EnableRemindersButton t={t} compact />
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

        {myBookings.length > 0 && (
          <div className="pmx-bk-my-bookings" data-my-bookings>
            <h3>{t('bkMyBookingsTitle')}</h3>
            <p className="pmx-call-note">{t('callUserNoStartNote')}</p>
            <ul>
              {myBookings.slice(0, 10).map((item) => {
                const doc = bookingDoctorPool.find((d) => d.id === item.vetId)
                const docName = doc ? (language === 'bn' ? (doc.nameBn || doc.name) : doc.name) : formatDoctorName(item.vetId)
                const paid = item.status === 'confirmed' || item.status === 'completed'
                const banner = callBanner({ ...item, now: clockMs })
                const countdown = slotCountdown(item.startsAt, clockMs)
                return (
                  <li key={item.bookingRef} data-my-booking={item.bookingRef} data-booking-status={item.status} data-call-banner={banner}>
                    <div>
                      <strong>{docName}</strong>
                      <span>{toLocaleDigits(item.day, language)} · {formatSlotTimeDisplay(item.time, language)}</span>
                      <small>{item.followupOf ? t('cvFreeCall') : item.bookingRef}</small>
                    </div>
                    <span className={`pmx-bk-status is-${item.status}`}>{t(`bkStatus_${item.status}`)}</span>
                    {paid && (
                      <div className="pmx-bk-call-row">
                        <span className={`pmx-call-chip is-${banner}`}>{t(callBannerKey(banner, 'user'))}</span>
                        {countdown.phase === 'before' && banner !== 'prescription_sent' && (
                          <span className="pmx-call-chip" data-call-countdown={countdown.text}>{toLocaleDigits(countdown.text, language)}</span>
                        )}
                        <button
                          type="button"
                          className="pmx-call-btn is-answer pmx-bk-touch"
                          data-action="open-call-room"
                          onClick={() => openCallRoom(item.bookingRef)}
                        >
                          {t('callRoomOpenBtn')}
                        </button>
                      </div>
                    )}
                    {item.status === 'held' && (
                      <button type="button" className="pmx-call-btn is-ghost pmx-bk-touch" data-action="open-call-room" onClick={() => openCallRoom(item.bookingRef)}>{t('callRoomOpenBtn')}</button>
                    )}
                    {devMarkPaidAllowed && item.status === 'held' && (
                      <button
                        type="button"
                        className="pmx-dev-quick-btn pmx-bk-touch"
                        data-action="dev-mark-paid"
                        onClick={() => handleDevMarkPaid(item.bookingRef)}
                      >
                        {t('callDevMarkPaidBtn')}
                      </button>
                    )}
                    <RefundLine refund={myRefunds[item.bookingRef]} t={t} language={language} />
                    <BookingChange booking={item} vetId={item.vetId} slotsApi={slotsApi} t={t} language={language} nowMs={clockMs} onDone={(text) => handleBookingChanged(item.bookingRef, text)} />
                  </li>
                )
              })}
            </ul>
          </div>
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
                      {item.farmName ? ` · ${item.farmName}` : ''} ({[item.upazila, item.district && t(`districts.${item.district}`, item.district)].filter(Boolean).join(', ') || t('placeNotGiven')}) — {item.concern}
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
                            {t(`birdTypes.${normalizeBirdSpecies(item.birdType || 'Broiler')}`, item.birdType || 'Broiler')} · {item.flockSize}{item.age ? ` · ${shownAge(item.age, language, t('days'))}` : ''}
                          </small>
                        )}
                      </div>
                      {isBookingRef(item.trxId) && isPaymentSettled(item.paymentStatus) && (
                        <button
                          type="button"
                          className="pmx-cancel-booking-btn"
                          data-action="open-call-room"
                          onClick={() => openCallRoom(item.trxId)}
                        >
                          {t('callRoomOpenBtn')}
                        </button>
                      )}
                      {!sessionActiveOrDone && !myBookings.some((b) => b.bookingRef === item.trxId && b.status !== 'held') && (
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
        <CareResults t={t} language={language} />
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
              </div>
            </header>
          )
        })()}

        {(myDirectoryEntry || isDevGuest) && callApi && <MyPatients callApi={callApi} t={t} language={language} />}

        {/* Paid consultations: the only place (with the call room) where a call starts. Before the times: a vet
            with hundreds of open times must not have to scroll past them to call. */}
        <VetConsultQueue
          callApi={callApi}
          internDrafts={internDrafts}
          t={t}
          language={language}
          onSendPrescription={(appt) => appt && loadBookingIntoPrescription(appt)}
          onReviewDraft={openInternDraftForReview}
        />

        {(myDirectoryEntry || isDevGuest) && <MyVetRatings rating={vetRatings[myDirectoryEntry?.id || DEV_GUEST_VET_ID]} t={t} language={language} />}

        {/* My Availability / Time Slots (vet_* slot RPCs; Dev Guest: local store) */}
        <VetAvailabilityManager
          api={slotsApi}
          linked={Boolean(myDirectoryEntry)}
          isVerified={isDevGuest || Boolean(profile?.is_verified)}
          isDevGuest={isDevGuest}
          isAvailable={Boolean(myDirectoryEntry?.isAvailable)}
          availabilityBusy={availabilityBusy}
          availabilityError={availabilityError}
          onToggleAvailable={handleToggleMyAvailability}
          onLinkCard={handleLinkMyCard}
          onSlotsChanged={() => setSlotsNonce((n) => n + 1)}
          t={t}
          language={language}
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
                    {t('rxPreparedByLabel')}: {draftItem.preparedByName || '—'} · {draftItem.prescription?.birdType ? t(`birdTypes.${draftItem.prescription.birdType}`, draftItem.prescription.birdType) : '—'} ({draftItem.prescription?.flockSize || '—'})
                  </small>
                  {isBookingRef(draftItem.prescription?.bookingId) && (
                    <small>{t('caseForBooking', { ref: draftItem.prescription.bookingId })}</small>
                  )}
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

        {legacyQueueBookings.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 mb-4">
            {legacyQueueBookings.slice(0, 8).map((appt) => {
              const roomBadge = appt.roomCode || appt.roomId || createCallRoomCode(appt.trxId || appt.id)
              const shedLabel = appt.shedSummary || [appt.birdType, appt.flockSize ? `${appt.flockSize}` : '', shownAge(appt.age, language, t('days'))].filter(Boolean).join(' · ') || t('callFlockSnapshotEmpty')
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
                        {[appt.upazila, appt.district && t(`districts.${appt.district}`, appt.district)].filter(Boolean).join(', ') || t('placeNotGiven')}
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
                      onClick={() => loadBookingIntoPrescription(appt)}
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
              {internCaseRef ? (
                <small data-intern-case-ref={internCaseRef}><strong>{t('caseDraftFor', { ref: internCaseRef })}</strong></small>
              ) : <div className="pmx-hybrid-sup-toggle" style={{ marginTop: '8px', maxWidth: '380px' }} role="tablist" aria-label={t('authSupervisorModeTitle')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!useManualSupervisor}
                  className={`pmx-hybrid-sup-tab${!useManualSupervisor ? ' is-selected' : ''}`}
                  onClick={() => {
                    setUseManualSupervisor(false)
                    const sup = doctorsList.find((d) => d.id === selectedSupervisorDocId)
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
              </div>}
            </div>

            {!useManualSupervisor ? (
              <label className="telemedicine-field dark:text-gray-100" style={{ minWidth: '240px', marginBottom: 0 }}>
                <span>{t('rxAssignedSupervisorLabel')}</span>
                <select
                  value={selectedSupervisorDocId}
                  disabled={Boolean(internCaseRef)}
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
                  <option value="" disabled>{doctorsList.length === 0 ? t('emptyVetDirectory') : t('rxChooseSupervisor')}</option>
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
                    district: prescription.district || targetAppt.district ? t(`districts.${prescription.district || targetAppt.district}`, prescription.district || targetAppt.district) : '',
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
                {editingPendingInternRx && !rxDeliveredRecord?.isImmutable && (
                  <ReturnDraftForm key={editingPendingInternRx.rxCode} t={t} onReturn={handleReturnInternDraft} />
                )}
                {correctingReturnedRx && !rxDeliveredRecord && (
                  <p className="pmx-case-returned" role="status" data-correcting-draft={correctingReturnedRx.rxCode}>
                    <span><strong>{t('caseReturnedLabel')}</strong> {correctingReturnedRx.reviewNote}</span>
                  </p>
                )}
              </div>
              {callMode && (
                <button
                  type="button"
                  className={`pmx-fullscreen-rx-btn${isFullscreenRx ? ' is-active' : ''}`}
                  onClick={() => setIsFullscreenRx((prev) => !prev)}
                >
                  {isFullscreenRx ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                  <span>{isFullscreenRx ? t('rxRestoreSplitBtn') : t('rxExpandFullscreenBtn')}</span>
                </button>
              )}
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
                <RxChips
                  label={t('rxRecentFarmers')}
                  items={farmerChips.map((farmer) => ({ key: `${farmer.farmerName}|${farmer.farmName}`, label: [farmer.farmerName, farmer.farmName].filter(Boolean).join(' · '), farmer }))}
                  onPick={(item) => fillRecentFarmer(item.farmer)}
                />
                <div className="telemedicine-fields-grid">
                  <Field label={t('farmerName')}><input value={prescription.farmerName} onChange={(event) => updatePrescription('farmerName', event.target.value)} /></Field>
                  <Field label={t('farmName')}><input value={prescription.farmName} onChange={(event) => updatePrescription('farmName', event.target.value)} /></Field>
                  <Field label={t('rxPlaceLabel')} className="telemedicine-field--wide">
                    <BdPlaceInput
                      district={prescription.district}
                      upazila={prescription.upazila}
                      language={language}
                      placeholder={t('rxPlaceHint')}
                      onChange={(place) => { updatePrescription('district', place.district); updatePrescription('upazila', place.upazila) }}
                    />
                  </Field>
                  <div className="telemedicine-field--wide">
                    <RxChips
                      label={t('birdType')}
                      items={birdTypes.map((type) => ({ key: type, label: t(`birdTypes.${type}`, type), selected: prescription.birdType === type }))}
                      onPick={(item) => updatePrescription('birdType', item.key)}
                    />
                  </div>
                  <Field label={t('age')}><input type="text" value={prescription.age} onChange={(event) => updatePrescription('age', event.target.value)} placeholder={t('agePlaceholder')} /></Field>
                  <Field label={t('flockSize')}><input type="number" min="0" value={prescription.flockSize} onChange={(event) => updatePrescription('flockSize', event.target.value)} /></Field>
                  <Field label={t('averageWeight')}><input type="number" min="0" step="any" value={prescription.averageWeight} onChange={(event) => updatePrescription('averageWeight', event.target.value)} placeholder={t('kg')} /></Field>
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
                <RxChips
                  label={t('rxQuickSigns')}
                  items={rxSigns.map((sign) => ({ key: sign.code, label: language === 'bn' ? sign.bn : sign.en, selected: prescription.complaints.some((item) => item === sign.en || item === sign.bn), sign }))}
                  onPick={(item) => toggleSign(item.sign)}
                />
                <div className="telemedicine-tag-entry">
                  <Field label={t('chiefComplaints')}><input value={complaintDraft} onChange={(event) => setComplaintDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addComplaint() } }} placeholder={t('symptomPlaceholder')} /></Field>
                  <button type="button" className="telemedicine-add-button" onClick={addComplaint}><Icon name="plus" size={15} />{t('add')}</button>
                </div>
                {prescription.complaints.length > 0 && <div className="telemedicine-tags">{prescription.complaints.map((complaint) => <span key={complaint}>{complaint}<button type="button" aria-label={t('removeFile', { name: complaint })} onClick={() => updatePrescription('complaints', prescription.complaints.filter((item) => item !== complaint))}><Icon name="close" size={13} /></button></span>)}</div>}
                <Field label={t('tentativeDiagnosis')}>
                  <SuggestInput
                    value={prescription.diagnosis}
                    onText={(text) => updatePrescription('diagnosis', text)}
                    onPick={(item) => updatePrescription('diagnosis', item.label)}
                    suggest={(text) => searchDiseases(rxDiseases, text, language).map((d) => ({ key: d.slug, label: d.name, sub: d.other }))}
                    placeholder={t('diagnosisPlaceholder')}
                  />
                </Field>
                <OptionalFold title={t('rxNotesFold')} hint={t('rxTestsFoldHint')} open={Boolean(prescription.historyNotes || prescription.clinicalSigns)}>
                  <Field label={t('rxHistoryLabel')}>
                  <textarea rows="2" value={prescription.historyNotes} onChange={(event) => updatePrescription('historyNotes', event.target.value)} placeholder={t('rxHistoryPlaceholder')} />
                  </Field>
                  <Field label={t('rxClinicalSignsLabel')}>
                  <textarea rows="2" value={prescription.clinicalSigns} onChange={(event) => updatePrescription('clinicalSigns', event.target.value)} placeholder={t('rxClinicalSignsPlaceholder')} />
                  </Field>
                </OptionalFold>
              </FormSection>
            )}
            {rxStep === 2 && (
              <FormSection title={t('medicationDetails')} icon="pill">
                {!rxDeliveredRecord?.isImmutable && medicineChips.length > 0 && (
                  <div>
                    <RxChips
                      label={t('rxRecentMedicines')}
                      items={medicineChips.map((medicine) => ({ key: medicine.name, label: [medicine.name, medicine.dosage].filter(Boolean).join(' · '), medicine }))}
                      onPick={(item) => addRecentMedicine(item.medicine)}
                    />
                    <small className="pmx-rx-hint">{t('rxRecentMedicinesHint')}</small>
                  </div>
                )}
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
                      medicineIndex={medicineIndex}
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
                <RxChips
                  items={RX_FOLLOW_UP_DAYS.map((days) => ({ key: days, label: t('rxDaysLater', { count: language === 'bn' ? toBnDigits(days) : days }), selected: prescription.followUpDate === followUpDate(days) }))}
                  onPick={(item) => updatePrescription('followUpDate', followUpDate(item.key))}
                />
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
                  <li><span>{t('medicationDetails')}</span><strong>{t('rxReviewMedicineCount', { count: language === 'bn' ? toBnDigits(filledMedicineCount) : filledMedicineCount })}</strong></li>
                  <li><span>{t('rxFollowUpDate')}</span><strong>{prescription.followUpDate || t('rxNotEntered')}</strong></li>
                </ul>
              </section>
            )}
            {saveMessage && <p className="telemedicine-status telemedicine-save-status" role="status">{saveMessage}</p>}
            {saveError && <p className="telemedicine-error" role="alert">{saveError}</p>}
            <StepNav
              current={rxStep}
              total={rxSteps.length}
              onBack={() => goToRxStep(rxStep - 1)}
              onNext={() => goToRxStep(rxStep + 1)}
              backLabel={t('stepBack')}
              nextLabel={t('stepNext')}
              submit={(
                <div className="pmx-rx-actions">
                  {(!isInternVet || useManualSupervisor || rxDeliveredRecord?.status === 'approved') && (
                    <button className="telemedicine-print-button" type="button" onClick={printPrescription}>
                      <Icon name="pdf" size={18} />
                      {isInternVet && rxDeliveredRecord?.status !== 'approved' ? t('rxPrintWatermarkedDraftBtn') : t('rxPrintBtn')}
                    </button>
                  )}
                  {rxDeliveredRecord && (
                    <button className={rxDraftSubmitted ? 'telemedicine-save-button' : 'telemedicine-print-button'} type="button" onClick={handleResetForNewRx}>
                      <Icon name="plus" size={18} />
                      {t('rxStartNewBtn')}
                    </button>
                  )}
                  {!rxDeliveredRecord?.isImmutable && !rxDraftSubmitted && (
                    <button className="telemedicine-save-button" type="button" onClick={handleOpenRxReview}>
                      <Icon name="send" size={18} />
                      {rxSendLabel}
                    </button>
                  )}
                </div>
              )}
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
                <div><span>{t('rxFarmDistrictUpper')}</span><strong>{[prescription.farmName, bdPlaceLabel(prescription.district, prescription.upazila, language)].filter(Boolean).join(' · ') || '—'}</strong></div>
                <div><span>{t('rxBirdTypeUpper')}</span><strong>{prescription.birdType ? t(`birdTypes.${prescription.birdType}`, prescription.birdType) : '—'}</strong></div>
                <div><span>{t('rxAgeUpper')}</span><strong>{shownAge(prescription.age, language, t('days')) || '—'}</strong></div>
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
                  const showWithdrawalWarn = Boolean(medication.name || medication.genericName) && isWithdrawalRequiredMedication(medication)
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
                          medication.route ? t(`rxRoutes.${medication.route}`, medication.route) : t(`formulations.${medication.formulation}`, medication.formulation),
                          medication.dosage,
                          medication.frequency && t(`frequencies.${medication.frequency}`, medication.frequency),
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
                          {t('rxWithdrawalPrefix')}: {medication.withdrawal || t('rxWithdrawalMissing')}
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
                  <span className="prescription-signature">{isInternVet && rxDeliveredRecord?.status !== 'approved' ? t('rxAwaitingCoSign') : prescription.digitalSignature || prescription.vetName || t('rxSignatureDefault')}</span>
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
          rating={vetRatings[detailsModalDoctor.id]}
          badgeStatus={vetBadgeById[detailsModalDoctor.id] || 'unavailable'}
          onBookWithDoctor={(doctorId) => {
            selectBookingVet(doctorId)
            setDetailsModalDoctorId('')
            window.setTimeout(() => {
              document.querySelector('[data-booking-form] [data-booking-slots]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }, 60)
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
            birds={birdCount(intake.flockSize)}
            preferredMethod={toMfsMethodId(checkoutTarget.payment)}
            summaryRows={[
              { label: t('checkoutDoctorLabel'), value: selectedVet.name },
              { label: t('checkoutSlotLabel'), value: `${checkoutTarget.date} · ${checkoutTarget.time}` },
              {
                label: t('checkoutFarmerLabel'),
                value: `${sanitizePaymentInput(checkoutTarget.farmer, 80) || t('farmer')} · ${t(`districts.${checkoutTarget.district}`, checkoutTarget.district)}`,
              },
              { label: t('mfsBookingRefLabel'), value: checkoutBookingRef },
              ...(hold?.ok && hold.bookingRef === checkoutBookingRef && hold.heldUntil
                ? [{ label: t('bkHeldUntilLabel'), value: formatSlotTimeDisplay(dhakaTimeHHMM(hold.heldUntil), language) }]
                : []),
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
