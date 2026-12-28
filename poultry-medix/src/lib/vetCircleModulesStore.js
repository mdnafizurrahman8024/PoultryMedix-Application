/**
 * Vet Circle Modules & 1-at-a-Time Doctor Mentorship Sponsorship Store
 *
 * Powers:
 * - Tab 2: Poultry Skill Workshops (Free + Points + Sponsored + Verified Certificates)
 * - Tab 2/Notification: 1-Doctor-at-a-Time Mentorship Sponsorship Offers & Applications
 * - Tab 3: Weekly Grand Rounds & Case Challenge of the Week (+5 pts Winner + Case Solver badge)
 * - Tab 4: Field Shadowing Visits & DVM Internship/Research Mentorship Corner
 */

import { incrementDoctorMentorshipCount } from './doctorsStore.js'
import { toDbUserRole } from './roleAccessControl.js'
import { awardVerifiedRolePoints, redeemRoleSyncedPoints, refreshPointsFromServer, resolvePointsMode } from './pointsStore.js'

export const VET_CIRCLE_MODULES_KEY = 'poultrymedix_vet_circle_modules_v1'
export const VET_CIRCLE_MODULES_UPDATED_EVENT = 'poultrymedix:vet-circle-modules-updated'
export const VET_CIRCLE_MODULES_CHANNEL = 'poultrymedix_vet_circle_modules_sync'

// Workshop catalogue (reference content). Hosts are assigned by real vets; no invented host names.
const CATALOGUE_HOST_NAME = 'PoultryMedix Vet Panel'

export const POULTRY_WORKSHOPS = [
  {
    id: 'ws-necropsy-mastery',
    slug: 'poultry-post-mortem-necropsy-mastery',
    hostDoctorId: '',
    hostName: CATALOGUE_HOST_NAME,
    hostRegNo: '',
    categoryEn: 'Necropsy & Pathology',
    categoryBn: 'নেক্রোপ্সি ও প্যাথলজি',
    accessMode: 'points',
    pointsCost: 100,
    feeBdt: 600,
    durationEn: '3 Hours · Live + Slide Lab',
    durationBn: '৩ ঘণ্টা · লাইভ + স্লাইড ল্যাব',
    titleEn: 'Poultry Post-Mortem & Necropsy Mastery',
    titleBn: 'পোল্ট্রি পোস্ট-মর্টেম ও নেক্রোপ্সি মাস্টারি',
    descEn: 'Systematic opening of avian carcasses, scoring respiratory air sacs, cecal/jejunal coccidia lesions, bursa of Fabricius atrophy, and sterile FDIL swab sampling.',
    descBn: 'মুরগির পোস্ট-মর্টেম পদ্ধতি, এয়ার-স্যাক ও অন্ত্রের ক্ষত শনাক্তকরণ এবং ল্যাব নমুনা সংগ্রহের হাতে-কলমে প্রশিক্ষণ।',
  },
  {
    id: 'ws-antibiogram-ast',
    slug: 'avian-antibiogram-interpretation',
    hostDoctorId: '',
    hostName: CATALOGUE_HOST_NAME,
    hostRegNo: '',
    categoryEn: 'Pharmacology & AMR',
    categoryBn: 'ফার্মাকোলজি ও এএমআর',
    accessMode: 'points',
    pointsCost: 100,
    feeBdt: 500,
    durationEn: '2.5 Hours · AST Workshop',
    durationBn: '২.৫ ঘণ্টা · AST ওয়ার্কশপ',
    titleEn: 'Avian Antibiogram Interpretation & Stewardship',
    titleBn: 'এভিয়ান অ্যান্টিবায়োগ্রাম ইন্টারপ্রিটেশন ও স্টুয়ার্ডশিপ',
    descEn: 'Reading Kirby-Bauer disk zones, distinguishing intermediate vs susceptible breakpoints in E. coli/Salmonella, and selecting WHO Access/Watch poultry protocols without banned Colistin.',
    descBn: 'কির্বি-বাওয়ার AST ডিস্ক রিডিং, ব্যাকটেরিয়াল সেন্সিটিভিটি বিশ্লেষণ এবং নিরাপদ অ্যান্টিবায়োটিক নির্বাচন কৌশল।',
  },
  {
    id: 'ws-biosecurity-auditing',
    slug: 'commercial-layer-broiler-biosecurity-audit',
    hostDoctorId: '',
    hostName: CATALOGUE_HOST_NAME,
    hostRegNo: '',
    categoryEn: 'Farm Biosecurity',
    categoryBn: 'খামার জৈব-নিরাপত্তা',
    accessMode: 'free',
    pointsCost: 0,
    feeBdt: 0,
    durationEn: '90 Mins · Open Access',
    durationBn: '৯০ মিনিট · সম্পূর্ণ ফ্রি',
    titleEn: 'Commercial Layer & Broiler Biosecurity Auditing',
    titleBn: 'বাণিজ্যিক লেয়ার ও ব্রয়লার খামার বায়োসিকিউরিটি অডিটিং',
    descEn: 'Practical farm-gate SOP auditing: wheel dips, footbath disinfectant rotation, rodent proofing, all-in/all-out downtime, and water line biofilm flushing.',
    descBn: 'গেট জীবাণুনাশক, ফুটবাথ ব্যবস্থাপনা, অল-ইন অল-আউট পদ্ধতি ও পানির লাইনের বায়োফিল্ম পরিষ্কার অডিট।',
  },
  {
    id: 'ws-hatchery-management',
    slug: 'hatchery-management-and-chick-quality',
    hostDoctorId: '',
    hostName: CATALOGUE_HOST_NAME,
    hostRegNo: '',
    categoryEn: 'Hatchery & Brooding',
    categoryBn: 'হ্যাচারি ও ব্রুডিং',
    accessMode: 'free',
    pointsCost: 0,
    feeBdt: 0,
    durationEn: '2 Hours · Open Access',
    durationBn: '২ ঘণ্টা · সম্পূর্ণ ফ্রি',
    titleEn: 'Hatchery Management & Day-Old Chick Quality Scoring',
    titleBn: 'হ্যাচারি ব্যবস্থাপনা ও একদিনের বাচ্চার মান যাচাই',
    descEn: 'Tona chick quality scoring, navel healing checks to prevent yolk sac omphalitis, setter humidity targets, and hatchery sanitation swabs.',
    descBn: 'টোনা স্কোরিং, নাভি পরীক্ষা, ইয়োক-স্যাক ওমফালাইটিস প্রতিরোধ ও হ্যাচারি হাইজিন কৌশল।',
  },
  {
    id: 'ws-clinical-dose-rx',
    slug: 'clinical-prescription-biomass-dose-calculation',
    hostDoctorId: '',
    hostName: CATALOGUE_HOST_NAME,
    hostRegNo: '',
    categoryEn: 'Clinical Practice',
    categoryBn: 'ক্লিনিক্যাল প্র্যাকটিস',
    accessMode: 'points',
    pointsCost: 50,
    feeBdt: 350,
    durationEn: '2 Hours · Case Lab',
    durationBn: '২ ঘণ্টা · কেস ল্যাব',
    titleEn: 'Clinical Prescription & Flock Biomass Dose Calculation',
    titleBn: 'ক্লিনিক্যাল প্রেসক্রিপশন ও ফ্লক বায়োমাস ডোজ হিসাব',
    descEn: 'Converting mg/kg live body weight dosing into exact overhead-tank water volumes across hot summer mornings vs winter consumption drops.',
    descBn: 'মোট দেহ-ওজন (বায়োমাস) অনুযায়ী সঠিক মি.গ্রা./কেজি থেকে পানির ট্যাংকের ডোজ হিসাব ও উইথড্রয়াল সময় নির্ণয়।',
  },
]

