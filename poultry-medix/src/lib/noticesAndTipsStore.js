/**
 * Automated Daily Tips & Manual Govt. Notices Store
 *
 * Syncs with Supabase `daily_tips` & `govt_notices` tables while providing verified
 * offline/seed fallback data, >32C heat-stress priority tip rotation, safe circular
 * URL validation, admin authority enforcement, and one-click share text helpers.
 */

export const GOVT_NOTICES_STORAGE_KEY = 'poultrymedix_govt_notices_v1'
export const POULTRYMEDIX_NOTICES_UPDATED_EVENT = 'poultrymedix:govt-notices-updated'
export const GOVT_NOTICES_CHANNEL = 'poultrymedix_govt_notices_sync'

export const DAILY_TIP_TAGS = ['general', 'heat_stress', 'brooding', 'biosecurity']
export const GOVT_NOTICE_SEVERITIES = ['critical', 'regulatory', 'advisory']

export const SEED_DAILY_TIPS = [
  { id: 'tip-hs-1', tag: 'heat_stress', title_en: 'Midday Electrolyte & Vitamin C Boost', title_bn: 'দুপুরে ইলেক্ট্রোলাইট ও ভিটামিন-সি সহায়তা', body_en: 'When ambient shed temperature rises above 32C, offer cool drinking water enriched with oral electrolytes and Vitamin C during 11 AM - 4 PM to prevent respiratory alkalosis.', body_bn: 'শেডের তাপমাত্রা ৩২°সে-এর উপরে গেলে সকাল ১১টা থেকে বিকাল ৪টা পর্যন্ত ঠান্ডা পানিতে ইলেক্ট্রোলাইট ও ভিটামিন-সি মিশিয়ে খাওয়ান।' },
  { id: 'tip-hs-2', tag: 'heat_stress', title_en: 'Feed Withdrawal During Peak Afternoon Heat', title_bn: 'দুপুরের অতিরিক্ত গরমে খাদ্য বিরতি', body_en: 'Lift or pause hanging feeders for 3-4 hours during extreme afternoon heat spikes above 32C to avoid metabolic thermogenesis, resuming feeding after sunset.', body_bn: '৩২°সে-এর বেশি গরমে দুপুরে ৩-৪ ঘণ্টা খাবার পাত্র তুলে রাখুন এবং সন্ধ্যায় তাপ কমলে পুনরায় খাবার দিন।' },
  { id: 'tip-hs-3', tag: 'heat_stress', title_en: 'Roof Mist & Exhaust Airflow Alignment', title_bn: 'ছাদে পানি স্প্রে ও বাতাস প্রবাহ সমন্বয়', body_en: 'Increase air velocity over bird level with exhaust or tunnel fans and sprinkle shed roofs with water at noon without saturating floor litter.', body_bn: 'দুপুরে টিনের চালে পানি ছিটিয়ে ও পাখার বাতাস চালিয়ে পাখির শরীর ঠান্ডা রাখুন, তবে লিটার যেন ভিজে না যায় সেদিকে খেয়াল রাখুন।' },
  { id: 'tip-hs-4', tag: 'heat_stress', title_en: 'Early Afternoon Cool Water Line Flush', title_bn: 'দুপুরে ঠান্ডা পানির লাইন ফ্লাশ করা', body_en: 'Flush overhead sun-heated water tanks and nipple pipes early in the afternoon so flock drinking water remains below 25C throughout heat waves.', body_bn: 'দুপুরে রোদে গরম হওয়া পানির ট্যাংক ও পাইপ ফ্লাশ করে ঠান্ডা পানি সরবরাহ করুন যেন পানির তাপমাত্রা ২৫°সে-এর নিচে থাকে।' },
  { id: 'tip-br-1', tag: 'brooding', title_en: 'Week-1 Hover Floor Temperature Target', title_bn: 'প্রথম সপ্তাহে ব্রুডার তাপমাত্রা নিয়ন্ত্রণ', body_en: 'Maintain 32-34C directly at chick height during days 1-7 and observe chick spread: huddling means cold drafts, pressing against walls means overheating.', body_bn: 'প্রথম সপ্তাহে বাচ্চার উচ্চতায় ৩২-৩৪°সে তাপমাত্রা রাখুন; বাচ্চা জড়ো হলে ঠান্ডা এবং দূরে সরে গেলে অতিরিক্ত গরম বুঝতে হবে।' },
  { id: 'tip-br-2', tag: 'brooding', title_en: 'Crop Fill Check 24 Hours Post-Placement', title_bn: 'বাচ্চা ওঠানোর ২৪ ঘণ্টায় ক্রপ যাচাই', body_en: 'Check at least 100 chicks 24 hours after placement; over 95% should have soft, pliable, full crops indicating timely warm water and pre-starter feed intake.', body_bn: 'বাচ্চা ব্রুডারে দেওয়ার ২৪ ঘণ্টা পর কমপক্ষে ১০০টি বাচ্চার থলি পরীক্ষা করুন—৯৫%-এর বেশি বাচ্চার ক্রপ নরম ও পূর্ণ হওয়া উচিত।' },
  { id: 'tip-br-3', tag: 'brooding', title_en: 'Gradual Litter Guard Expansion', title_bn: 'চিক-গার্ড ধাপে ধাপে প্রশস্ত করা', body_en: 'Begin expanding brooding guards from day 3 onward before crowding stresses chicks or triggers smothering in shed corners.', body_bn: 'তৃতীয় দিন থেকে ধাপে ধাপে চিক-গার্ডের জায়গা বাড়ান যেন বাচ্চা গাদাগাদি না হয় ও কোণায় চাপা না পড়ে।' },
  { id: 'tip-br-4', tag: 'brooding', title_en: 'Smokeless Charcoal & Gas Brooder Ventilation', title_bn: 'ধোঁয়াবিহীন ব্রুডার ও বায়ু চলাচল', body_en: 'Always leave an upper ridge opening for carbon monoxide and moisture exhaust when operating gas or charcoal chick brooders on winter nights.', body_bn: 'শীতের রাতে গ্যাস বা তুষ/কয়লার ব্রুডার চালানোর সময় বিষাক্ত গ্যাস ও আর্দ্রতা বের হওয়ার জন্য উপরে হালকা ভেন্টিলেশন খোলা রাখুন।' },
  { id: 'tip-bio-1', tag: 'biosecurity', title_en: 'Mandatory 3-Percent Footbath Disinfection', title_bn: 'শেডের প্রবেশমুখে ফুটবাথ বাধ্যতামূলক', body_en: 'Maintain fresh disinfectant solution inside every shed entrance footbath and change it every 48 hours or immediately when soiled with organic litter.', body_bn: 'প্রতিটি শেডের দরজায় জীবাণুনাশক ফুটবাথ রাখুন এবং ময়লা হলেই বা প্রতি ৪৮ ঘণ্টা পরপর পরিবর্তন করুন।' },
  { id: 'tip-bio-2', tag: 'biosecurity', title_en: 'Dedicated Boot & Visitor Logbook Control', title_bn: 'আলাদা জুতা ও দর্শনার্থী নিয়ন্ত্রণ', body_en: 'Restrict live bird traders, egg trays from outside farms, and neighboring vehicles from entering biosecurity perimeter fences.', body_bn: 'বাইরের ডিমের ট্রে, মুরগির খাঁচা ও অপ্রয়োজনীয় যানবাহন বা দর্শনার্থীকে খামারের বেড়ার ভিতরে প্রবেশ করতে দেবেন না।' },
  { id: 'tip-bio-3', tag: 'biosecurity', title_en: 'All-In All-Out Down-Time Rest Period', title_bn: 'অল-ইন অল-আউট ও শেড বিরতি', body_en: 'Dry-clean, pressure-wash, lime-wash floors, and leave emptied sheds vacant for at least 10-14 days before housing the next chick batch.', body_bn: 'পুরনো ব্যাচ বিক্রির পর শেড ভালোভাবে ধুয়ে চুনকাম ও জীবাণুমুক্ত করে নতুন বাচ্চা ওঠানোর আগে অন্তত ১০-১৪ দিন ফাঁকা রাখুন।' },
  { id: 'tip-bio-4', tag: 'biosecurity', title_en: 'Hygienic Dead Bird Disposal Pit', title_bn: 'মৃত পাখি নিরাপদভাবে মাটিচাপা দেওয়া', body_en: 'Dispose of daily mortalities promptly in a covered disposal pit away from water wells rather than open fields or canals.', body_bn: 'মৃত মুরগি খোলা জায়গায় বা খালে না ফেলে পানির উৎস থেকে দূরে ঢাকনাযুক্ত গর্তে চুন দিয়ে মাটিচাপা দিন।' },
  { id: 'tip-gen-1', tag: 'general', title_en: 'Twice-Daily Drinker Height & Pressure Check', title_bn: 'সকাল-বিকাল পানির পাত্র ও উচ্চতা পরীক্ষা', body_en: 'Adjust bell or nipple drinkers to match bird eye/back height weekly; low drinkers wet the litter while high drinkers cut FCR.', body_bn: 'সপ্তাহে অন্তত একবার পাখির উচ্চতা অনুযায়ী ড্রিঙ্কার উঁচু-নিচু করুন; নিচু হলে লিটার ভিজবে এবং উঁচু হলে পানি পান কমে যাবে।' },
  { id: 'tip-gen-2', tag: 'general', title_en: 'Clean Nipple Line Descaling Between Cycles', title_bn: 'ব্যাচ শেষে পানির পাইপ স্কেল পরিষ্কার', body_en: 'Flush waterline biofilm with approved hydrogen peroxide or organic acid sanitizer between flocks so vaccine titers remain potent.', body_bn: 'ব্যাচ শেষে পানির পাইপের ভেতরের ময়লা ও বায়োফিল্ম পরিষ্কার করুন, এতে টিকা ও ওষুধের কার্যকারিতা বজায় থাকে।' },
  { id: 'tip-gen-3', tag: 'general', title_en: 'Morning & Evening Recordkeeping Discipline', title_bn: 'সকাল-সন্ধ্যা খামারের হিসাব লিপিবদ্ধ করা', body_en: 'Log daily mortality, feed bag count, shed humidity, and water intake consistently to catch subtle drops 48 hours early.', body_bn: 'প্রতিদিন মৃতের সংখ্যা, খাদ্যের পরিমাণ ও পানি গ্রহণের হিসাব রাখলে প্রাদুর্ভাব ছড়ানোর ৪৮ ঘণ্টা আগেই ঝুঁকি ধরা পড়ে।' },
  { id: 'tip-gen-4', tag: 'general', title_en: 'Dry Friable Litter Moisture Check', title_bn: 'লিটারের আর্দ্রতা পরীক্ষা', body_en: 'Squeeze a handful of litter: good dry bedding should hold loosely and crumble when dropped rather than sticking into a wet clump.', body_bn: 'হাতে এক মুঠো লিটার চেপে ছেড়ে দিন; ভালো লিটার ঝুরঝুরে হয়ে ভেঙে যাবে, দলা পাকিয়ে থাকলে তা দ্রুত শুকান বা পাল্টান।' },
]

