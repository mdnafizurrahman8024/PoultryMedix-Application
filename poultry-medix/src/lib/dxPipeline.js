/**
 * Phase 5 — Smart Disease Diagnosis pipeline (pure functions, shared by the gateway, the web app
 * and the golden tests; the Android app has a Dart port in lib/ml/dx_pipeline.dart).
 *
 * Image relevance guardrail, strictest first:
 *   1. Pixel gate (device): blank / tiny / paper-document / grayscale frames are rejected before any
 *      model runs — no AI call, no scores.
 *   2. Model guardrail (device): the poultry classifier's output counts only when top-1 ≥ 80 %, it
 *      beats top-2 by ≥ 15 points and the distribution is not flat. Otherwise it is "inconclusive"
 *      and no disease percentages are shown.
 *   3. Relevance check (gateway, Gemini vision): the photo must show a live bird / flock, droppings
 *      or a necropsy lesion, and be clear enough. Anything else (objects, people, landscapes, blurry
 *      or dark photos) is rejected politely in EN / BN and no diagnosis is produced.
 * Differentials only ever name diseases in the Supabase `diseases` table.
 */

export const IMAGE_GUARDRAIL = { minTopConfidence: 0.8, minMargin: 0.15, maxEntropy: 0.6 }
export const RELEVANT_SUBJECTS = ['live_bird', 'droppings', 'necropsy_lesion']
export const IMAGE_SUBJECTS = [...RELEVANT_SUBJECTS, 'egg', 'feed_or_litter', 'not_poultry', 'unclear']
export const IMAGE_QUALITIES = ['clear', 'blurry', 'too_dark', 'too_far']

/** Rejection reasons (UI strings: dxReject_<code> in the locale files). */
export const REJECT_CODES = ['blank', 'tooSmall', 'document', 'grayscale', 'undecodable', 'not_poultry', 'unclear_subject', 'blurry', 'too_dark', 'too_far', 'unverified']

// ------------------------------------------------------------------------------------------------
// 1. Pixel gate (same thresholds as the Android inspectImage)
// ------------------------------------------------------------------------------------------------
/**
 * data: RGBA bytes (canvas ImageData.data) of the centre-cropped square, width × height.
 * Returns { reason: null | 'blank' | 'document' | 'grayscale', paperFraction, meanSaturation, lumaStd }.
 */
export function inspectImagePixels(data, width, height) {
  const n = width * height
  if (!n) return { reason: 'tooSmall', paperFraction: 0, meanSaturation: 0, lumaStd: 0 }
  let paper = 0
  let dark = 0
  let satSum = 0
  let lumaSum = 0
  let lumaSq = 0
  for (let i = 0; i < n; i += 1) {
    const r = data[i * 4] / 255
    const g = data[i * 4 + 1] / 255
    const b = data[i * 4 + 2] / 255
    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC
    const luma = 0.299 * r + 0.587 * g + 0.114 * b
    satSum += sat
    lumaSum += luma
    lumaSq += luma * luma
    if (luma > 0.78 && sat < 0.12) paper += 1
    if (luma < 0.45) dark += 1
  }
  const paperFraction = paper / n
  const darkFraction = dark / n
  const meanSaturation = satSum / n
  const mean = lumaSum / n
  const lumaStd = Math.sqrt(Math.max(0, lumaSq / n - mean * mean)) * 255
  let reason = null
  if (lumaStd < 8) reason = 'blank'
  else if (paperFraction > 0.55 && meanSaturation < 0.1 && darkFraction > 0.004) reason = 'document'
  else if (meanSaturation < 0.035) reason = 'grayscale'
  return { reason, paperFraction, meanSaturation, lumaStd }
}

// ------------------------------------------------------------------------------------------------
// 2. Model guardrail (same rule as the Android TriageService.evaluate)
// ------------------------------------------------------------------------------------------------
/**
 * predictions: [{ disease, confidence }] — the classifier's full distribution (canonical names).
 * Returns { status: 'inconclusive' | 'healthy' | 'disease', ranked, top, margin, entropy }.
 * Only 'healthy' / 'disease' results may be shown or used as an image signal.
 */