// No seeded sponsorship offers, grand rounds, weekly challenges (or sample submissions) or field
// visits: these lists hold only what real vets and students create. IDs of the old demo rows are
// stripped from saved browser data so they never reappear.
const LEGACY_DEMO_IDS = new Set([
  'spons-offer-sarah-1',
  'spons-offer-nafizur-1',
  'gr-week48-ibd-nd',
  'gr-week47-heat-ascites',
  'weekly-chal-w48',
  'shadow-paba-layer-1',
  'shadow-gazipur-broiler-2',
])

function withoutDemoRows(list) {
  return Array.isArray(list) ? list.filter((item) => item && !LEGACY_DEMO_IDS.has(item.id)) : []
}

export const INTERNSHIP_RESEARCH_MENTOR_CARDS = [
  {
    id: 'prep-internship-rotation',
    badgeEn: '5th-Year DVM Internship',
    badgeBn: '৫ম বর্ষ ইন্টার্নশিপ প্রস্তুতি',
    titleEn: 'Hospital, ULO & Commercial Poultry Farm Attachment Checklist',
    titleBn: 'হাসপাতাল, ULO ও বাণিজ্যিক খামার ইন্টার্নশিপ গাইডলাইন',
    bodyEn: 'Master necropsy instrumentation, sterile culture swab collection (FDIL protocol), biomass water-dosing math, and mandatory meat/egg withdrawal periods before your Upazila & commercial attachment rotation.',
    bodyBn: 'ইন্টার্নশিপ রোটেশনের আগে পোস্ট-মর্টেম যন্ত্রপাতি, জীবাণুমুক্ত সোয়াব সংগ্রহ (FDIL প্রোটোকল), পানিতে ওষুধের ডোজ গণনা এবং উইথড্রয়াল সময়সূচি আয়ত্ত করুন।',
    mentorName: CATALOGUE_HOST_NAME,
    mentorRegNo: '',
  },
  {
    id: 'prep-research-design',
    badgeEn: 'Undergraduate Research & AST',
    badgeBn: 'গবেষণা ও ল্যাব মেথডোলজি',
    titleEn: 'Designing Cross-Sectional Poultry AMR & Outbreak Studies',
    titleBn: 'পোল্ট্রি এএমআর ও প্রাদুর্ভাব গবেষণা নকশা',
    bodyEn: 'Learn sample size estimation (flock-level clustering), ethical farmer consent workflows, Kirby-Bauer AST breakpoints (CLSI VET01), and clean data recording in PoultryMedix Clinical Research Hub.',
    bodyBn: 'ফ্লক-ভিত্তিক স্যাম্পল সাইজ নির্ণয়, খামারির সম্মতিপত্র, CLSI অনুযায়ী অ্যান্টিবায়োগ্রাম বিশ্লেষণ এবং গবেষণা ডেটা সংরক্ষণের ধাপসমূহ শিখুন।',
    mentorName: CATALOGUE_HOST_NAME,
    mentorRegNo: '',
  },
]