export const SEED_GOVT_NOTICES = [
  {
    id: 'govt-dls-hpai-advisory',
    title_en: 'High-Risk Notifiable Disease (HPAI / ND) Rapid ULO Reporting Advisory',
    title_bn: 'উচ্চ ঝুঁকিপূর্ণ রোগ (বার্ড ফ্লু / রানীক্ষেত) দ্রুত ULO অবহিতকরণ',
    body_en: 'Sudden >3% flock mortality, cyanotic comb/wattles, or nervous signs must be reported immediately to the local Upazila Livestock Officer (ULO) / FDIL before moving carcasses or birds off-farm.',
    body_bn: 'খামারে হঠাৎ ৩%-এর বেশি মৃত্যু বা বার্ড ফ্লু/রানীক্ষেতের লক্ষণ দেখা দিলে মুরগি বা মৃতদেহ স্থানান্তর না করে অবিলম্বে স্থানীয় উপজেলা প্রাণিসম্পদ কর্মকর্তাকে (ULO) জানান।',
    severity: 'critical',
    authority: 'DLS Surveillance Wing',
    circular_url: 'https://dls.gov.bd',
    is_active: true,
    created_at: '2026-11-29T08:00:00.000Z',
  },
  {
    id: 'govt-dgda-colistin-ban',
    title_en: 'Colistin Sulfate Complete Prohibition in Poultry Feed & Medicine',
    title_bn: 'পোল্ট্রি খাদ্য ও ওষুধে কোলিস্টিন সালফেট সম্পূর্ণ নিষিদ্ধ',
    body_en: 'Under Directorate General of Drug Administration (DGDA) & DLS antimicrobial stewardship orders, manufacturing, stocking, or administering Colistin formulations for poultry is strictly prohibited across Bangladesh.',
    body_bn: 'ঔষধ প্রশাসন অধিদপ্তর (DGDA) ও প্রাণিসম্পদ অধিদপ্তরের (DLS) নির্দেশনা অনুযায়ী বাংলাদেশে পোল্ট্রিতে কোলিস্টিন উৎপাদন, সংরক্ষণ ও ব্যবহার সম্পূর্ণভাবে নিষিদ্ধ।',
    severity: 'regulatory',
    authority: 'DGDA / DLS Bangladesh',
    circular_url: 'https://dls.gov.bd',
    is_active: true,
    created_at: '2026-11-25T08:00:00.000Z',
  },
]

