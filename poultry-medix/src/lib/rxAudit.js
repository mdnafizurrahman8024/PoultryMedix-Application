/**
 * Deterministic medicine matching and withdrawal-period audit.
 *
 * Pure JavaScript with no browser or Node APIs: the AI gateway uses it against the live Supabase
 * knowledge base, and the web app can use it offline against src/data/knowledgeBaseSnapshot.json.
 * The Flutter app has a Dart port in lib/features/rxscan/rx_audit.dart; keep the two in step.
 *
 * Knowledge-base shape (the snapshot shape):
 *   { antimicrobials: [{ id?, slug, generic_name, drug_class, synonyms[], bd_status,
 *                        withdrawal: [{ tissue, production_type, status, days_min, days_max,
 *                                       raw_text, notes, jurisdiction, source_code, verified }] }],
 *     products: [{ slug, antimicrobial_slug, generic_label, category, trade_names[], companies[],
 *                  is_antimicrobial, record_status }] }
 *
 * Nothing here calls an AI model. A name either matches the knowledge base by a stated rule
 * (exact trade name, exact generic / synonym, combination, or a single unambiguous near-spelling)
 * or it does not match at all.
 */
import { MEDICINE_NAMES_BN, banglaSoundKeys, isBanglaName } from './medicineNamesBn.js'

export const PRESCRIBER_TYPES = ['registered_vet', 'quack_village_practitioner', 'self_medicated', 'pharmacy_feed_dealer']
export const PRODUCTION_TYPES = ['broiler', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail']
export const LOCATION_SOURCES = ['gps', 'map_pin', 'profile', 'ulo_select', 'none']

const FORM_WORDS = new Set([
  'vet', 'veterinary', 'wsp', 'ws', 'sol', 'solution', 'oral', 'liquid', 'powder', 'plain', 'tablet', 'tab', 'bolus',
  'injection', 'inj', 'premix', 'granule', 'granules', 'sachet', 'syrup', 'drop', 'drops', 'soluble', 'forte', 'plus',
  'mg', 'ml', 'gm', 'g', 'kg', 'l', 'ltr', 'litre', 'liter', 'per', 'w', 'v',
])
const SALT_WORDS = new Set([
  'hcl', 'hydrochloride', 'hyclate', 'tartrate', 'sulfate', 'sulphate', 'trihydrate', 'phosphate', 'sodium', 'potassium',
  'thiocyanate', 'hydrogen', 'fumarate', 'methylene', 'disalicylate', 'mesylate', 'calcium', 'base', 'dihydrate',
])

export function normalizeName(text, { stripSalts = false } = {}) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/(\d)\s*%/g, '$1 ')
    .replace(/\band\b|&/g, ' + ')
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
  const tokens = cleaned.split(/\s+/).filter(Boolean).filter((token) => {
    if (/^\d+(?:\.\d+)?$/.test(token)) return false
    if (FORM_WORDS.has(token)) return false
    if (stripSalts && SALT_WORDS.has(token)) return false
    return true
  })
  return tokens.join(' ').replace(/\s*\+\s*/g, ' + ').replace(/^\+\s*|\s*\+$/g, '').trim()
}

function comboKey(key) {
  if (!key.includes('+')) return key
  return key.split('+').map((part) => part.trim()).filter(Boolean).sort().join(' + ')
}

function levenshtein(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    let rowMin = current[0]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, current[j])
    }
    if (rowMin > limit) return limit + 1
    previous = current
  }
  return previous[b.length]
}

/** Builds lookup indexes once per knowledge-base version. */
export function buildIndex(kb) {
  const antimicrobialsBySlug = new Map((kb?.antimicrobials || []).map((item) => [item.slug, item]))
  const tradeIndex = new Map()
  const tradeLabels = new Map() // normalized key → brand name as written in the database
  const genericIndex = new Map()
  for (const product of kb?.products || []) {
    if (product.record_status === 'retired') continue
    for (const trade of product.trade_names || []) {
      const label = trade.replace(/\(.*?\)/g, '').trim()
      const key = normalizeName(label)
      if (key.length >= 3 && !tradeIndex.has(key)) {
        tradeIndex.set(key, product)
        tradeLabels.set(key, label)
      }
    }
  }
  for (const item of kb?.antimicrobials || []) {
    for (const name of [item.generic_name, ...(item.synonyms || [])]) {
      for (const key of new Set([comboKey(normalizeName(name)), comboKey(normalizeName(name, { stripSalts: true }))])) {
        if (key.length >= 3 && !genericIndex.has(key)) genericIndex.set(key, item)
      }
    }
  }
  const index = { kb, antimicrobialsBySlug, tradeIndex, tradeLabels, genericIndex }
  index.banglaNames = buildBanglaNames(index)
  return index
}