let memoryState = null

function getDefaultState() {
  return {
    enrollments: [],
    sponsorshipOffers: [],
    sponsorshipApplications: [],
    grandRounds: [],
    weeklyChallenges: [],
    shadowingVisits: [],
  }
}

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function broadcast(detail = {}) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(VET_CIRCLE_MODULES_UPDATED_EVENT, { detail }))
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(VET_CIRCLE_MODULES_CHANNEL)
      ch.postMessage({ type: 'modules-updated', ...detail })
      ch.close()
    } catch {
      // Ignore broadcast restrictions
    }
  }
}

export function loadVetCircleModulesState() {
  const storage = getStorage()
  if (!storage) {
    if (!memoryState) memoryState = getDefaultState()
    return memoryState
  }
  try {
    const raw = storage.getItem(VET_CIRCLE_MODULES_KEY)
    if (!raw) return getDefaultState()
    const parsed = JSON.parse(raw)
    const offers = withoutDemoRows(parsed.sponsorshipOffers)
    const offerIds = new Set(offers.map((item) => item.id))
    return {
      enrollments: Array.isArray(parsed.enrollments) ? parsed.enrollments : [],
      sponsorshipOffers: offers,
      sponsorshipApplications: (Array.isArray(parsed.sponsorshipApplications) ? parsed.sponsorshipApplications : [])
        .filter((app) => app && (!app.offerId || offerIds.has(app.offerId))),
      grandRounds: withoutDemoRows(parsed.grandRounds),
      weeklyChallenges: withoutDemoRows(parsed.weeklyChallenges),
      shadowingVisits: withoutDemoRows(parsed.shadowingVisits),
    }
  } catch {
    return getDefaultState()
  }
}

function saveVetCircleModulesState(nextState, detail = {}) {
  memoryState = nextState
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(VET_CIRCLE_MODULES_KEY, JSON.stringify(nextState))
    } catch {
      // Keep memory mirror
    }
  }
  broadcast(detail)
  return nextState
}

/* ============================================================================
 * Tab 2: Workshops & 1-at-a-Time Doctor Mentorship Sponsorship
 * ========================================================================== */

export function getActiveSponsorshipOffers({ workshopId = null } = {}) {
  const state = loadVetCircleModulesState()
  return state.sponsorshipOffers.filter((offer) => (
    offer.status === 'active'
    && Number(offer.remainingSlots) > 0
    && (!offer.workshopId || !workshopId || offer.workshopId === workshopId)
  ))
}

export function getStudentPendingSponsorshipApplication(studentId = '') {
  if (!studentId) return null
  const state = loadVetCircleModulesState()
  return state.sponsorshipApplications.find(
    (app) => app.studentId === studentId && app.status === 'pending'
  ) || null
}

export function getSponsorshipApplicationsForDoctor({ doctorId = '', doctorRegNo = '' } = {}) {
  const state = loadVetCircleModulesState()
  const cleanReg = String(doctorRegNo || '').trim().toUpperCase()
  const matchingOfferIds = new Set(
    state.sponsorshipOffers
      .filter((o) => (doctorId && o.doctorId === doctorId) || (cleanReg && String(o.doctorRegNo || '').toUpperCase() === cleanReg))
      .map((o) => o.id)
  )
  return state.sponsorshipApplications.filter((app) => matchingOfferIds.has(app.offerId))
}

export function getSponsorshipApplicationsForStudent(studentId = '') {
  if (!studentId) return []
  const state = loadVetCircleModulesState()
  return state.sponsorshipApplications.filter((app) => app.studentId === studentId)
}

export function getWorkshopEnrollmentForUser(workshopId, userId) {
  const state = loadVetCircleModulesState()
  return state.enrollments.find((e) => e.workshopId === workshopId && e.userId === userId) || null
}

