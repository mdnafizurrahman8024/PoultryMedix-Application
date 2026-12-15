/**
 * Centralized App-Driven Point Economy (+5 Points) & Role-Synced Redemption Ledger
 *
 * Points are strictly earned via verified clinical services, approved handbook
 * contributions, and official academic events — zero points for Vet Circle posts/comments.
 */

import { toDbUserRole } from './roleAccessControl.js'
import { incrementDoctorMentorshipCount } from './doctorsStore.js'

export const POULTRYMEDIX_POINTS_TOTAL_KEY = 'poultrymedix_points_total_v1'
export const POULTRYMEDIX_POINTS_HISTORY_KEY = 'poultrymedix_points_history_v1'
export const POULTRYMEDIX_POINT_WALLETS_KEY = 'poultrymedix_point_wallets_v2'
export const POULTRYMEDIX_POINTS_PER_SUBMISSION = 5
export const STANDARD_POINT_REWARD = 5
export const POULTRYMEDIX_POINTS_UPDATED_EVENT = 'poultrymedix:points-updated'

export const FARMER_DISCOUNT_POINTS_BLOCK = 100
export const FARMER_DISCOUNT_BDT_BLOCK = 50
export const DEFAULT_CONSULTATION_FEE_BDT = 500

export const VALID_POINT_REASONS_BY_ROLE = Object.freeze({
  farmer: ['verified_outbreak_report', 'weekly_clinical_log'],
  vet_student: ['handbook_contribution_approved', 'case_challenge_completed'],
  intern_vet: ['intern_rx_cosigned', 'case_challenge_completed', 'handbook_contribution_approved'],
  reg_vet: [
    'telemedicine_consultation_completed',
    'reg_vet_rx_cosign',
    'handbook_review_approved',
    'grand_round_session',
  ],
})

/**
 * "Ways to earn" rows of the Points Wallet: where each earning reason happens, so a tap on the row
 * opens that screen. view = Dashboard view id (vetCircleTab picks the Vet Circle tab); walletTab =
 * a tab of the wallet itself. Same ids and targets in the Android wallet.
 */
export const POINT_EARN_TARGETS = Object.freeze({
  verified_outbreak_report: { view: 'map', labelKey: 'earnRowOutbreakReport' },
  weekly_clinical_log: { view: 'history', labelKey: 'earnRowWeeklyLog' },
  handbook_contribution_approved: { view: 'handbook', labelKey: 'earnRowBookReferenceFix' },
  case_challenge_completed: { walletTab: 'challenges', labelKey: 'earnRowCaseChallenge' },
  intern_rx_cosigned: { view: 'telemedicine', labelKey: 'earnRowInternRxCosigned' },
  telemedicine_consultation_completed: { view: 'telemedicine', labelKey: 'earnRowTelemedicineConsult' },
  reg_vet_rx_cosign: { view: 'telemedicine', labelKey: 'earnRowRxCosign' },
  handbook_review_approved: { view: 'handbook', labelKey: 'earnRowHandbookReview' },
  grand_round_session: { view: 'vet-circle', vetCircleTab: 'rounds', labelKey: 'earnRowGrandRound' },
})

/** "weekly_flock_audit" -> "Weekly flock audit": label for a reason with no translation. */
export function humanizePointReason(reason) {
  const text = String(reason || '').replace(/[_-]+/g, ' ').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
}

/** The role's earning reasons, in order, each with its label key and target screen. */
export function getPointEarnRows(role = 'FARMER') {
  const reasons = VALID_POINT_REASONS_BY_ROLE[toDbUserRole(role)] || []
  return reasons.map((reason) => {
    const target = POINT_EARN_TARGETS[reason]
    if (target) return { reason, points: STANDARD_POINT_REWARD, ...target }
    return { reason, points: STANDARD_POINT_REWARD, view: 'data', labelKey: '', label: humanizePointReason(reason) }
  })
}

export const FORBIDDEN_FORUM_REASONS = new Set([
  'vet_circle_post',
  'vet_circle_comment',
  'vet_circle_pin',
])