export function evaluateImagePredictions(predictions) {
  const merged = new Map()
  for (const { disease, confidence } of predictions || []) {
    const value = Number(confidence)
    if (!disease || !Number.isFinite(value)) continue
    merged.set(disease, Math.max(merged.get(disease) || 0, value))
  }
  const ranked = [...merged.entries()].map(([disease, confidence]) => ({ disease, confidence })).sort((a, b) => b.confidence - a.confidence)
  if (!ranked.length) return { status: 'inconclusive', ranked: [], top: null, margin: 0, entropy: 1 }
  const top = ranked[0]
  const margin = top.confidence - (ranked[1]?.confidence || 0)
  const probs = (predictions || []).map((item) => Number(item.confidence)).filter((p) => Number.isFinite(p) && p > 0)
  const entropy = probs.length > 1 ? -probs.reduce((sum, p) => sum + p * Math.log(p), 0) / Math.log(probs.length) : 0
  let status
  if (top.confidence < IMAGE_GUARDRAIL.minTopConfidence || margin < IMAGE_GUARDRAIL.minMargin || entropy > IMAGE_GUARDRAIL.maxEntropy) status = 'inconclusive'
  else if (/^healthy/i.test(top.disease)) status = 'healthy'
  else status = 'disease'
  return { status, ranked, top, margin, entropy }
}

// ------------------------------------------------------------------------------------------------
// 3. Relevance decision (gateway)
// ------------------------------------------------------------------------------------------------
/**
 * imageCheck: Gemini's { relevant, subject, quality }. Strict: anything other than a clear photo of
 * a live bird / flock, droppings or a necropsy lesion is rejected.
 * Returns { accepted, reason: null | REJECT_CODE, subject, quality }.
 */
export function decideImageRelevance(imageCheck) {
  const subject = IMAGE_SUBJECTS.includes(imageCheck?.subject) ? imageCheck.subject : 'unclear'
  const quality = IMAGE_QUALITIES.includes(imageCheck?.quality) ? imageCheck.quality : 'blurry'
  if (subject === 'not_poultry' || (imageCheck?.relevant === false && !RELEVANT_SUBJECTS.includes(subject))) return { accepted: false, reason: 'not_poultry', subject, quality }
  if (!RELEVANT_SUBJECTS.includes(subject) || imageCheck?.relevant !== true) return { accepted: false, reason: 'unclear_subject', subject, quality }
  if (quality !== 'clear') return { accepted: false, reason: quality, subject, quality }
  return { accepted: true, reason: null, subject, quality }
}