export async function createDoctorSponsorshipOffer({
  supabaseClient = null,
  role = 'REGISTERED_VET',
  userId = '',
  doctorId = '',
  doctorName = '',
  doctorRegNo = '',
  doctorClinic = '',
  totalSlots = 1,
  pointsPerSlot = 100,
  workshopId = null,
  doctorNote = '',
  language = 'en',
} = {}) {
  if (toDbUserRole(role) !== 'reg_vet') {
    throw new Error('Only Registered Veterinarians (reg_vet) may offer student workshop sponsorships.')
  }
  const slotsCount = Math.max(1, Math.min(25, Math.floor(Number(totalSlots) || 1)))
  const perSlot = Math.max(50, Math.floor(Number(pointsPerSlot) || 100))
  const totalEscrowCost = slotsCount * perSlot

  if (resolvePointsMode({ userId }) === 'remote') {
    // Signed-in: the server RPC checks the balance, takes the escrow and writes the ledger row (once).
    if (!supabaseClient) throw new Error('Cannot reach the server to reserve sponsorship points.')
    const { error } = await supabaseClient.rpc('create_doctor_sponsorship_offer', {
      p_total_slots: slotsCount,
      p_points_per_slot: perSlot,
      p_workshop_id: workshopId || null,
      p_doctor_note: doctorNote || '',
    })
    if (error) throw new Error(error.message || 'Sponsorship offer failed.')
    await refreshPointsFromServer(supabaseClient, { userId, language })
  } else {
    await redeemRoleSyncedPoints({
      supabaseClient,
      userId,
      role: 'REGISTERED_VET',
      amount: totalEscrowCost,
      reason: 'sponsor_vet_student_escrow',
      referenceId: `OFFER-${Date.now().toString(36).toUpperCase()}`,
      title: language === 'bn'
        ? `শিক্ষার্থী স্পন্সরশিপ অফার (${slotsCount}টি স্লট)`
        : `Student Sponsorship Escrow (${slotsCount} slots)`,
      detail: doctorNote || `${slotsCount} x ${perSlot} pts`,
      language,
    })
  }

  const offer = {
    id: `spons-offer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    doctorId: doctorId || userId || '',
    doctorName: doctorName || '',
    doctorRegNo: String(doctorRegNo || '').toUpperCase(),
    doctorClinic: doctorClinic || '',
    totalSlots: slotsCount,
    remainingSlots: slotsCount,
    pointsPerSlot: perSlot,
    workshopId: workshopId || null,
    doctorNote: String(doctorNote || '').trim(),
    status: 'active',
    createdAt: new Date().toISOString(),
  }

  const state = loadVetCircleModulesState()
  saveVetCircleModulesState({
    ...state,
    sponsorshipOffers: [offer, ...state.sponsorshipOffers],
  }, { action: 'offer-created', offerId: offer.id })

  return { ok: true, offer, escrowedPoints: totalEscrowCost }
}

/**
 * Enforces the strict 1-Doctor-at-a-Time Lock: a student may hold AT MOST
 * one `pending` sponsorship request at any time.
 */
export async function applyForDoctorSponsorship({
  supabaseClient = null,
  role = 'VET_STUDENT',
  offerId = '',
  studentId = '',
  studentName = '',
  studentMeta = '',
  workshopId = '',
  motivationNote = '',
  language = 'en',
} = {}) {
  const dbRole = toDbUserRole(role)
  if (!['vet_student', 'intern_vet'].includes(dbRole)) {
    throw new Error('Only Vet Students and Intern Doctors may apply for doctor sponsorship.')
  }
  const cleanStudentId = String(studentId || '').trim()
  if (!cleanStudentId) {
    throw new Error('Missing student identifier.')
  }

  const state = loadVetCircleModulesState()
  const existingPending = state.sponsorshipApplications.find(
    (app) => app.studentId === cleanStudentId && app.status === 'pending'
  )
  if (existingPending) {
    throw new Error(
      language === 'bn'
        ? `${existingPending.doctorName}-এর কাছে আপনার একটি আবেদন অপেক্ষমাণ আছে। অনুগ্রহ করে প্রতিক্রিয়ার জন্য অপেক্ষা করুন।`
        : `Active sponsorship request pending with ${existingPending.doctorName}. Wait for review before applying to another doctor.`
    )
  }

  const offer = state.sponsorshipOffers.find((o) => o.id === offerId)
  if (!offer || offer.status !== 'active' || Number(offer.remainingSlots) < 1) {
    throw new Error(language === 'bn' ? 'এই ডাক্তারের কোনো স্পন্সর স্লট খালি নেই।' : 'Selected doctor has no open sponsorship slots remaining.')
  }

  const workshop = POULTRY_WORKSHOPS.find((w) => w.id === workshopId)
  if (!workshop || workshop.accessMode === 'free') {
    throw new Error('Select a paid poultry workshop for sponsorship.')
  }

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(cleanStudentId) && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(offerId))) {
    try {
      await supabaseClient.rpc('apply_for_doctor_sponsorship', {
        p_offer_id: offerId,
        p_workshop_id: workshopId,
        p_motivation_note: motivationNote || '',
      })
    } catch {
      // Fall back cleanly when running offline/seeded IDs
    }
  }

  const app = {
    id: `spons-app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    offerId: offer.id,
    doctorId: offer.doctorId,
    doctorName: offer.doctorName,
    doctorRegNo: offer.doctorRegNo,
    studentId: cleanStudentId,
    studentName: studentName || (dbRole === 'intern_vet' ? 'Intern Doctor' : 'Vet Student'),
    studentMeta: studentMeta || '',
    studentRole: dbRole,
    workshopId: workshop.id,
    workshopTitleEn: workshop.titleEn,
    workshopTitleBn: workshop.titleBn,
    motivationNote: String(motivationNote || '').trim(),
    status: 'pending',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  }

  saveVetCircleModulesState({
    ...state,
    sponsorshipApplications: [app, ...state.sponsorshipApplications],
  }, { action: 'sponsorship-applied', applicationId: app.id })

  return { ok: true, application: app }
}

/**
 * Doctor accepts or declines via 🔔 Bell or Mentorship review panel:
 * - On Accept: decrement remaining_slots, enroll student free with "Sponsored by Dr. [Name]",
 *   and increment Telemedicine directory `sponsoredStudentsCount`.
 * - On Decline: release the student's 1-at-a-time lock immediately.
 */