let memoryLocalNotices = []

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function getDayOfYear(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return 1
  const start = Date.UTC(d.getUTCFullYear(), 0, 0)
  const current = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return Math.max(1, Math.floor((current - start) / 86400000))
}

/**
 * Deterministic daily tip rotation (`dayOfYear % tips.length`).
 * Automatically prioritizes `'heat_stress'` tips whenever local ambient temperature > 32C.
 */
export function selectTipOfTheDay({
  tips = SEED_DAILY_TIPS,
  date = new Date(),
  ambientTempC = null,
} = {}) {
  const validTips = Array.isArray(tips) && tips.length > 0 ? tips : SEED_DAILY_TIPS
  const temp = ambientTempC === null || ambientTempC === '' ? NaN : Number(ambientTempC)
  const isHeatPriority = Number.isFinite(temp) && temp > 32

  const pool = isHeatPriority
    ? validTips.filter((tip) => tip.tag === 'heat_stress')
    : validTips
  const finalPool = pool.length > 0 ? pool : validTips
  const idx = getDayOfYear(date) % finalPool.length

  return {
    tip: finalPool[idx],
    dayOfYear: getDayOfYear(date),
    isHeatStressPriority: isHeatPriority && pool.length > 0,
  }
}

export function isValidSafeHttpUrl(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function assertAdminNoticeAuthority({
  sessionUser = null,
  isDevMode = false,
} = {}) {
  const jwtRole = String(sessionUser?.app_metadata?.role || '').trim().toLowerCase()
  if (jwtRole === 'admin' || isDevMode) {
    return true
  }
  throw new Error('Unauthorized: only PoultryMedix administrators may publish official government notices.')
}

function readLocalPublishedNotices() {
  const storage = getStorage()
  if (!storage) return memoryLocalNotices
  try {
    const raw = storage.getItem(GOVT_NOTICES_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return memoryLocalNotices
  }
}

function writeLocalPublishedNotices(list) {
  const clean = (Array.isArray(list) ? list : []).slice(0, 50)
  memoryLocalNotices = clean
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(GOVT_NOTICES_STORAGE_KEY, JSON.stringify(clean))
    } catch {
      // Ignore quota restriction
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POULTRYMEDIX_NOTICES_UPDATED_EVENT, { detail: clean }))
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(GOVT_NOTICES_CHANNEL)
        ch.postMessage({ type: 'notices-updated', notices: clean })
        ch.close()
      } catch {
        // Ignore broadcast availability
      }
    }
  }
  return clean
}