/** Every database name that has a Bangla spelling, with how each spelling sounds. */
function buildBanglaNames({ antimicrobialsBySlug, tradeIndex, tradeLabels, genericIndex }) {
  const list = []
  const add = (name, entry) => {
    const spellings = MEDICINE_NAMES_BN[name.toLowerCase()]
    if (spellings) list.push({ sounds: spellings.map(banglaSoundKeys), entry: { name, nameBn: spellings[0], ...entry } })
  }
  for (const [key, product] of tradeIndex) {
    const antimicrobial = product.antimicrobial_slug ? antimicrobialsBySlug.get(product.antimicrobial_slug) : null
    const generic = antimicrobial?.generic_name || product.generic_label
    add(tradeLabels.get(key), {
      kind: 'brand',
      genericNames: generic ? [generic] : [],
      genericNamesBn: generic ? [MEDICINE_NAMES_BN[generic.toLowerCase()]?.[0] || generic] : [],
      antimicrobial: Boolean(antimicrobial),
      banned: antimicrobial?.bd_status === 'banned',
    })
  }
  for (const item of new Set(genericIndex.values())) {
    add(item.generic_name, { kind: 'generic', genericNames: [item.generic_name], genericNamesBn: [MEDICINE_NAMES_BN[item.generic_name.toLowerCase()]?.[0] || item.generic_name], antimicrobial: true, banned: item.bd_status === 'banned' })
  }
  return list
}

/** Slips between two sounds: longer names may differ by two, short ones not at all. Above 2 = different. */
function soundDistance(a, b) {
  const length = Math.min(a.length, b.length)
  const limit = length >= 8 ? 2 : length >= 4 ? 1 : 0
  const distance = levenshtein(a, b, limit)
  return distance > limit ? 3 : distance
}

/** Names that sound like what was typed in Bangla, closest first. When one sounds the same, only those. */
function suggestBangla(index, rawName, limit) {
  const typed = banglaSoundKeys(rawName)
  if (!typed.key || typed.full.length < 3) return []
  const found = []
  for (const { sounds, entry } of index.banglaNames) {
    let distance = 3
    for (const sound of sounds) {
      let d = Math.min(soundDistance(typed.key, sound.key), soundDistance(typed.first, sound.key), soundDistance(typed.full, sound.full))
      if (d > 2 && typed.first.length >= 3 && sound.key.startsWith(typed.first)) d = 2
      if (d >= 2 && sound.key[0] !== typed.key[0]) continue
      distance = Math.min(distance, d)
    }
    if (distance <= 2) found.push({ ...entry, distance })
  }
  const same = found.filter((item) => item.distance === 0)
  return (same.length ? same : found)
    .sort((a, b) => a.distance - b.distance || (a.kind === b.kind ? 0 : a.kind === 'brand' ? -1 : 1) || (a.name < b.name ? -1 : 1))
    .slice(0, limit)
}

function productResult(index, product, method, confidence, tradeKey) {
  const antimicrobial = product.antimicrobial_slug ? index.antimicrobialsBySlug.get(product.antimicrobial_slug) : null
  const matchedName = index.tradeLabels?.get(tradeKey) || product.trade_names?.[0] || null
  return { method, confidence, product, antimicrobials: antimicrobial ? [antimicrobial] : [], kind: 'brand', matchedName }
}

function genericResult(item, method, confidence) {
  return { method, confidence, product: null, antimicrobials: [item], kind: 'generic', matchedName: item.generic_name }
}

/**
 * Matches a written medicine name (trade or generic) to the knowledge base.
 * Returns { method, confidence, product, antimicrobials[], kind: 'brand'|'generic', matchedName };
 * method 'none' when nothing matches. A brand (trade) name is reported as a brand with its generic,
 * never as a misspelling of the generic.
 */