export const OFFICIAL_CASE_CHALLENGES = [
  {
    id: 'challenge-necrotic-enteritis-w48',
    eligibleRoles: ['vet_student', 'intern_vet', 'reg_vet'],
    pointsReward: STANDARD_POINT_REWARD,
    titleEn: 'Differential Challenge: Necrotic Enteritis vs Cecal Coccidiosis',
    titleBn: 'কেস চ্যালেঞ্জ: নেক্রোটিক এন্টারাইটিস বনাম সিকাল কক্সিডিওসিস',
    promptEn: 'A Day-23 Broiler flock shows sudden mortality (2.1%) with foul-smelling orange-brown watery droppings, friable distended jejunum lined by pseudomembranous "Turkish towel" mucosa, while ceca appear normal. Primary suspect & stewardship choice?',
    promptBn: '২৩ দিন বয়সী ব্রয়লার ফ্লকে হঠাৎ ২.১% মৃত্যুহার, দুর্গন্ধযুক্ত কমলা-বাদামী পাতলা পায়খানা ও জেজুনামে "টার্কিশ টাওয়েল" সদৃশ ক্ষত পাওয়া গেছে, কিন্তু সিকাম স্বাভাবিক। সম্ভাব্য রোগ ও চিকিৎসা?',
    optionsEn: [
      'Cecal Coccidiosis (E. tenella) — Toltrazuril pulse',
      'Necrotic Enteritis (C. perfringens) — Amoxicillin + Bacitracin/Probiotic gut support',
      'Avian Encephalomyelitis — Vitamin E supplementation',
    ],
    optionsBn: [
      'সিকাল কক্সিডিওসিস (E. tenella) — টলট্রাজুরিল পালস',
      'নেক্রোটিক এন্টারাইটিস (C. perfringens) — অ্যামোক্সিসিলিন + গাট হেলথ সাপোর্ট',
      'এভিয়ান এনসেফালোমাইলাইটিস — ভিটামিন-ই সাপ্লিমেন্ট',
    ],
    correctIndex: 1,
    takeawayEn: 'Jejuno-ileal Turkish-towel diphtheritic necrosis with intact ceca is pathognomonic for Clostridium perfringens Type A/G Necrotic Enteritis.',
    takeawayBn: 'সিকাম স্বাভাবিক থেকে জেজুনামে "টার্কিশ টাওয়েল" নেক্রোসিস ক্লস্ট্রিডিয়াম পারফ্রিনজেন্স জনিত নেক্রোটিক এন্টারাইটিসের সুস্পষ্ট লক্ষণ।',
  },
  {
    id: 'challenge-who-aware-stewardship-w48',
    eligibleRoles: ['vet_student', 'intern_vet', 'reg_vet'],
    pointsReward: STANDARD_POINT_REWARD,
    titleEn: 'Antimicrobial Stewardship: WHO AWaRe & Colistin Ban',
    titleBn: 'অ্যান্টিমাইক্রোবিয়াল স্টুয়ার্ডশিপ: WHO AWaRe ও কলিস্টিন নিষেধাজ্ঞা',
    promptEn: 'Under Bangladesh DGDA/DLS antimicrobial stewardship guidelines, which agent is strictly prohibited in commercial poultry production due to Reserve-tier mcr-1 plasmid resistance risk?',
    promptBn: 'বাংলাদেশ ডিজিডিএ/ডিএলএস নীতিমালা অনুযায়ী রিজার্ভ-টিয়ার mcr-1 রেজিস্ট্যান্স ঝুঁকির কারণে পোল্ট্রিতে কোনটি সম্পূর্ণ নিষিদ্ধ?',
    optionsEn: [
      'Bromhexine HCl mucolytic',
      'Colistin Sulfate premix / oral solution',
      'Amprolium HCl anticoccidial',
    ],
    optionsBn: [
      'ব্রোমহেক্সিন মিউকোলাইটিক',
      'কলিস্টিন সালফেট প্রিমিক্স / ওরাল সলিউশন',
      'অ্যামপ্রোলিয়াম অ্যান্টিকক্সিডিয়াল',
    ],
    correctIndex: 1,
    takeawayEn: 'Colistin is banned across Bangladesh poultry feeds & water to preserve last-line human polymyxin efficacy against MDR Gram-negative infections.',
    takeawayBn: 'বহু-ওষুধ প্রতিরোধী জীবাণু রক্ষায় বাংলাদেশে পোল্ট্রিতে কলিস্টিন উৎপাদন, বিক্রি ও প্রয়োগ সম্পূর্ণ নিষিদ্ধ।',
  },
  {
    id: 'challenge-heat-alkalosis-grand-round',
    eligibleRoles: ['vet_student', 'intern_vet', 'reg_vet'],
    pointsReward: STANDARD_POINT_REWARD,
    titleEn: 'Grand Round Case: Acute Thermal Panting & Respiratory Alkalosis',
    titleBn: 'গ্র্যান্ড রাউন্ড কেস: তীব্র তাপ-পীড়ন ও রেসপিরেটরি অ্যালকালোসিস',
    promptEn: 'During 37°C afternoon peak in a layer shed, birds hyperventilate with wing-spreading and soft-shelled eggs appear. What acid-base disturbance drives shell thinning?',
    promptBn: '৩৭°সে তাপমাত্রায় লেয়ার শেডে হাঁপানো বেড়ে যায় ও নরম খোসার ডিম আসে। ডিমের খোসা পাতলা হওয়ার মূল কারণ কী?',
    optionsEn: [
      'CO2 washout -> Respiratory alkalosis lowering ionized blood Ca2+ & bicarbonate',
      'Metabolic acidosis from excess sodium chloride',
      'Hyperkalemia causing shell gland hypertrophy',
    ],
    optionsBn: [
      'CO2 বের হয়ে রেসপিরেটরি অ্যালকালোসিস -> রক্তে আয়োনাইজড ক্যালসিয়াম ও বাইকার্বনেট হ্রাস',
      'অতিরিক্ত লবণজনিত মেটাবলিক অ্যাসিডোসিস',
      'হাইপারক্যালেমিয়া',
    ],
    correctIndex: 0,
    takeawayEn: 'Hyperventilation depletes plasma CO2 and HCO3-, limiting CaCO3 shell calcification; Vitamin C, KCl, and Sodium Bicarbonate in cool water restore ionic balance.',
    takeawayBn: 'দ্রুত শ্বাসপ্রশ্বাসে CO2 ও বাইকার্বনেট কমে শেল গ্ল্যান্ডে CaCO3 জমা বাধাগ্রস্ত হয়; শীতল পানিতে ভিটামিন-সি ও সোডিয়াম বাইকার্বনেট কার্যকর।',
  },
]