export function getMergedGovtNotices(remoteRows = []) {
  const map = new Map()
  for (const seed of SEED_GOVT_NOTICES) {
    if (seed.is_active) map.set(seed.id, seed)
  }
  for (const localItem of readLocalPublishedNotices()) {
    if (localItem?.is_active !== false) map.set(localItem.id, localItem)
  }
  for (const remoteItem of Array.isArray(remoteRows) ? remoteRows : []) {
    if (remoteItem?.is_active !== false) map.set(remoteItem.id, remoteItem)
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  )
}

export async function fetchDailyTipsWithFallback(supabaseClient = null) {
  if (!supabaseClient) return SEED_DAILY_TIPS
  try {
    const { data, error } = await supabaseClient
      .from('daily_tips')
      .select('*')
      .order('created_at', { ascending: true })
    if (error || !Array.isArray(data) || data.length === 0) {
      return SEED_DAILY_TIPS
    }
    return data
  } catch {
    return SEED_DAILY_TIPS
  }
}

export async function fetchActiveGovtNoticesWithFallback(supabaseClient = null) {
  if (!supabaseClient) return getMergedGovtNotices([])
  try {
    const { data, error } = await supabaseClient
      .from('govt_notices')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
    if (error || !Array.isArray(data)) {
      return getMergedGovtNotices([])
    }
    return getMergedGovtNotices(data)
  } catch {
    return getMergedGovtNotices([])
  }
}