export async function reviewSponsorshipApplication({
  supabaseClient = null,
  role = 'REGISTERED_VET',
  doctorId = '',
  doctorRegNo = '',
  applicationId = '',
  decision = 'approved',
} = {}) {
  if (toDbUserRole(role) !== 'reg_vet') {
    throw new Error('Unauthorized: only Registered Veterinarians may review sponsorship applications.')
  }
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Invalid decision: must be approved or rejected.')
  }

  const state = loadVetCircleModulesState()
  const targetApp = state.sponsorshipApplications.find((a) => a.id === applicationId)
  if (!targetApp || targetApp.status !== 'pending') {
    throw new Error('Pending sponsorship application not found.')
  }

  const targetOffer = state.sponsorshipOffers.find((o) => o.id === targetApp.offerId)
  if (!targetOffer) throw new Error('Sponsorship offer not found.')

  const cleanReg = String(doctorRegNo || '').trim().toUpperCase()
  const matchesId = doctorId && targetOffer.doctorId === doctorId
  const matchesReg = cleanReg && String(targetOffer.doctorRegNo || '').toUpperCase() === cleanReg
  if (!matchesId && !matchesReg) {
    throw new Error('Unauthorized: you may only review sponsorship applications submitted to your own offer.')
  }

  if (decision === 'approved' && Number(targetOffer.remainingSlots) < 1) {
    throw new Error('All sponsorship slots on this offer have already been filled.')
  }

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(applicationId))) {
    try {
      await supabaseClient.rpc('resolve_sponsorship_application', {
        p_application_id: applicationId,
        p_decision: decision,
      })
    } catch {
      // Continue clean local update
    }
  }

  const nowIso = new Date().toISOString()
  const updatedApps = state.sponsorshipApplications.map((a) => (
    a.id === applicationId ? { ...a, status: decision, resolvedAt: nowIso } : a
  ))

  let updatedOffers = state.sponsorshipOffers
  let updatedEnrollments = state.enrollments
  let enrollmentRecord = null

  if (decision === 'approved') {
    const nextRemaining = Math.max(0, Number(targetOffer.remainingSlots) - 1)
    updatedOffers = state.sponsorshipOffers.map((o) => (
      o.id === targetOffer.id
        ? { ...o, remainingSlots: nextRemaining, status: nextRemaining === 0 ? 'closed' : 'active' }
        : o
    ))

    const certCode = `PMX-WS-CERT-${Date.now().toString(36).slice(-5).toUpperCase()}`
    enrollmentRecord = {
      id: `ws-enr-${Date.now().toString(36)}`,
      workshopId: targetApp.workshopId,
      userId: targetApp.studentId,
      userName: targetApp.studentName,
      enrollmentType: 'doctor_sponsored',
      sponsoredByDoctorId: targetOffer.doctorId,
      sponsoredByName: /\bDVM\b/i.test(String(targetOffer.doctorName || ''))
        ? String(targetOffer.doctorName).trim()
        : `${String(targetOffer.doctorName || '').trim()}, DVM`,
      certificateCode: certCode,
      completedAt: nowIso, // Unlocked for immediate digital certificate preview/completion
      enrolledAt: nowIso,
    }

    const filteredEnr = state.enrollments.filter(
      (e) => !(e.workshopId === targetApp.workshopId && e.userId === targetApp.studentId)
    )
    updatedEnrollments = [enrollmentRecord, ...filteredEnr]

    incrementDoctorMentorshipCount({
      doctorId: targetOffer.doctorId,
      doctorName: targetOffer.doctorName,
      bvcRegNo: targetOffer.doctorRegNo,
      delta: 1,
    })
  }

  saveVetCircleModulesState({
    ...state,
    sponsorshipOffers: updatedOffers,
    sponsorshipApplications: updatedApps,
    enrollments: updatedEnrollments,
  }, { action: 'sponsorship-resolved', applicationId, decision })

  return { ok: true, decision, application: updatedApps.find((a) => a.id === applicationId), enrollment: enrollmentRecord }
}

export async function enrollInWorkshopFreeOrPoints({
  supabaseClient = null,
  role = 'VET_STUDENT',
  userId = '',
  userName = '',
  workshopId = '',
  usePoints = false,
  language = 'en',
} = {}) {
  const workshop = POULTRY_WORKSHOPS.find((w) => w.id === workshopId)
  if (!workshop) throw new Error('Workshop not found.')

  const cleanUserId = String(userId || '').trim()
  if (!cleanUserId) throw new Error('Missing user id.')

  if (usePoints && workshop.pointsCost > 0) {
    await redeemRoleSyncedPoints({
      supabaseClient,
      userId: cleanUserId,
      role,
      amount: workshop.pointsCost,
      reason: 'workshop_pass',
      referenceId: workshop.id,
      title: language === 'bn' ? workshop.titleBn : workshop.titleEn,
      language,
    })
  } else if (workshop.accessMode !== 'free') {
    throw new Error('This paid workshop requires point redemption or doctor sponsorship.')
  }

  const nowIso = new Date().toISOString()
  const enrollment = {
    id: `ws-enr-${Date.now().toString(36)}`,
    workshopId: workshop.id,
    userId: cleanUserId,
    userName: userName || 'Veterinary Member',
    enrollmentType: usePoints ? 'points_redeemed' : 'free',
    sponsoredByDoctorId: null,
    sponsoredByName: '',
    certificateCode: `PMX-WS-CERT-${Date.now().toString(36).slice(-5).toUpperCase()}`,
    completedAt: nowIso,
    enrolledAt: nowIso,
  }

  const state = loadVetCircleModulesState()
  const nextEnrollments = [
    enrollment,
    ...state.enrollments.filter((e) => !(e.workshopId === workshop.id && e.userId === cleanUserId)),
  ]
  saveVetCircleModulesState({ ...state, enrollments: nextEnrollments }, { action: 'workshop-enrolled', workshopId })
  return { ok: true, enrollment }
}