export function matchMedicine(index, rawName) {
  const none = { method: 'none', confidence: 'none', product: null, antimicrobials: [], kind: null, matchedName: null }
  // A name typed in Bangla is never matched by itself: the user picks from what sounds like it.
  if (isBanglaName(rawName)) return none
  const key = normalizeName(rawName)
  if (key.length < 3) return none

  const trade = index.tradeIndex.get(key)
  if (trade) return productResult(index, trade, 'trade_exact', 'high', key)

  for (const candidate of [comboKey(key), comboKey(normalizeName(rawName, { stripSalts: true }))]) {
    const generic = index.genericIndex.get(candidate)
    if (generic) return genericResult(generic, 'generic_exact', 'high')
  }

  // Combination written as separate generics ("Sulphadiazine + Trimethoprim" in any order) that
  // has no combined entry: return each component that matches.
  if (key.includes('+')) {
    const parts = key.split('+').map((part) => part.trim()).filter(Boolean)
    const matched = parts.map((part) => index.genericIndex.get(normalizeName(part, { stripSalts: true }))).filter(Boolean)
    if (matched.length === parts.length && matched.length > 1) {
      const unique = [...new Map(matched.map((item) => [item.slug, item])).values()]
      return { method: 'combination_components', confidence: 'medium', product: null, antimicrobials: unique, kind: 'generic', matchedName: unique.map((item) => item.generic_name).join(' + ') }
    }
  }

  // Trade name written with extra words ("Enrocin 10% oral solution vet"): a known trade name that
  // is a whole-word prefix of the input.
  for (const [tradeKey, product] of index.tradeIndex) {
    if (tradeKey.length >= 4 && (key === tradeKey || key.startsWith(`${tradeKey} `))) return productResult(index, product, 'trade_exact', 'high', tradeKey)
  }

  // One unambiguous near-spelling (handwriting / OCR slips). Ties between different medicines → no match.
  const limit = key.length >= 8 ? 2 : key.length >= 5 ? 1 : 0
  if (!limit) return none
  let best = null
  let bestDistance = limit + 1
  let tie = false
  const consider = (candidateKey, result) => {
    const distance = levenshtein(key, candidateKey, limit)
    if (distance > limit) return
    const id = result.product?.slug || result.antimicrobials[0]?.slug
    if (distance < bestDistance) {
      best = { ...result, id }
      bestDistance = distance
      tie = false
    } else if (distance === bestDistance && best && best.id !== id) {
      tie = true
    }
  }
  for (const [tradeKey, product] of index.tradeIndex) consider(tradeKey, productResult(index, product, 'fuzzy', 'medium', tradeKey))
  for (const [genericKey, item] of index.genericIndex) consider(genericKey, genericResult(item, 'fuzzy', 'medium'))
  if (!best || tie) return none
  delete best.id
  return best
}

/**
 * Closest database names for an unclear or misspelled name (brand and generic), best first:
 * [{ name, kind: 'brand'|'generic', genericNames[], distance }]. Looser than matchMedicine — these
 * are suggestions the user accepts or edits, never an automatic match.
 */
export function suggestMedicines(index, rawName, { limit = 3 } = {}) {
  if (isBanglaName(rawName)) return suggestBangla(index, rawName, limit)
  const key = normalizeName(rawName)
  if (key.length < 3) return []
  const firstWord = key.split(' ')[0]
  const maxDistance = Math.min(3, Math.max(1, Math.floor(firstWord.length * 0.34)))
  const found = new Map()
  const consider = (candidateKey, entry) => {
    let distance = Math.min(levenshtein(key, candidateKey, maxDistance), levenshtein(firstWord, candidateKey, maxDistance))
    if (distance > maxDistance && firstWord.length >= 4 && candidateKey.startsWith(firstWord)) distance = maxDistance
    if (distance > maxDistance) return
    // Beyond one slip the first letter must agree (OCR rarely misreads the first letter of a name).
    if (distance >= 2 && candidateKey[0] !== firstWord[0]) return
    const id = `${entry.kind}:${entry.name.toLowerCase()}`
    if (!found.has(id) || found.get(id).distance > distance) found.set(id, { ...entry, distance })
  }
  for (const [tradeKey, product] of index.tradeIndex) {
    const antimicrobial = product.antimicrobial_slug ? index.antimicrobialsBySlug.get(product.antimicrobial_slug) : null
    consider(tradeKey, { name: index.tradeLabels?.get(tradeKey) || tradeKey, kind: 'brand', genericNames: antimicrobial ? [antimicrobial.generic_name] : (product.generic_label ? [product.generic_label] : []) })
  }
  for (const [genericKey, item] of index.genericIndex) consider(genericKey, { name: item.generic_name, kind: 'generic', genericNames: [item.generic_name] })
  return [...found.values()].sort((a, b) => a.distance - b.distance || (a.kind === 'brand' ? -1 : 1) || a.name.localeCompare(b.name)).slice(0, limit)
}