export async function publishGovtNotice({
  supabaseClient = null,
  sessionUser = null,
  isDevMode = false,
  titleEn = '',
  titleBn = '',
  bodyEn = '',
  bodyBn = '',
  severity = 'regulatory',
  authority = 'DLS / DGDA',
  circularUrl = '',
} = {}) {
  assertAdminNoticeAuthority({ sessionUser, isDevMode })

  const cleanTitleEn = String(titleEn || '').trim()
  const cleanTitleBn = String(titleBn || '').trim() || cleanTitleEn
  const cleanBodyEn = String(bodyEn || '').trim()
  const cleanBodyBn = String(bodyBn || '').trim() || cleanBodyEn
  const cleanAuthority = String(authority || 'DLS / DGDA').trim() || 'DLS / DGDA'
  const cleanUrl = String(circularUrl || '').trim()
  const cleanSev = GOVT_NOTICE_SEVERITIES.includes(severity) ? severity : 'regulatory'

  if (cleanTitleEn.length < 4 || cleanBodyEn.length < 8) {
    return { ok: false, error: 'Notice title (4+ chars) and details (8+ chars) are required.' }
  }
  if (!isValidSafeHttpUrl(cleanUrl)) {
    return { ok: false, error: 'Circular link must be a valid https:// or http:// URL.' }
  }

  let remoteRow = null
  const isJwtAdmin = String(sessionUser?.app_metadata?.role || '').toLowerCase() === 'admin'
  if (supabaseClient && isJwtAdmin) {
    const { data, error } = await supabaseClient
      .from('govt_notices')
      .insert({
        title_en: cleanTitleEn,
        title_bn: cleanTitleBn,
        body_en: cleanBodyEn,
        body_bn: cleanBodyBn,
        severity: cleanSev,
        authority: cleanAuthority,
        circular_url: cleanUrl,
        is_active: true,
      })
      .select('*')
      .single()

    if (error) {
      return { ok: false, error: error.message }
    }
    remoteRow = data
  }

  const noticeRecord = remoteRow || {
    id: `govt-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title_en: cleanTitleEn,
    title_bn: cleanTitleBn,
    body_en: cleanBodyEn,
    body_bn: cleanBodyBn,
    severity: cleanSev,
    authority: cleanAuthority,
    circular_url: cleanUrl,
    is_active: true,
    created_at: new Date().toISOString(),
  }

  writeLocalPublishedNotices([noticeRecord, ...readLocalPublishedNotices().filter((n) => n.id !== noticeRecord.id)])
  return { ok: true, notice: noticeRecord }
}

export function buildShareableNoticeOrTipText(item, isNotice = false, language = 'en') {
  if (!item) return ''
  const isBn = language === 'bn'
  const title = isBn ? (item.title_bn || item.title_en) : item.title_en
  const body = isBn ? (item.body_bn || item.body_en) : item.body_en
  if (isNotice) {
    return `[PoultryMedix ${item.authority || 'DLS/DGDA'}] ${title}\n${body}${item.circular_url ? `\nCircular: ${item.circular_url}` : ''}`
  }
  return `[PoultryMedix Daily Tip] ${title}\n${body}`
}

export function clearMemoryNoticesForTests() {
  memoryLocalNotices = []
}
