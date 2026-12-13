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
  const genericIndex = new Map()
  for (const product of kb?.products || []) {
    if (product.record_status === 'retired') continue
    for (const trade of product.trade_names || []) {
      const key = normalizeName(trade.replace(/\(.*?\)/g, ''))
      if (key.length >= 3 && !tradeIndex.has(key)) tradeIndex.set(key, product)
    }
  }
  for (const item of kb?.antimicrobials || []) {
    for (const name of [item.generic_name, ...(item.synonyms || [])]) {
      for (const key of new Set([comboKey(normalizeName(name)), comboKey(normalizeName(name, { stripSalts: true }))])) {
        if (key.length >= 3 && !genericIndex.has(key)) genericIndex.set(key, item)
      }
    }
  }
  return { kb, antimicrobialsBySlug, tradeIndex, genericIndex }
}

function productResult(index, product, method, confidence) {
  const antimicrobial = product.antimicrobial_slug ? index.antimicrobialsBySlug.get(product.antimicrobial_slug) : null
  return { method, confidence, product, antimicrobials: antimicrobial ? [antimicrobial] : [] }
}

/**
 * Matches a written medicine name (trade or generic) to the knowledge base.
 * Returns { method, confidence, product, antimicrobials[] }; method 'none' when nothing matches.
 */
export function matchMedicine(index, rawName) {
  const none = { method: 'none', confidence: 'none', product: null, antimicrobials: [] }
  const key = normalizeName(rawName)
  if (key.length < 3) return none

  const trade = index.tradeIndex.get(key)
  if (trade) return productResult(index, trade, 'trade_exact', 'high')

  for (const candidate of [comboKey(key), comboKey(normalizeName(rawName, { stripSalts: true }))]) {
    const generic = index.genericIndex.get(candidate)
    if (generic) return { method: 'generic_exact', confidence: 'high', product: null, antimicrobials: [generic] }
  }

  // Combination written as separate generics ("Sulphadiazine + Trimethoprim" in any order) that
  // has no combined entry: return each component that matches.
  if (key.includes('+')) {
    const parts = key.split('+').map((part) => part.trim()).filter(Boolean)
    const matched = parts.map((part) => index.genericIndex.get(normalizeName(part, { stripSalts: true }))).filter(Boolean)
    if (matched.length === parts.length && matched.length > 1) {
      return { method: 'combination_components', confidence: 'medium', product: null, antimicrobials: [...new Map(matched.map((item) => [item.slug, item])).values()] }
    }
  }

  // Trade name written with extra words ("Enrocin 10% oral solution vet"): a known trade name that
  // is a whole-word prefix of the input.
  for (const [tradeKey, product] of index.tradeIndex) {
    if (tradeKey.length >= 4 && (key === tradeKey || key.startsWith(`${tradeKey} `))) return productResult(index, product, 'trade_exact', 'high')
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
  for (const [tradeKey, product] of index.tradeIndex) consider(tradeKey, productResult(index, product, 'fuzzy', 'medium'))
  for (const [genericKey, item] of index.genericIndex) consider(genericKey, { method: 'fuzzy', confidence: 'medium', product: null, antimicrobials: [item] })
  if (!best || tie) return none
  delete best.id
  return best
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