/**
 * Live search suggestions from the verified local database ONLY (Bangladesh brand names and
 * antimicrobial generics / synonyms) — never online or AI guesses. Matching ignores case, extra
 * spaces, strengths and form words ("Enrocin 10% solution" → "enrocin"): a name whose key starts with
 * what was typed ranks first, then names with a word starting with it (from 3 characters).
 * [{ name, kind: 'brand'|'generic', genericNames[], antimicrobial, banned }], best first.
 * Same rules as the Android autocompleteMedicines (lib/features/rxscan/rx_audit.dart).
 */
export function autocompleteMedicines(index, input, { limit = 8 } = {}) {
  const bangla = isBanglaName(input)
  const key = bangla ? banglaSoundKeys(input).key : normalizeName(input)
  if (key.length < 2) return []
  const compact = key.replace(/ /g, '')
  const rank = (candidate) => {
    if (candidate.startsWith(key) || candidate.replace(/ /g, '').startsWith(compact)) return 0
    if (key.length >= 3 && candidate.split(' ').some((word) => word.startsWith(key))) return 1
    return null
  }
  const found = new Map()
  const add = (candidateKey, entry) => {
    const r = rank(candidateKey)
    if (r === null) return
    const id = `${entry.kind}:${entry.name.toLowerCase()}`
    if (!found.has(id) || found.get(id).rank > r) found.set(id, { entry, rank: r })
  }
  // Typed in Bangla: compared by sound; the entry also carries nameBn and genericNamesBn.
  if (bangla) for (const { sounds, entry } of index.banglaNames) for (const sound of sounds) add(sound.key, entry)
  else for (const [tradeKey, product] of index.tradeIndex) {
    const antimicrobial = product.antimicrobial_slug ? index.antimicrobialsBySlug.get(product.antimicrobial_slug) : null
    add(tradeKey, {
      name: index.tradeLabels?.get(tradeKey) || tradeKey,
      kind: 'brand',
      genericNames: antimicrobial ? [antimicrobial.generic_name] : (product.generic_label ? [product.generic_label] : []),
      antimicrobial: Boolean(antimicrobial),
      banned: antimicrobial?.bd_status === 'banned',
    })
  }
  if (!bangla) for (const [genericKey, item] of index.genericIndex) {
    add(genericKey, { name: item.generic_name, kind: 'generic', genericNames: [item.generic_name], antimicrobial: true, banned: item.bd_status === 'banned' })
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank || a.entry.name.length - b.entry.name.length || a.entry.name.toLowerCase().localeCompare(b.entry.name.toLowerCase()))
    .slice(0, limit)
    .map((item) => item.entry)
}

/**
 * How a typed / picked medicine name is classed from the verified local database (the audit's own
 * match): 'antimicrobial' (an antibiotic / antimicrobial generic, DGDA-banned ones included), 'other'
 * (a listed product with no antimicrobial) or 'unknown' (not in the database — no guess is made).
 * Only 'antimicrobial' asks whether the check is for a flock.
 */
export function classifyMedicine(index, name) {
  const match = matchMedicine(index, name)
  if (match.method === 'none') return 'unknown'
  return match.antimicrobials.length ? 'antimicrobial' : 'other'
}

/**
 * What the confirmation screen shows for one name: the brand and/or generic it matched, or, for
 * an unclear / misspelled name, the closest suggestions. Shared by the gateway and offline preview.
 */
export function previewMatch(index, rawName) {
  const result = matchMedicine(index, rawName)
  const genericNames = result.antimicrobials.map((item) => item.generic_name)
  const preview = {
    method: result.method,
    kind: result.kind,
    matchedName: result.matchedName,
    genericNames: genericNames.length ? genericNames : (result.product?.generic_label ? [result.product.generic_label] : []),
    suggestions: [],
  }
  if (result.method === 'fuzzy') {
    preview.suggestions = [{ name: result.matchedName, kind: result.kind, genericNames: preview.genericNames, distance: 0 }]
  } else if (result.method === 'none') {
    preview.suggestions = suggestMedicines(index, rawName)
  }
  return preview
}