export const STUDENT_INTERN_REDEEM_CATALOG = [
  {
    id: 'ws-necropsy-mastery',
    reason: 'workshop_pass',
    pointsCost: 100,
    discountBdt: 300,
    originalFeeBdt: 600,
    titleEn: 'Poultry Necropsy Mastery Workshop',
    titleBn: 'পোল্ট্রি নেক্রোপ্সি মাস্টারি ওয়ার্কশপ',
    descEn: '50% fee waiver / Workshop Pass covering organ scoring, lesion photography, and differential diagnosis.',
    descBn: 'অঙ্গ-পরীক্ষা, লিশন ফটোগ্রাফি ও ডিফারেনশিয়াল ডায়াগনোসিস কর্মশালায় ৫০% ছাড় / পাস।',
    rewardCodePrefix: 'PMX-WS-NEC',
  },
  {
    id: 'ws-antibiogram',
    reason: 'workshop_pass',
    pointsCost: 100,
    discountBdt: 250,
    originalFeeBdt: 500,
    titleEn: 'Avian Antibiogram Interpretation Bootcamp',
    titleBn: 'এভিয়ান অ্যান্টিবায়োগ্রাম ইন্টারপ্রিটেশন বুটক্যাম্প',
    descEn: 'Hands-on AST zone-of-inhibition reading & rational poultry antibiotic selection pass.',
    descBn: 'AST কালচার-সেন্সিটিভিটি রিডিং ও দায়িত্বশীল অ্যান্টিবায়োটিক নির্বাচন প্রশিক্ষণ পাস।',
    rewardCodePrefix: 'PMX-WS-AST',
  },
  {
    id: 'cert-case-quiz',
    reason: 'digital_certificate',
    requiresChallengePass: true,
    pointsCost: 50,
    titleEn: 'Official Verified Clinical Challenge Certificate',
    titleBn: 'অফিশিয়াল যাচাইকৃত ডিজিটাল ক্লিনিক্যাল সার্টিফিকেট',
    descEn: 'Unlock a downloadable verified PoultryMedix Clinical Stewardship certificate after passing an official Case Challenge.',
    descBn: 'অফিশিয়াল কেস চ্যালেঞ্জ সম্পন্নের পর ডাউনলোডযোগ্য যাচাইকৃত ডিজিটাল সার্টিফিকেট আনলক করুন।',
    rewardCodePrefix: 'PMX-CERT',
  },
]

