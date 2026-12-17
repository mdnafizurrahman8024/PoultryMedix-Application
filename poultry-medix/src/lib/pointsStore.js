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
  vet_student: ['handbook_contribution_approved', 'case_challenge_completed', 'clinical_submission_verified'],
  intern_vet: ['intern_rx_cosigned', 'case_challenge_completed', 'handbook_contribution_approved', 'clinical_submission_verified'],
  reg_vet: [
    'telemedicine_consultation_completed',
    'reg_vet_rx_cosign',
    'handbook_review_approved',
    'grand_round_session',
    'clinical_submission_verified',
  ],
})

/**
 * "Ways to earn" rows of the Points Wallet: where each earning reason happens, so a tap on the row
 * opens that screen. view = Dashboard view id (vetCircleTab picks the Vet Circle tab); walletTab =
 * a tab of the wallet itself. Same ids and targets in the Android wallet.
 */
export const POINT_EARN_TARGETS = Object.freeze({
  // Awarded by the database when a DLS / veterinary officer verifies the Contribute submission
  // (supabase/migrations/202612210001_points_awarded_on_verification.sql).
  verified_outbreak_report: { view: 'data', labelKey: 'earnRowOutbreakReport' },
  clinical_submission_verified: { view: 'data', labelKey: 'earnRowClinicalSubmission' },
  weekly_clinical_log: { view: 'history', labelKey: 'earnRowWeeklyLog' },
  handbook_contribution_approved: { view: 'handbook', labelKey: 'earnRowBookReferenceFix' },
  // Answering a registered vet's weekly case challenge (Vet Circle → Grand Rounds).
  case_challenge_completed: { view: 'vet-circle', vetCircleTab: 'rounds', labelKey: 'earnRowCaseChallenge' },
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

/*
 * One source of truth for every place that shows points (header pill, wallet, Telemedicine discount,
 * Vet Circle workshops, facility finder). Three modes:
 *  - 'remote'  signed-in user: balance = profiles.total_points, ledger = own point_transactions rows,
 *              redeem = redeem_user_points RPC. Points are only ever added by database triggers /
 *              server functions after verification: the client never awards itself points.
 *  - 'sandbox' Dev Guest on the local dev server: a local test wallet that starts at 0.
 *  - 'none'    Guest Preview (not signed in): 0 points, nothing to earn or redeem.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const DEV_GUEST_SANDBOX_KEY = 'sandbox:dev-guest-v3'

let memoryWallets = {}
let pointsSession = { userId: '', isDevGuest: false }
let remoteCache = { userId: '', total: 0, transactions: [], loaded: false, error: '' }
let refreshPromise = null

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Called by the user context whenever the signed-in user / guest mode changes. */
export function setPointsSession({ userId = '', isDevGuest = false, initialTotal = null } = {}) {
  const cleanId = String(userId || '').trim()
  pointsSession = { userId: cleanId, isDevGuest: Boolean(isDevGuest) }
  if (remoteCache.userId !== cleanId) {
    remoteCache = { userId: cleanId, total: 0, transactions: [], loaded: false, error: '' }
  }
  const seed = Number(initialTotal)
  if (!remoteCache.loaded && Number.isFinite(seed) && seed >= 0 && UUID_RE.test(cleanId)) {
    remoteCache = { ...remoteCache, total: seed }
  }
}

export function getPointsSession() {
  return { ...pointsSession }
}

/** 'remote' | 'sandbox' | 'none' for a user id (defaults to the current session). */
export function resolvePointsMode({ userId, isDevGuest } = {}) {
  const id = String(userId ?? pointsSession.userId ?? '').trim()
  const devGuest = isDevGuest ?? pointsSession.isDevGuest
  if (devGuest && !UUID_RE.test(id)) return 'sandbox'
  if (UUID_RE.test(id)) return 'remote'
  return 'none'
}

/** Local storage key of a wallet record (sandbox wallet, or a signed-in user's local extras). */
export function resolvePointsWalletKey({ userId = '' } = {}) {
  const mode = resolvePointsMode({ userId })
  if (mode === 'sandbox') return DEV_GUEST_SANDBOX_KEY
  if (mode === 'remote') return `user:${String(userId || pointsSession.userId).trim()}`
  return ''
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

function readWalletRecord(walletKey) {
  const rec = walletKey ? readAllWallets()[walletKey] : null
  return {
    total: Math.max(0, Number(rec?.total) || 0),
    transactions: Array.isArray(rec?.transactions) ? rec.transactions : [],
    unlockedRewards: Array.isArray(rec?.unlockedRewards) ? rec.unlockedRewards : [],
    completedChallenges: Array.isArray(rec?.completedChallenges) ? rec.completedChallenges : [],
  }
}

function writeWalletRecord(walletKey, wallet) {
  if (!walletKey) return
  writeAllWallets({ ...readAllWallets(), [walletKey]: wallet })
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

/**
 * The wallet everyone reads: { mode, total, transactions, unlockedRewards, completedChallenges, loaded }.
 * Signed-in: the last server snapshot (call refreshPointsFromServer to update it).
 */
export function getPointsWalletState({ userId } = {}) {
  const mode = resolvePointsMode({ userId })
  if (mode === 'remote') {
    const id = String(userId || pointsSession.userId).trim()
    const extras = readWalletRecord(`user:${id}`)
    const cache = remoteCache.userId === id ? remoteCache : { total: 0, transactions: [], loaded: false, error: '' }
    return {
      mode,
      total: Math.max(0, Number(cache.total) || 0),
      transactions: cache.transactions,
      unlockedRewards: extras.unlockedRewards,
      completedChallenges: extras.completedChallenges,
      loaded: cache.loaded,
      error: cache.error,
    }
  }
  if (mode === 'sandbox') return { mode, ...readWalletRecord(DEV_GUEST_SANDBOX_KEY), loaded: true, error: '' }
  return { mode, total: 0, transactions: [], unlockedRewards: [], completedChallenges: [], loaded: true, error: '' }
}

export function getPointsTotal(opts = {}) {
  return getPointsWalletState(opts).total
}

export function getPointsHistory(opts = {}) {
  return getPointsWalletState(opts).transactions
}

/** Ledger row from point_transactions → wallet entry. */
export function normalizePointTransaction(row, language = 'en') {
  const amount = Number(row?.amount) || 0
  return {
    id: row?.id || `${row?.reason}-${row?.reference_id}-${row?.created_at}`,
    user_id: row?.user_id || '',
    amount,
    points: amount,
    reason: row?.reason || '',
    reference_id: row?.reference_id || '',
    title: getReasonDisplayLabel(row?.reason, language),
    detail: row?.reference_id || '',
    created_at: row?.created_at || '',
    createdAt: row?.created_at || '',
  }
}

/**
 * Signed-in only: reads profiles.total_points and the user's own point_transactions rows, updates the
 * shared snapshot and tells every screen. Concurrent calls share one request.
 */
export function refreshPointsFromServer(supabaseClient, { userId, language = 'en' } = {}) {
  const id = String(userId || pointsSession.userId || '').trim()
  if (!supabaseClient || resolvePointsMode({ userId: id }) !== 'remote') {
    return Promise.resolve(getPointsWalletState({ userId: id }))
  }
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    try {
      const [profileRes, ledgerRes] = await Promise.all([
        supabaseClient.from('profiles').select('total_points').eq('id', id).maybeSingle(),
        supabaseClient
          .from('point_transactions')
          .select('id, user_id, amount, reason, reference_id, created_at')
          .eq('user_id', id)
          .order('created_at', { ascending: false })
          .limit(60),
      ])
      if (profileRes?.error) throw profileRes.error
      const previous = remoteCache.userId === id ? remoteCache : null
      const total = Math.max(0, Number(profileRes?.data?.total_points) || 0)
      const transactions = !ledgerRes?.error && Array.isArray(ledgerRes?.data)
        ? ledgerRes.data.map((row) => normalizePointTransaction(row, language))
        : (previous?.transactions || [])
      if (pointsSession.userId && pointsSession.userId !== id) return getPointsWalletState({ userId: id })
      remoteCache = { userId: id, total, transactions, loaded: true, error: '' }
      const wallet = getPointsWalletState({ userId: id })
      const delta = previous?.loaded ? total - previous.total : 0
      dispatchPointsUpdated({ wallet, entry: delta > 0 ? { amount: delta, points: delta } : null })
      return wallet
    } catch (error) {
      if (remoteCache.userId === id) remoteCache = { ...remoteCache, error: String(error?.message || 'points_unavailable') }
      return getPointsWalletState({ userId: id })
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

export function getIsoWeekKey(date = new Date()) {
  const dt = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7)
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

export function getReasonDisplayLabel(reason, language = 'en') {
  const isBn = language === 'bn'
  const labels = {
    verified_outbreak_report: isBn ? 'যাচাইকৃত প্রাদুর্ভাব রিপোর্ট (+৫)' : 'Verified Outbreak Report (+5)',
    weekly_clinical_log: isBn ? 'সাপ্তাহিক ক্লিনিক্যাল লগ (+৫)' : 'Weekly Clinical Log Entry (+5)',
    clinical_submission_verified: isBn ? 'যাচাইকৃত ক্লিনিক্যাল তথ্য (+৫)' : 'Verified Clinical Submission (+5)',
    handbook_contribution_approved: isBn ? 'হ্যান্ডবুক অবদান অনুমোদিত (+৫)' : 'Handbook Contribution Approved (+5)',
    case_challenge_completed: isBn ? 'অফিশিয়াল কেস চ্যালেঞ্জ সম্পন্ন (+৫)' : 'Official Case Challenge Completed (+5)',
    intern_rx_cosigned: isBn ? 'ইন্টার্ন প্রেসক্রিপশন কো-সাইন (+৫)' : 'Intern Rx Co-Signed by Vet (+5)',
    telemedicine_consultation_completed: isBn ? 'টেলিমেডিসিন পরামর্শ সম্পন্ন (+৫)' : 'Telemedicine Consultation Completed (+5)',
    reg_vet_rx_cosign: isBn ? 'ইন্টার্ন Rx যাচাই ও অনুমোদন (+৫)' : 'Co-Signed Intern Prescription (+5)',
    handbook_review_approved: isBn ? 'হ্যান্ডবুক সংশোধনী পর্যালোচনা (+৫)' : 'Approved Handbook Review (+5)',
    grand_round_session: isBn ? 'গ্র্যান্ড রাউন্ড / কেস চ্যালেঞ্জ (+৫)' : 'Grand Round Case Session (+5)',
    telemedicine_fee_discount: isBn ? 'টেলিমেডিসিন ফি ডিসকাউন্ট রিডিম' : 'Telemedicine Consultation Discount',
    workshop_pass: isBn ? 'দক্ষতা কর্মশালা পাস রিডিম' : 'Paid Skill Workshop Pass',
    digital_certificate: isBn ? 'যাচাইকৃত ডিজিটাল সার্টিফিকেট' : 'Verified Digital Certificate',
    conference_pass: isBn ? 'কনফারেন্স / সিম্পোজিয়াম পাস' : 'Conference & Seminar Pass',
    clinical_resource: isBn ? 'প্রিমিয়াম ক্লিনিক্যাল রিসোর্স' : 'Premium Clinical Resource Unlock',
    sponsor_vet_student: isBn ? 'ভেট শিক্ষার্থী ওয়ার্কশপ স্পন্সরশিপ' : 'Sponsored a Vet Student Workshop',
    sponsor_vet_student_escrow: isBn ? 'শিক্ষার্থী স্পন্সরশিপ স্লট বরাদ্দ' : 'Allocated Student Sponsorship Slots',
    facility_submission_approved: isBn ? 'ভেট সুবিধা যাচাই অনুমোদিত (+৫)' : 'Vet Facility Verified (+5)',
  }
  return labels[reason] || humanizePointReason(reason)
}

/** +5 into the Dev Guest sandbox wallet (deduplicated by reason + reference). */
function awardSandboxPoints({ role, reason, referenceId, title, detail, source = '', language = 'en' }) {
  const wallet = readWalletRecord(DEV_GUEST_SANDBOX_KEY)
  const cleanRef = String(referenceId || '').trim()
  if (cleanRef && wallet.transactions.some((tx) => tx.reason === reason && tx.reference_id === cleanRef && tx.amount > 0)) {
    return { ok: true, deduplicated: true, total: wallet.total, entry: null, wallet }
  }
  const nowIso = new Date().toISOString()
  const entry = {
    id: `pmx-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: DEV_GUEST_SANDBOX_KEY,
    role,
    source,
    amount: STANDARD_POINT_REWARD,
    points: STANDARD_POINT_REWARD,
    reason,
    reference_id: cleanRef,
    title: String(title || '').trim() || getReasonDisplayLabel(reason, language),
    detail: String(detail || '').trim(),
    created_at: nowIso,
    createdAt: nowIso,
  }
  const nextWallet = {
    ...wallet,
    total: wallet.total + STANDARD_POINT_REWARD,
    transactions: [entry, ...wallet.transactions].slice(0, 80),
  }
  writeWalletRecord(DEV_GUEST_SANDBOX_KEY, nextWallet)
  dispatchPointsUpdated({ wallet: nextWallet, entry })
  return { ok: true, deduplicated: false, total: nextWallet.total, entry, wallet: nextWallet }
}

/**
 * Dev Guest test only (Handbook → My Contributions → "Mark accepted (Dev test)"): +5 into the
 * sandbox wallet for an accepted local item, at most once per referenceId. Does nothing for a
 * signed-in user or a guest (real points come only from the database).
 */
export function awardDevTestAcceptancePoints({ referenceId = '', role = 'farmer', title = '', language = 'en' } = {}) {
  const cleanRef = String(referenceId || '').trim()
  if (!cleanRef || resolvePointsMode() !== 'sandbox') return { ok: false, skipped: true, total: getPointsTotal() }
  return awardSandboxPoints({
    role: toDbUserRole(role),
    reason: 'handbook_contribution_approved',
    referenceId: cleanRef,
    title,
    source: 'dev-test-accept',
    language,
  })
}

/** What an award request returns for a signed-in user or a guest: nothing is credited by the client. */
function noClientAward(userId) {
  const wallet = getPointsWalletState({ userId })
  return { ok: true, skipped: true, awardedByServer: wallet.mode === 'remote', deduplicated: false, total: wallet.total, entry: null, wallet }
}

/**
 * +5 Point request for a verified action. Role rules and the zero-point Vet Circle rule are checked
 * for everyone, but only the Dev Guest sandbox is credited here: signed-in users get their points from
 * the database triggers / server functions that verify the action.
 */
export async function awardVerifiedRolePoints({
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

  if (resolvePointsMode({ userId }) !== 'sandbox') return noClientAward(userId)
  return awardSandboxPoints({ role: dbRole, reason: cleanReason, referenceId, title, detail, language })
}

/** Synchronous +5 request used by DataHub / the surveillance report (Dev Guest sandbox only). */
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

  if (resolvePointsMode({ userId }) !== 'sandbox') {
    const res = noClientAward(userId)
    return { ...res, history: res.wallet.transactions }
  }
  const res = awardSandboxPoints({ role: dbRole, reason: mappedReason, referenceId, title, detail, source })
  return { ...res, history: res.wallet.transactions }
}

export async function awardWeeklyClinicalLogPoints({
  userId = '',
  role = 'FARMER',
  shedName = '',
  language = 'en',
  referenceDate = new Date(),
} = {}) {
  if (toDbUserRole(role) !== 'farmer') return { ok: false, skipped: true }
  const weekKey = getIsoWeekKey(referenceDate)
  return awardVerifiedRolePoints({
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

/**
 * Official case challenge answer. A pass is remembered on this device (it unlocks the certificate);
 * the +5 is credited only in the Dev Guest sandbox — signed-in points come from the server.
 */
export async function submitOfficialCaseChallengeAnswer({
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

  const mode = resolvePointsMode({ userId })
  const walletKey = resolvePointsWalletKey({ userId })
  const reason = dbRole === 'reg_vet' ? 'grand_round_session' : 'case_challenge_completed'

  const reward = await awardVerifiedRolePoints({
    userId,
    role: dbRole,
    reason,
    referenceId: challenge.id,
    title: language === 'bn' ? challenge.titleBn : challenge.titleEn,
    detail: 'Official Case Challenge · Verified Pass',
    language,
  })

  const latest = readWalletRecord(walletKey)
  const completedList = latest.completedChallenges.includes(challenge.id)
    ? latest.completedChallenges
    : [...latest.completedChallenges, challenge.id]
  if (walletKey) writeWalletRecord(walletKey, { ...latest, completedChallenges: completedList })
  const wallet = getPointsWalletState({ userId })
  dispatchPointsUpdated({ wallet, entry: reward.entry })

  const credited = mode === 'sandbox' && !reward.deduplicated
  return {
    ok: true,
    passed: true,
    deduplicated: Boolean(reward.deduplicated),
    pointsAwarded: credited ? STANDARD_POINT_REWARD : 0,
    awaitingServer: mode === 'remote',
    total: wallet.total,
    completedChallenges: completedList,
    takeaway: language === 'bn' ? challenge.takeawayBn : challenge.takeawayEn,
  }
}

/**
 * Spend points. Signed-in: the redeem_user_points RPC (server checks the balance and writes the
 * ledger), then a fresh balance from the server. Dev Guest: the sandbox wallet. Guests: not allowed.
 */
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

  const mode = resolvePointsMode({ userId })
  if (mode === 'none') {
    throw new Error(language === 'bn' ? 'পয়েন্ট রিডিম করতে সাইন ইন করুন।' : 'Sign in to redeem points.')
  }
  const walletKey = resolvePointsWalletKey({ userId })
  const wallet = getPointsWalletState({ userId })

  if (requiresChallengePass && wallet.completedChallenges.length === 0) {
    throw new Error(
      language === 'bn'
        ? 'সার্টিফিকেট আনলক করতে আগে অন্তত ১টি কেস চ্যালেঞ্জ / কুইজ সম্পন্ন করুন।'
        : 'Pass at least 1 Official Case Challenge / Clinical Quiz before claiming a verified digital certificate.'
    )
  }

  if (wallet.loaded && wallet.total < ptsCost) {
    throw new Error(
      language === 'bn'
        ? `অপর্যাপ্ত পয়েন্ট ব্যালেন্স (বর্তমান: ${wallet.total}, প্রয়োজন: ${ptsCost})।`
        : `Insufficient points balance (available: ${wallet.total}, required: ${ptsCost}).`
    )
  }

  const cleanRef = String(referenceId || `RED-${Date.now().toString(36).toUpperCase()}`).trim()
  const rewardTitle = title || getReasonDisplayLabel(cleanReason, language)

  if (mode === 'remote') {
    if (!supabaseClient) throw new Error(language === 'bn' ? 'সার্ভারে যুক্ত হওয়া যায়নি।' : 'Cannot reach the server to redeem points.')
    const { error } = await supabaseClient.rpc('redeem_user_points', {
      p_amount: ptsCost,
      p_reason: cleanReason,
      p_reference_id: cleanRef,
      p_target_profile_id: null,
      p_note: rewardTitle,
    })
    if (error) throw new Error(error.message || 'Redemption failed.')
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
    title: rewardTitle,
    detail: detail || voucherCode,
    voucherCode,
    created_at: nowIso,
    createdAt: nowIso,
  }
  const rewardUnlock = {
    id: cleanRef,
    reason: cleanReason,
    title: rewardTitle,
    voucherCode,
    pointsSpent: ptsCost,
    unlockedAt: nowIso,
  }

  if (cleanReason === 'sponsor_vet_student') {
    incrementDoctorMentorshipCount({
      doctorId: targetDoctor?.id || '',
      doctorName: targetDoctor?.name || '',
      bvcRegNo: targetDoctor?.regNo || '',
      delta: 1,
    })
  }

  const record = readWalletRecord(walletKey)
  if (mode === 'remote') {
    // Only the unlocked voucher is kept on this device; balance and ledger come back from the server.
    writeWalletRecord(walletKey, { ...record, unlockedRewards: [rewardUnlock, ...record.unlockedRewards].slice(0, 40) })
    const fresh = await refreshPointsFromServer(supabaseClient, { userId, language })
    dispatchPointsUpdated({ wallet: fresh, entry: txEntry })
    return { ok: true, total: fresh.total, entry: txEntry, rewardUnlock, wallet: fresh }
  }

  const nextWallet = {
    ...record,
    total: record.total - ptsCost,
    transactions: [txEntry, ...record.transactions].slice(0, 80),
    unlockedRewards: [rewardUnlock, ...record.unlockedRewards].slice(0, 40),
  }
  writeWalletRecord(walletKey, nextWallet)
  dispatchPointsUpdated({ wallet: nextWallet, entry: txEntry })
  return { ok: true, total: nextWallet.total, entry: txEntry, rewardUnlock, wallet: nextWallet }
}

/** Ledger for the wallet: the server's rows when signed in, the sandbox ledger for the Dev Guest. */
export async function fetchPointTransactionsWithFallback({ supabaseClient = null, userId = '' } = {}) {
  const wallet = await refreshPointsFromServer(supabaseClient, { userId })
  return wallet.transactions
}

export function clearMemoryPointsForTests() {
  memoryWallets = {}
  pointsSession = { userId: '', isDevGuest: false }
  remoteCache = { userId: '', total: 0, transactions: [], loaded: false, error: '' }
  refreshPromise = null
}