// ------------------------------------------------------------------------------------------------
// Withdrawal audit
// ------------------------------------------------------------------------------------------------
export const ALERT_MESSAGES = {
  banned_dgda: {
    severity: 'critical',
    en: 'BANNED (DGDA): this medicine is banned for poultry in Bangladesh. Do not use it; inform a registered veterinarian or the Upazila Livestock Office.',
    bn: 'নিষিদ্ধ (DGDA): বাংলাদেশে পোল্ট্রিতে এই ওষুধ নিষিদ্ধ। ব্যবহার করবেন না; একজন রেজিস্টার্ড ভেটেরিনারিয়ান বা উপজেলা প্রাণিসম্পদ অফিসকে জানান।',
  },
  layer_prohibited: {
    severity: 'critical',
    en: 'Not permitted in laying hens: eggs from treated birds must not be used for human consumption.',
    bn: 'ডিম পাড়া মুরগিতে অনুমোদিত নয়: চিকিৎসা করা মুরগির ডিম মানুষের খাবার হিসেবে ব্যবহার করা যাবে না।',
  },
  layer_not_recommended: {
    severity: 'warning',
    en: 'Not recommended in laying hens. If a veterinarian still prescribes it, discard eggs for the full withdrawal period.',
    bn: 'ডিম পাড়া মুরগিতে সুপারিশ করা হয় না। ভেট তবুও দিলে পুরো উইথড্রয়াল সময় ডিম ফেলে দিন।',
  },
  layer_rule_when_laying: {
    severity: 'info',
    en: 'This flock is not laying yet. The egg restriction for this medicine applies once laying starts.',
    bn: 'এই ঝাঁক এখনো ডিম পাড়া শুরু করেনি। ডিম পাড়া শুরু হলে এই ওষুধের ডিম-সংক্রান্ত নিষেধাজ্ঞা প্রযোজ্য হবে।',
  },
  awaiting_vet_signoff: {
    severity: 'info',
    en: 'Bangladesh baseline value, awaiting veterinary sign-off. Always follow the product label and your veterinarian.',
    bn: 'বাংলাদেশের প্রাথমিক মান, ভেটের চূড়ান্ত যাচাই বাকি। সবসময় পণ্যের লেবেল ও আপনার ভেটের নির্দেশ মানুন।',
  },
  unknown_drug: {
    severity: 'warning',
    en: 'This medicine is not in the PoultryMedix database yet. It has been sent for veterinary review.',
    bn: 'এই ওষুধটি এখনো PoultryMedix ডেটাবেসে নেই। এটি ভেট পর্যালোচনার জন্য পাঠানো হয়েছে।',
  },
  no_withdrawal_data: {
    severity: 'warning',
    en: 'No confirmed withdrawal period found. Check the product label or consult a veterinarian.',
    bn: 'নিশ্চিত উইথড্রয়াল সময় পাওয়া যায়নি। পণ্যের লেবেল দেখুন বা ভেটের পরামর্শ নিন।',
  },
  online_resolved_name: {
    severity: 'warning',
    en: 'This brand is not in the Bangladesh database. Its generic comes from the US online reference you chose (RxNorm / openFDA). Check the packet and confirm with a veterinarian.',
    bn: 'এই ব্র্যান্ড বাংলাদেশের ডেটাবেসে নেই। এর জেনেরিক আপনার বেছে নেওয়া যুক্তরাষ্ট্রের অনলাইন রেফারেন্স (RxNorm / openFDA) থেকে নেওয়া। প্যাকেট দেখে ভেটের সাথে নিশ্চিত করুন।',
  },
  ai_resolved_name: {
    severity: 'warning',
    en: 'The generic name was suggested by AI from the brand name, not found in our database. Confirm it with the packet or a veterinarian.',
    bn: 'জেনেরিক নামটি ব্র্যান্ড নাম থেকে AI অনুমান করেছে, আমাদের ডেটাবেসে পাওয়া যায়নি। প্যাকেট বা ভেটের সাথে মিলিয়ে নিন।',
  },
}

export function alert(code) {
  const message = ALERT_MESSAGES[code]
  return message ? { code, severity: message.severity, message_en: message.en, message_bn: message.bn } : { code, severity: 'info', message_en: code, message_bn: code }
}