export const REG_VET_REDEEM_CATALOG = [
  {
    id: 'sponsor-student',
    reason: 'sponsor_vet_student',
    pointsCost: 100,
    titleEn: 'Sponsor a Vet Student (Skill Workshop Pass)',
    titleBn: 'একজন ভেট শিক্ষার্থীকে স্পন্সর করুন (ওয়ার্কশপ পাস)',
    descEn: 'Dedicate 100 pts to fund a Vet Student’s workshop pass and earn the "Community Mentor • Sponsored Students" badge on your directory card.',
    descBn: '১০০ পয়েন্ট দিয়ে একজন শিক্ষার্থীর ওয়ার্কশপ পাস স্পন্সর করুন এবং ডিরেক্টরিতে "কমিউনিটি মেন্টর" ব্যাজ অর্জন করুন।',
    rewardCodePrefix: 'PMX-MENTOR',
  },
  {
    id: 'conf-avian-symposium',
    reason: 'conference_pass',
    pointsCost: 150,
    titleEn: 'Bangladesh Avian Health & AMR Symposium Pass',
    titleBn: 'বাংলাদেশ এভিয়ান হেলথ ও AMR সিম্পোজিয়াম গেস্ট পাস',
    descEn: 'Complimentary guest/partner conference pass for PoultryMedix annual clinical symposium.',
    descBn: 'পোল্ট্রিমেডিক্স বার্ষিক এভিয়ান ক্লিনিক্যাল কনফারেন্সের গেস্ট / পার্টনার পাস।',
    rewardCodePrefix: 'PMX-CONF',
  },
  {
    id: 'res-diagnostic-atlas',
    reason: 'clinical_resource',
    pointsCost: 100,
    titleEn: 'Premium Avian Histopathology & PCR Reference Atlas',
    titleBn: 'প্রিমিয়াম হিস্টোপ্যাথলজি ও PCR রেফারেন্স অ্যাটলাস',
    descEn: 'Unlock high-resolution field necropsy slides and PCR sampling SOPs for clinic practice.',
    descBn: 'উচ্চ-রেজল্যুশন নেক্রোপ্সি স্লাইড ও ল্যাব নমুনা সংগ্রহ SOP অ্যাক্সেস আনলক করুন।',
    rewardCodePrefix: 'PMX-ATLAS',
  },
]

let memoryWallets = {}
let memoryActiveWalletKey = 'wallet:farmer'
let memoryUnlockedRewards = {}

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function resolvePointsWalletKey({ userId = '', role = '' } = {}) {
  const cleanId = String(userId || '').trim()
  if (cleanId) return `user:${cleanId}`
  if (role) return `role:${toDbUserRole(role)}`
  return memoryActiveWalletKey || 'wallet:farmer'
}

function readAllWallets() {
  const storage = getStorage()
  if (!storage) return memoryWallets
  try {
    const raw = storage.getItem(POULTRYMEDIX_POINT_WALLETS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return memoryWallets
  }
}

function writeAllWallets(nextWallets) {
  memoryWallets = nextWallets
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(POULTRYMEDIX_POINT_WALLETS_KEY, JSON.stringify(nextWallets))
    } catch {
      // Keep memory mirror
    }
  }
}

function syncLegacyGlobals(wallet) {
  const total = Number(wallet?.total) || 0
  const history = Array.isArray(wallet?.transactions) ? wallet.transactions : []
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(POULTRYMEDIX_POINTS_TOTAL_KEY, String(total))
      storage.setItem(POULTRYMEDIX_POINTS_HISTORY_KEY, JSON.stringify(history.slice(0, 60)))
    } catch {
      // Ignore quota
    }
  }
}

function readWalletRecord(walletKey) {
  const wallets = readAllWallets()
  if (wallets[walletKey]) {
    const rec = wallets[walletKey]
    return {
      total: Math.max(0, Number(rec.total) || 0),
      transactions: Array.isArray(rec.transactions) ? rec.transactions : [],
      unlockedRewards: Array.isArray(rec.unlockedRewards) ? rec.unlockedRewards : [],
      completedChallenges: Array.isArray(rec.completedChallenges) ? rec.completedChallenges : [],
    }
  }
  return {
    total: 0,
    transactions: [],
    unlockedRewards: memoryUnlockedRewards[walletKey] || [],
    completedChallenges: [],
  }
}

function dispatchPointsUpdated({ wallet, entry }) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(POULTRYMEDIX_POINTS_UPDATED_EVENT, {
        detail: {
          total: wallet.total,
          history: wallet.transactions,
          transactions: wallet.transactions,
          unlockedRewards: wallet.unlockedRewards,
          completedChallenges: wallet.completedChallenges,
          entry,
        },
      })
    )
  }
}

export function formatPointsValue(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric < 0) return '0'
  return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(0)
}

/** Short balance for the header badge (1.3k, 48k), so it never clips on a narrow phone. */
export function formatPointsCompact(value) {
  const numeric = Math.max(0, Math.round(Number(value) || 0))
  if (numeric < 1000) return String(numeric)
  if (numeric < 10000) return `${(numeric / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${Math.floor(numeric / 1000)}k`
}

export function getPointsWalletState({ userId = '', role = '' } = {}) {
  const key = resolvePointsWalletKey({ userId, role })
  memoryActiveWalletKey = key
  const wallet = readWalletRecord(key)
  syncLegacyGlobals(wallet)
  return wallet
}

export function getPointsTotal(opts = undefined) {
  if (opts && (opts.userId || opts.role)) {
    return getPointsWalletState(opts).total
  }
  const storage = getStorage()
  if (!storage) {
    return readWalletRecord(memoryActiveWalletKey).total
  }
  try {
    const raw = storage.getItem(POULTRYMEDIX_POINTS_TOTAL_KEY)
    if (raw !== null && raw !== '') {
      const parsed = Number(raw)
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
    }
    return readWalletRecord(memoryActiveWalletKey).total
  } catch {
    return 0
  }
}