// ------------------------------------------------------------------------------------------------
// Disease reference (Supabase `diseases`) and the clinical-sign index
// ------------------------------------------------------------------------------------------------
export function normalizeClinicalText(text) {
  return String(text || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

/** Resolver: any name / alias / ML label / slug → the `diseases` row, or null. */
export function buildDiseaseIndex(diseases) {
  const byKey = new Map()
  for (const row of diseases || []) {
    for (const name of [row.slug?.replace(/_/g, ' '), row.name_en, row.ml_label, ...(row.aliases || [])]) {
      const key = normalizeClinicalText(name)
      if (key && !byKey.has(key)) byKey.set(key, row)
    }
    // "Infectious Bursal Disease (Gumboro)" → also "infectious bursal disease"
    const plain = normalizeClinicalText(String(row.name_en || '').replace(/\(.*?\)/g, ''))
    if (plain && !byKey.has(plain)) byKey.set(plain, row)
  }
  return {
    rows: diseases || [],
    resolve(name) {
      const key = normalizeClinicalText(name)
      if (!key) return null
      if (byKey.has(key)) return byKey.get(key)
      const plain = normalizeClinicalText(String(name).replace(/\(.*?\)/g, ''))
      return byKey.get(plain) || null
    },
  }
}

/** Built-in clinical-sign index (offline screening): up to 3 confident matches. */
export function findClinicalMatches(signIndex, text) {
  const normalized = normalizeClinicalText(text)
  if (!normalized) return []
  return (signIndex || []).map((entry) => {
    const nameMatch = [entry.disease, ...(entry.aliases || [])].some((name) => normalized.includes(normalizeClinicalText(name)))
    const matchedSigns = (entry.signs || []).filter((sign) => normalized.includes(normalizeClinicalText(sign)))
    const score = nameMatch ? 0.98 : matchedSigns.length ? Math.min(0.92, 0.48 + matchedSigns.length * 0.14) : 0
    return { disease: entry.disease, score, matchedSigns, confident: nameMatch || matchedSigns.length >= 2 }
  }).filter((match) => match.confident).sort((a, b) => b.score - a.score).slice(0, 3)
}

const AI_SUPPORT_SCORE = { strong: 0.85, moderate: 0.65, weak: 0.45 }

/**
 * Combines the signals into differentials, each naming a `diseases` row:
 *   clinical: sign-index score (0–1), image: accepted on-device model confidence (0–1),
 *   ai: Gemini support ('strong' | 'moderate' | 'weak').
 * score = mean of the available signals (a match score, not a calibrated probability);
 * level: 'likely' ≥ 0.75, 'possible' ≥ 0.5, else 'less_likely'. Up to 4, best first.
 */
export function combineDifferentials({ diseaseIndex, clinicalMatches = [], imageResult = null, aiDifferentials = [] }) {
  const entries = new Map()
  const touch = (name) => {
    const row = diseaseIndex.resolve(name)
    if (!row || row.slug === 'healthy') return null
    if (!entries.has(row.slug)) entries.set(row.slug, { row, clinical: null, image: null, ai: null, matchedSigns: [], reasoning: '' })
    return entries.get(row.slug)
  }
  for (const match of clinicalMatches) {
    const entry = touch(match.disease)
    if (entry) {
      entry.clinical = Math.max(entry.clinical || 0, match.score)
      entry.matchedSigns = match.matchedSigns || []
    }
  }
  if (imageResult && (imageResult.status === 'disease' || imageResult.status === 'healthy')) {
    for (const prediction of imageResult.ranked.slice(0, 3)) {
      if (prediction.confidence < 0.2) continue
      const entry = touch(prediction.disease)
      if (entry) entry.image = prediction.confidence
    }
  }
  for (const item of aiDifferentials) {
    const support = AI_SUPPORT_SCORE[item?.support] ? item.support : null
    if (!support) continue
    const entry = touch(item.disease)
    if (entry && (!entry.ai || AI_SUPPORT_SCORE[support] > AI_SUPPORT_SCORE[entry.ai])) {
      entry.ai = support
      entry.reasoning = String(item.reasoning || '').slice(0, 400)
    }
  }
  return [...entries.values()].map(({ row, clinical, image, ai, matchedSigns, reasoning }) => {
    const signals = [clinical, image, ai ? AI_SUPPORT_SCORE[ai] : null].filter((value) => Number.isFinite(value))
    const score = signals.reduce((sum, value) => sum + value, 0) / signals.length
    return {
      slug: row.slug,
      name_en: row.name_en,
      name_bn: row.name_bn || row.name_en,
      pathogen_type: row.pathogen_type || null,
      woah_listed: Boolean(row.woah_listed),
      signals: { clinical, image, ai },
      matchedSigns,
      reasoning,
      score: Math.round(score * 100) / 100,
      level: score >= 0.75 ? 'likely' : score >= 0.5 ? 'possible' : 'less_likely',
    }
  }).sort((a, b) => b.score - a.score).slice(0, 4)
}

// ------------------------------------------------------------------------------------------------
// Biosecurity alerts
// ------------------------------------------------------------------------------------------------
export const NOTIFIABLE_SLUGS = ['avian_influenza', 'newcastle_disease']
export const ZOONOTIC_SLUGS = ['avian_influenza', 'salmonellosis']

export const BIOSECURITY_ALERTS = {
  notifiable_suspected: {
    severity: 'critical',
    en: 'Possible notifiable disease (Avian Influenza / Newcastle). Isolate the shed now, stop moving or selling birds, eggs and manure, and report to your Upazila Livestock Office or the DLS helpline 16358 today.',
    bn: 'সম্ভাব্য রিপোর্টযোগ্য রোগ (এভিয়ান ইনফ্লুয়েঞ্জা / রানীক্ষেত)। এখনই শেডটি আলাদা করুন, মুরগি, ডিম ও বিষ্ঠা সরানো বা বিক্রি বন্ধ রাখুন, এবং আজই উপজেলা প্রাণিসম্পদ অফিস বা DLS হেল্পলাইন ১৬৩৫৮-এ জানান।',
  },
  sudden_mortality: {
    severity: 'critical',
    en: 'Sudden or high mortality reported. Contact a registered veterinarian today; keep dead birds sealed for testing and do not throw carcasses in open water or fields.',
    bn: 'হঠাৎ বা বেশি মৃত্যুর তথ্য দেওয়া হয়েছে। আজই একজন রেজিস্টার্ড ভেটের সাথে যোগাযোগ করুন; পরীক্ষার জন্য মৃত মুরগি বন্ধ ব্যাগে রাখুন, খোলা পানি বা মাঠে ফেলবেন না।',
  },
  neurological_signs: {
    severity: 'critical',
    en: 'Nervous signs (twisted neck, paralysis, circling) can mean Newcastle disease or Avian Influenza. Isolate affected birds and call a veterinarian urgently.',
    bn: 'স্নায়বিক লক্ষণ (ঘাড় বাঁকা, প্যারালাইসিস, ঘুরপাক) রানীক্ষেত বা এভিয়ান ইনফ্লুয়েঞ্জার লক্ষণ হতে পারে। আক্রান্ত মুরগি আলাদা করে দ্রুত ভেট ডাকুন।',
  },
  zoonotic_risk: {
    severity: 'warning',
    en: 'This disease can infect people. Wear gloves and a mask when handling birds or droppings, and wash hands with soap afterwards.',
    bn: 'এই রোগ মানুষের মধ্যেও ছড়াতে পারে। মুরগি বা বিষ্ঠা ধরার সময় গ্লাভস ও মাস্ক পরুন, পরে সাবান দিয়ে হাত ধুয়ে নিন।',
  },
  woah_listed: {
    severity: 'warning',
    en: 'This disease is on the WOAH list of animal diseases. A veterinarian should confirm it with laboratory tests.',
    bn: 'এই রোগটি WOAH-এর প্রাণিরোগ তালিকাভুক্ত। একজন ভেটের ল্যাব পরীক্ষার মাধ্যমে নিশ্চিত করা উচিত।',
  },
  general_biosecurity: {
    severity: 'info',
    en: 'Biosecurity: separate sick birds, use a footbath at the shed door, limit visitors, and bury or burn dead birds away from water.',
    bn: 'জৈব নিরাপত্তা: অসুস্থ মুরগি আলাদা রাখুন, শেডের দরজায় ফুটবাথ ব্যবহার করুন, বাইরের লোক কম আসতে দিন, এবং মৃত মুরগি পানি থেকে দূরে মাটিচাপা দিন বা পুড়িয়ে ফেলুন।',
  },
}

const SUDDEN_MORTALITY = /(sudden(ly)?\s+(death|died|dying|mortality)|high\s+mortality|mass\s+death|many\s+(birds\s+)?(died|dead|dying)|হঠাৎ.{0,12}মৃত্যু|হঠাৎ.{0,12}মারা|অনেক.{0,12}মারা|বেশি.{0,12}মারা|গণহারে.{0,8}মারা)/iu
const NEURO_SIGNS = /(twist(ed)?\s+neck|torticollis|paraly(sis|sed|zed)|circling|tremor|star\s*gazing|ঘাড়\s*বাঁকা|ঘাড়\s*মোচড়|প্যারালাইসিস|পক্ষাঘাত|ঘুরপাক|কাঁপুনি)/iu

/** Alerts for the differentials and the written signs: [{ code, severity, message_en, message_bn }]. */
export function biosecurityAlerts({ differentials = [], text = '' } = {}) {
  const codes = []
  const relevant = differentials.filter((item) => item.level !== 'less_likely')
  if (relevant.some((item) => NOTIFIABLE_SLUGS.includes(item.slug))) codes.push('notifiable_suspected')
  if (SUDDEN_MORTALITY.test(text)) codes.push('sudden_mortality')
  if (NEURO_SIGNS.test(text)) codes.push('neurological_signs')
  if (relevant.some((item) => ZOONOTIC_SLUGS.includes(item.slug))) codes.push('zoonotic_risk')
  if (relevant.some((item) => item.woah_listed && !NOTIFIABLE_SLUGS.includes(item.slug))) codes.push('woah_listed')
  codes.push('general_biosecurity')
  return codes.map((code) => ({ code, severity: BIOSECURITY_ALERTS[code].severity, message_en: BIOSECURITY_ALERTS[code].en, message_bn: BIOSECURITY_ALERTS[code].bn }))
}

/** One-tap vet escalation is recommended for critical alerts or a likely infectious disease. */
export function shouldEscalate({ differentials = [], alerts = [] } = {}) {
  return alerts.some((item) => item.severity === 'critical') || differentials.some((item) => item.level === 'likely')
}