/* Paid courses (personal MFS / bank payment, docs/MFS_PAYMENTS.md) ----------------------------- */

const COURSE_PAYMENTS_KEY = 'poultrymedix_course_payments_v1'

/** True for a workshop sold for money (access_mode 'paid' with a fee). Accepts app or database fields. */
export function isPaidCourseWorkshop(workshop) {
  const mode = workshop?.accessMode || workshop?.access_mode
  const fee = Number(workshop?.feeBdt ?? workshop?.fee_bdt) || 0
  return mode === 'paid' && fee > 0
}

/** { [workshopId]: { paymentId, status: 'pending' | 'verified' | 'failed', transactionId, userId, updatedAt } } */
export function getCoursePayments() {
  const storage = getStorage()
  if (!storage) return {}
  try {
    const parsed = JSON.parse(storage.getItem(COURSE_PAYMENTS_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function saveCoursePayment(workshopId, entry = {}) {
  if (!workshopId) return null
  const all = getCoursePayments()
  const next = { ...(all[workshopId] || {}), ...entry, updatedAt: new Date().toISOString() }
  all[workshopId] = next
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(COURSE_PAYMENTS_KEY, JSON.stringify(all))
    } catch {
      // Storage full: the server still holds the payment and the enrolment.
    }
  }
  broadcast({ action: 'course-payment', workshopId })
  return next
}

/**
 * Shows a verified course payment as enrolled on this device (the server has already written the
 * `workshop_enrollments` row of type 'paid').
 */
export function recordPaidWorkshopEnrollment({ workshopId = '', userId = '', userName = '', paymentId = '', transactionId = '' } = {}) {
  const cleanUserId = String(userId || '').trim()
  if (!workshopId || !cleanUserId) return null
  const state = loadVetCircleModulesState()
  const existing = state.enrollments.find((e) => e.workshopId === workshopId && e.userId === cleanUserId)
  if (existing) return existing
  const nowIso = new Date().toISOString()
  const enrollment = {
    id: `ws-enr-${Date.now().toString(36)}`,
    workshopId,
    userId: cleanUserId,
    userName: userName || 'Veterinary Member',
    enrollmentType: 'paid',
    paymentId: String(paymentId || ''),
    transactionId: String(transactionId || ''),
    sponsoredByDoctorId: null,
    sponsoredByName: '',
    certificateCode: `PMX-WS-CERT-${Date.now().toString(36).slice(-5).toUpperCase()}`,
    completedAt: nowIso,
    enrolledAt: nowIso,
  }
  saveVetCircleModulesState({ ...state, enrollments: [enrollment, ...state.enrollments] }, { action: 'workshop-enrolled', workshopId })
  return enrollment
}

export function buildWorkshopCertificateHtml({
  holderName = 'Veterinary Student',
  roleLabel = 'DVM Student',
  workshopTitle = 'Poultry Skill Workshop',
  sponsoredByName = '',
  certificateCode = 'PMX-CERT',
  issuedAt = new Date().toISOString(),
} = {}) {
  const esc = (val) => String(val ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
  const cleanSponsor = String(sponsoredByName || '').replace(/^Sponsored by\s+/i, '').trim()
  const formattedSponsor = cleanSponsor
    ? (/\bDVM\b/i.test(cleanSponsor) ? cleanSponsor : `${cleanSponsor}, DVM`)
    : ''
  const sponsorLine = formattedSponsor
    ? `<div class="sponsor-seal">Sponsored by ${esc(formattedSponsor)}</div>`
    : ''
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PoultryMedix Verified Digital Certificate — ${esc(certificateCode)}</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    body { font-family: Georgia, "Times New Roman", serif; margin: 0; padding: 28px; color: #143624; background: #f8fbf9; }
    .frame { border: 6px double #166534; padding: 36px; border-radius: 14px; background: #ffffff; text-align: center; }
    .kicker { font-family: system-ui, sans-serif; font-size: 11px; letter-spacing: 0.14em; font-weight: 800; color: #15803d; text-transform: uppercase; }
    h1 { font-size: 30px; margin: 10px 0 6px; color: #0f172a; }
    .holder { font-size: 26px; font-weight: 700; color: #166534; margin: 14px 0; border-bottom: 1px solid #cbd5e1; display: inline-block; padding: 0 28px 6px; }
    p { font-family: system-ui, sans-serif; font-size: 14px; color: #334155; max-width: 640px; margin: 8px auto; line-height: 1.55; }
    .sponsor-seal { display: inline-block; margin-top: 14px; padding: 7px 16px; border-radius: 999px; border: 1.5px solid #16a34a; background: #ecfdf5; color: #14532d; font-family: system-ui, sans-serif; font-size: 13px; font-weight: 800; }
    .meta { display: flex; justify-content: space-between; margin-top: 30px; font-family: system-ui, sans-serif; font-size: 12px; color: #475569; border-top: 1px solid #e2e8f0; padding-top: 14px; }
  </style>
</head>
<body>
  <div class="frame">
    <div class="kicker">PoultryMedix Clinical Academy · Verified Digital Certificate</div>
    <h1>Certificate of Poultry Clinical Competency</h1>
    <p>This officially certifies that</p>
    <div class="holder">${esc(holderName)}</div>
    <p><strong>${esc(roleLabel)}</strong> has successfully completed the PoultryMedix practical skill workshop: <strong>${esc(workshopTitle)}</strong>.</p>
    ${sponsorLine}
    <div class="meta">
      <span><strong>Certificate ID:</strong> ${esc(certificateCode)}</span>
      <span><strong>Issued:</strong> ${esc(new Date(issuedAt).toLocaleDateString())}</span>
    </div>
  </div>
  <script>window.addEventListener('load', () => window.print())</script>
</body>
</html>`
}

/* ============================================================================
 * Tab 3: Weekly Grand Rounds & Case Challenge of the Week
 * ========================================================================== */

export function createWeeklyGrandRound({
  role = 'REGISTERED_VET',
  hostDoctorId = '',
  hostDoctorName = '',
  hostRegNo = '',
  title = '',
  topic = '',
  scheduledAt = '',
  meetingUrl = '',
} = {}) {
  if (toDbUserRole(role) !== 'reg_vet') {
    throw new Error('Only Registered Veterinarians may schedule Grand Rounds.')
  }
  const cleanTitle = String(title || '').trim()
  const cleanTopic = String(topic || '').trim()
  if (cleanTitle.length < 4 || cleanTopic.length < 6) {
    throw new Error('Provide a descriptive Grand Round title and clinical topic.')
  }
  const round = {
    id: `gr-${Date.now().toString(36)}`,
    titleEn: cleanTitle,
    titleBn: cleanTitle,
    topicEn: cleanTopic,
    topicBn: cleanTopic,
    hostDoctorId: hostDoctorId || '',
    hostDoctorName: hostDoctorName || '',
    hostRegNo: hostRegNo || '',
    scheduledAt: scheduledAt || new Date().toISOString(),
    meetingUrl: String(meetingUrl || '').trim() || 'https://meet.poultrymedix.internal/grand-round-live',
    status: 'scheduled',
    rsvpUserIds: [],
    notes: '',
  }
  const state = loadVetCircleModulesState()
  saveVetCircleModulesState({ ...state, grandRounds: [round, ...state.grandRounds] }, { action: 'grand-round-created' })
  return { ok: true, round }
}

export function toggleGrandRoundRsvp({ roundId = '', userId = '' } = {}) {
  if (!roundId || !userId) return { ok: false }
  const state = loadVetCircleModulesState()
  const next = state.grandRounds.map((gr) => {
    if (gr.id !== roundId) return gr
    const curr = Array.isArray(gr.rsvpUserIds) ? gr.rsvpUserIds : []
    const exists = curr.includes(userId)
    return {
      ...gr,
      rsvpUserIds: exists ? curr.filter((id) => id !== userId) : [...curr, userId],
    }
  })
  saveVetCircleModulesState({ ...state, grandRounds: next }, { action: 'grand-round-rsvp' })
  return { ok: true }
}

export function submitWeeklyChallengeEntry({
  challengeId = '',
  role = 'VET_STUDENT',
  authorId = '',
  authorName = '',
  authorMeta = '',
  differentialDiagnosis = '',
  treatmentPlan = '',
} = {}) {
  const dbRole = toDbUserRole(role)
  if (!['vet_student', 'intern_vet', 'reg_vet'].includes(dbRole)) {
    throw new Error('Only academic & veterinary roles may submit Case Challenge responses.')
  }
  const cleanDiff = String(differentialDiagnosis || '').trim()
  const cleanTx = String(treatmentPlan || '').trim()
  if (cleanDiff.length < 4 || cleanTx.length < 4) {
    throw new Error('Provide both Differential Diagnosis and Treatment / Biosecurity Plan.')
  }

  const sub = {
    id: `wsub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    challengeId,
    authorId: authorId || `local-${dbRole}`,
    authorName: authorName || 'Veterinary Member',
    authorRole: dbRole,
    authorMeta: authorMeta || '',
    differentialDiagnosis: cleanDiff,
    treatmentPlan: cleanTx,
    isWinner: false,
    createdAt: new Date().toISOString(),
  }

  const state = loadVetCircleModulesState()
  const nextChallenges = state.weeklyChallenges.map((ch) => (
    ch.id === challengeId ? { ...ch, submissions: [...(ch.submissions || []), sub] } : ch
  ))
  saveVetCircleModulesState({ ...state, weeklyChallenges: nextChallenges }, { action: 'challenge-submitted' })
  return { ok: true, submission: sub }
}

export async function selectChallengeWinnerAndPublishSolution({
  supabaseClient = null,
  challengeId = '',
  submissionId = '',
  actorRole = 'REGISTERED_VET',
  officialSolution = '',
} = {}) {
  if (toDbUserRole(actorRole) !== 'reg_vet') {
    throw new Error('Only a hosting Registered Veterinarian (reg_vet) may publish solutions and award Case Solver winners.')
  }

  const state = loadVetCircleModulesState()
  const challenge = state.weeklyChallenges.find((c) => c.id === challengeId)
  if (!challenge) throw new Error('Weekly case challenge not found.')

  const winnerSub = (challenge.submissions || []).find((s) => s.id === submissionId)
  if (!winnerSub) throw new Error('Target challenge submission not found.')

  const resolvedSolution = String(officialSolution || '').trim()
    || 'Confirmed Acute Infectious Bursal Disease (Gumboro / IBD): classic edematous bursa + thigh ecchymoses + urate nephrosis.'

  const nextChallenges = state.weeklyChallenges.map((ch) => {
    if (ch.id !== challengeId) return ch
    return {
      ...ch,
      status: 'solved',
      bestSubmissionId: submissionId,
      officialSolution: resolvedSolution,
      submissions: (ch.submissions || []).map((s) => (
        s.id === submissionId ? { ...s, isWinner: true } : s
      )),
    }
  })

  saveVetCircleModulesState({ ...state, weeklyChallenges: nextChallenges }, { action: 'challenge-solved', challengeId })

  await awardVerifiedRolePoints({
    supabaseClient,
    userId: winnerSub.authorId,
    role: winnerSub.authorRole === 'reg_vet' ? 'VET_STUDENT' : winnerSub.authorRole,
    reason: 'case_challenge_completed',
    referenceId: `weekly-solver-${challengeId}-${submissionId}`,
    title: `Case Solver Bonus (+5) · ${challenge.titleEn}`,
    detail: `Selected by ${challenge.hostDoctorName}`,
  })

  return { ok: true, winnerSubmissionId: submissionId, pointsAwarded: 5, badge: 'Case Solver' }
}

/* ============================================================================
 * Tab 4: Field Shadowing Visits & Mentorship Corner
 * ========================================================================== */

export function createFieldShadowingVisit({
  role = 'REGISTERED_VET',
  doctorId = '',
  doctorName = '',
  doctorRegNo = '',
  district = '',
  upazila = '',
  farmType = '',
  visitDate = '',
  totalSlots = 2,
  notes = '',
} = {}) {
  if (toDbUserRole(role) !== 'reg_vet') {
    throw new Error('Only Registered Veterinarians may post poultry farm field shadowing visits.')
  }
  const slots = Math.max(1, Math.min(12, Math.floor(Number(totalSlots) || 2)))
  if (!String(district || '').trim() || !String(upazila || '').trim() || !String(farmType || '').trim() || !visitDate) {
    throw new Error('District, upazila, farm type, and visit date are required.')
  }

  const visit = {
    id: `shadow-${Date.now().toString(36)}`,
    doctorId: doctorId || '',
    doctorName: doctorName || '',
    doctorRegNo: doctorRegNo || '',
    district,
    upazila: upazila.trim(),
    farmType: farmType.trim(),
    visitDate,
    totalSlots: slots,
    remainingSlots: slots,
    notesEn: String(notes || '').trim(),
    notesBn: String(notes || '').trim(),
    status: 'open',
    requests: [],
  }

  const state = loadVetCircleModulesState()
  saveVetCircleModulesState({ ...state, shadowingVisits: [visit, ...state.shadowingVisits] }, { action: 'shadow-posted' })
  return { ok: true, visit }
}

export function requestFieldShadowingSlot({
  visitId = '',
  role = 'VET_STUDENT',
  studentId = '',
  studentName = '',
  studentMeta = '',
  note = '',
} = {}) {
  const dbRole = toDbUserRole(role)
  if (!['vet_student', 'intern_vet'].includes(dbRole)) {
    throw new Error('Only Vet Students and Intern Doctors may request field shadowing observer slots.')
  }
  const state = loadVetCircleModulesState()
  const visit = state.shadowingVisits.find((v) => v.id === visitId)
  if (!visit || visit.status !== 'open' || Number(visit.remainingSlots) < 1) {
    throw new Error('No open observer slots remain on this field visit.')
  }
  if ((visit.requests || []).some((r) => r.studentId === studentId)) {
    throw new Error('You have already requested a slot for this visit.')
  }

  const req = {
    id: `shreq-${Date.now().toString(36)}`,
    visitId,
    studentId,
    studentName: studentName || 'Vet Student',
    studentMeta: studentMeta || '',
    note: String(note || '').trim(),
    status: 'pending',
    createdAt: new Date().toISOString(),
  }

  const nextVisits = state.shadowingVisits.map((v) => (
    v.id === visitId ? { ...v, requests: [...(v.requests || []), req] } : v
  ))
  saveVetCircleModulesState({ ...state, shadowingVisits: nextVisits }, { action: 'shadow-requested' })
  return { ok: true, request: req }
}

export function reviewFieldShadowingRequest({
  visitId = '',
  requestId = '',
  role = 'REGISTERED_VET',
  decision = 'approved',
} = {}) {
  if (toDbUserRole(role) !== 'reg_vet') {
    throw new Error('Only Registered Veterinarians may approve field shadowing requests.')
  }
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Invalid decision.')
  }
  const state = loadVetCircleModulesState()
  const nextVisits = state.shadowingVisits.map((v) => {
    if (v.id !== visitId) return v
    const target = (v.requests || []).find((r) => r.id === requestId)
    if (!target || target.status !== 'pending') return v
    const nextRem = decision === 'approved' ? Math.max(0, Number(v.remainingSlots) - 1) : Number(v.remainingSlots)
    return {
      ...v,
      remainingSlots: nextRem,
      status: nextRem === 0 ? 'closed' : 'open',
      requests: (v.requests || []).map((r) => (r.id === requestId ? { ...r, status: decision } : r)),
    }
  })
  saveVetCircleModulesState({ ...state, shadowingVisits: nextVisits }, { action: 'shadow-reviewed' })
  return { ok: true, decision }
}

export function clearMemoryVetCircleModulesForTests() {
  memoryState = getDefaultState()
}