export function getPointsHistory(opts = undefined) {
  if (opts && (opts.userId || opts.role)) {
    return getPointsWalletState(opts).transactions
  }
  const storage = getStorage()
  if (!storage) {
    return readWalletRecord(memoryActiveWalletKey).transactions
  }
  try {
    const raw = storage.getItem(POULTRYMEDIX_POINTS_HISTORY_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    }
    return readWalletRecord(memoryActiveWalletKey).transactions
  } catch {
    return []
  }
}

export function getIsoWeekKey(date = new Date()) {
  const dt = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7)
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

function getReasonDisplayLabel(reason, language = 'en') {
  const isBn = language === 'bn'
  const labels = {
    verified_outbreak_report: isBn ? 'যাচাইকৃত প্রাদুর্ভাব রিপোর্ট (+৫)' : 'Verified Outbreak Report (+5)',
    weekly_clinical_log: isBn ? 'সাপ্তাহিক ক্লিনিক্যাল লগ (+৫)' : 'Weekly Clinical Log Entry (+5)',
    handbook_contribution_approved: isBn ? 'হ্যান্ডবুক অবদান অনুমোদিত (+৫)' : 'Handbook Contribution Approved (+5)',
    case_challenge_completed: isBn ? 'অফিশিয়াল কেস চ্যালেঞ্জ সম্পন্ন (+৫)' : 'Official Case Challenge Completed (+5)',
    intern_rx_cosigned: isBn ? 'ইন্টার্ন প্রেসক্রিপশন কো-সাইন (+৫)' : 'Intern Rx Co-Signed by Vet (+5)',
    telemedicine_consultation_completed: isBn ? 'টেলিমেডিসিন পরামর্শ সম্পন্ন (+৫)' : 'Telemedicine Consultation Completed (+5)',
    reg_vet_rx_cosign: isBn ? 'ইন্টার্ন Rx যাচাই ও অনুমোদন (+৫)' : 'Co-Signed Intern Prescription (+5)',
    handbook_review_approved: isBn ? 'হ্যান্ডবুক সংশোধনী পর্যালোচনা (+৫)' : 'Approved Handbook Review (+5)',
    grand_round_session: isBn ? 'গ্র্যান্ড রাউন্ড / কেস চ্যালেঞ্জ (+৫)' : 'Grand Round Case Session (+5)',
    telemedicine_fee_discount: isBn ? 'টেলিমেডিসিন ফি ডিসকাউন্ট রিডিম' : 'Telemedicine Consultation Discount',
    workshop_pass: isBn ? 'দক্ষতা কর্মশালা পাস রিডিম' : 'Paid Skill Workshop Pass',
    digital_certificate: isBn ? 'যাচাইকৃত ডিজিটাল সার্টিফিকেট' : 'Verified Digital Certificate',
    conference_pass: isBn ? 'কনফারেন্স / সিম্পোজিয়াম পাস' : 'Conference & Seminar Pass',
    clinical_resource: isBn ? 'প্রিমিয়াম ক্লিনিক্যাল রিসোর্স' : 'Premium Clinical Resource Unlock',
    sponsor_vet_student: isBn ? 'ভেট শিক্ষার্থী ওয়ার্কশপ স্পন্সরশিপ' : 'Sponsored a Vet Student Workshop',
    sponsor_vet_student_escrow: isBn ? 'শিক্ষার্থী স্পন্সরশিপ স্লট বরাদ্দ' : 'Allocated Student Sponsorship Slots',
  }
  return labels[reason] || reason
}

/**
 * Core +5 Point awarding engine (`point_transactions` ledger) with role checks,
 * zero-point Vet Circle enforcement, and reference-based deduplication.
 */