const MEAT_FIRST_TYPES = new Set(['broiler', 'sonali', 'duck', 'quail'])

/** Which tissues matter for this production type. */
export function relevantTissues(productionType) {
  if (MEAT_FIRST_TYPES.has(productionType)) return ['meat']
  if (productionType === 'layer_non_laying') return ['meat']
  return ['meat', 'egg'] // layer_laying, breeder, unknown
}

export function formatWithdrawalRow(row, language = 'en') {
  if (!row) return ''
  const bn = language === 'bn'
  const toBn = (value) => (bn ? String(value).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit]) : String(value))
  const days = row.days_max != null && row.days_max !== row.days_min ? `${toBn(row.days_min)}–${toBn(row.days_max)}` : toBn(row.days_min)
  switch (row.status) {
    case 'days': return bn ? `${days} দিন` : `${days} day${Number(row.days_max ?? row.days_min) === 1 ? '' : 's'}`
    case 'zero': return bn ? '০ দিন (শূন্য)' : '0 days (zero)'
    case 'prohibited': return bn ? 'নিষিদ্ধ' : 'Prohibited'
    case 'not_recommended': return bn ? 'সুপারিশ করা হয় না' : 'Not recommended'
    case 'banned': return bn ? 'নিষিদ্ধ (DGDA)' : 'BANNED (DGDA)'
    default: return bn ? 'অজানা' : 'Unknown'
  }
}

/**
 * Audits one antimicrobial for the flock context. Returns
 * { status: 'banned_bd' | 'kb_bd' | 'no_local_data', alerts[], withdrawal: { meat, egg }, relevantTissues, jurisdiction }
 * 'no_local_data' tells the caller to try the online references and queue the drug for review.
 */
export function auditAntimicrobial(antimicrobial, { productionType = '' } = {}) {
  const tissues = relevantTissues(productionType)
  if (antimicrobial.bd_status === 'banned') {
    return { status: 'banned_bd', alerts: [alert('banned_dgda')], withdrawal: { meat: null, egg: null }, relevantTissues: tissues, jurisdiction: 'BD-DGDA/DLS' }
  }
  const bdRows = (antimicrobial.withdrawal || []).filter((row) => row.jurisdiction === 'BD-DGDA/DLS' && row.status !== 'banned')
  const meat = bdRows.find((row) => row.tissue === 'meat') || null
  const egg = bdRows.find((row) => row.tissue === 'egg') || null
  if (!meat && !egg) {
    return { status: 'no_local_data', alerts: [], withdrawal: { meat: null, egg: null }, relevantTissues: tissues, jurisdiction: null }
  }
  const alerts = []
  if (egg && (productionType === 'layer_laying' || productionType === 'breeder' || !productionType)) {
    if (egg.status === 'prohibited') alerts.push(alert('layer_prohibited'))
    else if (egg.status === 'not_recommended') alerts.push(alert('layer_not_recommended'))
  }
  if (egg && productionType === 'layer_non_laying' && (egg.status === 'prohibited' || egg.status === 'not_recommended')) {
    alerts.push(alert('layer_rule_when_laying'))
  }
  if (bdRows.some((row) => !row.verified)) alerts.push(alert('awaiting_vet_signoff'))
  return { status: 'kb_bd', alerts, withdrawal: { meat, egg }, relevantTissues: tissues, jurisdiction: 'BD-DGDA/DLS' }
}

/** One-line summary in the user's language, relevant tissues first. */
export function summarizeAudit(audit, language = 'en') {
  const bn = language === 'bn'
  if (audit.status === 'banned_bd') return bn ? 'নিষিদ্ধ (DGDA) — ব্যবহার করবেন না' : 'BANNED (DGDA) — do not use'
  const parts = []
  for (const tissue of ['meat', 'egg']) {
    const row = audit.withdrawal?.[tissue]
    if (!row) continue
    const label = tissue === 'meat' ? (bn ? 'মাংস' : 'Meat') : (bn ? 'ডিম' : 'Eggs')
    parts.push(`${label}: ${formatWithdrawalRow(row, language)}`)
  }
  return parts.join(' · ')
}