export async function awardVerifiedRolePoints({
  supabaseClient = null,
  userId = '',
  role = 'FARMER',
  reason = '',
  referenceId = '',
  title = '',
  detail = '',
  language = 'en',
} = {}) {
  const cleanReason = String(reason || '').trim().toLowerCase()
  if (!cleanReason || FORBIDDEN_FORUM_REASONS.has(cleanReason) || cleanReason.startsWith('vet_circle')) {
    throw new Error('Zero-point rule: Vet Circle posts, comments, and pins never award points.')
  }

  const dbRole = toDbUserRole(role)
  const allowedReasons = VALID_POINT_REASONS_BY_ROLE[dbRole] || []
  if (!allowedReasons.includes(cleanReason)) {
    throw new Error(`Reward reason "${cleanReason}" is not permitted for role "${dbRole}".`)
  }

  const cleanRef = String(referenceId || '').trim()
  const walletKey = resolvePointsWalletKey({ userId, role: dbRole })
  memoryActiveWalletKey = walletKey
  const wallet = readWalletRecord(walletKey)

  if (cleanRef && wallet.transactions.some((tx) => tx.reason === cleanReason && tx.reference_id === cleanRef && tx.amount > 0)) {
    return { ok: true, deduplicated: true, total: wallet.total, entry: null, wallet }
  }

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(userId || ''))) {
    try {
      await supabaseClient.rpc('record_clinical_point_reward', {
        p_reason: cleanReason,
        p_reference_id: cleanRef,
      })
    } catch {
      // Fallback cleanly to local ledger cache
    }
  }

  const nowIso = new Date().toISOString()
  const entry = {
    id: `pmx-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: userId || walletKey,
    role: dbRole,
    amount: STANDARD_POINT_REWARD,
    points: STANDARD_POINT_REWARD,
    reason: cleanReason,
    reference_id: cleanRef,
    title: String(title || '').trim() || getReasonDisplayLabel(cleanReason, language),
    detail: String(detail || '').trim(),
    created_at: nowIso,
    createdAt: nowIso,
  }

  const nextWallet = {
    ...wallet,
    total: wallet.total + STANDARD_POINT_REWARD,
    transactions: [entry, ...wallet.transactions].slice(0, 80),
  }

  const wallets = readAllWallets()
  writeAllWallets({ ...wallets, [walletKey]: nextWallet })
  syncLegacyGlobals(nextWallet)
  dispatchPointsUpdated({ wallet: nextWallet, entry })

  return { ok: true, deduplicated: false, total: nextWallet.total, entry, wallet: nextWallet }
}

/**
 * Backward-compatible synchronous +5 Points reward helper used by DataHub / Surveillance modal.
 */
export function awardContributionPoints({
  userId = '',
  role = 'FARMER',
  reason = 'verified_outbreak_report',
  referenceId = '',
  source = 'research-hub',
  title = '',
  detail = '',
} = {}) {
  const cleanSource = String(source || '').toLowerCase()
  if (cleanSource.includes('vet_circle') || cleanSource.includes('vet-circle')) {
    throw new Error('Zero-point rule: Vet Circle interactions never award points.')
  }

  const dbRole = toDbUserRole(role)
  const mappedReason = VALID_POINT_REASONS_BY_ROLE[dbRole]?.includes(reason)
    ? reason
    : (VALID_POINT_REASONS_BY_ROLE[dbRole]?.[0] || 'verified_outbreak_report')

  const cleanRef = String(referenceId || '').trim()
  const walletKey = resolvePointsWalletKey({ userId, role: dbRole })
  memoryActiveWalletKey = walletKey
  const wallet = readWalletRecord(walletKey)

  if (cleanRef && wallet.transactions.some((tx) => tx.reason === mappedReason && tx.reference_id === cleanRef && tx.amount > 0)) {
    return { total: wallet.total, history: wallet.transactions, entry: null, deduplicated: true }
  }

  const nowIso = new Date().toISOString()
  const entry = {
    id: `pmx-pts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    user_id: userId || walletKey,
    role: dbRole,
    source,
    reason: mappedReason,
    reference_id: cleanRef,
    amount: STANDARD_POINT_REWARD,
    points: STANDARD_POINT_REWARD,
    title: String(title || '').trim() || getReasonDisplayLabel(mappedReason, 'en'),
    detail: String(detail || '').trim(),
    created_at: nowIso,
    createdAt: nowIso,
  }

  const nextWallet = {
    ...wallet,
    total: wallet.total + STANDARD_POINT_REWARD,
    transactions: [entry, ...wallet.transactions].slice(0, 80),
  }

  const wallets = readAllWallets()
  writeAllWallets({ ...wallets, [walletKey]: nextWallet })
  syncLegacyGlobals(nextWallet)
  dispatchPointsUpdated({ wallet: nextWallet, entry })

  return { total: nextWallet.total, history: nextWallet.transactions, entry }
}

export async function awardWeeklyClinicalLogPoints({
  supabaseClient = null,
  userId = '',
  role = 'FARMER',
  shedName = '',
  language = 'en',
  referenceDate = new Date(),
} = {}) {
  if (toDbUserRole(role) !== 'farmer') return { ok: false, skipped: true }
  const weekKey = getIsoWeekKey(referenceDate)
  return awardVerifiedRolePoints({
    supabaseClient,
    userId,
    role: 'FARMER',
    reason: 'weekly_clinical_log',
    referenceId: `weekly-log-${weekKey}`,
    title: language === 'bn' ? `সাপ্তাহিক ক্লিনিক্যাল লগ (${weekKey})` : `Weekly Clinical Log (${weekKey})`,
    detail: shedName || (language === 'bn' ? 'নিয়মিত ফ্লক স্বাস্থ্য পর্যবেক্ষণ' : 'Consistent weekly flock log check-in'),
    language,
  })
}

export function calculatePointDiscountForConsultation({
  pointsBalance = 0,
  feeBdt = DEFAULT_CONSULTATION_FEE_BDT,
  enabled = false,
} = {}) {
  const baseFee = Math.max(50, Math.round(Number(feeBdt) || DEFAULT_CONSULTATION_FEE_BDT))
  const available = Math.max(0, Math.floor(Number(pointsBalance) || 0))
  const maxRedeemableBlocks = Math.max(0, Math.floor((baseFee - 50) / FARMER_DISCOUNT_BDT_BLOCK))
  const userBlocks = Math.floor(available / FARMER_DISCOUNT_POINTS_BLOCK)
  const eligibleBlocks = Math.min(userBlocks, maxRedeemableBlocks)

  if (!enabled || eligibleBlocks <= 0) {
    return {
      canApply: eligibleBlocks > 0,
      applied: false,
      pointsToRedeem: 0,
      discountBdt: 0,
      originalFeeBdt: baseFee,
      finalFeeBdt: baseFee,
    }
  }

  const pointsToRedeem = eligibleBlocks * FARMER_DISCOUNT_POINTS_BLOCK
  const discountBdt = eligibleBlocks * FARMER_DISCOUNT_BDT_BLOCK
  return {
    canApply: true,
    applied: true,
    pointsToRedeem,
    discountBdt,
    originalFeeBdt: baseFee,
    finalFeeBdt: Math.max(50, baseFee - discountBdt),
  }
}

export async function submitOfficialCaseChallengeAnswer({
  supabaseClient = null,
  userId = '',
  role = 'VET_STUDENT',
  challengeId = '',
  selectedIndex = -1,
  language = 'en',
} = {}) {
  const dbRole = toDbUserRole(role)
  if (!['vet_student', 'intern_vet', 'reg_vet'].includes(dbRole)) {
    throw new Error('Official clinical case challenges are open to Vet Students, Interns, and Registered Veterinarians.')
  }
  const challenge = OFFICIAL_CASE_CHALLENGES.find((c) => c.id === challengeId)
  if (!challenge) throw new Error('Case challenge not found.')

  const isCorrect = Number(selectedIndex) === challenge.correctIndex
  if (!isCorrect) {
    return {
      ok: false,
      passed: false,
      pointsAwarded: 0,
      takeaway: language === 'bn' ? challenge.takeawayBn : challenge.takeawayEn,
    }
  }

  const walletKey = resolvePointsWalletKey({ userId, role: dbRole })
  memoryActiveWalletKey = walletKey
  const reason = dbRole === 'reg_vet' ? 'grand_round_session' : 'case_challenge_completed'

  const reward = await awardVerifiedRolePoints({
    supabaseClient,
    userId,
    role: dbRole,
    reason,
    referenceId: challenge.id,
    title: language === 'bn' ? challenge.titleBn : challenge.titleEn,
    detail: 'Official Case Challenge · Verified Pass',
    language,
  })

  const latestWallet = readWalletRecord(walletKey)
  const completedList = latestWallet.completedChallenges.includes(challenge.id)
    ? latestWallet.completedChallenges
    : [...latestWallet.completedChallenges, challenge.id]

  const updatedWallet = { ...latestWallet, completedChallenges: completedList }
  const wallets = readAllWallets()
  writeAllWallets({ ...wallets, [walletKey]: updatedWallet })
  syncLegacyGlobals(updatedWallet)
  dispatchPointsUpdated({ wallet: updatedWallet, entry: reward.entry })

  return {
    ok: true,
    passed: true,
    deduplicated: reward.deduplicated,
    pointsAwarded: reward.deduplicated ? 0 : STANDARD_POINT_REWARD,
    total: updatedWallet.total,
    completedChallenges: completedList,
    takeaway: language === 'bn' ? challenge.takeawayBn : challenge.takeawayEn,
  }
}