// ------------------------------------------------------------------------------------------------
// Withdrawal date calculator
// ------------------------------------------------------------------------------------------------
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Adds whole days to a YYYY-MM-DD date (calendar arithmetic in UTC, so no time-zone drift). */
export function addDaysIso(isoDate, days) {
  if (!ISO_DATE.test(String(isoDate || ''))) return null
  const [year, month, day] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + Number(days || 0)))
  return date.toISOString().slice(0, 10)
}

/**
 * Safe-use date for one withdrawal row after the last dose. Uses the upper end of a range
 * (conservative). kind: 'date' (safe from date), 'never' (do not use — prohibited / not
 * recommended / banned), 'none' (no confirmed period: no date can be calculated).
 */
export function safeDateForRow(row, lastDoseIso) {
  if (!row) return { kind: 'none', date: null }
  switch (row.status) {
    case 'days': {
      const days = row.days_max ?? row.days_min
      return days == null ? { kind: 'none', date: null } : { kind: 'date', date: addDaysIso(lastDoseIso, Math.ceil(Number(days))), days: Number(days) }
    }
    case 'zero': return { kind: 'date', date: addDaysIso(lastDoseIso, 0), days: 0 }
    case 'prohibited':
    case 'not_recommended':
    case 'banned': return { kind: 'never', date: null, status: row.status }
    default: return { kind: 'none', date: null }
  }
}

function laterResult(a, b) {
  const rank = { never: 3, none: 2, date: 1 }
  if (!a) return b
  if (rank[b.kind] !== rank[a.kind]) return rank[b.kind] > rank[a.kind] ? b : a
  if (a.kind === 'date' && b.date > a.date) return b
  return a
}

/**
 * Safe dates for a whole audited prescription (gateway or offline results) after `lastDoseIso`.
 * Returns { lastDose, tissues, perMedicine: [{ name, meat, egg, note }], overall: { meat, egg } }.
 * overall.<tissue>.incomplete is true when some antimicrobial has no confirmed BD period, so the
 * date shown covers only the medicines that do.
 */
export function computeWithdrawalDates(medicines, { lastDoseIso, productionType = '' } = {}) {
  const tissues = relevantTissues(productionType)
  const perMedicine = []
  const overall = {}
  for (const tissue of tissues) overall[tissue] = { kind: 'date', date: addDaysIso(lastDoseIso, 0), days: 0, incomplete: false }
  let anyConstraint = false

  for (const medicine of medicines || []) {
    const entry = { name: medicine.inputName || medicine.tradeName || '', note: null }
    const status = medicine.withdrawalStatus
    if (status === 'not_antimicrobial') {
      entry.note = 'not_antimicrobial'
    } else if (status === 'banned_bd') {
      for (const tissue of tissues) {
        entry[tissue] = { kind: 'never', date: null, status: 'banned' }
        overall[tissue] = laterResult(overall[tissue], entry[tissue])
      }
      anyConstraint = true
    } else {
      const audited = (medicine.antimicrobials || []).filter((item) => item.status === 'kb_bd')
      const unconfirmed = (medicine.antimicrobials || []).length === 0 || audited.length < (medicine.antimicrobials || []).length
      for (const tissue of tissues) {
        let result = null
        for (const item of audited) {
          const row = item.withdrawal?.[tissue]
          // A missing egg row for a meat-and-egg flock means no confirmed egg period.
          result = laterResult(result, row ? safeDateForRow(row, lastDoseIso) : { kind: 'none', date: null })
        }
        if (unconfirmed) result = laterResult(result, { kind: 'none', date: null })
        entry[tissue] = result || { kind: 'none', date: null }
        if (entry[tissue].kind === 'none') {
          overall[tissue].incomplete = true
        } else {
          const merged = laterResult(overall[tissue], entry[tissue])
          overall[tissue] = { ...merged, incomplete: overall[tissue].incomplete }
          anyConstraint = true
        }
      }
    }
    perMedicine.push(entry)
  }
  if (!anyConstraint) {
    for (const tissue of tissues) if (overall[tissue].incomplete) overall[tissue] = { kind: 'none', date: null, incomplete: true }
  }
  return { lastDose: lastDoseIso, tissues, perMedicine, overall }
}

/** Long date in the app language, e.g. "24 December 2026" / "২৪ ডিসেম্বর ২০২৬". */
export function formatSafeDate(isoDate, language = 'en') {
  if (!ISO_DATE.test(String(isoDate || ''))) return ''
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}