export async function redeemRoleSyncedPoints({
  supabaseClient = null,
  userId = '',
  role = 'FARMER',
  amount = 100,
  reason = 'telemedicine_fee_discount',
  referenceId = '',
  title = '',
  detail = '',
  targetDoctor = null,
  requiresChallengePass = false,
  language = 'en',
} = {}) {
  const dbRole = toDbUserRole(role)
  const cleanReason = String(reason || '').trim().toLowerCase()
  const ptsCost = Math.floor(Number(amount) || 0)
  if (ptsCost <= 0) throw new Error('Redemption point cost must be greater than zero.')

  const allowedRedemptions = {
    farmer: ['telemedicine_fee_discount'],
    vet_student: ['workshop_pass', 'digital_certificate'],
    intern_vet: ['workshop_pass', 'digital_certificate'],
    reg_vet: ['conference_pass', 'clinical_resource', 'sponsor_vet_student', 'sponsor_vet_student_escrow'],
  }

  if (!(allowedRedemptions[dbRole] || []).includes(cleanReason)) {
    throw new Error(`Redemption "${cleanReason}" is not permitted for role "${dbRole}".`)
  }

  const walletKey = resolvePointsWalletKey({ userId, role: dbRole })
  memoryActiveWalletKey = walletKey
  const wallet = readWalletRecord(walletKey)

  if (requiresChallengePass && wallet.completedChallenges.length === 0) {
    throw new Error(
      language === 'bn'
        ? 'সার্টিফিকেট আনলক করতে আগে অন্তত ১টি কেস চ্যালেঞ্জ / কুইজ সম্পন্ন করুন।'
        : 'Pass at least 1 Official Case Challenge / Clinical Quiz before claiming a verified digital certificate.'
    )
  }

  if (wallet.total < ptsCost) {
    throw new Error(
      language === 'bn'
        ? `অপর্যাপ্ত পয়েন্ট ব্যালেন্স (বর্তমান: ${wallet.total}, প্রয়োজন: ${ptsCost})।`
        : `Insufficient points balance (available: ${wallet.total}, required: ${ptsCost}).`
    )
  }

  const cleanRef = String(referenceId || `RED-${Date.now().toString(36).toUpperCase()}`).trim()

  if (supabaseClient && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(userId || ''))) {
    try {
      await supabaseClient.rpc('redeem_user_points', {
        p_amount: ptsCost,
        p_reason: cleanReason,
        p_reference_id: cleanRef,
        p_target_profile_id: null,
        p_note: title || '',
      })
    } catch {
      // Fallback cleanly to local ledger
    }
  }

  const nowIso = new Date().toISOString()
  const voucherCode = `PMX-RWD-${Date.now().toString(36).slice(-5).toUpperCase()}`
  const txEntry = {
    id: `pmx-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: userId || walletKey,
    role: dbRole,
    amount: -ptsCost,
    points: -ptsCost,
    reason: cleanReason,
    reference_id: cleanRef,
    title: title || getReasonDisplayLabel(cleanReason, language),
    detail: detail || voucherCode,
    voucherCode,
    created_at: nowIso,
    createdAt: nowIso,
  }

  const rewardUnlock = {
    id: cleanRef,
    reason: cleanReason,
    title: title || getReasonDisplayLabel(cleanReason, language),
    voucherCode,
    pointsSpent: ptsCost,
    unlockedAt: nowIso,
  }

  const nextWallet = {
    ...wallet,
    total: wallet.total - ptsCost,
    transactions: [txEntry, ...wallet.transactions].slice(0, 80),
    unlockedRewards: [rewardUnlock, ...wallet.unlockedRewards].slice(0, 40),
  }

  if (cleanReason === 'sponsor_vet_student') {
    incrementDoctorMentorshipCount({
      doctorId: targetDoctor?.id || '',
      doctorName: targetDoctor?.name || '',
      bvcRegNo: targetDoctor?.regNo || '',
      delta: 1,
    })
  }

  const wallets = readAllWallets()
  writeAllWallets({ ...wallets, [walletKey]: nextWallet })
  syncLegacyGlobals(nextWallet)
  dispatchPointsUpdated({ wallet: nextWallet, entry: txEntry })

  return {
    ok: true,
    total: nextWallet.total,
    entry: txEntry,
    rewardUnlock,
    wallet: nextWallet,
  }
}

export async function fetchPointTransactionsWithFallback({ supabaseClient = null, userId = '', role = 'FARMER' } = {}) {
  const wallet = getPointsWalletState({ userId, role })
  if (!supabaseClient || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(userId || ''))) {
    return wallet.transactions
  }
  try {
    const { data, error } = await supabaseClient
      .from('point_transactions')
      .select('id, user_id, amount, reason, reference_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error || !Array.isArray(data) || data.length === 0) return wallet.transactions
    const normalized = data.map((row) => ({
      ...row,
      points: Number(row.amount) || 0,
      title: getReasonDisplayLabel(row.reason, 'en'),
      createdAt: row.created_at,
    }))
    return normalized
  } catch {
    return wallet.transactions
  }
}

export function clearMemoryPointsForTests() {
  memoryWallets = {}
  memoryUnlockedRewards = {}
  memoryActiveWalletKey = 'wallet:farmer'
}
